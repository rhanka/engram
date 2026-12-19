import { byText } from "./archive-validation.js";
import { EvolutionRefusal, needEvo } from "./evolution-types.js";

export function checkTopology(
  nodeIds: ReadonlySet<string>,
  root: string,
  head: string,
  checkpoints: readonly string[],
  edges: readonly { parent: string; child: string }[],
): string[] {
  const missing = new Set<string>();
  if (!nodeIds.has(root)) missing.add(root);
  if (!nodeIds.has(head)) missing.add(head);
  for (const id of checkpoints) if (!nodeIds.has(id)) missing.add(id);
  for (const e of edges) {
    if (!nodeIds.has(e.parent)) missing.add(e.parent);
    if (!nodeIds.has(e.child)) missing.add(e.child);
  }
  needEvo(missing.size === 0, "unknown_node", { missing: [...missing].sort(byText) });

  const indeg = new Map([...nodeIds].map(id => [id, 0]));
  const adj = new Map([...nodeIds].map(id => [id, [] as string[]]));
  for (const e of edges) {
    adj.get(e.parent)!.push(e.child);
    indeg.set(e.child, indeg.get(e.child)! + 1);
  }
  const queue = [...indeg.entries()].filter(([, d]) => d === 0).map(([id]) => id).sort(byText);
  const order: string[] = [];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    order.push(cur);
    for (const next of adj.get(cur)!) {
      const d = indeg.get(next)! - 1;
      indeg.set(next, d);
      if (d === 0) queue.push(next);
    }
  }
  if (order.length < nodeIds.size) {
    const done = new Set(order);
    throw new EvolutionRefusal("cycle_detected", { cycle: [...nodeIds].filter(id => !done.has(id)).sort(byText) });
  }

  const seen = new Set<string>([root]);
  const walk = [root];
  while (walk.length > 0) {
    for (const next of adj.get(walk.pop()!)!) if (!seen.has(next)) { seen.add(next); walk.push(next); }
  }
  if (seen.size < nodeIds.size) {
    throw new EvolutionRefusal("disconnected_graph", { missing: [...nodeIds].filter(id => !seen.has(id)).sort(byText) });
  }
  const revAdj = new Map([...nodeIds].map(id => [id, [] as string[]]));
  for (const e of edges) revAdj.get(e.child)!.push(e.parent);
  const onPath = new Set<string>([head]);
  const revWalk = [head];
  while (revWalk.length > 0) {
    for (const prev of revAdj.get(revWalk.pop()!)!) {
      if (!onPath.has(prev)) { onPath.add(prev); revWalk.push(prev); }
    }
  }
  const offPath = checkpoints.filter(id => !onPath.has(id)).sort(byText);
  needEvo(offPath.length === 0, "off_path_checkpoint", { conflicts: offPath });
  return order;
}
