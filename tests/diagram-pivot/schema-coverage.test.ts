import { describe, expect, it } from "vitest";
import schemaJson from "../../src/diagram-pivot/schema/pivot-0.1.0.json" with { type: "json" };
import { chainOf, declaredNodes, declaredPointers, stringPointers, visitedPointers } from "./schema-walk.js";
import type { SchemaNode } from "./schema-walk.js";
import { stringBoundsOf } from "./string-bounds.js";
import { schemaCorpus } from "./schema-corpus.js";

const defs = (schemaJson as unknown as { $defs: Record<string, SchemaNode> }).$defs;
const LABELS = ["at-bound", "above-bound", "lone-surrogate"];

function parse(name: string): { pointers: string[]; label: string } | null {
  const [head, label] = name.split(" · ");
  if (label === undefined) return null;
  return { pointers: head!.split(" ")[1]!.split("→"), label };
}

const mutations = schemaCorpus()
  .map((entry) => ({ ...entry, parsed: parse(entry.name) }))
  .filter((entry) => entry.parsed !== null);

describe("pivot schema traversal", () => {
  it("follows a chained $ref into the nested definition under nonBlank", () => {
    const chain = chainOf(defs.nonBlank!);
    expect(chain.map((step) => step.pointer)).toEqual(["", "/$defs/unicode"]);
    expect(chain.map((step) => step.node.pattern !== undefined)).toEqual([true, true]);
  });

  it("stops on a $ref cycle instead of recurring", () => {
    const cycle = { a: { $ref: "#/$defs/b" }, b: { $ref: "#/$defs/a" } };
    expect(chainOf({ $ref: "#/$defs/a" }, cycle).map((step) => step.pointer))
      .toEqual(["", "/$defs/a", "/$defs/b"]);
  });

  it("merges every string constraint across the chain", () => {
    const bounds = stringBoundsOf(chainOf(defs.nonBlank!));
    expect({ minLength: bounds?.minLength, patterns: bounds?.patterns.length }).toEqual({ minLength: 1, patterns: 2 });
  });

  it("visits exactly the subschemas the document declares", () => {
    expect(visitedPointers().sort()).toEqual(declaredPointers().sort());
  });

  it("knows every keyword the document uses", () => {
    const traversed = new Set([
      "$schema", "$id", "$ref", "$defs", "type", "const", "enum", "required",
      "pattern", "minLength", "maxLength", "minimum", "maximum", "minItems", "maxItems",
      "items", "anyOf", "oneOf", "allOf", "properties", "propertyNames", "additionalProperties",
    ]);
    const used = new Set([...declaredNodes().values()].flatMap((node) => Object.keys(node)));
    expect([...used].filter((keyword) => !traversed.has(keyword))).toEqual([]);
  });

  it("visits each node of the jsonValue ↔ attrs cycle once", () => {
    const visited = visitedPointers();
    expect(visited.filter((pointer) => pointer === "/$defs/jsonValue")).toHaveLength(1);
    expect(visited).toEqual(expect.arrayContaining([
      "/$defs/attrs/additionalProperties",
      "/$defs/jsonValue/anyOf/5/items",
    ]));
  });
});

describe("pivot schema corpus string constraints", () => {
  it.each(stringPointers())("mutates every boundary of %s", (pointer) => {
    const labels = mutations
      .filter((entry) => entry.parsed!.pointers.includes(pointer))
      .map((entry) => entry.parsed!.label);
    expect(labels).toEqual(expect.arrayContaining(LABELS));
    expect(labels.some((label) => label.includes("-violating"))).toBe(true);
  });

  it.each(stringPointers())("crosses the boundary of %s", (pointer) => {
    const valid = mutations
      .filter((entry) => entry.parsed!.pointers.includes(pointer))
      .map((entry) => entry.valid);
    expect(valid).toContain(true);
    expect(valid).toContain(false);
  });

  it("keeps bound cases on the expected side of the boundary", () => {
    for (const entry of mutations) {
      if (entry.parsed!.label === "at-bound") expect(entry.valid, entry.name).toBe(true);
      if (entry.parsed!.label.includes("surrogate")) expect(entry.valid, entry.name).toBe(false);
    }
  });
});
