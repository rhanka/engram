import type Graph from "graphology";
import { compareIds, planModel, type PlanEdge, type PlanOptions } from "./model.js";

type PathStep = { source: string; target: string; relation: PlanEdge["kind"] };

// The published `via` path keeps the graph's own field names, so the internal
// `kind` is renamed once, here, at the output boundary.
const pathStep = ({ source, target, kind }: PlanEdge): PathStep =>
  Object.assign({ source, target }, { relation: kind });

export function blockedBy(graph: Graph, id: string, opts: PlanOptions = {}) {
  const plan = planModel(graph, opts);
  if (typeof id !== "string" || !graph.hasNode(id)) {
    return { ok: false, reason: "unknown-node", impacted: [], warnings: plan.warnings() } as const;
  }
  const start = plan.nodes.get(id);
  if (start && plan.done(start)) {
    return { ok: true, reason: "resolved", impacted: [], warnings: plan.warnings() } as const;
  }

  const queue = [id];
  const visits = new Map<string, { parent: string; edge: PlanEdge; done: boolean }>();
  for (const current of queue) {
    const next = [
      ...plan.from(current).filter(edge => edge.kind === "blocks")
        .map(edge => ({ id: edge.target, edge })),
      ...plan.to(current).filter(edge => edge.kind === "depends_on")
        .map(edge => ({ id: edge.source, edge })),
    ].sort((a, b) => compareIds(a.id, b.id) || compareIds(a.edge.kind, b.edge.kind));
    for (const neighbor of next) {
      if (neighbor.id === id || visits.has(neighbor.id)) continue;
      const done = plan.done(plan.nodes.get(neighbor.id)!);
      visits.set(neighbor.id, { parent: current, edge: neighbor.edge, done });
      if (!done) queue.push(neighbor.id);
    }
  }

  const impacted = [...visits.keys()].sort(compareIds).map(target => {
    const node = plan.nodes.get(target)!;
    const via: PlanEdge[] = [];
    for (let visit = visits.get(target); visit; visit = visits.get(visit.parent)) via.push(visit.edge);
    return {
      id: target, label: plan.label(node), type: node.type, done: visits.get(target)!.done,
      depth: via.length, via: via.reverse().map(pathStep),
    };
  });
  return { ok: true, impacted, warnings: plan.warnings() } as const;
}
