import schemaJson from "../../src/diagram-pivot/schema/pivot-0.1.0.json" with { type: "json" };
import { makeValidPivot } from "./fixtures.js";
import { at, settle } from "./schema-walk.js";
import type { SchemaNode } from "./schema-walk.js";
import { stringBoundsOf, stringMutations } from "./string-bounds.js";

type Path = readonly (string | number)[];
export type CorpusCase = { name: string; value: unknown; valid: boolean };
const ROOT = schemaJson as unknown as SchemaNode;
const kinds = { null: null, boolean: false, number: 1.5, string: "x", array: [], object: {} };
const absent = Symbol("absent");

/** Shortest value the constraints accept, for optional fields the fixture leaves out. */
function sample(schema: SchemaNode): unknown {
  const { node, steps } = settle(schema, "");
  const bounds = stringBoundsOf(steps);
  if (bounds !== null) return stringMutations(bounds)[0]!.value;
  return node.const ?? node.enum?.[0] ?? kinds[node.type as keyof typeof kinds];
}

function replace(fixture: unknown, path: Path, value: unknown): unknown {
  if (path.length === 0) return value;
  const copy = structuredClone(fixture);
  let parent = copy as Record<string | number, unknown>;
  for (const part of path.slice(0, -1)) parent = parent[part] as typeof parent;
  const key = path.at(-1)!;
  if (value === absent) delete parent[key];
  else parent[key] = value;
  return copy;
}

function scan(fixture: unknown, seed: unknown, schema: SchemaNode, path: Path, site: string, cases: CorpusCase[]): void {
  const { node, pointer, steps } = settle(schema, site);
  const display = [...new Set([site, ...steps.map((step) => step.pointer)])].filter(Boolean).join("→");
  function add(label: string, value: unknown, valid: boolean, target: Path = path): void {
    cases.push({ name: `${target.join(".") || "root"} ${label}`, value: replace(fixture, target, value), valid });
  }
  function mutate(label: string, value: unknown, valid: boolean): void {
    cases.push({ name: `${path.join(".") || "root"} ${display} · ${label}`, value: replace(fixture, path, value), valid });
  }

  for (const [type, value] of Object.entries(kinds)) {
    if (type !== node.type) add(`as ${type}`, value, false);
  }
  if (node.const !== undefined) add("wrong constant", "other", false);
  if (node.enum !== undefined) add("outside enum", "other", false);
  const bounds = stringBoundsOf(steps);
  if (bounds !== null) {
    for (const mutation of stringMutations(bounds)) mutate(mutation.label, mutation.value, mutation.valid);
  }
  if (node.type === "number") {
    const minimum = Math.max(...steps.map((step) => step.node.minimum ?? -Infinity));
    const maximum = Math.min(...steps.map((step) => step.node.maximum ?? Infinity));
    for (const value of [NaN, Infinity, -Infinity]) add(String(value), value, false);
    for (const value of [-Number.MAX_VALUE, -Number.MIN_VALUE, -0, 0, Number.MIN_VALUE, Number.MAX_VALUE]) {
      add(`finite ${Object.is(value, -0) ? "-0" : value}`, value, value >= minimum && value <= maximum);
    }
  }
  if (node.items !== undefined && Array.isArray(seed)) {
    const lower = node.minItems ?? 0;
    for (const length of new Set([0, 1, 2, 3, lower - 1, lower, (node.maxItems ?? 2) + 1])) {
      if (length >= 0) add(`length ${length}`, Array.from({ length }, () => seed[0]),
        length >= lower && length <= (node.maxItems ?? Infinity));
    }
    scan(fixture, seed[0], node.items, [...path, 0], at(pointer, "items"), cases);
  }
  if (node.properties !== undefined) {
    const record = seed as Record<string, unknown>;
    for (const [key, child] of Object.entries(node.properties)) {
      const where = [...path, key];
      const required = node.required?.includes(key) ?? false;
      add("absent", absent, !required, where);
      const value = record[key] ?? sample(child);
      if (required) scan(fixture, value, child, where, at(pointer, "properties", key), cases);
      else {
        add("present", value, true, where);
        scan(replace(fixture, where, value), value, child, where, at(pointer, "properties", key), cases);
      }
    }
    add("extra field", { ...record, unexpected: true }, false);
  }
  const nested = node.additionalProperties;
  if (typeof nested === "object" && pointer.endsWith("/$defs/attrs")) {
    for (const variant of settle(nested, "").node.anyOf!) {
      add(`nested JSON ${settle(variant, "").node.type}`, { "😀": [{ leaf: sample(variant) }] }, true);
    }
    add("lone lead attribute key", { ["\ud800"]: true }, false);
    add("lone trail in an array item", { nested: ["\udfff"] }, false);
    add("non-finite array item", { nested: [Infinity] }, false);
  } else if (typeof nested === "object") {
    const [key, item] = Object.entries(seed as Record<string, unknown>)[0]!;
    scan(fixture, item, nested, [...path, key], at(pointer, "additionalProperties"), cases);
    add("empty map", {}, true);
    add("astral map key", { "😀": item }, true);
    add("lone lead map key", { ["\ud800"]: item }, false);
    add("lone trail map key", { ["\udfff"]: item }, false);
  }
}

export function schemaCorpus(): CorpusCase[] {
  const fixture = makeValidPivot();
  const cases: CorpusCase[] = [{ name: "full document", value: fixture, valid: true }];
  scan(fixture, fixture, ROOT, [], "", cases);
  return cases;
}
