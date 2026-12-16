import type { ParticleNode } from "./grammar.js";

type Compositor = Extract<ParticleNode, { kind: "compositor" }>;

interface Alt {
  readonly end: number;
  readonly obs: Set<string>;
  readonly choices: ReadonlySet<string>;
}

const EMPTY_CHOICES: ReadonlySet<string> = new Set();
const EMPTY_USED: ReadonlySet<number> = new Set();
const MAX_STEPS = 100_000;

function union(left: ReadonlySet<string>, right: ReadonlySet<string>): Set<string> {
  return new Set([...left, ...right]);
}

function recordPairs(node: Compositor, present: ReadonlySet<string>, obs: Set<string>): void {
  for (let i = 0; i < node.children.length; i++) {
    for (let j = i + 1; j < node.children.length; j++) {
      const a = node.children[i]!.path;
      const b = node.children[j]!.path;
      if (present.has(a) && present.has(b)) obs.add(`pair:${node.path}:${a}+${b}`);
    }
  }
}

export function observeContent(root: ParticleNode, paths: readonly string[], bound: number, obs: Set<string>): void {
  const budget = { steps: 0 };
  for (const alt of particleAlts(root, paths, 0, bound, budget)) {
    if (alt.end !== paths.length) continue;
    for (const criterion of alt.obs) obs.add(criterion);
    return;
  }
}

function* particleAlts(
  node: ParticleNode, paths: readonly string[], start: number, bound: number, budget: { steps: number },
): Generator<Alt> {
  if (budget.steps++ > MAX_STEPS) return;
  if (node.kind === "element") {
    const cap = node.max === "unbounded" ? paths.length - start : Math.min(node.max, paths.length - start);
    let run = 0;
    while (run < cap && paths[start + run] === node.path) run++;
    for (let k = run; k >= node.min; k--) {
      const obs = new Set<string>();
      if (k > 0) obs.add(`record:${node.path}`);
      obs.add(`occur:${node.path}:${k}`);
      yield { end: start + k, obs, choices: EMPTY_CHOICES };
    }
    return;
  }
  yield* compositorAlts(node, paths, start, bound, budget);
}

function finishAlt(node: Compositor, pos: number, reps: number, acc: ReadonlySet<string>, choices: ReadonlySet<string>): Alt {
  const obs = new Set(acc);
  if (reps > 0) obs.add(`record:${node.path}`);
  obs.add(`occur:${node.path}:${reps}`);
  if (node.model === "choice" && choices.size >= 2) recordPairs(node, choices, obs);
  return { end: pos, obs, choices };
}

function* compositorAlts(
  node: Compositor, paths: readonly string[], start: number, bound: number, budget: { steps: number },
): Generator<Alt> {
  const repCap = node.max === "unbounded" ? Math.max(paths.length - start, bound) : node.max;
  function* rec(pos: number, reps: number, acc: ReadonlySet<string>, choices: ReadonlySet<string>): Generator<Alt> {
    if (budget.steps++ > MAX_STEPS) return;
    if (reps < repCap) {
      for (const alt of unitAlts(node, paths, pos, bound, budget)) {
        if (alt.end === pos) {
          // One empty unit can supply all still-required repetitions.
          if (reps < node.min) yield finishAlt(node, pos, node.min, union(acc, alt.obs), union(choices, alt.choices));
          continue;
        }
        yield* rec(alt.end, reps + 1, union(acc, alt.obs), union(choices, alt.choices));
      }
    }
    if (reps >= node.min) yield finishAlt(node, pos, reps, acc, choices);
  }
  yield* rec(start, 0, EMPTY_CHOICES, EMPTY_CHOICES);
}

function* unitAlts(
  node: Compositor, paths: readonly string[], start: number, bound: number, budget: { steps: number },
): Generator<Alt> {
  if (node.model === "choice") {
    const empties: Alt[] = [];
    for (const child of node.children) {
      for (const alt of particleAlts(child, paths, start, bound, budget)) {
        if (alt.end > start) {
          const obs = new Set(alt.obs);
          obs.add(`choice:${node.path}:${child.path}`);
          yield { end: alt.end, obs, choices: new Set([child.path]) };
        } else empties.push(alt);
      }
    }
    yield* empties;
    return;
  }
  if (node.model === "sequence") {
    function* seqRec(
      idx: number, pos: number, acc: ReadonlySet<string>, choices: ReadonlySet<string>, present: ReadonlySet<string>,
    ): Generator<Alt> {
      if (budget.steps++ > MAX_STEPS) return;
      if (idx === node.children.length) {
        const obs = new Set(acc);
        recordPairs(node, present, obs);
        yield { end: pos, obs, choices };
        return;
      }
      const child = node.children[idx]!;
      for (const alt of particleAlts(child, paths, pos, bound, budget)) {
        const nextPresent = alt.end > pos ? new Set([...present, child.path]) : present;
        yield* seqRec(idx + 1, alt.end, union(acc, alt.obs), union(choices, alt.choices), nextPresent);
      }
    }
    yield* seqRec(0, start, EMPTY_CHOICES, EMPTY_CHOICES, EMPTY_CHOICES);
    return;
  }
  function* allRec(
    pos: number, acc: ReadonlySet<string>, choices: ReadonlySet<string>, used: ReadonlySet<number>, present: ReadonlySet<string>,
  ): Generator<Alt> {
    if (budget.steps++ > MAX_STEPS) return;
    for (let i = 0; i < node.children.length; i++) {
      if (used.has(i)) continue;
      const child = node.children[i]!;
      for (const alt of particleAlts(child, paths, pos, bound, budget)) {
        if (alt.end === pos) continue;
        yield* allRec(
          alt.end, union(acc, alt.obs), union(choices, alt.choices),
          new Set([...used, i]), new Set([...present, child.path]),
        );
      }
    }
    const obs = new Set(acc);
    const mergedChoices = new Set(choices);
    let complete = true;
    for (let i = 0; i < node.children.length; i++) {
      if (used.has(i)) continue;
      let emptyAlt: Alt | undefined;
      for (const alt of particleAlts(node.children[i]!, paths, pos, bound, budget)) {
        if (alt.end === pos) { emptyAlt = alt; break; }
      }
      if (!emptyAlt) { complete = false; break; }
      for (const c of emptyAlt.obs) obs.add(c);
      for (const c of emptyAlt.choices) mergedChoices.add(c);
    }
    if (!complete) return;
    recordPairs(node, present, obs);
    yield { end: pos, obs, choices: mergedChoices };
  }
  yield* allRec(start, EMPTY_CHOICES, EMPTY_CHOICES, EMPTY_USED, EMPTY_CHOICES);
}
