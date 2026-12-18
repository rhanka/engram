import type { ChainConflict, Member } from "./review-types.js";

/** A fresh, effective entity decision between two source-qualified member keys. */
export interface ChainEdge {
  pairId: string;
  left: string;
  right: string;
  accept: boolean;
}

export function memberKey(source: string, id: string): string {
  return JSON.stringify([source, id]);
}

const order = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const member = (key: string) => JSON.parse(key) as Member;

/**
 * Only accepted entity equivalences join clusters (reversible aliases). Rejections and
 * distinctions never propagate. A cannot-link inside a cluster closes the whole cluster
 * as one conflict: none of its accepts or cannot-links apply and no alias is formed.
 */
export function resolveChains(edges: readonly ChainEdge[]) {
  const parent = new Map<string, string>();
  function find(key: string): string {
    let root = key;
    while (parent.has(root)) root = parent.get(root)!;
    if (root !== key) parent.set(key, root);
    return root;
  }
  for (const edge of edges) {
    if (!edge.accept) continue;
    const [a, b] = [find(edge.left), find(edge.right)].sort(order);
    if (a !== b) parent.set(b!, a!);
  }

  const clusters = new Map<string, string[]>();
  for (const edge of edges) {
    if (!edge.accept) continue;
    for (const key of [edge.left, edge.right]) {
      const root = find(key), keys = clusters.get(root) ?? [];
      if (!keys.includes(key)) keys.push(key);
      clusters.set(root, keys);
    }
  }
  const closed = new Map<string, ChainConflict>();
  for (const edge of edges) {
    const root = find(edge.left);
    if (edge.accept || root !== find(edge.right)) continue;
    const conflict = closed.get(root) ?? {
      code: "conflicting_chain" as const, members: [...clusters.get(root)!].sort(order).map(member),
      accepts: edges.filter(e => e.accept && find(e.left) === root).map(e => e.pairId).sort(order), rejects: [],
    };
    conflict.rejects.push(edge.pairId);
    closed.set(root, conflict);
  }

  const conflictPairs = new Set<string>();
  for (const conflict of closed.values()) {
    conflict.rejects.sort(order);
    for (const id of [...conflict.accepts, ...conflict.rejects]) conflictPairs.add(id);
  }
  const conflicts = [...closed.values()].sort((x, y) => order(JSON.stringify(x.members), JSON.stringify(y.members)));
  const aliases = [...clusters].filter(([root]) => !closed.has(root))
    .map(([, keys]) => [...keys].sort(order)).sort((x, y) => order(x[0]!, y[0]!)).map(keys => keys.map(member));
  /** True when both members share a cluster that formed without conflict. */
  function implied(left: string, right: string): boolean {
    const root = find(left);
    return root === find(right) && !closed.has(root);
  }
  return { conflicts, aliases, conflictPairs, implied };
}
