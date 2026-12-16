import { expect, it } from "vitest";
import * as ext from "../src/eval/judge-ext-registry-types.js";
const d = "0".repeat(64);
const schema = ext.DETERMINISTIC_UNRESOLVED_SCHEMA;
const classRow: ext.UnresolvedClass = { schema, cardDigest: d, sourceSha256: d, unitId: "unit-1", code: "UNBOUND_NO_NUCLEUS",
  loci: [], kind: "class", endpointIds: ["e1"] };
const ambiguousClass: ext.UnresolvedClass = { schema, cardDigest: d, sourceSha256: d, unitId: "unit-2", code: "AMBIGUOUS_MULTI_TX",
  loci: ["C0#T0", "C0#T1"], kind: "class", endpointIds: ["e1"] };
const pairRow: ext.UnresolvedEventPair = { schema, cardDigest: d, sourceSha256: d, unitId: "unit-3", code: "AMBIGUOUS_MULTI_TX",
  loci: [], kind: "event-pair", endpointIds: ["e1", "e2"] };
const dependencyRow: ext.UnresolvedEventPair = { ...pairRow, code: "ENDPOINT_UNRESOLVED", relatedClassUnitIds: ["unit-1", "unit-2"] };
const collisionRow: ext.UnresolvedFieldValue = { schema, cardDigest: d, sourceSha256: d, unitId: "unit-4",
  code: "SERIALIZATION_COLLISION", loci: [], kind: "field-value", endpointIds: ["e1", "e2"], fieldPath: "amount" };
const serializationRow: ext.UnresolvedFieldValue = { ...collisionRow, code: "AMBIGUOUS_SERIALIZATION", unitId: "unit-5" };
const accepted: readonly (readonly [string, ext.DeterministicUnresolvedRow])[] = [
  ["class/UNBOUND_NO_NUCLEUS without a candidate locus", classRow],
  ["class/AMBIGUOUS_MULTI_TX with two candidate loci", ambiguousClass],
  ["event-pair/AMBIGUOUS_MULTI_TX without a candidate locus", pairRow],
  ["event-pair/ENDPOINT_UNRESOLVED with its class dependencies", dependencyRow],
  ["field-value/SERIALIZATION_COLLISION", collisionRow],
  ["field-value/AMBIGUOUS_SERIALIZATION", serializationRow],
  ["a deeply frozen row", Object.freeze({ ...ambiguousClass, loci: Object.freeze(["C0#T0", "C0#T1"]) })],
];
it.each(accepted)("registry_kind_compatibility row accepts %s", (_name, row) => expect(ext.isCompatibleDeterministicUnresolvedRow(row)).toBe(true));
const { loci: _loci, ...classWithoutLoci } = ambiguousClass;
const { relatedClassUnitIds: _related, ...dependencyWithoutRelated } = dependencyRow;
const { fieldPath: _fieldPath, ...collisionWithoutPath } = collisionRow;
const sparseLoci: string[] = ["C0#T0"];
sparseLoci.length = 3;
const refused: readonly (readonly [string, unknown])[] = [
  ["null", null], ["undefined", undefined], ["a bare string", "class"], ["an array of one row", [classRow]],
  ["a boxed string", Object("row")], ["a class instance", new (class Row {})()],
  ["a missing loci member", classWithoutLoci], ["a string loci", { ...classRow, loci: "C0#T0" }],
  ["a boxed locus", { ...classRow, loci: [Object("C0#T0")] }], ["a non-locus member", { ...classRow, loci: ["e1"] }],
  ["duplicate loci", { ...ambiguousClass, loci: ["C0#T0", "C0#T0"] }], ["unsorted loci", { ...ambiguousClass, loci: ["C0#T1", "C0#T0"] }],
  ["a sparse loci array", { ...ambiguousClass, loci: sparseLoci }], ["an extra verdict key", { ...ambiguousClass, verdict: "PASS" }],
  ["a foreign schema", { ...classRow, schema: "engram.eval.deterministic-unresolved/v2" }], ["a short cardDigest", { ...classRow, cardDigest: "x" }],
  ["an uppercase sourceSha256", { ...classRow, sourceSha256: "AB".repeat(32) }], ["an empty unitId", { ...classRow, unitId: "" }],
  ["an untrimmed unitId", { ...classRow, unitId: " unit-1 " }], ["an unknown code", { ...classRow, code: "OTHER" }],
  ["a boxed code", { ...classRow, code: Object("UNBOUND_NO_NUCLEUS") }], ["a class code outside the kind", { ...classRow, code: "ENDPOINT_UNRESOLVED" }],
  ["a class row without an endpoint", { ...classRow, endpointIds: [] }], ["a class row with two endpoints", { ...ambiguousClass, endpointIds: ["e1", "e2"] }],
  ["a boxed class endpoint", { ...classRow, endpointIds: [Object("e1")] }], ["an empty class endpoint", { ...classRow, endpointIds: [""] }],
  ["a pair with one endpoint", { ...pairRow, endpointIds: ["e1"] }], ["a pair with three endpoints", { ...pairRow, endpointIds: ["e1", "e2", "e3"] }],
  ["a reversed pair", { ...pairRow, endpointIds: ["e2", "e1"] }], ["an identical pair", { ...pairRow, endpointIds: ["e1", "e1"] }],
  ["a string pair", { ...pairRow, endpointIds: "e1e2" }], ["a boxed pair endpoint", { ...pairRow, endpointIds: [Object("e1"), "e2"] }],
  ["a dependency row without dependencies", dependencyWithoutRelated], ["an empty dependency list", { ...dependencyRow, relatedClassUnitIds: [] }],
  ["a string dependency list", { ...dependencyRow, relatedClassUnitIds: "unit-1" }],
  ["unsorted dependencies", { ...dependencyRow, relatedClassUnitIds: ["unit-2", "unit-1"] }],
  ["duplicate dependencies", { ...dependencyRow, relatedClassUnitIds: ["unit-1", "unit-1"] }],
  ["a boxed dependency", { ...dependencyRow, relatedClassUnitIds: [Object("unit-1")] }],
  ["dependencies on a code that admits none", { ...pairRow, relatedClassUnitIds: ["unit-1"] }],
  ["a field-value row without fieldPath", collisionWithoutPath], ["an empty fieldPath", { ...collisionRow, fieldPath: "" }],
  ["a boxed fieldPath", { ...collisionRow, fieldPath: Object("amount") }], ["a fieldPath on a class row", { ...ambiguousClass, fieldPath: "amount" }],
  ["a field-value row with an identical pair", { ...collisionRow, endpointIds: ["e1", "e1"] }],
  ["a field-value code outside the kind", { ...collisionRow, code: "ENDPOINT_UNRESOLVED" }],
  ["a class UNBOUND_NO_NUCLEUS with a candidate locus", { ...classRow, loci: ["C0#T0"] }],
  ["a class AMBIGUOUS_MULTI_TX with one candidate locus", { ...ambiguousClass, loci: ["C0#T0"] }],
];
it.each(refused)("registry_kind_compatibility row refuses %s", (_name, row) => {
  expect(() => ext.isCompatibleDeterministicUnresolvedRow(row)).not.toThrow();
  expect(ext.isCompatibleDeterministicUnresolvedRow(row)).toBe(false);
});
it("registry_kind_compatibility row never throws on a throwing accessor", () => {
  const hostile = { ...classRow, get code(): string { throw new Error("boom"); } };
  expect(() => ext.isCompatibleDeterministicUnresolvedRow(hostile)).not.toThrow();
  expect(ext.isCompatibleDeterministicUnresolvedRow(hostile)).toBe(false);
});
it("registry_kind_compatibility row never throws on a throwing proxy", () => {
  const hostile = new Proxy({}, { ownKeys: () => { throw new Error("boom"); } });
  expect(() => ext.isCompatibleDeterministicUnresolvedRow(hostile)).not.toThrow();
  expect(ext.isCompatibleDeterministicUnresolvedRow(hostile)).toBe(false);
});
it("registry_kind_compatibility row never throws on a symbol key", () => {
  const hostile = { ...classRow, [Symbol("verdict")]: "PASS" };
  expect(() => ext.isCompatibleDeterministicUnresolvedRow(hostile)).not.toThrow();
  expect(ext.isCompatibleDeterministicUnresolvedRow(hostile)).toBe(false);
});
it("registry_kind_compatibility row reads optional members from own keys only", () => {
  (Object.prototype as unknown as Record<string, unknown>).relatedClassUnitIds = ["unit-1"];
  try {
    expect(ext.isCompatibleDeterministicUnresolvedRow(pairRow)).toBe(true);
  } finally {
    delete (Object.prototype as unknown as Record<string, unknown>).relatedClassUnitIds;
  }
});
