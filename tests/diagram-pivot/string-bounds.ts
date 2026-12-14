import { isStringKeyword, isStringNode, STRING_KEYWORDS } from "./schema-walk.js";
import type { Step, StringKeyword } from "./schema-walk.js";

export interface StringBounds {
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly patterns: readonly string[];
  readonly enums: readonly (readonly unknown[])[];
  readonly consts: readonly unknown[];
}

export interface Mutation {
  readonly label: string;
  readonly value: string;
  readonly valid: boolean;
}

export interface StringBoundary {
  readonly pointer: string;
  readonly keyword: StringKeyword;
  readonly at: string;
  readonly past: string;
  readonly isolated: boolean;
}

const FILLERS = ["a", "x", "0", "A", "é", "😀", " ", "\ud800", "\udfff"];

export function stringBoundsOf(steps: readonly Step[]): StringBounds | null {
  const nodes = steps.map((step) => step.node).filter(isStringNode);
  if (nodes.length === 0) return null;
  const min = nodes.flatMap((node) => node.minLength ?? []);
  const max = nodes.flatMap((node) => node.maxLength ?? []);
  return {
    minLength: min.length ? Math.max(...min) : undefined,
    maxLength: max.length ? Math.min(...max) : undefined,
    patterns: nodes.flatMap((node) => node.pattern ?? []),
    enums: nodes.flatMap((node) => node.enum ? [node.enum] : []),
    consts: nodes.flatMap((node) => node.const === undefined ? [] : [node.const]),
  };
}

function matches(bounds: StringBounds, value: string): boolean {
  const length = [...value].length;
  return length >= (bounds.minLength ?? 0) && length <= (bounds.maxLength ?? Infinity)
    && bounds.consts.every((constant) => value === constant)
    && bounds.enums.every((values) => values.includes(value))
    && bounds.patterns.every((pattern) => new RegExp(pattern, "u").test(value));
}

function* candidates(bounds: StringBounds, length?: number, seed = ""): Generator<string> {
  for (const value of [seed, ...bounds.consts, ...bounds.enums.flat()]) {
    if (typeof value === "string" && (length === undefined || [...value].length === length)) yield value;
  }
  const limit = Math.max(80, bounds.minLength ?? 0, bounds.maxLength ?? 0);
  for (let size = length ?? 0; size <= (length ?? limit); size++) {
    for (const filler of FILLERS) yield filler.repeat(size);
  }
}

function find(bounds: StringBounds, test: (value: string) => boolean, length?: number, seed?: string): string {
  for (const value of candidates(bounds, length, seed)) if (test(value)) return value;
  throw new Error(`no string witness for ${JSON.stringify(bounds)} (length ${length ?? "any"})`);
}

export function stringSample(bounds: StringBounds, seed?: string): string {
  return find(bounds, (value) => matches(bounds, value), undefined, seed);
}

export function stringBoundaries(steps: readonly Step[], seed?: string): StringBoundary[] {
  const bounds = stringBoundsOf(steps);
  if (bounds === null) return [];
  const result: StringBoundary[] = [];
  for (const step of steps) {
    for (const keyword of STRING_KEYWORDS) {
      if (!isStringKeyword(step.node, keyword)) continue;
      const otherSteps = steps.map((entry) => {
        if (entry !== step) return entry;
        const node = { ...entry.node };
        delete node[keyword];
        return { ...entry, node };
      });
      const other = stringBoundsOf(otherSteps) ?? { patterns: [], enums: [], consts: [] };
      const length = keyword === "minLength" || keyword === "maxLength" ? step.node[keyword] : undefined;
      const at = find(bounds, (value) => matches(bounds, value), length, seed);
      const pastLength = length === undefined ? undefined : length + (keyword === "minLength" ? -1 : 1);
      const tested = { type: "string", [keyword]: step.node[keyword] };
      const only = stringBoundsOf([{ node: tested, pointer: step.pointer }])!;
      const failures = [...new Set(candidates(bounds, pastLength, at))].filter((value) => !matches(only, value));
      const isolated = failures.find((value) => matches(other, value));
      const past = isolated ?? failures[0];
      if (past === undefined) throw new Error(`no violating witness for ${step.pointer}/${keyword}`);
      result.push({ pointer: step.pointer, keyword, at, past, isolated: isolated !== undefined });
    }
  }
  return result;
}

export function stringMutations(bounds: StringBounds): Mutation[] {
  const sample = stringSample(bounds);
  return [
    ...[
      ["sample", sample], ["lone-surrogate", "\ud800"], ["lone-trail-surrogate", "\udfff"],
      ["astral", "😀"], ["newline-appended", `${sample}\n`],
      ...(bounds.enums[0] ?? []).filter((value): value is string => typeof value === "string")
        .map((value) => ["enum-member", value]),
    ].map(([label, value]) => ({ label: label!, value: value!, valid: matches(bounds, value!) })),
  ];
}
