import type { CodecOptions } from "./codec-types.js";
import type { ParticleNode } from "./grammar.js";
import { modelOf, type GrammarAnalysis } from "./gen-grammar.js";
import type { BuildOverride } from "./gen-overrides.js";
import type { ValueHints } from "./gen-types.js";
import { invalidSpecsFor } from "./gen-values.js";

interface MutationRequirement {
  readonly recordPath: string;
  readonly constraint: string;
  readonly overrides: readonly BuildOverride[];
}

type AddConstraint = (recordPath: string, constraint: string, ...overrides: BuildOverride[]) => void;

function firstNames(node: ParticleNode, out = new Set<string>()): Set<string> {
  if (node.kind === "element") { out.add(node.name); return out; }
  for (const c of node.children) firstNames(c, out);
  return out;
}

function findSwappablePair(node: Extract<ParticleNode, { kind: "compositor" }>): readonly [number, number] | null {
  for (let i = 0; i < node.children.length - 1; i++) {
    const a = node.children[i]!;
    const b = node.children[i + 1]!;
    if (a.max === 0 || b.max === 0) continue;
    if (node.max !== 1 && (a.min === 0 || b.min === 0)) continue;
    const na = firstNames(a);
    const nb = firstNames(b);
    if ([...na].every((n) => !nb.has(n))) return [i, i + 1];
  }
  return null;
}

function walkMutationParticle(
  node: ParticleNode,
  g: GrammarAnalysis,
  codec: CodecOptions,
  hints: ValueHints,
  add: AddConstraint,
  choiceCap: number | "unbounded" = 1,
  parentChoiceZero = false,
): void {
  const isNull = g.nullable.get(node.path) ?? false;
  if (node.min > 0 && !isNull && (!parentChoiceZero || node.min > 1)) {
    add(node.path, "min-occurs", { kind: "occur", path: node.path, count: node.min - 1 });
  }
  if (node.max !== "unbounded") {
    const gap = node.max + 1 < 2 * node.min;
    const count = choiceCap === 1 || gap ? node.max + 1 : choiceCap === "unbounded" ? null : node.max * choiceCap + 1;
    if (count !== null) add(node.path, "max-occurs", { kind: "occur", path: node.path, count });
  }
  if (node.max === 0) return;
  if (node.kind === "element") {
    if (!node.nillable) add(node.path, "not-nillable", { kind: "elem-nil", elemPath: node.path, withContent: false });
    else if (node.fixed == null) add(node.path, "nil-with-content", { kind: "elem-nil", elemPath: node.path, withContent: true });
    const em = modelOf(g.models, node.type);
    if (node.fixed != null) {
      for (const s of invalidSpecsFor(em, node, codec, hints, true)) {
        add(node.path, s.constraint, { kind: "elem-value", elemPath: node.path, value: s.value });
      }
    } else if (!g.models.has(node.type)) {
      for (const s of invalidSpecsFor(em, node, codec, hints, false)) {
        add(node.path, s.constraint, { kind: "elem-value", elemPath: node.path, value: s.value });
      }
    }
    return;
  }
  if (node.model === "sequence") {
    const pair = findSwappablePair(node);
    if (pair) add(node.path, "sequence-order", { kind: "sequence-order", path: node.path, idxA: pair[0], idxB: pair[1] });
  }
  if (node.model === "choice" && node.max === 1 && node.children.length >= 2) {
    add(node.path, "choice-both", { kind: "choice-pair", path: node.path, childA: node.children[0]!.path, childB: node.children[1]!.path });
  }
  const nextCap: number | "unbounded" = node.model === "choice"
    ? (choiceCap === "unbounded" || node.max === "unbounded" ? "unbounded" : choiceCap * node.max)
    : 1;
  const nextZero = node.model === "choice" && (node.min === 0 || parentChoiceZero);
  for (const c of node.children) walkMutationParticle(c, g, codec, hints, add, nextCap, nextZero);
}

export function collectMutationPlan(g: GrammarAnalysis, codec: CodecOptions, hints: ValueHints): Map<string, MutationRequirement> {
  const plan = new Map<string, MutationRequirement>();
  // Keep the requirement even if no declaration use can host a witness.
  const add: AddConstraint = (recordPath, constraint, ...overrides) => {
    plan.set(`${recordPath}::${constraint}`, { recordPath, constraint, overrides });
  };
  add(g.root.path, "root-name", { kind: "root-name" });
  if (!g.root.nillable) add(g.root.path, "not-nillable", { kind: "elem-nil", elemPath: g.root.path, withContent: false });
  else if (g.root.fixed == null) add(g.root.path, "nil-with-content", { kind: "elem-nil", elemPath: g.root.path, withContent: true });
  if (g.root.fixed != null || !g.models.has(g.root.type)) {
    for (const s of invalidSpecsFor(modelOf(g.models, g.root.type), g.root, codec, hints, true)) {
      add(g.root.path, s.constraint, { kind: "elem-value", elemPath: g.root.path, value: s.value });
    }
  }
  for (const [typePath, model] of g.models) {
    const usages = g.typeUsers.get(typePath) ?? [];
    if (model.content === "element-only") {
      add(typePath, "unknown-element", { kind: "unknown-element", typePath });
      add(typePath, "unknown-attribute", { kind: "attr", typePath, mode: "unknown" });
    } else if (model.content === "empty") {
      add(typePath, "empty-content", { kind: "empty-content", typePath });
      add(typePath, "unknown-attribute", { kind: "attr", typePath, mode: "unknown" });
    } else {
      if (usages.some((usage) => !usage.attrPath)) {
        add(typePath, "unexpected-child-element", { kind: "unknown-element", typePath });
        if (model.content === "simple-content") add(typePath, "unknown-attribute", { kind: "attr", typePath, mode: "unknown" });
      }
      for (const s of invalidSpecsFor(model, {}, codec, hints, false)) {
        const overrides = usages.filter((usage) => usage.fixed == null).map((usage): BuildOverride =>
          usage.attrPath && usage.ownerTypePath
            ? { kind: "attr", typePath: usage.ownerTypePath, attrPath: usage.attrPath, mode: "value", value: s.value }
            : { kind: "elem-value", elemPath: usage.elemPath, value: s.value });
        add(typePath, s.constraint, ...overrides);
      }
    }
    for (const a of model.attributes) {
      if (a.use === "optional") add(a.path, "attribute-name", { kind: "attr", typePath, attrPath: a.path, mode: "rename" });
      if (a.use === "required") add(a.path, "attribute-required", { kind: "attr", typePath, attrPath: a.path, mode: "absent" });
      if (a.use === "prohibited") { add(a.path, "attribute-prohibited", { kind: "attr", typePath, attrPath: a.path, mode: "prohibited" }); continue; }
      const am = modelOf(g.models, a.type);
      if (a.fixed != null) {
        for (const s of invalidSpecsFor(am, a, codec, hints, true)) add(a.path, s.constraint, { kind: "attr", typePath, attrPath: a.path, mode: "value", value: s.value });
      } else if (!g.models.has(a.type)) {
        for (const s of invalidSpecsFor(am, a, codec, hints, false)) add(a.path, s.constraint, { kind: "attr", typePath, attrPath: a.path, mode: "value", value: s.value });
      }
    }
    if (model.root) walkMutationParticle(model.root, g, codec, hints, add);
  }
  for (const path of g.unreachableRecords) {
    plan.set(`record:${path}::unreachable`, { recordPath: path, constraint: "unreachable", overrides: [] });
  }
  return plan;
}
