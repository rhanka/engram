import type { CodecOptions, MessageElement, MessageValue } from "./codec-types.js";
import type { ParticleNode } from "./grammar.js";
import { modelOf, type GrammarAnalysis } from "./gen-grammar.js";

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
    const prev = pos;
    pos = next;
    reps++;
    if (pos === prev) break;
  }
  if (reps < node.min) return null;
  obs.add(`record:${node.path}`);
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
    for (const c of node.children) {
      const sub = new Set<string>();
      const end = matchParticle(c, paths, start, bound, sub);
      if (end !== null && end > start) {
        for (const s of sub) obs.add(s);
        obs.add(`choice:${node.path}:${c.path}`);
        choiceSeen.add(c.path);
        return end;
      }
    }
    return null;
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
    if (node.children[i]!.min > 0) return null;
    obs.add(`occur:${node.children[i]!.path}:0`);
  }
  recordPairs(node, present, obs);
  return pos;
}

function observeEnum(typePath: string, enumValues: readonly string[], raw: MessageValue, obs: Set<string>): void {
  if (!enumValues.length) return;
  const idx = enumValues.indexOf(typeof raw === "string" ? raw : raw.qname);
  if (idx >= 0) {
    obs.add(`enum:${typePath}/#${idx + 1}`);
    obs.add(`record:${typePath}/#${idx + 1}`);
  }
}

export function observeTree(tree: MessageElement, g: GrammarAnalysis, codec: CodecOptions, bound: number): Set<string> {
  const obs = new Set<string>();
  const byPath = new Map(codec.records.map((r) => [r.path, r]));

  function visit(el: MessageElement): void {
    obs.add(`record:${el.path}`);
    const rec = byPath.get(el.path);
    if (rec?.kind !== "element") return;
    const model = modelOf(g.models, rec.type);
    if (g.models.has(rec.type)) obs.add(`record:${rec.type}`);
    const attrMap = new Map(el.attributes.map((a) => [a.name, a.value]));
    for (const a of model.attributes) {
      if (a.use === "prohibited") {
        if (!attrMap.has(a.name)) obs.add(`record:${a.path}`);
        continue;
      }
      if (attrMap.has(a.name)) {
        obs.add(`record:${a.path}`);
        obs.add(`attr-present:${a.path}`);
        const am = modelOf(g.models, a.type);
        if (g.models.has(a.type)) obs.add(`record:${a.type}`);
        observeEnum(a.type, am.enumValues, attrMap.get(a.name)!, obs);
      } else if (a.use === "optional") {
        obs.add(`attr-absent:${a.path}`);
      }
    }
    const childElems = el.children.filter((c): c is MessageElement => typeof c === "object" && "path" in c);
    if (model.root) {
      matchParticle(model.root, childElems.map((c) => c.path), 0, bound, obs);
      for (const child of childElems) visit(child);
    } else if (el.children.length === 1) {
      observeEnum(rec.type, model.enumValues, el.children[0] as MessageValue, obs);
    }
  }

  visit(tree);
  return obs;
}
