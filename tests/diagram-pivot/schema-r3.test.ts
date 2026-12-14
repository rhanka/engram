import Ajv2020 from "ajv/dist/2020.js";
import type { ValidateFunction } from "ajv";
import { expect, it } from "vitest";
import { PIVOT_SCHEMA, validatePivotDocument } from "../../src/diagram-pivot/contract.js";
import { generateCorpus } from "./schema-corpus.js";
import type { CorpusBoundary } from "./schema-corpus.js";
import { declaredNodes } from "./schema-walk.js";
import type { SchemaNode } from "./schema-walk.js";

const createValidator = () => new Ajv2020({ strict: true, allErrors: true, ownProperties: true, verbose: true });
const validate = createValidator().compile(PIVOT_SCHEMA);
const nodes = declaredNodes();
const { boundaries } = generateCorpus();

function assertBoundary(boundary: CorpusBoundary, schemaValidate: ValidateFunction, node: SchemaNode): void {
  const { validDocument, invalidDocument, instancePath, keyword, propertyName } = boundary;
  if (keyword === "minLength" || keyword === "maxLength") {
    expect([...boundary.at]).toHaveLength(node[keyword]!);
    expect([...boundary.past]).toHaveLength(node[keyword]! + (keyword === "minLength" ? -1 : 1));
  }
  expect({ schema: schemaValidate(validDocument), runtime: validatePivotDocument(validDocument).status })
    .toEqual({ schema: true, runtime: "ok" });
  expect({ schema: schemaValidate(invalidDocument), runtime: validatePivotDocument(invalidDocument).status })
    .toEqual({ schema: false, runtime: "refused" });
  const errors = schemaValidate.errors?.filter((error) => error.parentSchema === node);
  expect(errors).toContainEqual(expect.objectContaining({
    instancePath, keyword, schemaPath: expect.stringMatching(new RegExp(`/${keyword}$`)),
    ...(propertyName === undefined ? {} : { propertyName }),
  }));
}

it.each(boundaries)("$name", (boundary) => {
  assertBoundary(boundary, validate, nodes.get(boundary.pointer)!);
});

// Conductor ruling (review r3): isolation is impossible only where the just-past witness is forced. For
// nonBlank (minLength 1 with a non-whitespace pattern) the sole string of length 0 is "", which violates
// both keywords; that pair is the one admitted overlap, and its witness must still be rejected for minLength.
const UNAVOIDABLE_OVERLAP = ["/$defs/nonBlank/minLength"];

it("violates only the tested keyword in each boundary pair, except the one forced overlap", () => {
  const overlapping = boundaries.filter(({ isolated }) => !isolated)
    .map(({ pointer, keyword }) => `${pointer}/${keyword}`);
  expect([...new Set(overlapping)]).toEqual(UNAVOIDABLE_OVERLAP);
  const forced = boundaries.filter(({ pointer, keyword }) => `${pointer}/${keyword}` === UNAVOIDABLE_OVERLAP[0]);
  expect(forced.length).toBeGreaterThan(0);
  for (const boundary of forced) expect(boundary.past).toBe("");
});

it("checks both explicit length keywords against the runtime's fixed-width digests", () => {
  const copy = structuredClone(PIVOT_SCHEMA) as SchemaNode;
  const digest = { type: "string", minLength: 64, maxLength: 64, pattern: "^[0-9a-f]*$" };
  copy.$defs!.sha256 = digest;
  const validateCopy = createValidator().compile(copy);
  const cases = generateCorpus(copy).boundaries.filter(({ pointer, keyword }) =>
    pointer === "/$defs/sha256" && (keyword === "minLength" || keyword === "maxLength"));
  expect(cases.map(({ keyword }) => keyword)).toEqual(expect.arrayContaining(["minLength", "maxLength"]));
  for (const boundary of cases) {
    expect(boundary.isolated).toBe(true);
    assertBoundary(boundary, validateCopy, digest);
  }
});
