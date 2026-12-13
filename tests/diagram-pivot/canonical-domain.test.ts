import { describe, expect, it } from "vitest";
import Ajv2020 from "ajv/dist/2020.js";
import { PIVOT_SCHEMA, validatePivotDocument } from "../../src/diagram-pivot/contract.js";
import { tryCanonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { clonePivot } from "./fixtures.js";
import { schemaCorpus } from "./schema-corpus.js";

const validateSchema = new Ajv2020({ strict: true, allErrors: true, ownProperties: true }).compile(PIVOT_SCHEMA);

describe("pivot schema and runtime canonical JSON domain", () => {
  it.each(schemaCorpus())("$name", ({ value, valid }) => {
    expect({
      schema: validateSchema(value),
      runtime: validatePivotDocument(value).status === "ok",
    }).toEqual({ schema: valid, runtime: valid });
    if (valid) expect(tryCanonicalBytes(value)).not.toBeNull();
  });

  function attributes(value: unknown): unknown {
    return clonePivot((doc) => {
      (doc.elements as Record<string, unknown>[])[0]!.attributes = value;
    });
  }

  it.each([
    ["nested JSON types", { "😀": [null, false, true, -0, 1.5, "", "𐀀", { "": [] }] }, true],
    ["plain JSON keys", JSON.parse('{"__proto__":0,"constructor":1,"toString":2}'), true],
    ["lead surrogate in a nested value", { x: [{ y: "\ud800" }] }, false],
    ["trail surrogate in a nested value", { x: [{ y: "\udfff" }] }, false],
    ["lead surrogate in a nested key", { x: [{ ["\ud800"]: 1 }] }, false],
    ["trail surrogate in a nested key", { x: [{ ["\udfff"]: 1 }] }, false],
    ["NaN under an array", { x: [NaN] }, false],
    ["infinity under an object", { x: { y: Infinity } }, false],
    ["negative infinity", { x: -Infinity }, false],
    ["undefined inside attrs", { x: undefined }, false],
    ["undefined inside an array", { x: [undefined] }, false],
    ["bigint", { x: 1n }, false],
    ["function", { x: () => 0 }, false],
    ["symbol", { x: Symbol("value") }, false],
  ])("agrees on %s", (_name, attrs, valid) => {
    const value = attributes(attrs);
    expect({ schema: validateSchema(value), runtime: validatePivotDocument(value).status === "ok" })
      .toEqual({ schema: valid, runtime: valid });
  });

  const cyclic: Record<string, unknown> = {};
  cyclic.loop = cyclic;

  it.each([
    ["cycle", cyclic],
    ["symbol key", { [Symbol("key")]: 1 }],
    ["sparse array", { x: Array(1) }],
    ["date instance", { x: new Date(0) }],
    ["non-enumerable property", Object.defineProperty({}, "x", { value: "hidden" })],
    ["accessor", { get x(): never { throw new Error("must not read accessor"); } }],
  ])("refuses JS-only values at the runtime boundary (%s)", (_name, attrs) => {
    expect(validatePivotDocument(attributes(attrs)).status).toBe("refused");
  });
});
