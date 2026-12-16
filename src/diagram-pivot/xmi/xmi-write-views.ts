// Diagram generation for the XMI 2.5.1 writer (lot M5): occurrence items
// with box and EDGE= geometry, placement-transform inversion, and the nesting
// representability check — pivot parents must be exactly the parents the
// import rules re-derive from the emitted edges, or export refuses.
import type { CodecDiagnostic } from "../port.js";
import type { Placement } from "../port-change.js";
import { invalid } from "../check-internal.js";
import type { PivotRelation, PivotView } from "../contract-fields.js";
import type { XmlElement } from "../xml-read.js";
import { nestingRuleFor } from "../nesting-codes.js";
import type { DocumentExtensionHolder } from "../sparx-ext.js";
import { loadViewTransform, recoverToolPlacements } from "../placement-transform.js";
import { sealViewPlacements, type SparxViewPlacements } from "../sparx-geom.js";
import { refusedDiag } from "./xmi-admit-metadata.js";
import { at, fmtNum, kid, xat } from "./xmi-write-helpers.js";
import type { XmiWriteDiagnostic } from "./xmi-write-ext.js";

export interface DiagramContext {
  readonly views: readonly PivotView[]; readonly relations: readonly PivotRelation[];
  readonly placements: ReadonlyMap<string, Readonly<Record<string, Placement>>>; readonly routing: Readonly<Record<string, string>> | undefined;
  readonly guid: (key: string) => string; readonly sheetKids: (viewKey: string) => XmlElement[];
  readonly diagramIdOf?: (viewKey: string, index: number) => string;
}
type NestCode = "codec-nesting-invalid-tree" | "codec-nesting-ambiguous-relation" | "codec-nesting-invalid-relation";
const nestDiag = (code: NestCode, path: string, message: string): CodecDiagnostic => ({ kind: "refused", code, path, message });

/** Seals codec placements per view and, when a transform is persisted in the
 * holder, inverts scene coordinates back to tool coordinates. Strict mode
 * refuses authored placements with no persisted transform (codec-strict). */
export function resolvePlacements(entries: readonly SparxViewPlacements[] | undefined, views: readonly PivotView[], holder: DocumentExtensionHolder | undefined, strict: boolean | undefined, diags: CodecDiagnostic[], extra: XmiWriteDiagnostic[]): ReadonlyMap<string, Readonly<Record<string, Placement>>> {
  const placed = new Map<string, Readonly<Record<string, Placement>>>(), byView = new Map(views.map((v) => [v.view, v] as const));
  for (const entry of entries ?? []) {
    const sealed = sealViewPlacements(entry); if (sealed.status !== "ok") { diags.push(...sealed.diagnostics); continue; }
    const view = byView.get(sealed.viewPlacements.view); if (view === undefined) { diags.push(invalid("placements", `placements name unknown view: ${sealed.viewPlacements.view}`)); continue; }
    const occs = new Set([...view.nodes.map((n) => n.occurrence), ...view.edges.map((e) => e.occurrence)]);
    for (const occ of Object.keys(sealed.viewPlacements.placements)) if (!occs.has(occ)) diags.push(invalid(`placements.${occ}`, `placement names no occurrence of view ${view.view}: ${occ}`));
    placed.set(view.view, sealed.viewPlacements.placements);
  }
  for (const [viewKey, record] of placed) {
    if (Object.keys(record).length === 0) continue; if (loadViewTransform(holder, viewKey).status !== "ok") {
      if (strict === true) diags.push({ kind: "refused", code: "codec-strict", path: `transform.${viewKey}`, message: `strict export requires a persisted placement transform for view ${viewKey}` });
      continue;
    }
    const recovered = recoverToolPlacements(holder, viewKey, record); if (recovered.status === "ok") placed.set(viewKey, recovered.placements); else extra.push(...recovered.diagnostics);
  }
  return placed;
}

function expectedParents(view: PivotView, relations: readonly PivotRelation[], diags: CodecDiagnostic[]): ReadonlyMap<string, { parent: string; nestedBy: string }> {
  const drawn = new Map<string, string[]>();
  for (const n of view.nodes) drawn.set(n.entity, [...(drawn.get(n.entity) ?? []), n.occurrence]); const parents = new Map<string, { parent: string; nestedBy: string }>(), at0 = `views.${view.view}`;
  for (const fact of relations) {
    const rule = nestingRuleFor(fact.type); if (rule === undefined) continue;
    const childIdx = rule.containerEnd === 0 ? 1 : 0; const contCands = drawn.get(fact.ends[rule.containerEnd]!.entity) ?? [], childCands = drawn.get(fact.ends[childIdx]!.entity) ?? [];
    if (contCands.length === 0 || childCands.length === 0) continue; const drawnEdges = view.edges.filter((e) => e.relation === fact.relation && e.ends.length === 2);
    let pairs: readonly (readonly [string, string])[]; if (drawnEdges.length > 0) pairs = drawnEdges.map((e) => [e.ends[rule.containerEnd]!.occurrence, e.ends[childIdx]!.occurrence] as const);
    else if (contCands.length === 1) pairs = childCands.map((c) => [contCands[0]!, c] as const);
    else { diags.push(nestDiag("codec-nesting-ambiguous-relation", at0, `nesting relation ${fact.relation} is ambiguous across repeated container placements`)); continue; }
    for (const [container, child] of pairs) {
      if (container === child || fact.ends[0]!.entity === fact.ends[1]!.entity) { diags.push(nestDiag("codec-nesting-invalid-tree", at0, `occurrence ${child} cannot parent itself`)); continue; }
      if (parents.has(child)) { diags.push(nestDiag("codec-nesting-ambiguous-relation", at0, `occurrence ${child} has multiple nesting parents`)); continue; }
      parents.set(child, { parent: container, nestedBy: fact.relation });
    }
  }
  const done = new Set<string>();
  for (const start of parents.keys()) {
    const seen = new Set<string>(); let cur: string | undefined = start;
    while (cur !== undefined && parents.has(cur) && !done.has(cur)) {
      if (seen.has(cur)) { diags.push(nestDiag("codec-nesting-invalid-tree", at0, `nesting parent graph contains a cycle at ${cur}`)); return parents; }
      seen.add(cur); cur = parents.get(cur)!.parent;
    }
    for (const k of seen) done.add(k);
  }
  return parents;
}

function boxGeometry(pl: Placement, path: string, diags: CodecDiagnostic[]): string | undefined {
  if (!("box" in pl)) { diags.push(invalid(path, "node occurrence placement must be a box")); return undefined; }
  const [x, y, w, h] = pl.box; const parts = [[x, "Left"], [y, "Top"], [x + w, "Right"], [y + h, "Bottom"]].map(([n, label]) => { const s = fmtNum(n as number, `${path}.box`, diags); return s === undefined ? undefined : `${label}=${s}`; });
  return parts.some((p) => p === undefined) ? undefined : parts.join(";");
}
function edgeGeometry(pl: Placement | undefined, styleRaw: string | undefined, path: string, diags: CodecDiagnostic[]): string | undefined {
  if (pl === undefined) return undefined; if (!("waypoints" in pl)) { diags.push(invalid(path, "connector occurrence placement must be waypoints")); return undefined; }
  const style = styleRaw ?? "1"; if (style.trim() === "" || style.includes("$")) { diags.push(invalid(path, `routing style cannot be represented: ${style}`)); return undefined; }
  const pts: string[] = [];
  for (const [x, y] of pl.waypoints) { const sx = fmtNum(x, `${path}.waypoints`, diags), sy = fmtNum(y, `${path}.waypoints`, diags); if (sx === undefined || sy === undefined) return undefined; pts.push(`${sx}:${sy}`); }
  return `EDGE=${style}$${pts.join("$")}`;
}

/** Builds one extension diagram element per pivot view, in input order. */
export function buildDiagrams(ctx: DiagramContext, diags: CodecDiagnostic[]): XmlElement[] {
  const diagrams: XmlElement[] = [];
  for (const [viewIndex, view] of ctx.views.entries()) {
    const at0 = `views.${view.view}`; if (typeof view.kind !== "string" || view.kind.trim() === "") diags.push(invalid(`${at0}.kind`, "view kind is a non-blank string"));
    if ((view.zones ?? []).length > 0) diags.push(refusedDiag("graph-codec-out-of-scope", `${at0}.zones`, "view zones cannot be represented in the admitted XMI subset"));
    const occs = new Map(view.nodes.map((n) => [n.occurrence, n] as const)), expected = expectedParents(view, ctx.relations, diags);
    for (const node of view.nodes) {
      const p = `view.nodes.${node.occurrence}`; if (node.collapsed === true) diags.push(refusedDiag("graph-codec-out-of-scope", p, "collapsed nodes cannot be represented in the admitted XMI subset"));
      const hasParent = node.parent !== undefined, exp = expected.get(node.occurrence); if (hasParent !== (node.nestedBy !== undefined)) diags.push(nestDiag("codec-nesting-invalid-relation", p, "parent and nestedBy must appear together"));
      else if (exp !== undefined && (!hasParent || node.parent !== exp.parent || node.nestedBy !== exp.nestedBy)) diags.push(nestDiag("codec-nesting-invalid-relation", p, "nesting parent cannot be represented: the import rules derive a different parent"));
      else if (exp === undefined && hasParent) diags.push(nestDiag("codec-nesting-invalid-relation", p, "nesting parent cannot be represented: no eligible drawn relation derives it"));
    }
    const placed = ctx.placements.get(view.view) ?? {}, items: XmlElement[] = [];
    for (const node of view.nodes) {
      const geo = placed[node.occurrence] === undefined ? undefined : boxGeometry(placed[node.occurrence]!, `placements.${node.occurrence}`, diags);
      items.push(kid("element", [at("subject", ctx.guid(node.entity)), ...(geo !== undefined ? [at("geometry", geo)] : [])]));
    }
    const drawnCount = (entity: string): number => view.nodes.filter((n) => n.entity === entity).length;
    for (const edge of view.edges) {
      const p = `view.edges.${edge.occurrence}`, endsOk = edge.ends.length === 2 && edge.ends.every((e) => occs.has(e.occurrence));
      if (!endsOk) diags.push({ kind: "refused", code: "codec-occurrence-unresolved", path: p, message: "connector occurrence end names no node occurrence of the view" });
      const srcEnt = endsOk ? occs.get(edge.ends[0]!.occurrence)?.entity : undefined, tgtEnt = endsOk ? occs.get(edge.ends[1]!.occurrence)?.entity : undefined;
      if (placed[edge.occurrence] === undefined && ((srcEnt !== undefined && drawnCount(srcEnt) > 1) || (tgtEnt !== undefined && drawnCount(tgtEnt) > 1))) {
        diags.push({ kind: "refused", code: "codec-occurrence-unresolved", path: p, message: "connector occurrence endpoints are ambiguous across repeated placements without geometry" });
      }
      const geo = edgeGeometry(placed[edge.occurrence], ctx.routing?.[edge.occurrence], `placements.${edge.occurrence}`, diags);
      items.push(kid("element", [at("subject", ctx.guid(edge.relation)), ...(geo !== undefined ? [at("geometry", geo)] : [])]));
    }
    const attrs = [xat("id", ctx.diagramIdOf?.(view.view, viewIndex) ?? ctx.guid(view.view)), ...(typeof view.name === "string" && view.name.trim() !== "" ? [at("name", view.name)] : []), ...(typeof view.kind === "string" && view.kind.trim() !== "" ? [at("type", view.kind)] : [])];
    diagrams.push(kid("diagram", attrs, [...ctx.sheetKids(view.view), ...(items.length > 0 ? [kid("elements", [], items)] : [])]));
  }
  return diagrams;
}
