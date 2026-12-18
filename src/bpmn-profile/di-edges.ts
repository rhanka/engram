// E2 · amendment §§2,3,6. Validate the mixed order, reserving its edge slots before E1 checks the shape subsequence.
import { LinkedRefusal } from "../retrieval/linked/refusal.js"; import type { SemanticIndex } from "../sheet-ontology/bpmn-comparison/semantic-index.js";
import { layoutEdgeFor, type LayoutPoint } from "../sheet-ontology/layout-edge.js"; import type { Box } from "../sheet-ontology/layout-entity.js";
import { isRecord } from "../sheet-ontology/metamodel-rows.js";
import { readDiShapes, type DiLabel, type DiShapeRefusal, type ShapeView } from "./di-shapes.js";
export interface BoundEdge { relation: string; waypoints: readonly LayoutPoint[]; bpmnDi: { id: string; label?: DiLabel } }
export interface EdgeView extends ShapeView { edges: BoundEdge[] }
export class DiEdgeRefusal extends LinkedRefusal { readonly ok = false;
  constructor(readonly reason: DiShapeRefusal["reason"] | "invalid-edge" | "invalid-route") { super("invalid_input"); } }
function closed(raw: unknown, ...keys: string[]): Record<string, unknown> | undefined {
  if (!isRecord(raw)) return; const copy = { ...raw };
  return Object.keys(copy).every(k => keys.includes(k)) ? copy : undefined; }
const inside = (p: LayoutPoint, b: Box) => p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height;
export function readDiEdges(model: SemanticIndex, input: unknown): { ok: true; views: EdgeView[] } | DiEdgeRefusal {
  try {
    if (!Array.isArray(input)) return new DiEdgeRefusal("invalid-view");
    const ids = new Set<unknown>(model.byId.keys()), projections: unknown[] = [], batches: { order: string[]; edges: Map<string, BoundEdge> }[] = [];
    function claim(id: unknown): id is string {
      if (typeof id !== "string" || !/^[A-Za-z][A-Za-z0-9_.-]{0,255}$/.test(id) || ids.has(id)) return false;
      ids.add(id); return true; }
    for (const raw of input) {
      const view = closed(raw, "viewId", "layoutMode", "bpmnDi", "shapes", "edges"); if (!Array.isArray(view?.edges)) return new DiEdgeRefusal("invalid-view");
      const plane = closed(view.bpmnDi, "planeId", "planeElement", "elementOrder"); if (!Array.isArray(plane?.elementOrder)) return new DiEdgeRefusal("invalid-plane");
      const order = [...plane.elementOrder], remaining = new Set(order); if (remaining.size !== order.length) return new DiEdgeRefusal("invalid-plane");
      const edges = new Map<string, BoundEdge>();
      for (const item of view.edges) {
        const row = closed(item, "relation", "waypoints", "bpmnDi"); if (!row) return new DiEdgeRefusal("invalid-edge");
        const di = closed(row.bpmnDi, "id", "label"); if (!di) return new DiEdgeRefusal("invalid-edge");
        if (!claim(di.id)) return new DiEdgeRefusal("invalid-id"); if (!remaining.delete(di.id)) return new DiEdgeRefusal("invalid-plane");
        const route = layoutEdgeFor(row), points = route.ok && route.edge.waypoints;
        if (!points || points.some((p, i) => p.x === points[i - 1]?.x && p.y === points[i - 1]?.y)) return new DiEdgeRefusal("invalid-route");
        if ("label" in di) {
          const label = closed(di.label, "id", "bounds"); if (!label) return new DiEdgeRefusal("invalid-edge");
          if ("id" in label && !claim(label.id)) return new DiEdgeRefusal("invalid-id");
          const b = closed(label.bounds, "x", "y", "width", "height") as unknown as Box;
          if (!b || ![b.x, b.y, b.width, b.height].every(Number.isFinite) || b.width <= 0 || b.height <= 0) return new DiEdgeRefusal("invalid-bounds");
          di.label = { ...label, bounds: { ...b, x: b.x || 0, y: b.y || 0 } };
        }
        edges.set(di.id, { relation: row.relation as string, waypoints: points, bpmnDi: di as unknown as BoundEdge["bpmnDi"] });
      }
      batches.push({ order, edges }); const { viewId, layoutMode, shapes } = view, { planeId, planeElement } = plane;
      projections.push({ viewId, layoutMode, shapes, bpmnDi: { planeId, planeElement, elementOrder: [...remaining] } });
    }
    const shapes = readDiShapes(model, projections); if (!shapes.ok) return new DiEdgeRefusal(shapes.reason);
    const nodes = new Map([...model.byId.values()].map(n => [n.recordId, n])), views: EdgeView[] = [];
    for (const [i, view] of shapes.views.entries()) {
      const { order, edges } = batches[i]!, root = nodes.get(view.bpmnDi.planeElement)!, drawn = new Set<string>();
      const scope = new Set([root.id, ...((root.node.participants ?? []) as { processRef?: string }[]).map(p => p.processRef)]);
      const boxes = new Map<unknown, Box>(view.shapes.map(s => [nodes.get(s.entity)!.id, s.box]));
      if ([view.viewId, view.bpmnDi.planeId, ...view.shapes.flatMap(s => [s.bpmnDi.id, s.bpmnDi.label?.id])].some(id => ids.has(id))) return new DiEdgeRefusal("invalid-id");
      for (const edge of edges.values()) {
        const n = nodes.get(edge.relation); if (n?.kind !== "relation" || !scope.has(n.ownerRoot) || drawn.has(n.recordId)) return new DiEdgeRefusal("invalid-member");
        const from = boxes.get(n.node.sourceRef), to = boxes.get(n.node.targetRef); if (!from || !to) return new DiEdgeRefusal("invalid-member");
        if (!inside(edge.waypoints[0]!, from) || !inside(edge.waypoints.at(-1)!, to)) return new DiEdgeRefusal("invalid-route"); drawn.add(n.recordId);
      }
      views.push({ ...view, bpmnDi: { ...view.bpmnDi, elementOrder: order }, edges: order.flatMap(id => edges.get(id) ?? []) });
    }
    return { ok: true, views };
  } catch { return new DiEdgeRefusal("internal-error"); } }
