// E1 · amendment §§2,6. D2 supplies the admitted M-A index. Input order lists shapes only. E2 owns mixed planes.
import { BPMN_ID_PATTERN } from "./tree-types.js";
import { LinkedRefusal } from "../retrieval/linked/refusal.js";
import type { IndexedNode, SemanticIndex } from "../sheet-ontology/bpmn-comparison/semantic-index.js";
import type { Box } from "../sheet-ontology/layout-entity.js";
export interface DiLabel { id?: string; bounds: Box } export interface DiShape { id: string; isHorizontal?: boolean; isExpanded?: boolean; isMarkerVisible?: boolean; label?: DiLabel }
export interface DiPlane { planeId: string; planeElement: string; elementOrder: string[] }
export interface BoundShape { entity: string; box: Box; bpmnDi: DiShape }
export interface ShapeView { viewId: string; layoutMode: "manual"; bpmnDi: DiPlane; shapes: BoundShape[] }
type Reason = "invalid-view" | "invalid-plane" | "invalid-id" | "invalid-member" | "invalid-flag" | "invalid-bounds" | "invalid-shape" | "internal-error";
export class DiShapeRefusal extends LinkedRefusal {
  readonly ok = false; constructor(readonly reason: Reason) { super("invalid_input"); }
}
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
    for (const raw of input) {
      const view = closed(raw, "viewId", "layoutMode", "bpmnDi", "shapes");
      if (view?.layoutMode !== "manual" || !Array.isArray(view.shapes)) return new DiShapeRefusal("invalid-view");
      const plane = closed(view.bpmnDi, "planeId", "planeElement", "elementOrder");
      if (!plane || !Array.isArray(plane.elementOrder)) return new DiShapeRefusal("invalid-plane");
      const root = records.get(plane.planeElement); if (!root || !["Process", "Collaboration"].includes(root.localType)) return new DiShapeRefusal("invalid-plane");
      if (!claim(view.viewId) || !claim(plane.planeId)) return new DiShapeRefusal("invalid-id");
      const scope = new Set<string | undefined>([root.id]), drawn = new Set<string>(), shapes = new Map<string, BoundShape>();
      for (const pool of (root.node.participants ?? []) as { processRef?: string }[]) if (pool.processRef) scope.add(pool.processRef);
      for (const item of view.shapes) {
        const row = closed(item, "entity", "box", "bpmnDi"); if (!row) return new DiShapeRefusal("invalid-shape");
        const di = closed(row.bpmnDi, "id", "isHorizontal", "isExpanded", "isMarkerVisible", "label"); if (!di) return new DiShapeRefusal("invalid-shape");
        const node = records.get(row.entity), box = bounds(row.box);
        if (node?.kind !== "entity" || !scope.has(node.ownerRoot) || drawn.has(node.recordId)) return new DiShapeRefusal("invalid-member");
        if (!claim(di.id)) return new DiShapeRefusal("invalid-id"); if (!box) return new DiShapeRefusal("invalid-bounds");
        if ("isHorizontal" in di && (typeof di.isHorizontal !== "boolean" || !["Participant", "Lane"].includes(node.localType))) return new DiShapeRefusal("invalid-flag");
        if ("isExpanded" in di && (typeof di.isExpanded !== "boolean" || !model.treeIndex.isSubtype(node.localType, "SubProcess"))) return new DiShapeRefusal("invalid-flag");
        if ("isMarkerVisible" in di && (typeof di.isMarkerVisible !== "boolean" || node.localType !== "ExclusiveGateway")) return new DiShapeRefusal("invalid-flag");
        if ("label" in di) {
          const label = closed(di.label, "id", "bounds"); if (!label) return new DiShapeRefusal("invalid-shape");
          if ("id" in label && !claim(label.id)) return new DiShapeRefusal("invalid-id");
          const area = bounds(label.bounds); if (!area) return new DiShapeRefusal("invalid-bounds");
          di.label = { ...label, bounds: area };
        }
        drawn.add(node.recordId); shapes.set(di.id, { entity: node.recordId, box, bpmnDi: di as unknown as DiShape });
      }
      const order = [...plane.elementOrder];
      if (order.length !== shapes.size || new Set(order).size !== order.length || !order.every(id => shapes.has(id))) return new DiShapeRefusal("invalid-plane");
      views.push({ viewId: view.viewId, layoutMode: "manual", bpmnDi: { planeId: plane.planeId, planeElement: root.recordId, elementOrder: order }, shapes: order.map(id => shapes.get(id)!) });
    }
    return { ok: true, views };
  } catch { return new DiShapeRefusal("internal-error"); }
}
