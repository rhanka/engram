import type { ParticleNode } from "./grammar.js";

export function observeContent(root: ParticleNode, paths: readonly string[], bound: number, obs: Set<string>): void {
  const content = new Set<string>();
  if (matchParticle(root, paths, 0, bound, content) !== paths.length) return;
  for (const criterion of content) obs.add(criterion);
}

function recordPairs(node: Extract<ParticleNode, { kind: "compositor" }>, present: ReadonlySet<string>, obs: Set<string>): void {
  for (let i = 0; i < node.children.length; i++) {
    for (let j = i + 1; j < node.children.length; j++) {
      const a = node.children[i]!.path;
      const b = node.children[j]!.path;
      if (present.has(a) && present.has(b)) obs.add(`pair:${node.path}:${a}+${b}`);
    }
  }
}

function matchParticle(node: ParticleNode, paths: readonly string[], start: number, bound: number, obs: Set<string>): number | null {
  const maxReps = node.max === "unbounded" ? paths.length - start : Math.min(node.max, paths.length - start);
  if (node.kind === "element") {
    let k = 0;
    while (k < maxReps && paths[start + k] === node.path) k++;
    if (k < node.min) return null;
    if (k > 0) obs.add(`record:${node.path}`);
    obs.add(`occur:${node.path}:${k}`);
    return start + k;
  }
  let pos = start;
  let reps = 0;
  const choiceSeen = new Set<string>();
  const repCap = node.max === "unbounded" ? Math.max(paths.length - start, bound) : node.max;
  while (reps < repCap) {
    const snap = new Set<string>();
    const next = matchUnit(node, paths, pos, bound, snap, choiceSeen);
    if (next === null || (next === pos && reps >= node.min)) break;
    for (const s of snap) obs.add(s);
    // One empty unit can supply all still-required repetitions.
    if (next === pos) { reps = node.min; break; }
    pos = next;
    reps++;
  }
  if (reps < node.min) return null;
  if (reps > 0) obs.add(`record:${node.path}`);
  obs.add(`occur:${node.path}:${reps}`);
  if (node.model === "choice" && choiceSeen.size >= 2) recordPairs(node, choiceSeen, obs);
  return pos;
}

function matchUnit(
  node: Extract<ParticleNode, { kind: "compositor" }>,
  paths: readonly string[],
  start: number,
  bound: number,
  obs: Set<string>,
  choiceSeen: Set<string>,
): number | null {
  if (node.model === "choice") {
    let empty: Set<string> | undefined;
    for (const c of node.children) {
      const sub = new Set<string>();
      const end = matchParticle(c, paths, start, bound, sub);
      if (end !== null && end > start) {
        for (const s of sub) obs.add(s);
        obs.add(`choice:${node.path}:${c.path}`);
        choiceSeen.add(c.path);
        return end;
      }
      if (end === start) empty ??= sub;
    }
    if (!empty) return null;
    for (const s of empty) obs.add(s);
    return start;
  }
  if (node.model === "sequence") {
    let pos = start;
    const present = new Set<string>();
    for (const c of node.children) {
      const before = pos;
      const end = matchParticle(c, paths, pos, bound, obs);
      if (end === null) return null;
      if (end > before) present.add(c.path);
      pos = end;
    }
    recordPairs(node, present, obs);
    return pos;
  }
  const used = new Set<number>();
  let pos = start;
  const present = new Set<string>();
  let progressed = true;
  while (progressed) {
    progressed = false;
    for (let i = 0; i < node.children.length; i++) {
      if (used.has(i)) continue;
      const c = node.children[i]!;
      const sub = new Set<string>();
      const end = matchParticle(c, paths, pos, bound, sub);
      if (end !== null && end > pos) {
        used.add(i);
        for (const s of sub) obs.add(s);
        present.add(c.path);
        pos = end;
        progressed = true;
        break;
      }
    }
  }
  for (let i = 0; i < node.children.length; i++) {
    if (used.has(i)) continue;
    if (matchParticle(node.children[i]!, [], 0, bound, obs) === null) return null;
  }
  recordPairs(node, present, obs);
  return pos;
}
