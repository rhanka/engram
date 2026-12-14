import { describe, expect, it } from "vitest";
import { chainOf, declaredNodes, DOCUMENT, isStringNode, STRING_KEYWORDS, isStringKeyword } from "./schema-walk.js";
import type { SchemaNode } from "./schema-walk.js";
import { stringBoundaries, stringBoundsOf } from "./string-bounds.js";
import { generateCorpus } from "./schema-corpus.js";

const corpus = generateCorpus();

function assertComplete(schema: SchemaNode, visited: readonly string[]): void {
  const traced = new Set(visited);
  const missing = [...declaredNodes(schema).keys()].filter((pointer) => !traced.has(pointer));
  expect(missing, missing.join(", ")).toEqual([]);
}

describe("pivot schema traversal", () => {
  it("follows a chained $ref into the nested definition under nonBlank", () => {
    const chain = chainOf(DOCUMENT.$defs!.nonBlank!);
    expect(chain.map((step) => step.pointer)).toEqual(["", "/$defs/unicode"]);
    const bounds = stringBoundsOf(chain);
    expect({ minLength: bounds?.minLength, patterns: bounds?.patterns.length }).toEqual({ minLength: 1, patterns: 2 });
  });

  it("stops on a $ref cycle", () => {
    const cycle = { a: { $ref: "#/$defs/b" }, b: { $ref: "#/$defs/a" } };
    expect(chainOf({ $ref: "#/$defs/a" }, cycle).map((step) => step.pointer))
      .toEqual(["", "/$defs/a", "/$defs/b"]);
  });

  it("generates cases through every subschema the raw document declares", () => {
    assertComplete(DOCUMENT, corpus.visited);
    for (const [pointer, node] of declaredNodes()) {
      if (!isStringNode(node)) continue;
      expect(corpus.stringSites).toContain(pointer);
      for (const keyword of STRING_KEYWORDS.filter((key) => isStringKeyword(node, key))) {
        expect(corpus.boundaries, `${pointer}/${keyword}`).toContainEqual(expect.objectContaining({ pointer, keyword }));
      }
    }
  });

  it("detects an omitted nested anyOf string branch in the generation trace", () => {
    const copy = structuredClone(DOCUMENT);
    copy.$defs!.jsonValue!.anyOf!.push({ anyOf: [{ type: "string", pattern: "^x$" }] });
    const result = generateCorpus(copy);
    const pointer = "/$defs/jsonValue/anyOf/6/anyOf/0";

    expect(() => assertComplete(copy, corpus.visited)).toThrow(pointer);
    assertComplete(copy, result.visited);
    expect(result.boundaries).toContainEqual(expect.objectContaining({ pointer, keyword: "pattern" }));
    expect(() => assertComplete(copy, result.visited.filter((site) => site !== pointer))).toThrow(pointer);
  });

  it("generates mutations inside oneOf and allOf branches", () => {
    const copy = structuredClone(DOCUMENT);
    copy.properties!.format = { oneOf: [{ allOf: [{ type: "string", pattern: "^a$" }] }, { type: "number" }] };
    const result = generateCorpus(copy);
    assertComplete(copy, result.visited);
    expect(result.boundaries).toContainEqual(expect.objectContaining({
      pointer: "/properties/format/oneOf/0/allOf/0", keyword: "pattern",
    }));
  });

  it("recurses through the JSON-value union into array items", () => {
    expect(corpus.visited).toContain("/$defs/jsonValue/anyOf/5/items");
    expect(corpus.boundaries.some(({ name, instancePath }) =>
      name.includes("/$defs/jsonValue/anyOf/3") && instancePath === "/elements/0/attributes/role/0")).toBe(true);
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

  it("generates exact length bounds and their immediate invalid neighbors", () => {
    const node = { type: "string", minLength: 2, maxLength: 4, pattern: "^a+$" };
    const cases = stringBoundaries([{ node, pointer: "/string" }]);
    expect(cases).toEqual(expect.arrayContaining([
      { pointer: "/string", keyword: "minLength", at: "aa", past: "a", isolated: true },
      { pointer: "/string", keyword: "maxLength", at: "aaaa", past: "aaaaa", isolated: true },
    ]));
  });
});
