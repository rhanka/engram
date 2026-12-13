import schemaJson from "../../src/diagram-pivot/schema/pivot-0.1.0.json" with { type: "json" };
import { makeValidPivot } from "./fixtures.js";

interface Node {
  $ref?: string;
  type?: string;
  const?: unknown;
  enum?: unknown[];
  minLength?: number;
  minimum?: number;
  maximum?: number;
  minItems?: number;
  maxItems?: number;
  items?: Node;
  anyOf?: Node[];
  properties?: Record<string, Node>;
  required?: string[];
  additionalProperties?: boolean | Node;
}
type Path = readonly (string | number)[];
type CorpusCase = { name: string; value: unknown; valid: boolean };
const kinds = { null: null, boolean: false, number: 1.5, string: "x", array: [], object: {} };
const definitions: Record<string, Node> = schemaJson.$defs;
const absent = Symbol("absent");

function resolve(schema: Node): Node {
  return schema.$ref ? definitions[schema.$ref.split("/").at(-1)!]! : schema;
}

function sample(schema: Node): unknown {
  const node = resolve(schema);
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

function scan(fixture: unknown, seed: unknown, schema: Node, path: Path, cases: CorpusCase[]): void {
  const node = resolve(schema);
  function add(label: string, value: unknown, valid: boolean, at = path): void {
    cases.push({ name: `${at.join(".") || "root"} ${label}`, value: replace(fixture, at, value), valid });
  }

  for (const [type, value] of Object.entries(kinds)) {
    if (type !== node.type) add(`as ${type}`, value, false);
  }
  if (node.const !== undefined) add("wrong constant", "other", false);
  if (node.enum) {
    add("outside enum", "other", false);
    for (const value of node.enum) add(`enum ${value}`, value, true);
  }
  if (node.type === "string" && typeof seed === "string") {
    add("lone lead surrogate", "\ud800", false);
    add("lone trail surrogate", "\udfff", false);
    if (schema.$ref?.endsWith("/sha256")) {
      add("63 hex digits", seed.slice(1), false);
      add("65 hex digits", seed + "a", false);
      add("uppercase hex", "A".repeat(64), false);
      add("followed by newline", seed + "\n", false);
      add("64 lowercase hex digits", "a".repeat(64), true);
    } else {
      add("empty", "", node.minLength === undefined);
      add("Unicode whitespace", "\u00a0\ufeff", node.minLength === undefined);
      add("one astral character", "😀", true);
      add("escaped controls and combining marks", "A\u0000\né\u0301", true);
    }
  }
  if (node.type === "number") {
    for (const value of [NaN, Infinity, -Infinity]) add(String(value), value, false);
    for (const value of [-Number.MAX_VALUE, -Number.MIN_VALUE, -0, 0, Number.MIN_VALUE, Number.MAX_VALUE]) {
      add(`finite ${Object.is(value, -0) ? "-0" : value}`, value,
        value >= (node.minimum ?? -Infinity) && value <= (node.maximum ?? Infinity));
    }
  }
  if (node.items && Array.isArray(seed)) {
    const lower = node.minItems ?? 0;
    const lengths = new Set([0, 1, 2, 3, lower - 1, lower, (node.maxItems ?? 2) + 1]);
    for (const length of lengths) {
      if (length >= 0) add(`length ${length}`, Array.from({ length }, () => seed[0]),
        length >= lower && length <= (node.maxItems ?? Infinity));
    }
    scan(fixture, seed[0], node.items, [...path, 0], cases);
  }
  if (node.properties) {
    const record = seed as Record<string, unknown>;
    for (const [key, child] of Object.entries(node.properties)) {
      const at = [...path, key];
      const required = node.required?.includes(key) ?? false;
      add("absent", absent, !required, at);
      const value = record[key] ?? sample(child);
      if (required) scan(fixture, value, child, at, cases);
      else {
        add("present", value, true, at);
        scan(replace(fixture, at, value), value, child, at, cases);
      }
    }
    add("extra field", { ...record, unexpected: true }, false);
  }
  if (typeof node.additionalProperties === "object" && schema.$ref?.endsWith("/attrs")) {
    const variants = resolve(node.additionalProperties).anyOf!;
    for (const variant of variants) {
      const value = sample(variant);
      add(`nested JSON ${resolve(variant).type}`, { "😀": [{ leaf: value }] }, true);
    }
    add("lone lead attribute key", { ["\ud800"]: true }, false);
    add("lone trail in an array item", { nested: ["\udfff"] }, false);
    add("non-finite array item", { nested: [Infinity] }, false);
  } else if (typeof node.additionalProperties === "object") {
    const record = seed as Record<string, unknown>;
    const [key, item] = Object.entries(record)[0]!;
    scan(fixture, item, node.additionalProperties, [...path, key], cases);
    add("empty map", {}, true);
    add("astral map key", { "😀": item }, true);
    add("lone lead map key", { ["\ud800"]: item }, false);
    add("lone trail map key", { ["\udfff"]: item }, false);
  }
}

export function schemaCorpus(): CorpusCase[] {
  const fixture = makeValidPivot();
  const cases: CorpusCase[] = [{ name: "full document", value: fixture, valid: true }];
  scan(fixture, fixture, schemaJson, [], cases);
  return cases;
}
