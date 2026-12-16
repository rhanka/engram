import { expect, expectTypeOf, it } from "vitest";
import * as ext from "../src/eval/judge-ext-registry-types.js";
type Code = "UNBOUND_NO_NUCLEUS" | "AMBIGUOUS_MULTI_TX" | "UNSPLIT_MULTI_TX" | "SERIALIZATION_COLLISION" | "AMBIGUOUS_SERIALIZATION" |
  "ENDPOINT_UNRESOLVED";
type ClassCode = "UNBOUND_NO_NUCLEUS" | "AMBIGUOUS_MULTI_TX" | "UNSPLIT_MULTI_TX" | "SERIALIZATION_COLLISION" | "AMBIGUOUS_SERIALIZATION";
type PairCode = "AMBIGUOUS_MULTI_TX" | "UNSPLIT_MULTI_TX" | "SERIALIZATION_COLLISION" | "AMBIGUOUS_SERIALIZATION" | "ENDPOINT_UNRESOLVED";
type FieldCode = "SERIALIZATION_COLLISION" | "AMBIGUOUS_SERIALIZATION";
const classRow: ext.UnresolvedClass = { schema: ext.DETERMINISTIC_UNRESOLVED_SCHEMA, cardDigest: "0".repeat(64), sourceSha256: "0".repeat(64),
  unitId: "unit-1", code: "UNBOUND_NO_NUCLEUS", loci: [], kind: "class", endpointIds: ["e1"] };
const matrix: readonly (readonly [string, string, boolean])[] = [
  ["UNBOUND_NO_NUCLEUS", "class", true], ["UNBOUND_NO_NUCLEUS", "event-pair", false], ["UNBOUND_NO_NUCLEUS", "field-value", false],
  ["UNBOUND_NO_NUCLEUS", "absence", false], ["AMBIGUOUS_MULTI_TX", "class", true], ["AMBIGUOUS_MULTI_TX", "event-pair", true],
  ["AMBIGUOUS_MULTI_TX", "field-value", false], ["AMBIGUOUS_MULTI_TX", "absence", false], ["UNSPLIT_MULTI_TX", "class", true],
  ["UNSPLIT_MULTI_TX", "event-pair", true], ["UNSPLIT_MULTI_TX", "field-value", false], ["UNSPLIT_MULTI_TX", "absence", false],
  ["SERIALIZATION_COLLISION", "class", true], ["SERIALIZATION_COLLISION", "event-pair", true], ["SERIALIZATION_COLLISION", "field-value", true],
  ["SERIALIZATION_COLLISION", "absence", false], ["AMBIGUOUS_SERIALIZATION", "class", true], ["AMBIGUOUS_SERIALIZATION", "event-pair", true],
  ["AMBIGUOUS_SERIALIZATION", "field-value", true], ["AMBIGUOUS_SERIALIZATION", "absence", false], ["ENDPOINT_UNRESOLVED", "class", false],
  ["ENDPOINT_UNRESOLVED", "event-pair", true], ["ENDPOINT_UNRESOLVED", "field-value", false], ["ENDPOINT_UNRESOLVED", "absence", false],
];
it("registry_code_inventory_closed exact inventory, code unions and frozen tables", () => {
  expect(ext.DETERMINISTIC_UNRESOLVED_CODES).toEqual(["UNBOUND_NO_NUCLEUS", "AMBIGUOUS_MULTI_TX", "UNSPLIT_MULTI_TX",
    "SERIALIZATION_COLLISION", "AMBIGUOUS_SERIALIZATION", "ENDPOINT_UNRESOLVED"]);
  expect(ext.UNRESOLVED_KINDS_BY_CODE).toEqual({
    UNBOUND_NO_NUCLEUS: ["class"], AMBIGUOUS_MULTI_TX: ["class", "event-pair"], UNSPLIT_MULTI_TX: ["class", "event-pair"],
    SERIALIZATION_COLLISION: ["class", "event-pair", "field-value"], AMBIGUOUS_SERIALIZATION: ["class", "event-pair", "field-value"],
    ENDPOINT_UNRESOLVED: ["event-pair"],
  });
  expect(Object.isFrozen(ext.DETERMINISTIC_UNRESOLVED_CODES)).toBe(true);
  expect(Object.isFrozen(ext.UNRESOLVED_KINDS_BY_CODE)).toBe(true);
  expect(Object.values(ext.UNRESOLVED_KINDS_BY_CODE).every((kinds) => Object.isFrozen(kinds))).toBe(true);
  expectTypeOf<ext.DeterministicUnresolvedCode>().toEqualTypeOf<Code>();
  expectTypeOf<ext.UnresolvedClassCode>().toEqualTypeOf<ClassCode>();
  expectTypeOf<ext.UnresolvedEventPairCode>().toEqualTypeOf<PairCode>();
  expectTypeOf<ext.UnresolvedFieldValueCode>().toEqualTypeOf<FieldCode>();
  expectTypeOf<ext.DeterministicUnresolvedKind>().toEqualTypeOf<"class" | "event-pair" | "field-value">();
  expectTypeOf<typeof ext.DETERMINISTIC_UNRESOLVED_SCHEMA>().toEqualTypeOf<"engram.eval.deterministic-unresolved/v1">();
  expectTypeOf<ext.UnresolvedClass["code"]>().toEqualTypeOf<ClassCode>();
  expectTypeOf<ext.UnresolvedEventPair["code"]>().toEqualTypeOf<PairCode>();
  expectTypeOf<ext.UnresolvedFieldValue["code"]>().toEqualTypeOf<FieldCode>();
  expectTypeOf<ext.UnresolvedClass["endpointIds"]>().toEqualTypeOf<readonly [string]>();
  expectTypeOf<ext.UnresolvedEventPair["endpointIds"]>().toEqualTypeOf<readonly [string, string]>();
  expectTypeOf<ext.UnresolvedFieldValue["endpointIds"]>().toEqualTypeOf<readonly [string, string]>();
  expectTypeOf<ext.UnresolvedFieldValue["fieldPath"]>().toEqualTypeOf<string>();
  expectTypeOf<ext.UnresolvedEventPair["relatedClassUnitIds"]>().toEqualTypeOf<readonly string[] | undefined>();
  expectTypeOf<ext.UnresolvedClass["loci"]>().toEqualTypeOf<readonly string[]>();
});
it("registry_code_inventory_closed frozen tables refuse mutation", () => {
  const kinds = ext.UNRESOLVED_KINDS_BY_CODE.SERIALIZATION_COLLISION as unknown as string[];
  expect(() => kinds.push("absence")).toThrow(TypeError);
  const row: ext.UnresolvedClass = { ...classRow, loci: [] };
  // @ts-expect-error §7.3 row members are readonly
  row.code = "AMBIGUOUS_MULTI_TX";
  // @ts-expect-error §7.3 loci is a readonly array
  row.loci.push("C0#T0");
  expect(Object.isFrozen(ext.UNRESOLVED_KINDS_BY_CODE.AMBIGUOUS_MULTI_TX)).toBe(true);
});
const refused: readonly (readonly [unknown])[] = [["unsplitMultiTx"], ["OTHER"], ["UNBOUND"], [""], ["J-CITE"], [null], [undefined]];
it.each(refused)("registry_code_inventory_closed refuses %#", (value: unknown) => {
  expect(ext.isDeterministicUnresolvedCode(value)).toBe(false);
  expect(ext.isDeterministicUnresolvedCodeForKind(value, "class")).toBe(false);
  expect(ext.isDeterministicUnresolvedCodeForKind("AMBIGUOUS_MULTI_TX", value)).toBe(false);
});
const coerced: readonly (readonly [unknown])[] = [[Object("AMBIGUOUS_MULTI_TX")], [["AMBIGUOUS_MULTI_TX"]],
  [Object("class")], [["class"]], [ext.DETERMINISTIC_UNRESOLVED_CODES]];
it.each(coerced)("registry_code_inventory_closed refuses coerced %#", (value: unknown) => {
  expect(ext.isDeterministicUnresolvedCode(value)).toBe(false);
  expect(ext.isDeterministicUnresolvedCodeForKind(value, "class")).toBe(false);
  expect(ext.isDeterministicUnresolvedCodeForKind("AMBIGUOUS_MULTI_TX", value)).toBe(false);
});
it.each(matrix)("registry_kind_compatibility %#", (code, kind, allowed) => expect(ext.isDeterministicUnresolvedCodeForKind(code, kind)).toBe(allowed));
