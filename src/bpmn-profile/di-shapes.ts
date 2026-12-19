// E1 · amendment §§2,6. D2 supplies the admitted M-A index. Input order lists shapes only. E2 owns mixed planes.
import { BPMN_ID_PATTERN } from "./tree-types.js";
import { LinkedRefusal } from "../retrieval/linked/refusal.js";
import type { IndexedNode, SemanticIndex } from "../sheet-ontology/bpmn-comparison/semantic-index.js";
import type { Box } from "../sheet-ontology/layout-entity.js";
export interface DiLabel { id?: string; bounds: Box } export interface DiShape { id: string; isHorizontal?: boolean; isExpanded?: boolean; isMarkerVisible?: boolean; label?: DiLabel }
/** `name`, `documentation` and `resolution` are the optional di:Diagram attributes of the plane's BPMNDiagram. */
export interface DiPlane { planeId: string; planeElement: string; elementOrder: string[]; name?: string; documentation?: string; resolution?: number }
export const PLANE_KEYS = ["planeId", "planeElement", "elementOrder", "name", "documentation", "resolution"] as const;
/** X2: where a DI refusal points — the input view, then its plane, the index of one of its shapes or edges, or a position
 *  in its element order (`child`); the nested steps narrow to the value inside that element (`label`, `bounds`, `waypoint`, index). */
export type DiAt = readonly [view: number, part?: "plane" | "shape" | "edge" | "child", index?: number, ...nested: DiStep[]];
export type DiStep = "label" | "bounds" | "waypoint" | number;
/** Formats the nested steps of a DI locator; each input names its waypoint list (`waypoint` in XML, `waypoints` in a tab row). */
export const nestedPath = (steps: readonly DiStep[], waypoint: string): string =>
  steps.map(s => typeof s === "number" ? `[${s}]` : `.${s === "waypoint" ? waypoint : s}`).join("");
/** The plane position of a raw shape or edge row, read from its `bpmnDi.id`; unplaced rows sort last. */
export const rankOf = (pos: ReadonlyMap<unknown, number>, raw: unknown): number => {
  const di = raw !== null && typeof raw === "object" ? (raw as { bpmnDi?: unknown }).bpmnDi : undefined;
  return pos.get(di !== null && typeof di === "object" ? (di as { id?: unknown }).id : undefined) ?? Number.MAX_SAFE_INTEGER; };
export interface BoundShape { entity: string; box: Box; bpmnDi: DiShape }
export interface ShapeView { viewId: string; layoutMode: "manual"; bpmnDi: DiPlane; shapes: BoundShape[] }
type Reason = "invalid-view" | "invalid-plane" | "invalid-id" | "invalid-member" | "invalid-flag" | "invalid-bounds" | "invalid-shape" | "internal-error";
export class DiShapeRefusal extends LinkedRefusal {
  readonly ok = false; declare readonly at?: DiAt;
  constructor(readonly reason: Reason, at?: DiAt, message?: string) { super("invalid_input"); locate(this, at, message); }
}
/** Sets `at` and `message` only when supplied, so an unlocated refusal keeps its bare shape. */
export function locate(target: Error, at?: DiAt, message?: string): void {
  if (at !== undefined) (target as { at?: DiAt }).at = at; if (message !== undefined) target.message = message;
}
/** BPMN 2.0.2 §12.2.3.3: isExpanded is for SubProcess (with AdHocSubProcess, Transaction), SubChoreography, CallActivity, CallChoreography. */
export const isExpandable = (model: SemanticIndex, localType: string): boolean =>
  ["SubProcess", "SubChoreography", "CallActivity", "CallChoreography"].some(t => model.treeIndex.isSubtype(localType, t));
/** BPMN 2.0.2 §12.2.3.2 (BPMNPlane.bpmnElement): a Process, Collaboration (with Choreography), SubProcess (with AdHocSubProcess,
 *  Transaction) or SubChoreography. A root plane draws what its root and pools own; a sub-plane draws what its element contains. */
export function planeScope(model: SemanticIndex, root: IndexedNode | undefined): ((node: IndexedNode) => boolean) | undefined {
  const is = (t: string) => !!root && model.treeIndex.isSubtype(root.localType, t);
  if (!root || !["Process", "Collaboration", "SubProcess", "SubChoreography"].some(is)) return;
  if (is("SubProcess") || is("SubChoreography")) return node => { for (let p = node.parent; p; p = p.parent) if (p.recordId === root.recordId) return true; return false; };
  const owners = new Set<string | undefined>([root.id, ...((root.node.participants ?? []) as { processRef?: string }[]).flatMap(p => p.processRef ? [p.processRef] : [])]);
  return node => owners.has(node.ownerRoot);
}
const planeAttrs = (p: Record<string, unknown>): boolean => ["name", "documentation"].every(k => !(k in p) || typeof p[k] === "string")
  && (!("resolution" in p) || Number.isFinite(p.resolution));
function closed(raw: unknown, ...keys: string[]): Record<string, unknown> | undefined {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return;
  const copy = { ...raw }; return Object.keys(copy).every(k => keys.includes(k)) ? copy : undefined;
}
function bounds(raw: unknown): Box | undefined {
  const b = closed(raw, "x", "y", "width", "height"); if (!b || ![b.x, b.y, b.width, b.height].every(Number.isFinite)) return;
  const { x, y, width, height } = b as unknown as Box;
  return width > 0 && height > 0 ? { x: x || 0, y: y || 0, width, height } : undefined;
}
export function readDiShapes(model: SemanticIndex, input: unknown): { ok: true; views: ShapeView[] } | DiShapeRefusal {
  try {
    if (!Array.isArray(input)) return new DiShapeRefusal("invalid-view");
    const ids = new Set<string>(), records = new Map<unknown, IndexedNode>(), views: ShapeView[] = [];
    function claim(id: unknown): id is string {
      if (typeof id !== "string" || !BPMN_ID_PATTERN.test(id) || ids.has(id)) return false;
      ids.add(id); return true; }
    for (const node of model.nodes) if (node.id) {
      if (!claim(node.id)) return new DiShapeRefusal("invalid-id"); records.set(node.recordId, node);
    }
    for (const [v, raw] of input.entries()) {
      const view = closed(raw, "viewId", "layoutMode", "bpmnDi", "shapes"), P = [v, "plane"] as const;
      if (view?.layoutMode !== "manual" || !Array.isArray(view.shapes)) return new DiShapeRefusal("invalid-view", [v], "a view is a manual plane with a shape list");
      const plane = closed(view.bpmnDi, ...PLANE_KEYS);
      if (!plane || !Array.isArray(plane.elementOrder)) return new DiShapeRefusal("invalid-plane", P, "a plane carries its element order");
      if (!planeAttrs(plane)) return new DiShapeRefusal("invalid-view", [v], "diagram name and documentation are strings, resolution a finite number");
      const root = records.get(plane.planeElement);
      const inPlane = planeScope(model, root); if (!root || !inPlane) return new DiShapeRefusal("invalid-plane", P, "a plane references a Process, Collaboration, SubProcess or SubChoreography");
      if (!claim(view.viewId)) return new DiShapeRefusal("invalid-id", [v], "the diagram id is not a free BPMN id");
      if (!claim(plane.planeId)) return new DiShapeRefusal("invalid-id", P, "the plane id is not a free BPMN id");
      const drawn = new Set<string>(), shapes = new Map<string, BoundShape>();
      const pos = new Map((plane.elementOrder as unknown[]).map((id, k) => [id, k])); // shapes are read in plane (document) order
      for (const [j, item] of [...view.shapes.entries()].sort(([, a], [, b]) => rankOf(pos, a) - rankOf(pos, b))) {
        const at = [v, "shape", j] as const, no = (reason: Reason, message: string) => new DiShapeRefusal(reason, at, message);
        const row = closed(item, "entity", "box", "bpmnDi"); if (!row) return no("invalid-shape", "a shape carries entity, box and bpmnDi");
        const di = closed(row.bpmnDi, "id", "isHorizontal", "isExpanded", "isMarkerVisible", "label"); if (!di) return no("invalid-shape", "a shape carries an admitted DI attribute only");
        const node = records.get(row.entity), box = bounds(row.box);
        if (node?.kind !== "entity" || !inPlane(node) || drawn.has(node.recordId)) return no("invalid-member", "a shape draws one entity of its plane once");
        if (!claim(di.id)) return no("invalid-id", "the shape id is not a free BPMN id"); if (!box) return no("invalid-bounds", "shape bounds are finite with a positive size");
        const flag = (name: string, applies: boolean) => !(name in di) ? undefined : typeof di[name] !== "boolean" ? no("invalid-flag", `${name} is not a boolean`)
          : applies ? undefined : no("invalid-flag", `${name} does not apply to ${node.localType}`);
        const badFlag = flag("isHorizontal", ["Participant", "Lane"].includes(node.localType)) ?? flag("isExpanded", isExpandable(model, node.localType)) ?? flag("isMarkerVisible", node.localType === "ExclusiveGateway");
        if (badFlag) return badFlag;
        if ("label" in di) {
          const label = closed(di.label, "id", "bounds"), there = [...at, "label"] as const; if (!label) return new DiShapeRefusal("invalid-shape", there, "a label carries id and bounds only");
          if ("id" in label && !claim(label.id)) return new DiShapeRefusal("invalid-id", there, "the label id is not a free BPMN id");
          const area = bounds(label.bounds); if (!area) return new DiShapeRefusal("invalid-bounds", [...there, "bounds"], "label bounds are finite with a positive size");
          di.label = { ...label, bounds: area };
        }
        drawn.add(node.recordId); shapes.set(di.id, { entity: node.recordId, box, bpmnDi: di as unknown as DiShape });
      }
      const order = [...plane.elementOrder];
      if (order.length !== shapes.size || new Set(order).size !== order.length || !order.every(id => shapes.has(id))) return new DiShapeRefusal("invalid-plane", P, "the element order lists every shape once");
      const bpmnDi = { ...plane, planeElement: root.recordId, elementOrder: order, ...("resolution" in plane ? { resolution: (plane.resolution as number) || 0 } : {}) } as DiPlane; // -0 reads as 0
      views.push({ viewId: view.viewId, layoutMode: "manual", bpmnDi, shapes: order.map(id => shapes.get(id)!) });
    }
    return { ok: true, views };
  } catch { return new DiShapeRefusal("internal-error"); }
}
