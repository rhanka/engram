// Typed nesting validation for engram.diagram-pivot/0.2.0 (r1 §§1–3, §5).
// Formal containment is a node with both `parent` (the containing occurrence)
// and `nestedBy` (the model relation key); the pinned archimate@2 matrix must
// admit the relation in model source to target order. Never throws: every
// failure is a refusal carrying a closed nesting code, the source path and
// the available occurrence or relation keys.
import { expandMatrixTuples } from "../ontology-guardian/diagram-matrix-data.js";
import type { CodecDiagnostic } from "./port.js";
import { invalid, isRecord, refuse } from "./check-internal.js";
import { PIVOT_FORMAT_0_1_0, PIVOT_FORMAT_0_2_0 } from "./contract-fields.js";
import type { PivotDocument, PivotElement, PivotRelation, PivotValidation, PivotViewNode } from "./contract-fields.js";
import { NESTING_ELIGIBLE_TYPES, NESTING_PROFILE_ID, nestingRuleFor } from "./nesting-codes.js";
import type { NestingCode, NestingRelationRule } from "./nesting-codes.js";

export type NestingCheck = { readonly status: "ok" } | { readonly status: "refused"; readonly diagnostics: readonly CodecDiagnostic[] };
export type NestingResolution = { readonly status: "ok"; readonly relation: string } | { readonly status: "refused"; readonly diagnostics: readonly CodecDiagnostic[] };
const MATRIX = new Set(expandMatrixTuples().filter((t) => nestingRuleFor(t.relationType) !== undefined).map((t) => `${t.relationType}|${t.sourceType}|${t.targetType}`));
type Ctx = { elements: Map<string, PivotElement[]>; relations: Map<string, PivotRelation[]>; rows: PivotRelation[]; foreign: Map<string, string> };
const diag = (code: NestingCode, path: string, message: string): CodecDiagnostic => ({ kind: "refused", code, message, path });
const keysOf = <V>(map: Map<string, V>): string => [...map.keys()].sort().join(", ");
function indexBy<T>(rows: readonly T[] | undefined, keyOf: (row: T) => unknown): Map<string, T[]> {
  const map = new Map<string, T[]>(); if (!Array.isArray(rows)) return map;
  for (const row of rows) { if (row === null || typeof row !== "object" || Array.isArray(row)) continue; const key = keyOf(row); if (typeof key !== "string" || key === "") continue; const list = map.get(key) ?? []; list.push(row); map.set(key, list); }
  return map;
}
function relationProblem(rel: PivotRelation, rule: NestingRelationRule, contEl: PivotElement, childEl: PivotElement, contEnt: string, childEnt: string): string | null {
  const ends = rel.ends;
  if (!Array.isArray(ends) || ends.length !== 2 || !isRecord(ends[0]) || !isRecord(ends[1])) return "relation ends are not a source and target pair";
  if (ends[0].role !== "source" || ends[1].role !== "target") return `relation ${rel.relation} end roles are not source and target`;
  if (ends[0].entity === ends[1].entity) return `relation ${rel.relation} ends are not distinct`;
  const contEndEnt = ends[rule.containerEnd].entity; const childEndEnt = ends[1 - rule.containerEnd].entity;
  if (contEndEnt !== contEnt || childEndEnt !== childEnt) return `relation ${rel.relation} runs ${ends[0].entity} to ${ends[1].entity}, so its container end is not ${contEnt}`;
  if (rel.profile !== NESTING_PROFILE_ID || contEl.profile !== NESTING_PROFILE_ID || childEl.profile !== NESTING_PROFILE_ID) return `relation ${rel.relation} and its elements must all use profile ${NESTING_PROFILE_ID}`;
  if (contEl.type === "junction" || childEl.type === "junction") return "junctions supply no nesting endpoints";
  if (contEl.type === "grouping" && rel.type !== "aggregation") return "Grouping membership uses explicit aggregation";
  const srcEl = rule.containerEnd === 0 ? contEl : childEl; const tgtEl = rule.containerEnd === 0 ? childEl : contEl;
  if (!MATRIX.has(`${rel.type}|${srcEl.type}|${tgtEl.type}`)) return `the ${NESTING_PROFILE_ID} matrix forbids ${rel.type} from ${srcEl.type} to ${tgtEl.type}`;
  return null;
}
function formalCheck(child: PivotViewNode, path: string, viewPath: string, occ: Map<string, PivotViewNode>, edges: unknown, ctx: Ctx, diags: CodecDiagnostic[]): void {
  const relPath = `${path}.nestedBy`; const found = ctx.relations.get(child.nestedBy ?? "") ?? [];
  if (found.length === 0) { diags.push(diag("codec-nesting-missing-relation", relPath, `relation ${child.nestedBy} is missing from the model; available relations: ${keysOf(ctx.relations)}`)); return; }
  if (found.length > 1) { diags.push(diag("codec-nesting-ambiguous-relation", relPath, `relation key ${child.nestedBy} resolves to ${found.length} model relations`)); return; }
  const relation = found[0]!; const rule = nestingRuleFor(relation.type);
  if (rule === undefined) { diags.push(diag("codec-nesting-invalid-relation", relPath, `relation ${relation.relation} has type ${relation.type}, which cannot carry formal nesting (${NESTING_ELIGIBLE_TYPES.join(", ")})`)); return; }
  const parentNode = occ.get(child.parent ?? ""); if (parentNode === undefined) return;
  const contEls = ctx.elements.get(parentNode.entity) ?? []; const childEls = ctx.elements.get(child.entity) ?? [];
  if (contEls.length !== 1 || childEls.length !== 1) {
    const code: NestingCode = contEls.length > 1 || childEls.length > 1 ? "codec-nesting-ambiguous-relation" : "codec-nesting-invalid-relation";
    diags.push(diag(code, path, `container ${parentNode.entity} and child ${child.entity} must each resolve to one model element; available elements: ${keysOf(ctx.elements)}`)); return;
  }
  const problem = relationProblem(relation, rule, contEls[0]!, childEls[0]!, parentNode.entity, child.entity); if (problem !== null) { diags.push(diag("codec-nesting-invalid-relation", relPath, problem)); return; }
  (Array.isArray(edges) ? edges : []).forEach((edge, ei) => { if (!isRecord(edge) || edge.relation !== relation.relation) return; const occs = (Array.isArray(edge.ends) ? edge.ends : []).filter(isRecord).map((e) => e.occurrence);
    if (!(occs.length === 2 && occs.includes(child.occurrence) && occs.includes(parentNode.occurrence))) diags.push(diag("codec-nesting-invalid-relation", `${viewPath}.edges[${ei}]`, `drawn edge for relation ${relation.relation} must join the container and child occurrences`)); });
}
function reportCycles(formal: Map<string, string>, unique: { viewNode: PivotViewNode; index: number }[], viewPath: string, diags: CodecDiagnostic[]): void {
  const indexOf = new Map(unique.map(({ viewNode, index }) => [viewNode.occurrence, index] as const));
  const done = new Set<string>(); const reported = new Set<string>();
  for (const start of formal.keys()) {
    const chain: string[] = []; const at = new Map<string, number>(); let cur: string | undefined = start; let cycle: string[] = [];
    while (cur !== undefined && formal.has(cur) && !done.has(cur)) { if (at.has(cur)) { cycle = chain.slice(at.get(cur)); break; } at.set(cur, chain.length); chain.push(cur); cur = formal.get(cur); }
    for (const occKey of chain) done.add(occKey);
    for (const member of cycle) if (!reported.has(member)) { reported.add(member); diags.push(diag("codec-nesting-invalid-tree", `${viewPath}.nodes[${indexOf.get(member)}].parent`, `parent forest contains a cycle through ${cycle.join(" to ")}`)); }
  }
}
function checkZones(view: { zones?: unknown }, viewPath: string, occ: Map<string, PivotViewNode>, diags: CodecDiagnostic[], viewId: string): void {
  const zones = Array.isArray(view.zones) ? view.zones : []; const seenZones = new Set<string>();
  zones.forEach((zone, zi) => {
    if (!isRecord(zone)) return; const zp = `${viewPath}.zones[${zi}]`; const zoneId = typeof zone.zone === "string" ? zone.zone : "";
    if (zoneId !== "" && occ.has(zoneId)) diags.push(diag("codec-nesting-invalid-tree", `${zp}.zone`, `zone id ${zoneId} collides with an occurrence key in view ${viewId}`));
    if (zoneId !== "" && seenZones.has(zoneId)) diags.push(diag("codec-nesting-invalid-tree", `${zp}.zone`, `duplicate zone id ${zoneId} in view ${viewId}`)); if (zoneId !== "") seenZones.add(zoneId);
    const seenMembers = new Set<string>();
    for (const member of Array.isArray(zone.members) ? zone.members : []) {
      if (typeof member !== "string") continue; if (!occ.has(member)) diags.push(diag("codec-nesting-invalid-tree", `${zp}.members`, `zone ${zoneId} member ${member} is not an occurrence in view ${viewId}; available occurrences: ${keysOf(occ)}`));
      else if (seenMembers.has(member)) diags.push(diag("codec-nesting-invalid-tree", `${zp}.members`, `zone ${zoneId} repeats member ${member}`));
      seenMembers.add(member);
    }
  });
}
function checkView(view: Record<string, unknown>, vi: number, ctx: Ctx, diags: CodecDiagnostic[]): void {
  const viewPath = `views[${vi}]`; const nodes = Array.isArray(view.nodes) ? view.nodes : [];
  const occ = new Map<string, PivotViewNode>(); const unique: { viewNode: PivotViewNode; index: number }[] = [];
  nodes.forEach((raw, ni) => {
    if (!isRecord(raw) || typeof raw.occurrence !== "string") return;
    if (occ.has(raw.occurrence)) diags.push(diag("codec-nesting-invalid-tree", `${viewPath}.nodes[${ni}].occurrence`, `duplicate occurrence ${raw.occurrence} in view ${String(view.view)}; available occurrences: ${keysOf(occ)}`));
    else { const node = raw as unknown as PivotViewNode; occ.set(node.occurrence, node); unique.push({ viewNode: node, index: ni }); }
  });
  const formal = new Map<string, string>(); const containers = new Set(unique.map(({ viewNode }) => viewNode.parent).filter((p): p is string => typeof p === "string"));
  for (const { viewNode: node, index } of unique) {
    const path = `${viewPath}.nodes[${index}]`; const hasParent = node.parent !== undefined; const hasRel = node.nestedBy !== undefined;
    if (node.collapsed === true && !containers.has(node.occurrence)) diags.push(diag("codec-nesting-invalid-tree", `${path}.collapsed`, `occurrence ${node.occurrence} is folded but contains no child in view ${String(view.view)}; a folded leaf refuses; available occurrences: ${keysOf(occ)}`));
    if (hasRel && !hasParent) diags.push(diag("codec-nesting-invalid-tree", `${path}.nestedBy`, `nestedBy ${String(node.nestedBy)} has no parent occurrence; available occurrences: ${keysOf(occ)}`));
    if (!hasParent) continue;
    if (hasRel && typeof node.parent === "string") formal.set(node.occurrence, node.parent);
    if (typeof node.parent !== "string" || !occ.has(node.parent)) {
      const owner = typeof node.parent === "string" ? ctx.foreign.get(node.parent) : undefined; diags.push(diag("codec-nesting-invalid-tree", `${path}.parent`, owner === undefined ? `parent occurrence ${String(node.parent)} is not in view ${String(view.view)}; available occurrences: ${keysOf(occ)}` : `parent occurrence ${node.parent} belongs to view ${owner}, not ${String(view.view)}`));
      continue;
    }
    if (!hasRel) {
      const childEls = ctx.elements.get(node.entity) ?? []; if (childEls.length === 1 && childEls[0]!.profile === NESTING_PROFILE_ID) diags.push(diag("codec-nesting-missing-relation", `${path}.nestedBy`, `formal containment of ${node.entity} requires a nestedBy relation key; available relations: ${keysOf(ctx.relations)}`));
      continue;
    }
    formalCheck(node, path, viewPath, occ, view.edges, ctx, diags);
  }
  reportCycles(formal, unique, viewPath, diags);
  checkZones(view, viewPath, occ, diags, String(view.view));
}
function buildContext(pivot: PivotDocument): Ctx {
  const elements = indexBy(pivot.elements, (e) => e.entity); const relations = indexBy(pivot.relations, (r) => r.relation);
  const rows = (Array.isArray(pivot.relations) ? pivot.relations.filter(isRecord) : []) as unknown as PivotRelation[]; const foreign = new Map<string, string>();
  for (const view of Array.isArray(pivot.views) ? pivot.views : []) for (const node of Array.isArray(view?.nodes) ? view.nodes : []) if (isRecord(view) && isRecord(node) && typeof node.occurrence === "string" && typeof view.view === "string" && !foreign.has(node.occurrence)) foreign.set(node.occurrence, view.view);
  return { elements, relations, rows, foreign };
}
function checkNestingInner(pivot: PivotDocument): NestingCheck {
  if (!isRecord(pivot) || (pivot.format !== PIVOT_FORMAT_0_1_0 && pivot.format !== PIVOT_FORMAT_0_2_0)) return refuse([diag("codec-nesting-invalid-tree", "format", `format must be ${PIVOT_FORMAT_0_1_0} or ${PIVOT_FORMAT_0_2_0}`)]);
  if (pivot.format === PIVOT_FORMAT_0_1_0) return { status: "ok" };
  const ctx = buildContext(pivot); const diags: CodecDiagnostic[] = [];
  (Array.isArray(pivot.views) ? pivot.views : []).forEach((view, vi) => { if (isRecord(view)) checkView(view, vi, ctx, diags); });
  return diags.length > 0 ? refuse(diags) : { status: "ok" };
}
/** Validates formal nesting of a pivot document; 0.1.0 parents stay visual-only. */
export function checkNesting(pivot: PivotDocument): NestingCheck {
  try { return checkNestingInner(pivot); } catch { return refuse([diag("codec-nesting-invalid-tree", "", "nesting could not be checked for this document")]); }
}
function resolveInner(pivot: PivotDocument, containerEntity: string, childEntity: string, type: string): NestingResolution {
  const rule = nestingRuleFor(type); if (rule === undefined) return refuse([diag("codec-nesting-invalid-relation", "type", `type ${type} cannot carry formal nesting (${NESTING_ELIGIBLE_TYPES.join(", ")})`)]);
  const ctx = buildContext(pivot); const contEls = ctx.elements.get(containerEntity) ?? []; const childEls = ctx.elements.get(childEntity) ?? [];
  if (contEls.length === 0 || childEls.length === 0) return refuse([diag("codec-nesting-missing-relation", "", `no model element for ${contEls.length === 0 ? containerEntity : childEntity}; available elements: ${keysOf(ctx.elements)}`)]);
  if (contEls.length > 1 || childEls.length > 1) return refuse([diag("codec-nesting-ambiguous-relation", "", "container and child must each resolve to one model element")]);
  const matching = ctx.rows.filter((r) => r.type === type && Array.isArray(r.ends) && r.ends.length === 2 && ((r.ends[0]?.entity === containerEntity && r.ends[1]?.entity === childEntity) || (r.ends[0]?.entity === childEntity && r.ends[1]?.entity === containerEntity)));
  const eligible = matching.filter((r) => relationProblem(r, rule, contEls[0]!, childEls[0]!, containerEntity, childEntity) === null);
  if (eligible.length === 1) return { status: "ok", relation: eligible[0]!.relation };
  if (eligible.length > 1) return refuse([diag("codec-nesting-ambiguous-relation", "", `multiple eligible ${type} relations from ${containerEntity} to ${childEntity}: ${eligible.map((r) => r.relation).join(", ")}; select one explicitly`)]);
  if (matching.length > 0) return refuse([diag("codec-nesting-invalid-relation", "", relationProblem(matching[0]!, rule, contEls[0]!, childEls[0]!, containerEntity, childEntity) ?? "relation is not eligible")]);
  return refuse([diag("codec-nesting-missing-relation", "", `no ${type} model relation from ${containerEntity} to ${childEntity}; available relations: ${keysOf(ctx.relations)}`)]);
}
/** Resolves the unique eligible model relation for a container and child pair. */
export function resolveNestingRelation(pivot: PivotDocument, containerEntity: string, childEntity: string, type: string): NestingResolution {
  try { return resolveInner(pivot, containerEntity, childEntity, type); } catch { return refuse([diag("codec-nesting-missing-relation", "", "nesting relation could not be resolved")]); }
}
/** Downgrades a 0.2.0 pivot to 0.1.0, refusing when formal nesting or zones would be lost. */
export function downgradePivotDocument(value: unknown): PivotValidation {
  try {
    if (!isRecord(value) || (value.format !== PIVOT_FORMAT_0_1_0 && value.format !== PIVOT_FORMAT_0_2_0)) return refuse([invalid("format", `format must be ${PIVOT_FORMAT_0_1_0} or ${PIVOT_FORMAT_0_2_0}`)]);
    const diags: CodecDiagnostic[] = [];
    (Array.isArray(value.views) ? value.views : []).forEach((view, vi) => { if (!isRecord(view)) return;
      (Array.isArray(view.nodes) ? view.nodes : []).forEach((node, ni) => { if (isRecord(node) && node.nestedBy !== undefined) diags.push({ kind: "refused", code: "codec-pivot-downgrade-loss", path: `views[${vi}].nodes[${ni}].nestedBy`, message: `downgrade to ${PIVOT_FORMAT_0_1_0} would lose formal nesting by relation ${String(node.nestedBy)}` }); if (isRecord(node) && node.collapsed !== undefined) diags.push({ kind: "refused", code: "codec-pivot-downgrade-loss", path: `views[${vi}].nodes[${ni}].collapsed`, message: `downgrade to ${PIVOT_FORMAT_0_1_0} would lose the collapse flag on occurrence ${String(node.occurrence)}` }); });
      if (Array.isArray(view.zones) && view.zones.length > 0) diags.push({ kind: "refused", code: "codec-pivot-downgrade-loss", path: `views[${vi}].zones`, message: `downgrade to ${PIVOT_FORMAT_0_1_0} would lose ${view.zones.length} zone(s)` });
    });
    if (diags.length > 0) return refuse(diags);
    const pivot = structuredClone(value) as Record<string, unknown>; pivot.format = PIVOT_FORMAT_0_1_0;
    return { status: "ok", pivot: pivot as unknown as PivotDocument };
  } catch { return refuse([invalid("", "pivot could not be downgraded")]); }
}
