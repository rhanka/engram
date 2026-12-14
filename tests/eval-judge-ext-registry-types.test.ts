import { expect, expectTypeOf, it } from "vitest";
import * as ext from "../src/eval/judge-ext-registry-types.js";
const d = "0".repeat(64);
const base = { schema: "engram.eval.deterministic-unresolved/v1", cardDigest: d, sourceSha256: d, unitId: "unit-1", loci: [] as const };
const r = (value: unknown): ext.DeterministicUnresolvedRow => value as ext.DeterministicUnresolvedRow;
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
it("registry_code_inventory_closed exact inventory", () => {
  expect(ext.DETERMINISTIC_UNRESOLVED_CODES).toEqual(["UNBOUND_NO_NUCLEUS", "AMBIGUOUS_MULTI_TX", "UNSPLIT_MULTI_TX",
    "SERIALIZATION_COLLISION", "AMBIGUOUS_SERIALIZATION", "ENDPOINT_UNRESOLVED"]);
  expect(Object.isFrozen(ext.DETERMINISTIC_UNRESOLVED_CODES) && Object.isFrozen(ext.UNRESOLVED_KINDS_BY_CODE)).toBe(true);
  expectTypeOf<ext.DeterministicUnresolvedCode>().toEqualTypeOf<(typeof ext.DETERMINISTIC_UNRESOLVED_CODES)[number]>();
});
it.each(["unsplitMultiTx", "OTHER", "UNBOUND", "", "J-CITE", null, undefined])("registry_code_inventory_closed refuses %#",
  (value: unknown) => expect(ext.isDeterministicUnresolvedCode(value)).toBe(false));
it.each(matrix)("registry_kind_compatibility %#", (code, kind, allowed) => expect(ext.isDeterministicUnresolvedCodeForKind(code, kind)).toBe(allowed));
const rowCases: readonly (readonly [ext.DeterministicUnresolvedRow, boolean])[] = [
  [r({ ...base, kind: "class", code: "UNBOUND_NO_NUCLEUS", endpointIds: ["e1"] }), true],
  [r({ ...base, kind: "class", code: "UNBOUND_NO_NUCLEUS", endpointIds: ["e1"], loci: ["C0#T0"] }), false],
  [r({ ...base, kind: "class", code: "AMBIGUOUS_MULTI_TX", endpointIds: ["e1"], loci: ["C0#T0", "C0#T1"] }), true],
  [r({ ...base, kind: "class", code: "AMBIGUOUS_MULTI_TX", endpointIds: ["e1"], loci: ["C0#T0"] }), false],
  [r({ ...base, kind: "event-pair", code: "ENDPOINT_UNRESOLVED", endpointIds: ["e1", "e2"], relatedClassUnitIds: ["unit-0"] }), true],
  [r({ ...base, kind: "event-pair", code: "ENDPOINT_UNRESOLVED", endpointIds: ["e1", "e2"] }), false],
  [r({ ...base, kind: "event-pair", code: "AMBIGUOUS_MULTI_TX", endpointIds: ["e1", "e2"], relatedClassUnitIds: ["unit-0"] }), false],
  [r({ ...base, kind: "field-value", code: "UNBOUND_NO_NUCLEUS", endpointIds: ["e1", "e2"], fieldPath: "field" }), false],
];
it.each(rowCases)("registry_kind_compatibility row %#", (row, allowed) => expect(ext.isCompatibleDeterministicUnresolvedRow(row)).toBe(allowed));
