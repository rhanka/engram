// E2 · amendment §§2,3,6. Validate the mixed order, reserving its edge slots before E1 checks the shape subsequence.
import { LinkedRefusal } from "../retrieval/linked/refusal.js"; import type { SemanticIndex } from "../sheet-ontology/bpmn-comparison/semantic-index.js";
import { layoutEdgeFor, type LayoutPoint } from "../sheet-ontology/layout-edge.js"; import type { Box } from "../sheet-ontology/layout-entity.js";
import { isRecord } from "../sheet-ontology/metamodel-rows.js";
import { locate, PLANE_KEYS, readDiShapes, type DiAt, type DiLabel, type DiShapeRefusal, type ShapeView } from "./di-shapes.js";
export interface BoundEdge { relation: string; waypoints: readonly LayoutPoint[]; bpmnDi: { id: string; label?: DiLabel } }
export interface EdgeView extends ShapeView { edges: BoundEdge[] }
export class DiEdgeRefusal extends LinkedRefusal { readonly ok = false; declare readonly at?: DiAt;
  constructor(readonly reason: DiShapeRefusal["reason"] | "invalid-edge" | "invalid-route", at?: DiAt, message?: string) { super("invalid_input"); locate(this, at, message); } }
function closed(raw: unknown, ...keys: string[]): Record<string, unknown> | undefined {
  if (!isRecord(raw)) return; const copy = { ...raw };
  return Object.keys(copy).every(k => keys.includes(k)) ? copy : undefined; }
const inside = (p: LayoutPoint, b: Box) => p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height;
export function readDiEdges(model: SemanticIndex, input: unknown): { ok: true; views: EdgeView[] } | DiEdgeRefusal {
  try {
    if (!Array.isArray(input)) return new DiEdgeRefusal("invalid-view");
    const ids = new Set<unknown>(model.byId.keys()), projections: unknown[] = [], batches: { order: string[]; edges: Map<string, BoundEdge>; at: Map<string, DiAt> }[] = [];
    const placed = new Map<string, { v: number; k: number; at: DiAt }>(); // edge and edge-label ids by document position
    function claim(id: unknown): id is string {
      if (typeof id !== "string" || !/^[A-Za-z][A-Za-z0-9_.-]{0,255}$/.test(id) || ids.has(id)) return false;
      ids.add(id); return true; }
    for (const [v, raw] of input.entries()) {
      const view = closed(raw, "viewId", "layoutMode", "bpmnDi", "shapes", "edges"); if (!Array.isArray(view?.edges)) return new DiEdgeRefusal("invalid-view", [v], "a view carries an edge list");
      const plane = closed(view.bpmnDi, ...PLANE_KEYS), P = [v, "plane"] as const;
      if (!Array.isArray(plane?.elementOrder)) return new DiEdgeRefusal("invalid-plane", P, "a plane carries its element order");
      const order = [...plane.elementOrder], remaining = new Set(order), again = order.findIndex((id, k) => order.indexOf(id) !== k);
      if (again >= 0) return new DiEdgeRefusal("invalid-plane", [v, "child", again], "the element order lists each id once");
      const edges = new Map<string, BoundEdge>(), at = new Map<string, DiAt>();
      for (const [j, item] of view.edges.entries()) {
        const here = [v, "edge", j] as const, no = (reason: DiEdgeRefusal["reason"], message: string) => new DiEdgeRefusal(reason, here, message);
        const row = closed(item, "relation", "waypoints", "bpmnDi"); if (!row) return no("invalid-edge", "an edge carries relation, waypoints and bpmnDi");
        const di = closed(row.bpmnDi, "id", "label"); if (!di) return no("invalid-edge", "an edge carries an admitted DI attribute only");
        if (!claim(di.id)) return no("invalid-id", "the edge id is not a free BPMN id"); if (!remaining.delete(di.id)) return no("invalid-plane", "the element order lists the edge once");
        const k = order.indexOf(di.id); placed.set(di.id, { v, k, at: here });
        const route = layoutEdgeFor(row), points = route.ok && route.edge.waypoints;
        if (!points || points.some((p, i) => p.x === points[i - 1]?.x && p.y === points[i - 1]?.y)) return no("invalid-route", "a route has two or more distinct consecutive finite waypoints");
        if ("label" in di) {
          const label = closed(di.label, "id", "bounds"); if (!label) return no("invalid-edge", "a label carries id and bounds only");
          if ("id" in label && !claim(label.id)) return no("invalid-id", "the label id is not a free BPMN id");
          if ("id" in label) placed.set(label.id as string, { v, k: k + 0.5, at: [...here, "label"] });
          const b = closed(label.bounds, "x", "y", "width", "height") as unknown as Box;
          if (!b || ![b.x, b.y, b.width, b.height].every(Number.isFinite) || b.width <= 0 || b.height <= 0) return no("invalid-bounds", "label bounds are finite with a positive size");
          di.label = { ...label, bounds: { ...b, x: b.x || 0, y: b.y || 0 } };
        }
        edges.set(di.id, { relation: row.relation as string, waypoints: points, bpmnDi: di as unknown as BoundEdge["bpmnDi"] }); at.set(di.id, here);
      }
      batches.push({ order, edges, at }); const { viewId, layoutMode, shapes } = view;
      projections.push({ viewId, layoutMode, shapes, bpmnDi: { ...plane, elementOrder: [...remaining] } });
    }
    const shapes = readDiShapes(model, projections);
    if (!shapes.ok) return new DiEdgeRefusal(shapes.reason, shapes.at, shapes.message === shapes.code ? undefined : shapes.message);
    const nodes = new Map([...model.byId.values()].map(n => [n.recordId, n])), views: EdgeView[] = [];
    for (const [i, view] of shapes.views.entries()) {
      const { order, edges, at } = batches[i]!, root = nodes.get(view.bpmnDi.planeElement)!, drawn = new Set<string>();
      const scope = new Set([root.id, ...((root.node.participants ?? []) as { processRef?: string }[]).map(p => p.processRef)]);
      const boxes = new Map<unknown, Box>(view.shapes.map(s => [nodes.get(s.entity)!.id, s.box]));
      const own: { id: unknown; k: number; at: DiAt }[] = [{ id: view.viewId, k: -2, at: [i] }, { id: view.bpmnDi.planeId, k: -1, at: [i, "plane"] },
        ...view.shapes.flatMap(s => { const k = order.indexOf(s.bpmnDi.id); return [{ id: s.bpmnDi.id, k, at: [i, "child", k] as const }, { id: s.bpmnDi.label?.id, k: k + 0.5, at: [i, "child", k, "label"] as const }]; })];
      const clash = own.find(o => ids.has(o.id)), first = clash && placed.get(clash.id as string); // the second occurrence in document order is the offender
      if (clash) return new DiEdgeRefusal("invalid-id", first && (first.v > i || (first.v === i && first.k > clash.k)) ? first.at : clash.at, "the DI id is already used by an earlier DI element");
      for (const [id, edge] of edges) {
        const n = nodes.get(edge.relation), no = (reason: DiEdgeRefusal["reason"], message: string) => new DiEdgeRefusal(reason, at.get(id), message);
        if (n?.kind !== "relation" || !scope.has(n.ownerRoot) || drawn.has(n.recordId)) return no("invalid-member", "an edge draws one relation of its plane once");
        const from = boxes.get(n.node.sourceRef), to = boxes.get(n.node.targetRef); if (!from || !to) return no("invalid-member", "an edge needs both ends drawn on its plane");
        if (!inside(edge.waypoints[0]!, from) || !inside(edge.waypoints.at(-1)!, to)) return no("invalid-route", "the first and last waypoints lie within the source and target bounds"); drawn.add(n.recordId);
      }
      views.push({ ...view, bpmnDi: { ...view.bpmnDi, elementOrder: order }, edges: order.flatMap(id => edges.get(id) ?? []) });
    }
    return { ok: true, views };
  } catch { return new DiEdgeRefusal("internal-error"); } }
