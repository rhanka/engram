import { expect, test } from "vitest";
import { buildEquivFieldValueUnits } from "../src/eval/judge-equiv-field.js";
import { cardDigest, expectRefusal, fieldInput, fieldPair, sourceSha256 } from "./eval-judge-equiv-field-fixture.js";

const UNRESOLVED = "INVALID_DETERMINISTIC_UNRESOLVED";
const event = {
  schema: "engram.eval.deterministic-unresolved/v1", cardDigest, sourceSha256, unitId: "pair-1",
  kind: "event-pair", code: "SERIALIZATION_COLLISION", loci: ["C0#T0", "C1#T0"], endpointIds: ["left", "right"],
};
const field = { ...event, unitId: "buyer-2", kind: "field-value", code: "AMBIGUOUS_SERIALIZATION", fieldPath: "buyer" };

test("suppresses only the keyed unresolved parent and field obligations", () => {
  const pair = fieldPair();
  const result = buildEquivFieldValueUnits({ ...fieldInput(), unresolvedRows: [field, event], pairs: [
    { ...pair, unitId: "buyer-active", eventPairUnitId: "pair-active" },
    pair,
    { ...pair, unitId: "buyer-2", eventPairUnitId: "pair-2" },
  ] });
  expect(result).toMatchObject({ ok: true, units: [{ unitId: "buyer-active" }], skipped: [
    { unitId: "buyer-1", status: "unresolved", code: "SERIALIZATION_COLLISION" },
    { unitId: "buyer-2", status: "unresolved", code: "AMBIGUOUS_SERIALIZATION" },
  ] });
});

test("validates the optional endpoint linkage and gives a blocked parent precedence", () => {
  const linked = { ...event, code: "ENDPOINT_UNRESOLVED", relatedClassUnitIds: ["class-1"] };
  const sameCandidate = { ...field, unitId: "buyer-1" };
  expect(buildEquivFieldValueUnits({ ...fieldInput(), unresolvedRows: [sameCandidate, linked] })).toEqual({
    ok: true, units: [], skipped: [{ unitId: "buyer-1", status: "unresolved", code: "ENDPOINT_UNRESOLVED" }],
  });
});

test("refuses an unresolved field row whose unit is absent from the batch", () => {
  const input = fieldInput();
  expectRefusal(buildEquivFieldValueUnits({ ...input, unresolvedRows: [field] }), UNRESOLVED, {
    conflicts: [field.unitId],
  });
});

test.each([
  [{ ...event, sourceSha256: "b".repeat(64) }, "pair-1"],
  [{ ...field, unitId: "pair-1" }, "pair-1"],
  [{ ...field, unitId: "buyer-1", fieldPath: "event_month" }, "buyer-1"],
  [{ ...event, cardDigest: "b".repeat(64) }, "pair-1"],
] as const)("refuses mismatched registered unresolved row %#", (row, id) => {
  expectRefusal(buildEquivFieldValueUnits({ ...fieldInput(), unresolvedRows: [row] }), UNRESOLVED, { conflicts: [id] });
});

test("refuses duplicate, malformed Unicode and malformed linked rows", () => {
  expectRefusal(buildEquivFieldValueUnits({ ...fieldInput(), unresolvedRows: [event, event] }), UNRESOLVED, { conflicts: ["pair-1"] });
  const malformed = { ...event, endpointIds: ["left", "\ud800"] };
  expectRefusal(buildEquivFieldValueUnits({ ...fieldInput(), unresolvedRows: [malformed] }), UNRESOLVED);
  const linked = { ...event, code: "ENDPOINT_UNRESOLVED", relatedClassUnitIds: new Array(1) };
  expectRefusal(buildEquivFieldValueUnits({ ...fieldInput(), unresolvedRows: [linked] }), UNRESOLVED);
});

test("refuses hostile registry records, array proxies and nested accessors without calling them", () => {
  let reads = 0;
  const hostile = new Proxy(event, { getPrototypeOf() { reads++; return null; } });
  const endpointIds = Object.defineProperty(["left", "right"], "0", { get() { reads++; return "left"; } });
  const loci = new Proxy(event.loci, { getPrototypeOf() { reads++; return null; } });
  const relatedClassUnitIds = Object.defineProperty(["class-1"], "0", { get() { reads++; return "class-1"; } });
  const linked = { ...event, code: "ENDPOINT_UNRESOLVED", relatedClassUnitIds };
  for (const row of [hostile, { ...event, endpointIds }, { ...event, loci }, linked]) {
    expectRefusal(buildEquivFieldValueUnits({ ...fieldInput(), unresolvedRows: [row] }), UNRESOLVED);
  }
  expect(reads).toBe(0);
});

test("checks closed field input even for a blocked parent", () => {
  const pair = fieldPair();
  expectRefusal(buildEquivFieldValueUnits({ ...fieldInput(), unresolvedRows: [event], pairs: [
    { ...pair, pred: { ...pair.pred, sourceRole: "prediction" } },
  ] }), "INVALID_JUDGE_EXT_UNIT", { conflicts: ["sourceRole"] });
});
