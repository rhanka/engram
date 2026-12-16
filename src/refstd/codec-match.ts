import type { ParticleNode } from "./grammar.js";
import { reject } from "./codec-types.js";

type Particle = Extract<ParticleNode, { kind: "element" }>;
type Trace = Particle | readonly [Trace, Trace] | null;
type Matches = Map<number, Trace>;

export const MAX_GRAMMAR_DEPTH = 64;

function join(left: Trace, right: Trace): Trace {
  return left === null ? right : right === null ? left : [left, right];
}

function flatten(trace: Trace): Particle[] {
  const result: Particle[] = [];
  const pending = [trace];
  while (pending.length) {
    const item = pending.pop();
    if (!item) continue;
    if ("kind" in item) result.push(item);
    else pending.push(item[1], item[0]);
  }
  return result;
}

export function matchContent(root: ParticleNode, names: readonly string[], charge: () => void): Particle[] {
  const nullableUnit = new Map<ParticleNode, boolean>();
  const known = new Set<string>();
  function visit(node: ParticleNode, depth: number): boolean {
    if (depth > MAX_GRAMMAR_DEPTH) reject("refstd-match-limit", "Message grammar depth exceeded", node.path);
    charge();
    let nullable = false;
    if (node.kind === "element") known.add(node.name);
    else {
      const children = node.children.map((child) => visit(child, depth + 1));
      nullable = node.model === "choice" ? children.some(Boolean) : children.every(Boolean);
    }
    nullableUnit.set(node, nullable);
    return node.min === 0 || nullable;
  }
  visit(root, 1);
  for (const name of names) {
    if (!known.has(name)) reject("refstd-element-unknown", "Element is outside the content model", name);
  }

  function merge(target: Matches, end: number, left: Trace, right: Trace): void {
    charge();
    if (!target.has(end)) target.set(end, join(left, right));
  }

  function repeat(node: ParticleNode, start: number): Matches {
    const matches: Matches = new Map();
    const min = nullableUnit.get(node) ? 0 : node.min;
    const max = node.max === "unbounded" ? names.length - start : Math.min(node.max, names.length - start);
    let positions: Matches = new Map([[start, null]]);
    for (let count = 0; count <= max && positions.size; count++) {
      charge();
      if (count >= min) {
        for (const [end, trace] of positions) merge(matches, end, trace, null);
      }
      if (count === max) break;
      const next: Matches = new Map();
      for (const [position, prefix] of positions) {
        for (const [end, trace] of unit(node, position)) {
          // Nullable repetitions can pad any consuming match up to min.
          if (end > position) merge(next, end, prefix, trace);
        }
      }
      positions = next;
    }
    return matches;
  }

  function all(children: readonly ParticleNode[], start: number): Matches {
    const matches: Matches = new Map();
    const optional = children.map((child) => child.min === 0 || nullableUnit.get(child));
    const visited = new Set<string>();
    const queue = [{ position: start, mask: 0n, trace: null as Trace }];
    const bits = children.map((_, index) => 1n << BigInt(index));
    const required = bits.reduce((mask, bit, index) => optional[index] ? mask : mask | bit, 0n);
    for (const { position, mask, trace } of queue) {
      if ((mask & required) === required) merge(matches, position, trace, null);
      for (const [index, child] of children.entries()) {
        charge();
        const bit = bits[index]!;
        if (mask & bit) continue;
        for (const [end, suffix] of repeat(child, position)) {
          if (end === position) continue;
          const next = mask | bit;
          const key = end + ":" + next;
          if (visited.has(key)) continue;
          visited.add(key);
          queue.push({ position: end, mask: next, trace: join(trace, suffix) });
        }
      }
    }
    return matches;
  }

  function unit(node: ParticleNode, start: number): Matches {
    charge();
    if (node.kind === "element") return names[start] === node.name ? new Map([[start + 1, node]]) : new Map();
    if (node.model === "all") return all(node.children, start);
    if (node.model === "choice") {
      const choices: Matches = new Map();
      for (const child of node.children) {
        for (const [end, trace] of repeat(child, start)) merge(choices, end, trace, null);
      }
      return choices;
    }
    let positions: Matches = new Map([[start, null]]);
    for (const child of node.children) {
      const next: Matches = new Map();
      for (const [position, prefix] of positions) {
        for (const [end, trace] of repeat(child, position)) merge(next, end, prefix, trace);
      }
      positions = next;
      if (!positions.size) break;
    }
    return positions;
  }

  const trace = repeat(root, 0).get(names.length);
  if (trace === undefined) return reject("refstd-content-invalid", "Children violate order or occurrence bounds", root.path);
  return flatten(trace);
}
