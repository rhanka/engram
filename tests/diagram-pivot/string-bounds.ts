// Pivot corpus string boundaries: constraints merged across a chain, and systematic mutations.
import { isStringNode } from "./schema-walk.js";
import type { Step } from "./schema-walk.js";

export interface StringBounds {
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly patterns: readonly string[];
  readonly enums: readonly (readonly unknown[])[];
  readonly consts: readonly unknown[];
}

export interface Mutation {
  readonly label: string;
  readonly value: unknown;
  readonly valid: boolean;
}

const FILLERS = ["a", "0", "A", "\u00e9", "😀", " "];
const SURROGATES = [["lone-surrogate", "\ud800"], ["lone-trail-surrogate", "\udfff"]] as const;
const LIMIT = 80;

/** String constraints merged across a `$ref` chain, or null when the chain constrains no string. */
export function stringBoundsOf(steps: readonly Step[]): StringBounds | null {
  const nodes = steps.map((step) => step.node).filter(isStringNode);
  if (nodes.length === 0) return null;
  const bound = (key: "minLength" | "maxLength", keep: (a: number, b: number) => number): number | undefined =>
    nodes.reduce<number | undefined>((acc, node) => {
      const value = node[key];
      return value === undefined ? acc : acc === undefined ? value : keep(acc, value);
    }, undefined);
  return {
    minLength: bound("minLength", Math.max),
    maxLength: bound("maxLength", Math.min),
    patterns: nodes.flatMap((node) => (node.pattern === undefined ? [] : [node.pattern])),
    enums: nodes.flatMap((node) => (Array.isArray(node.enum) ? [node.enum] : [])),
    consts: nodes.flatMap((node) => (node.const === undefined ? [] : [node.const])),
  };
}

/** JSON Schema string semantics: code-point length, then every pattern, enum and constant. */
export function matches(bounds: StringBounds, value: unknown): boolean {
  if (typeof value !== "string") return false;
  const length = [...value].length;
  if (bounds.minLength !== undefined && length < bounds.minLength) return false;
  if (bounds.maxLength !== undefined && length > bounds.maxLength) return false;
  if (bounds.consts.some((constant) => value !== constant)) return false;
  if (bounds.enums.some((values) => !values.includes(value))) return false;
  return bounds.patterns.every((pattern) => new RegExp(pattern, "u").test(value));
}

/** Shortest string the constraints accept, taken at the bound the patterns or lengths impose. */
function shortest(bounds: StringBounds): string {
  const seed = bounds.consts[0] ?? bounds.enums[0]?.[0];
  if (typeof seed === "string") return seed;
  for (let length = bounds.minLength ?? 0; length <= LIMIT; length++) {
    const found = FILLERS.map((filler) => filler.repeat(length)).find((value) => matches(bounds, value));
    if (found !== undefined) return found;
  }
  throw new Error(`unsatisfiable string constraints: ${JSON.stringify(bounds)}`);
}

/** Every candidate witness that the constraints reject, each labelled by what it probes. */
function violations(bounds: StringBounds, bound: string): Mutation[] {
  const length = [...bound].length;
  const candidates: (readonly [string, string])[] = [
    ["uppercase", bound.toUpperCase()],
    ["unicode whitespace", "\u00a0\ufeff"],
    ["replacement space", " ".repeat(length)],
    ["trailing newline", `${bound}\n`],
    ["injected lone surrogate", `\ud800${bound.slice(1)}`],
    ["padded", `${bound}a`],
  ];
  const kind = bounds.patterns.length > 0 ? "pattern-violating"
    : bounds.enums.length > 0 ? "enum-violating" : "const-violating";
  const rejected = candidates
    .filter(([, value]) => !matches(bounds, value))
    .map(([witness, value]) => ({ label: `${kind} (${witness})`, value, valid: false }));
  if (rejected.length === 0) throw new Error(`no violating value for ${JSON.stringify(bound)}`);
  return rejected;
}

/** Systematic boundary mutations: at the bound, both sides of it, and violations of it. */
export function stringMutations(bounds: StringBounds): Mutation[] {
  const bound = shortest(bounds);
  const mutate = (label: string, value: string): Mutation => ({ label, value, valid: matches(bounds, value) });
  const mutations = [mutate("at-bound", bound)];
  if ([...bound].length > 0) mutations.push(mutate("below-bound", [...bound].slice(0, -1).join("")));
  mutations.push(mutate("above-bound", `${bound}a`), mutate("newline-appended", `${bound}\n`));
  mutations.push(...violations(bounds, bound));
  for (const [label, surrogate] of SURROGATES) mutations.push(mutate(label, surrogate));
  for (const value of (bounds.enums[0] ?? []).slice(1)) {
    if (typeof value === "string") mutations.push(mutate("enum-member", value));
  }
  mutations.push(mutate("astral", "😀"));
  return mutations;
}
