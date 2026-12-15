import type { CodecOptions } from "./codec-types.js";
import type { GrammarAnalysis } from "./gen-grammar.js";
import type { BuildOverride } from "./gen-overrides.js";
import type { ValueHints } from "./gen-types.js";
import { validValueFor } from "./gen-values.js";
import type { ParticleNode } from "./grammar.js";
import { compareCodePoints } from "./record.js";

interface PlanItem { readonly target: string; readonly override?: BuildOverride }

function walkParticle(node: ParticleNode, bound: number, criteria: Set<string>, plan: PlanItem[]): void {
  const effMax = node.max === "unbounded" ? bound : node.max;
  const counts = new Set<number>([node.min, effMax]);
  if (node.min + 1 <= effMax) counts.add(node.min + 1);
  for (const k of [...counts].sort((a, b) => a - b)) {
    criteria.add(`occur:${node.path}:${k}`);
    plan.push({ target: `occur:${node.path}:${k}`, override: { kind: "occur", path: node.path, count: k } });
  }
  if (node.max === 0) return;
  if (node.kind === "element") {
    if (node.nillable && node.fixed == null) plan.push({ target: `nil:${node.path}`, override: { kind: "elem-nil", elemPath: node.path, withContent: false } });
    return;
  }
  if (node.model === "choice") {
    for (const c of node.children) {
      if (c.max === 0) continue;
      criteria.add(`choice:${node.path}:${c.path}`);
      plan.push({ target: `choice:${node.path}:${c.path}`, override: { kind: "choice", path: node.path, childPath: c.path } });
    }
  }
  if (node.model !== "choice" || effMax >= 2) {
    for (let i = 0; i < node.children.length; i++) {
      for (let j = i + 1; j < node.children.length; j++) {
        const a = node.children[i]!;
        const b = node.children[j]!;
        if (a.max === 0 || b.max === 0) continue;
        const key = `pair:${node.path}:${a.path}+${b.path}`;
        criteria.add(key);
        plan.push({
          target: key,
          override: node.model === "choice"
            ? { kind: "choice-pair", path: node.path, childA: a.path, childB: b.path }
            : { kind: "pair", path: node.path, childA: a.path, childB: b.path },
        });
      }
    }
  }
  for (const c of node.children) walkParticle(c, bound, criteria, plan);
}

export function collectPlan(g: GrammarAnalysis, codec: CodecOptions, hints: ValueHints, bound: number): { criteria: string[]; plan: PlanItem[] } {
  const criteria = new Set<string>();
  const plan: PlanItem[] = [{ target: `record:${g.root.path}` }];
  for (const p of g.reachableRecords) criteria.add(`record:${p}`);
  for (const p of g.unreachableRecords) criteria.add(`record:${p}`);
  for (const [typePath, model] of g.models) {
    for (let i = 0; i < model.enumValues.length; i++) {
      const ep = `${typePath}/#${i + 1}`;
      criteria.add(`enum:${ep}`);
      for (const usage of g.typeUsers.get(typePath) ?? []) {
        if (usage.fixed != null && usage.fixed !== model.enumValues[i]) continue;
        const value = validValueFor(model, {}, codec, hints, model.enumValues[i]!);
        const override: BuildOverride = usage.attrPath && usage.ownerTypePath
          ? { kind: "attr", typePath: usage.ownerTypePath, attrPath: usage.attrPath, mode: "value", value }
          : { kind: "elem-value", elemPath: usage.elemPath, value };
        plan.push({ target: `enum:${ep}`, override });
      }
    }
    for (const a of model.attributes) {
      if (a.use === "prohibited") continue;
      criteria.add(`attr-present:${a.path}`);
      if (a.use === "optional") {
        criteria.add(`attr-absent:${a.path}`);
        plan.push({ target: `attr-present:${a.path}`, override: { kind: "attr", typePath, attrPath: a.path, mode: "present" } });
        plan.push({ target: `attr-absent:${a.path}`, override: { kind: "attr", typePath, attrPath: a.path, mode: "absent" } });
      }
    }
    if (model.root) walkParticle(model.root, bound, criteria, plan);
  }
  return { criteria: [...criteria].sort(compareCodePoints), plan };
}
