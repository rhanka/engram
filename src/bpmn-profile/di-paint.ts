// §6. Batch by Definitions, including linked tabs. Only the paint plan supplies omitted flags and label placements.
import { canonicalBytes, tryCanonicalBytes } from "../ontology-guardian/canonical.js"; import type { NativeSemanticDocument } from "../ontology-guardian/diagram-native-types.js";
import { LinkedRefusal } from "../retrieval/linked/refusal.js"; import type { ViewScope } from "../sheet-ontology/view-buckets.js";
import { BPMN_PROFILE_ID_0_3_0 } from "./pins-constants.js";
import { getTreeIndex } from "./tree-index.js";
import { comparisonProfile, deriveComparisonDocument, indexSemanticTree, reconstructSemanticTree, type SemanticIndex } from "../sheet-ontology/bpmn-comparison/index.js";
import type { SheetImportV2Tab } from "../sheet-ontology/sheet-import-v2.js"; import { validateBpmnTree } from "./tree-normal-form.js";
import type { LayoutGuardianRefusal } from "../sheet-ontology/layout-guardian.js"; import { localIdOf } from "../sheet-ontology/bpmn-comparison/record-keys.js";
import { readDiEdges, type DiEdgeRefusal, type EdgeView } from "./di-edges.js"; import { isExpandable, locate, nestedPath, type DiAt } from "./di-shapes.js";
type Source = { tab: SheetImportV2Tab; document: NativeSemanticDocument; views: readonly ViewScope[] };
export class DiPaintRefusal extends LinkedRefusal {
  readonly ok = false; declare readonly code: "invalid_input"; declare readonly path?: string;
  /** X2: a DI value refusal names the occurrence row (`subjectRef` = its key, `row`) or view header that carries the faulty value, with the
   *  validator's `message` and a `path` `$.tabs["<tab>"].rows["<key>"]`, then `.label` or `.plane` as in the XML reader's paths. */
  constructor(readonly reason: DiEdgeRefusal["reason"] | LayoutGuardianRefusal | "invalid-model" | "invalid-binding" | "layout-conflict", readonly tab: string, readonly subjectRef: string, readonly row: number, path?: string, message?: string) {
    super("invalid_input"); if (path !== undefined) (this as { path?: string }).path = path; locate(this, undefined, message); } }
/** Resolves a DI locator against the tab and rows its input view came from: a shape or edge index is its occ/rocc row, anything
 *  else the view header; the nested steps follow (`.label`, `.bounds`, `.waypoints[i]`, `.plane.elementOrder[k]`). */
function atRow(at: DiAt | undefined, tabs: readonly string[], scopes: readonly ViewScope[]): { tab: string; subject: string; row: number; path: string } | undefined {
  const scope = at && scopes[at[0]]; if (!scope) return;
  const [v, part, k, ...nested] = at!, slice = part === "shape" ? scope.buckets.occ[k!] : part === "edge" ? scope.buckets.rocc[k!] : undefined, { key, row } = slice?.row ?? scope.header;
  const tail = slice ? nestedPath(nested, "waypoints") : part === "child" ? `.plane.elementOrder[${k}]` : part ? ".plane" : "";
  return { tab: tabs[v]!, subject: slice ? key : scope.viewId, row, path: `$.tabs[${JSON.stringify(tabs[v])}].rows[${JSON.stringify(key)}]${tail}` };
}
function paint(view: EdgeView, scope: ViewScope, model: SemanticIndex) {
  const members = new Map([...view.shapes, ...view.edges].map(m => [m.bpmnDi.id, m] as const));
  const draws = view.bpmnDi.elementOrder.map(id => {
    const m = members.get(id)!, ref = "entity" in m ? m.entity : m.relation, { node, localType } = model.byId.get(localIdOf(ref))!;
    const text = (node.name ?? node.text ?? "") as string, bounds = m.bpmnDi.label?.bounds;
    if ("box" in m) { const flags = ["Participant", "Lane"].includes(localType) ? { isHorizontal: m.bpmnDi.isHorizontal ?? true } : isExpandable(model, localType) ? { isExpanded: m.bpmnDi.isExpanded ?? false } : localType === "ExclusiveGateway" ? { isMarkerVisible: m.bpmnDi.isMarkerVisible ?? false } : {};
      return { id, ref, box: m.box, ...flags, label: { text, bounds: bounds ?? m.box } }; }
    // Pinned paint default: §6 leaves the point unspecified, so use the first segment's midpoint.
    const [a, b] = m.waypoints, point = { x: a!.x / 2 + b!.x / 2, y: a!.y / 2 + b!.y / 2 };
    return { id, ref, waypoints: m.waypoints, label: bounds ? { text, bounds } : { text, point } }; });
  const carriers = (rows: ViewScope["buckets"]["occ"]) => Object.fromEntries(rows.map(({ id, row }) => [id, members.get((row.value.bpmnDi as { id: string }).id)!.bpmnDi]));
  return { draws, bpmnDi: view.bpmnDi, shapes: carriers(scope.buckets.occ), edges: carriers(scope.buckets.rocc) }; }
export type DiPaint = ReturnType<typeof paint>;
export function readDiPaint(sources: readonly Source[]): { ok: true; planes: Map<ViewScope, DiPaint> } | DiPaintRefusal {
  let tab = "", subject = "", row = 0;
  const fail = (reason: DiPaintRefusal["reason"]) => new DiPaintRefusal(reason, tab, subject, row);
  try {
    const planes = new Map<ViewScope, DiPaint>(), groups = new Map<string, { owner: string; document: NativeSemanticDocument; scopes: ViewScope[]; tabs: string[]; input: unknown[]; current: boolean }>();
    for (const src of sources) for (const scope of src.views) {
      const { buckets: { occ, rocc, group, pocc, summary }, viewId, header } = scope, pres = header.value.presentation as Record<string, unknown>;
      if (Object.hasOwn(header.value, "bpmnDi")) return new DiPaintRefusal("layout-conflict", src.tab.tab, viewId, header.row); if (!Object.hasOwn(pres ?? {}, "bpmnDi") && !Object.values(scope.buckets).flat().some(s => Object.hasOwn(s.row.value, "bpmnDi"))) continue;
      tab = src.tab.tab; subject = viewId; row = header.row; const { pin, documentId } = src.tab, { document } = src;
      const current = src.tab.current === true, expected = comparisonProfile(current);
      if (pin.metamodel !== expected.metamodel || pin.ref !== expected.ref || pin.contentDigest !== expected.contentDigest) return fail("invalid-model");
      if (group.length || pocc.length || summary.length || src.tab.rows.some(r => r.type === "constraint" && ["layout.hints", "layout.folds"].some(k => r.key === k || r.key === k + ":" + viewId))) return fail("layout-conflict");
      const extra = (v: Record<string, unknown>, keys: string[]) => Object.keys(v).some(k => !["id", "viewId", "bpmnDi", ...keys].includes(k));
      if (occ.some(({ row: { value: v } }) => extra(v, ["entity", "geometry", "positionSpace"]) || (v.positionSpace !== undefined && v.positionSpace !== "canvas"))) return fail("layout-conflict");
      const edges: unknown[] = [], shapes = occ.map(({ row: { value: v } }) => ({ entity: v.entity, box: v.geometry, bpmnDi: v.bpmnDi })), ids = new Map(occ.map(s => [s.row.value.entity, s.id]));
      for (const { row: { value: v } } of rocc) {
        if (extra(v, ["relation", "waypoints", "endpoints", "strokeColor", "strokeStyle"])) return fail("layout-conflict");
        const { relation } = v; if (typeof relation !== "string" || !Object.hasOwn(document.relations, relation)) return fail("invalid-binding");
        const ends = document.relations[relation]?.endpoints.map(e => ({ role: e.role, occurrence: ids.get(e.target) ?? null }));
        if (!ends || tryCanonicalBytes(v.endpoints) !== canonicalBytes(ends)) return fail("invalid-binding");
        edges.push({ relation, waypoints: v.waypoints, bpmnDi: v.bpmnDi }); }
      const batch = groups.get(documentId) ?? { owner: tab, document, scopes: [], tabs: [], input: [], current }; batch.owner = tab; groups.set(documentId, batch);
      batch.scopes.push(scope); batch.tabs.push(tab); batch.input.push({ viewId, layoutMode: pres?.layoutMode, bpmnDi: pres?.bpmnDi, shapes, edges }); }
    for (const [id, { owner, document, scopes, tabs, input, current }] of groups) { tab = owner; subject = scopes.at(-1)!.viewId; row = scopes.at(-1)!.header.row;
      const opts = current ? { profileId: BPMN_PROFILE_ID_0_3_0 } : undefined;
      const index = getTreeIndex(opts);
      const tree = reconstructSemanticTree(document, { index }), model = indexSemanticTree(tree, { index });
      const derived = deriveComparisonDocument(model, id, comparisonProfile(current).profileId);
      const expected = current ? { ...derived, schemaVersion: "0.2.0" } : derived;
      if (!validateBpmnTree(tree, opts).valid || canonicalBytes(expected) !== canonicalBytes(document)) return fail("invalid-model");
      const result = readDiEdges(model, input), there = !result.ok && atRow(result.at, tabs, scopes) || undefined; // the view's own tab, row and path
      if (!result.ok) return new DiPaintRefusal(result.reason, there?.tab ?? tab, there?.subject ?? subject, there?.row ?? row, there?.path, result.message === result.code ? undefined : result.message);
      result.views.forEach((view, i) => planes.set(scopes[i]!, paint(view, scopes[i]!, model))); }
    return { ok: true, planes };
  } catch { return fail("internal-error"); }
}
