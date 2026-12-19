// §6. Batch by Definitions, including linked tabs. Only the paint plan supplies omitted flags and label placements.
import { canonicalBytes, tryCanonicalBytes } from "../ontology-guardian/canonical.js"; import type { NativeSemanticDocument } from "../ontology-guardian/diagram-native-types.js";
import { LinkedRefusal } from "../retrieval/linked/refusal.js"; import type { ViewScope } from "../sheet-ontology/view-buckets.js";
import { comparisonProfile, deriveComparisonDocument, indexSemanticTree, reconstructSemanticTree, type SemanticIndex } from "../sheet-ontology/bpmn-comparison/index.js";
import type { SheetImportV2Tab } from "../sheet-ontology/sheet-import-v2.js"; import { validateBpmnTree } from "./tree-normal-form.js";
import type { LayoutGuardianRefusal } from "../sheet-ontology/layout-guardian.js"; import { localIdOf } from "../sheet-ontology/bpmn-comparison/record-keys.js";
import { readDiEdges, type DiEdgeRefusal, type EdgeView } from "./di-edges.js"; import { isExpandable, locate, type DiAt } from "./di-shapes.js";
type Source = { tab: SheetImportV2Tab; document: NativeSemanticDocument; views: readonly ViewScope[] };
export class DiPaintRefusal extends LinkedRefusal {
  readonly ok = false; declare readonly code: "invalid_input"; declare readonly path?: string;
  /** X2: a DI value refusal names the occurrence row (`subjectRef` = its key, `row`) or view header that carries the faulty value, with the
   *  validator's `message` and a `path` `$.tabs["<tab>"].rows["<key>"]`, then `.label` or `.plane` as in the XML reader's paths. */
  constructor(readonly reason: DiEdgeRefusal["reason"] | LayoutGuardianRefusal | "invalid-model" | "invalid-binding" | "layout-conflict", readonly tab: string, readonly subjectRef: string, readonly row: number, path?: string, message?: string) {
    super("invalid_input"); if (path !== undefined) (this as { path?: string }).path = path; locate(this, undefined, message); } }
/** Resolves a DI locator against the tab rows its input came from: a shape or edge index is its occ/rocc row, anything else the view header. */
function atRow(at: DiAt | undefined, tab: string, scopes: readonly ViewScope[]): { subject: string; row: number; path?: string } | undefined {
  const scope = at && scopes[at[0]]; if (!scope) return;
  const [, part, k, sub] = at!, slice = part === "shape" ? scope.buckets.occ[k!] : part === "edge" ? scope.buckets.rocc[k!] : undefined, { key, row } = slice?.row ?? scope.header;
  return { subject: slice ? key : scope.viewId, row, path: `$.tabs[${JSON.stringify(tab)}].rows[${JSON.stringify(key)}]${slice ? (sub ? ".label" : "") : part ? ".plane" : ""}` };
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
    const planes = new Map<ViewScope, DiPaint>(), groups = new Map<string, { owner: string; document: NativeSemanticDocument; scopes: ViewScope[]; input: unknown[] }>(), expected = comparisonProfile();
    for (const src of sources) for (const scope of src.views) {
      const { buckets: { occ, rocc, group, pocc, summary }, viewId, header } = scope, pres = header.value.presentation as Record<string, unknown>;
      if (Object.hasOwn(header.value, "bpmnDi")) return new DiPaintRefusal("layout-conflict", src.tab.tab, viewId, header.row); if (!Object.hasOwn(pres ?? {}, "bpmnDi") && !Object.values(scope.buckets).flat().some(s => Object.hasOwn(s.row.value, "bpmnDi"))) continue;
      tab = src.tab.tab; subject = viewId; row = header.row; const { pin, documentId } = src.tab, { document } = src;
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
      const batch = groups.get(documentId) ?? { owner: tab, document, scopes: [], input: [] }; batch.owner = tab; groups.set(documentId, batch);
      batch.scopes.push(scope); batch.input.push({ viewId, layoutMode: pres?.layoutMode, bpmnDi: pres?.bpmnDi, shapes, edges }); }
    for (const [id, { owner, document, scopes, input }] of groups) { tab = owner; subject = scopes.at(-1)!.viewId; row = scopes.at(-1)!.header.row;
      const tree = reconstructSemanticTree(document), model = indexSemanticTree(tree);
      if (!validateBpmnTree(tree).valid || canonicalBytes(deriveComparisonDocument(model, id)) !== canonicalBytes(document)) return fail("invalid-model");
      const result = readDiEdges(model, input), there = !result.ok && atRow(result.at, tab, scopes);
      if (!result.ok) return new DiPaintRefusal(result.reason, tab, there ? there.subject : subject, there ? there.row : row, there ? there.path : undefined, result.message === result.code ? undefined : result.message);
      result.views.forEach((view, i) => planes.set(scopes[i]!, paint(view, scopes[i]!, model))); }
    return { ok: true, planes };
  } catch { return fail("internal-error"); }
}
