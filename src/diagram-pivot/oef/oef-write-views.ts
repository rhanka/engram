// engram.sparx-bridge/0.1 — diagram emission of the exchange export (lot O4).
// Design: PLAN-sparx-codec-lots-wonder.r2 section O4, ERRATUM-notes-r3 row O4
// (nesting and placement on export) and the metadata rows of
// NOTE-metadata-hover-r2 section 5 row A-O3 with ERRATUM-metadata-hover-r3 E3,
// inverted here: facet fields become documentation elements and properties,
// defined and language-tagged values keep their definition, kind and sequence.
// Views, boxes and waypoints come from occurrences; authored pivot geometry
// is returned to tool coordinates through the persisted placement transform
// (strict export refuses a missing transform), nesting is emitted as XML
// parentage only when the pivot relation proves it in the eligible direction
// and is the single eligible choice, and anything with no OEF construct
// (zones, labels, collapse, a document title) refuses by name, never drops.
import { invalid } from "../check-internal.js"; import type { PivotDocument, PivotView, PivotViewNode } from "../contract-fields.js"; import type { PivotMetadataEntry } from "../metadata-fields.js"; import type { SparxDuplicate } from "../sparx-ids-dup.js";
import type { CodecDiagnostic } from "../port.js"; import { nestingRuleFor } from "../nesting-codes.js";
import { recoverToolPlacements } from "../placement-transform.js"; import type { SparxExtDiagnostic } from "../sparx-ext.js";
import type { Placement } from "../sparx-geom.js"; import { OEF_NAMESPACE } from "./oef-detect.js";
import type { OefNameFact, OefStyleFact, OefModelFacts, OefViewPlacements } from "./oef-map.js"; import { oefConnectionRefs, oefNodeRefs } from "./oef-props.js";
export interface XAttr { readonly name: string; readonly value: string; readonly namespaceURI: string | null } export interface XEl { readonly name: string; readonly namespaceURI: string | null; readonly attributes: readonly XAttr[]; readonly children: readonly (XEl | string)[] }
export const XML_NS = "http://www.w3.org/XML/1998/namespace", XSI_NS = "http://www.w3.org/2001/XMLSchema-instance"; export const xAttr = (name: string, value: string, namespaceURI: string | null = null): XAttr => ({ name, value, namespaceURI });
export const xEl = (name: string, attributes: readonly XAttr[], children: readonly (XEl | string)[] = []): XEl => ({ name, namespaceURI: OEF_NAMESPACE, attributes, children }); const encSeg = (id: string): string => id.replaceAll("%", "%25").replaceAll("/", "%2F");
const langAttrs = (lang: string | undefined): readonly XAttr[] => lang === undefined ? [] : [xAttr("xml:lang", lang, XML_NS)]; const num = (n: number): string => String(Object.is(n, -0) ? 0 : n);
export interface OefWriteViewsContext { readonly pivot: PivotDocument;
readonly diagnostics: (CodecDiagnostic | SparxDuplicate | SparxExtDiagnostic)[]; readonly resolveId: (kind: string, pivotKey: string, refs: readonly string[]) => string | undefined;
readonly elementRefs: ReadonlyMap<string, readonly string[]>; readonly relationRefs: ReadonlyMap<string, readonly string[]>;
readonly diagramRefs: ReadonlyMap<string, readonly string[]>; readonly omitViewpoint: ReadonlySet<string>;
readonly metadata: ReadonlyMap<string, PivotMetadataEntry>; readonly names: ReadonlyMap<string, OefNameFact>;
readonly placements: ReadonlyMap<string, OefViewPlacements>; readonly styles: ReadonlyMap<string, OefStyleFact>; readonly views: boolean;
readonly extensions?: unknown; readonly strict?: boolean;
} const propPlain = (key: string, value: string, lang?: string): XEl =>
lang === undefined ? xEl("property", [xAttr("key", key), xAttr("value", value)]) : xEl("property", [xAttr("key", key)], [xEl("value", langAttrs(lang), [value])]); export function nameElement(ctx: OefWriteViewsContext, subject: string, fallback: string | undefined): XEl | undefined {
const fact = ctx.names.get(subject); if (fallback !== undefined && fallback !== "") return xEl("name", langAttrs(fact?.lang), [fallback]);
return fact !== undefined && fact.text !== "" ? xEl("name", langAttrs(fact.lang), [fact.text]) : undefined; }
/** Documentation and properties of one subject, inverted from its facet entry * (erratum E3 rows in reverse); promoted attributes arrive ready-made. */
export function subjectChildren(ctx: OefWriteViewsContext, subject: string, promoted: readonly XEl[] = [], attributeDescription?: string): { readonly documentation: readonly XEl[]; readonly properties: XEl | undefined } { const fields = ctx.metadata.get(subject)?.fields, diagnostics = ctx.diagnostics;
const docs = fields?.description !== undefined ? fields.description.map((d) => xEl("documentation", langAttrs(d.lang), [d.text])) : attributeDescription !== undefined ? [xEl("documentation", [], [attributeDescription])] : []; const props: XEl[] = [...promoted];
for (const f of ["alias", "stereotype", "status", "version", "phase", "author", "created", "modified"] as const) { const v = fields?.[f]; if (v !== undefined) props.push(propPlain(f, v)); } for (const kw of fields?.keywords ?? []) props.push(propPlain("keyword", kw));
for (const doc of fields?.documents ?? []) { if (doc.title !== "") diagnostics.push(invalid(`metadata{${subject}}.documents`, "a document title has no OEF construct; only its reference is written, so the title is refused, never dropped"));
props.push(propPlain("document", doc.reference)); }
for (const c of fields?.constraints ?? []) props.push(propPlain(c.kind, c.text)); for (const t of fields?.taggedValues ?? []) props.push(t.definitionRef !== undefined ? xEl("property", [xAttr("propertyDefinitionRef", t.definitionRef)], [xEl("value", langAttrs(t.lang), [t.value])]) : propPlain(t.key, t.value, t.lang));
return { documentation: docs, properties: props.length > 0 ? xEl("properties", [], props) : undefined }; }
export function modelNotes(model: OefModelFacts): XEl[] {
  const docs = model.descriptions.map(d => xEl("documentation", langAttrs(d.lang), [d.text]));
  const props = model.properties.map(p => p.definitionRef === undefined ? propPlain(p.key, p.text, p.lang)
    : xEl("property", [xAttr("propertyDefinitionRef", p.definitionRef)], [xEl("value", langAttrs(p.lang), [p.text])]));
  return props.length ? [...docs, xEl("properties", [], props)] : docs;
}

export function organizationTree(items: NonNullable<OefModelFacts["organizations"]>, ids: ReadonlyMap<string, string>, ctx: OefWriteViewsContext): XEl {
  function item({ labels, reference, items }: NonNullable<OefModelFacts["organizations"]>[number]): XEl {
    const attrs: XAttr[] = [];
    if (reference !== undefined) {
      const id = ids.get(reference);
      if (id === undefined) ctx.diagnostics.push(invalid("item/@identifierRef", "organization target is missing from the export"));
      else attrs.push(xAttr("identifierRef", id));
    }
    return xEl("item", attrs, [...labels.map(l => xEl("label", langAttrs(l.lang), [l.text])), ...items.map(item)]);
  }
  return xEl("organizations", [], items.map(item));
}

function styleElement(style: OefStyleFact): XEl {
  const colors = style.colors?.map(c => xEl(c.name, [xAttr("r", c.r), xAttr("g", c.g), xAttr("b", c.b)]));
  return xEl("style", style.fillColor === undefined ? [] : [xAttr("fillColor", style.fillColor)], colors);
}

type ToolPlacement = { readonly box: readonly [number, number, number, number] } | { readonly waypoints: readonly (readonly [number, number])[] }; function checkBox(ctx: OefWriteViewsContext, view: string, occ: string, box: readonly number[]): ToolPlacement | undefined {
if (box.length !== 4 || box.some((n) => !Number.isFinite(n)) || box[2]! < 0 || box[3]! < 0) { ctx.diagnostics.push(invalid(`placements[${view}].boxes[${occ}]`, "a box is four finite numbers with non-negative width and height")); return undefined; } return { box: [box[0]!, box[1]!, box[2]!, box[3]!] as const };
} function checkRoute(ctx: OefWriteViewsContext, view: string, occ: string, pts: readonly (readonly number[])[]): ToolPlacement | undefined {
if (pts.length < 1 || pts.some((p) => p.length !== 2 || !Number.isFinite(p[0]) || !Number.isFinite(p[1]))) { ctx.diagnostics.push(invalid(`placements[${view}].routes[${occ}]`, "a route is one or more finite [x, y] points")); return undefined; } return { waypoints: pts.map((p) => [p[0]!, p[1]!] as const) };
} function viewPlacements(ctx: OefWriteViewsContext, view: PivotView): Map<string, ToolPlacement> {
const tool = new Map<string, ToolPlacement>(), diagnostics = ctx.diagnostics; const side = ctx.placements.get(view.view);
const nodeOccs = new Set(view.nodes.map((n) => n.occurrence)), edgeOccs = new Set(view.edges.map((e) => e.occurrence)); const put = (occ: string, pl: ToolPlacement, kind: "box" | "route", at: string): void => {
if (kind === "box" && !nodeOccs.has(occ)) { diagnostics.push(invalid(`${at}.boxes[${occ}]`, edgeOccs.has(occ) ? "a box placement is attached to an edge occurrence; boxes belong to nodes" : "placement occurrence is not in the view")); return; } if (kind === "route" && !edgeOccs.has(occ)) { diagnostics.push(invalid(`${at}.routes[${occ}]`, nodeOccs.has(occ) ? "a route placement is attached to a node occurrence; routes belong to edges" : "placement occurrence is not in the view")); return; }
if (tool.has(occ)) diagnostics.push(invalid(`placements[${view.view}][${occ}]`, "placement collision: two placements claim the same occurrence")); else tool.set(occ, pl); };
if (side !== undefined) { for (const [occ, box] of Object.entries(side.boxes)) { const c = checkBox(ctx, view.view, occ, box); if (c) put(occ, c, "box", `placements[${view.view}]`); }
for (const [occ, route] of Object.entries(side.routes)) { const c = checkRoute(ctx, view.view, occ, route); if (c) put(occ, c, "route", `placements[${view.view}]`); } }
const geom = ctx.pivot.geometry?.find((g) => g.view === view.view); if (geom !== undefined) {
if (geom.frame !== "engram-scene-px/1") diagnostics.push(invalid(`geometry[${view.view}].frame`, "geometry frame is engram-scene-px/1")); if (geom.labels !== undefined && Object.keys(geom.labels).length > 0) diagnostics.push(invalid(`geometry[${view.view}].labels`, "labels have no OEF construct and are refused, never dropped"));
if (geom.zoneBoxes !== undefined && Object.keys(geom.zoneBoxes).length > 0) diagnostics.push(invalid(`geometry[${view.view}].zoneBoxes`, "zone boxes have no OEF construct and are refused, never dropped")); const author: Record<string, Placement> = {};
for (const [occ, box] of Object.entries(geom.boxes)) { if (box.z !== undefined) diagnostics.push(invalid(`geometry[${view.view}].boxes[${occ}].z`, "box z has no OEF construct"));
const pl: Placement = { box: [box.x, box.y, box.width, box.height] }; if (geom.provenance?.[occ] === "author") author[occ] = pl; else { const c = checkBox(ctx, view.view, occ, pl.box); if (c) put(occ, c, "box", `geometry[${view.view}]`); }
} for (const [occ, route] of Object.entries(geom.routes)) {
const pl: Placement = { waypoints: route.map((p) => [p.x, p.y] as const) }; if (geom.provenance?.[occ] === "author") author[occ] = pl; else { const c = checkRoute(ctx, view.view, occ, pl.waypoints); if (c) put(occ, c, "route", `geometry[${view.view}]`); }
} if (Object.keys(author).length > 0) {
const recovered = recoverToolPlacements(ctx.extensions, view.view, author, ctx.strict === true); if (recovered.status !== "ok") diagnostics.push(...recovered.diagnostics);
else for (const [occ, pl] of Object.entries(recovered.placements)) put(occ, "box" in pl ? { box: pl.box } : { waypoints: pl.waypoints }, "box" in pl ? "box" : "route", `geometry[${view.view}]`); }
} return tool;
} const eligibleFor = (pivot: PivotDocument, relation: string, parentEntity: string, childEntity: string): boolean => {
const rel = pivot.relations.find((r) => r.relation === relation)!; const rule = nestingRuleFor(rel.type);
if (rule === undefined) return false; const container = rel.ends[rule.containerEnd]!.entity, other = rel.ends[1 - rule.containerEnd]!.entity;
return container === parentEntity && other === childEntity; };
/** The diagram elements of the export, one per pivot view in pivot order. */ export function buildDiagrams(ctx: OefWriteViewsContext): readonly XEl[] {
const { pivot, diagnostics } = ctx, relByKey = new Map(pivot.relations.map((r) => [r.relation, r] as const)), out: XEl[] = [];
const viewKeys = new Set(pivot.views.map((v) => v.view)); for (const k of ctx.placements.keys()) if (!viewKeys.has(k)) diagnostics.push(invalid(`placements[${k}]`, "placements name a view that is not in the document")); const geomViews = new Set<string>(); for (const g of pivot.geometry ?? []) { if (!viewKeys.has(g.view)) diagnostics.push(invalid(`geometry[${g.view}]`, "geometry names a view that is not in the document")); else if (geomViews.has(g.view)) diagnostics.push(invalid(`geometry[${g.view}]`, "duplicate geometry entries for one view")); geomViews.add(g.view); }
for (const k of ctx.styles.keys()) { const cut = k.indexOf("\u0000"), sv = k.slice(0, cut), so = k.slice(cut + 1), target = pivot.views.find((v) => v.view === sv); if (target === undefined) diagnostics.push(invalid(`styles[${sv}]`, "styles name a view that is not in the document")); else if (!target.nodes.some((n) => n.occurrence === so) && !target.edges.some((e) => e.occurrence === so)) diagnostics.push(invalid(`styles[${sv}][${so}]`, "style occurrence is not in the view")); } for (const view of pivot.views) {
if (view.zones !== undefined && view.zones.length > 0) diagnostics.push(invalid(`views[${view.view}].zones`, "zones have no OEF construct and are refused, never dropped")); const byOcc = new Map<string, PivotViewNode>(), childrenOf = new Map<string, PivotViewNode[]>(), roots: PivotViewNode[] = [];
for (const n of view.nodes) { if (byOcc.has(n.occurrence)) diagnostics.push(invalid(`views[${view.view}].nodes[${n.occurrence}]`, "duplicate occurrence key in view"));
byOcc.set(n.occurrence, n); if (n.collapsed === true) diagnostics.push(invalid(`views[${view.view}].nodes[${n.occurrence}].collapsed`, "a collapsed container is pivot presentation with no OEF construct; unfold it to export"));
} for (const n of view.nodes) {
if (n.parent === undefined) roots.push(n); else if (!byOcc.has(n.parent)) diagnostics.push(invalid(`views[${view.view}].nodes[${n.occurrence}].parent`, "parent occurrence is not in the view"));
else childrenOf.set(n.parent, [...(childrenOf.get(n.parent) ?? []), n]); }
const cycleSeen = new Set<string>(); for (const n of view.nodes) {
if (n.parent === undefined) continue; const parentNode = byOcc.get(n.parent);
if (parentNode !== undefined) { if (n.nestedBy === undefined) diagnostics.push({ kind: "refused", code: "codec-nesting-missing-relation", path: `views[${view.view}].nodes[${n.occurrence}].nestedBy`, message: "a nested occurrence names the relation that proves its parentage; without it the nesting cannot be written" });
else if (!relByKey.has(n.nestedBy)) diagnostics.push({ kind: "refused", code: "codec-nesting-invalid-relation", path: `views[${view.view}].nodes[${n.occurrence}].nestedBy`, message: "nestedBy names no relation of the document" }); else if (!eligibleFor(pivot, n.nestedBy, parentNode.entity, n.entity)) diagnostics.push({ kind: "refused", code: "codec-nesting-invalid-relation", path: `views[${view.view}].nodes[${n.occurrence}].nestedBy`, message: "nestedBy does not join parent to child in an eligible direction" });
else if (pivot.relations.filter((r) => eligibleFor(pivot, r.relation, parentNode.entity, n.entity)).length > 1) diagnostics.push({ kind: "refused", code: "codec-nesting-ambiguous-relation", path: `views[${view.view}].nodes[${n.occurrence}].nestedBy`, message: "more than one eligible relation joins parent to child; the parallel choice has no OEF construct" }); }
const chain: string[] = []; let cur: string | undefined = n.occurrence; while (cur !== undefined && byOcc.has(cur)) { if (chain.includes(cur)) { for (const m of chain.slice(chain.indexOf(cur))) if (!cycleSeen.has(m)) { cycleSeen.add(m); diagnostics.push({ kind: "refused", code: "codec-nesting-invalid-tree", path: `views[${view.view}].nodes[${m}].parent`, message: "parent forest contains a cycle" }); } break; } chain.push(cur); cur = byOcc.get(cur)?.parent; }
} const tool = viewPlacements(ctx, view);
for (const occ of tool.keys()) if (!byOcc.has(occ) && !view.edges.some((e) => e.occurrence === occ)) diagnostics.push(invalid(`placements[${view.view}][${occ}]`, "placement occurrence is not in the view")); const dRefs = ctx.diagramRefs.get(view.view) ?? [], nodeRefs = new Map<string, readonly string[]>(), ranks = new Map<string, number>();
for (const n of view.nodes) { const eRefs = ctx.elementRefs.get(n.entity);
if (eRefs === undefined) { diagnostics.push(invalid(`views[${view.view}].nodes[${n.occurrence}].entity`, "node entity is not an element of the document")); continue; } const group = JSON.stringify(eRefs), rank = ranks.get(group) ?? 0; ranks.set(group, rank + 1);
nodeRefs.set(n.occurrence, oefNodeRefs(dRefs, eRefs, rank)); }
const styleOf = (occ: string): XEl | undefined => {
  const style = ctx.styles.get(`${view.view}\u0000${occ}`);
  return style && styleElement(style);
};
const type = (value: string) => ctx.views ? [xAttr("xsi:type", value, XSI_NS)] : [];
const emitNode = (n: PivotViewNode, seen: ReadonlySet<string>): XEl => {
const pl = tool.get(n.occurrence), kids: XEl[] = [], attrs = type("Element");
if (pl !== undefined && "box" in pl) {
  const [x, y, w, h] = pl.box.map(num) as [string, string, string, string];
  const position = [xAttr("x", x), xAttr("y", y)];
  if (ctx.views) attrs.push(...position, xAttr("w", w), xAttr("h", h));
  else kids.push(xEl("bounds", [...position, xAttr("width", w), xAttr("height", h)]));
}
const style = styleOf(n.occurrence); if (style !== undefined) kids.push(style); if (!seen.has(n.occurrence)) for (const c of childrenOf.get(n.occurrence) ?? []) kids.push(emitNode(c, new Set([...seen, n.occurrence])));
return xEl("node", [...attrs, xAttr("identifier", ctx.resolveId("node", n.occurrence, nodeRefs.get(n.occurrence) ?? []) ?? ""), xAttr("elementRef", ctx.resolveId("element", n.entity, ctx.elementRefs.get(n.entity) ?? []) ?? "")], kids); };
const connRanks = new Map<string, number>(), conns: XEl[] = []; for (const edge of view.edges) {
const src = edge.ends[0]!.occurrence, tgt = edge.ends[1]!.occurrence; if (!relByKey.has(edge.relation)) diagnostics.push(invalid(`views[${view.view}].edges[${edge.occurrence}].relation`, "edge relation is not in the document"));
if (!byOcc.has(src)) diagnostics.push(invalid(`views[${view.view}].edges[${edge.occurrence}].source`, "edge source occurrence is not in the view")); if (!byOcc.has(tgt)) diagnostics.push(invalid(`views[${view.view}].edges[${edge.occurrence}].target`, "edge target occurrence is not in the view"));
const rRefs = ctx.relationRefs.get(edge.relation) ?? [], sRefs = nodeRefs.get(src) ?? [], tRefs = nodeRefs.get(tgt) ?? []; const group = JSON.stringify([rRefs, sRefs, tRefs]), rank = connRanks.get(group) ?? 0; connRanks.set(group, rank + 1);
const pl = tool.get(edge.occurrence), kids: XEl[] = []; if (pl !== undefined && "waypoints" in pl) for (const [x, y] of pl.waypoints) kids.push(xEl("bendpoint", [xAttr("x", num(x)), xAttr("y", num(y))]));
const style = styleOf(edge.occurrence); if (style !== undefined) ctx.views ? kids.unshift(style) : kids.push(style); conns.push(xEl("connection", [...type("Relationship"),
xAttr("identifier", ctx.resolveId("connection", edge.occurrence, oefConnectionRefs(dRefs, rRefs, sRefs, tRefs, rank)) ?? ""), xAttr("relationshipRef", ctx.resolveId("relationship", edge.relation, rRefs) ?? ""),
xAttr("source", ctx.resolveId("node", src, sRefs) ?? ""), xAttr("target", ctx.resolveId("node", tgt, tRefs) ?? ""), ], kids));
} const subject = `view/${encSeg(view.view)}`, mine = subjectChildren(ctx, subject);
out.push(xEl(ctx.views ? "view" : "diagram", [...type("Diagram"), xAttr("identifier", ctx.resolveId("diagram", view.view, dRefs) ?? ""),
...(ctx.omitViewpoint.has(view.view) ? [] : [xAttr("viewpoint", view.kind)]), ], [nameElement(ctx, subject, view.name), ...mine.documentation, ...(mine.properties === undefined ? [] : [mine.properties]), ...roots.map((n) => emitNode(n, new Set())), ...conns].filter((c): c is XEl => c !== undefined)));
} return out;
}
