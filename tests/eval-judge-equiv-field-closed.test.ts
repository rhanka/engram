import { expect, test } from "vitest";
import { buildEquivFieldValueUnits, deterministicFieldCheck, parseEquivFieldValueVerdict } from "../src/eval/judge-equiv-field.js";
import { excerpt, fieldBinding, fieldInput, fieldPair, quote, expectRefusal } from "./eval-judge-equiv-field-fixture.js";

const UNIT = "INVALID_JUDGE_EXT_UNIT";
const SCHEMA = "INVALID_JUDGE_EXT_SCHEMA";
const IDENTITY = "INVALID_JUDGE_EXT_IDENTITY";
const DIGEST = "INVALID_JUDGE_EXT_DIGEST";
const surrogate = "\ud800";
const variedPair = (patch: Record<string, unknown>) => ({ ...fieldInput(), pairs: [{ ...fieldPair(), ...patch }] });

test.each([
  ["non-object", null, SCHEMA, {}],
  ["discovery is refused", { ...fieldInput(), stubDigest: "a".repeat(64) }, SCHEMA, { conflicts: ["stubDigest"] }],
  ["invalid registered Set", { ...fieldInput(), registeredCardDigests: [] }, SCHEMA, {}],
  ["non-digest Set member", { ...fieldInput(), registeredCardDigests: new Set(["bad"]) }, SCHEMA, {}],
  ["unregistered", { ...fieldInput(), registeredCardDigests: new Set() }, "JUDGE_EXT_REGISTERED_INPUT_MISMATCH",
    { code: "integrity_failure", missing: ["a".repeat(64)] }],
  ["wrong source digest", { ...fieldInput(), sourceSha256: "b".repeat(64) }, DIGEST, { code: "integrity_failure" }],
  ["invalid card digest", { ...fieldInput(), cardDigest: "bad" }, DIGEST, { code: "integrity_failure" }],
  ["invalid judge projection", { ...fieldInput(), judge: { ...fieldInput().judge, promptDigest: "bad" } }, IDENTITY, {}],
  ["present undefined judge", { ...fieldInput(), judge: undefined }, IDENTITY, {}],
  ["Unicode in judge", { ...fieldInput(), judge: { ...fieldInput().judge, modelVersion: surrogate } }, IDENTITY, {}],
  ["wrong collection", { ...fieldInput(), pairs: new Array(1) }, SCHEMA, {}],
  ["duplicate candidate", { ...fieldInput(), pairs: [fieldPair(), fieldPair()] }, UNIT, { conflicts: ["buyer-1"] }],
] as const)("refuses %s", (_name, input, reason, detail) => {
  expectRefusal(buildEquivFieldValueUnits(input), reason, detail);
});

test.each([
  ["unit key Unicode", { unitId: surrogate }, {}],
  ["unit key whitespace", { unitId: " buyer-1 " }, {}],
  ["bad event key", { eventPairUnitId: 1 }, {}],
  ["unknown field", { fieldPath: "investors" }, {}],
  ["non-string card excerpt", { cardExcerpt: 12 }, {}],
  ["blank card excerpt", { cardExcerpt: "  " }, {}],
  ["card excerpt Unicode", { cardExcerpt: surrogate }, {}],
  ["shifted source excerpt", { sourceExcerpt: excerpt(8, "Zen paid. Acme raised.") }, {}],
  ["pred present undefined", { pred: undefined }, {}],
  ["ref present undefined", { ref: undefined }, {}],
  ["noncanonical locus", { pred: { ...fieldPair().pred, tx_locus_id: "C01#T0" } }, {}],
  ["provenance in operand", { pred: { ...fieldPair().pred, arm: "prediction" } }, { conflicts: ["arm"] }],
  ["missing quote", { pred: { value: "Acme", tx_locus_id: "C1#T0" } }, { missing: ["quote"] }],
] as const)("rejects candidate %s", (_name, patch, detail) => {
  expectRefusal(buildEquivFieldValueUnits(variedPair(patch)), UNIT, detail);
});

test.each([
  ["buyer", surrogate], ["buyer", false], ["round", "Unregistered"], ["event_month", "2026-13"],
  ["raised_amount", { value: 1, currency: "ZZZ" }], ["raised_amount", { value: 1, currency: "eur" }],
  ["raised_amount", { value: -0, currency: "EUR" }], ["raised_amount", { value: 1.5, currency: "EUR" }],
  ["raised_amount", { value: Infinity, currency: "EUR" }], ["investors[]", ["Acme"]],
] as const)("refuses a %s value outside its registered codec %#", (fieldPath, value) => {
  const pair = fieldPair();
  const validRef = fieldPath === "raised_amount" ? { value: 1, currency: "EUR" }
    : fieldPath === "round" ? "Series A" : fieldPath === "event_month" ? "2026-01" : "Zen";
  expectRefusal(buildEquivFieldValueUnits(variedPair({ fieldPath,
    ref: { ...pair.ref, value: validRef }, pred: { ...pair.pred, value } })), UNIT);
});

test("refuses hostile amount and binding inputs without reading getters or proxy traps", () => {
  let calls = 0;
  const amount = Object.defineProperty({ currency: "EUR" }, "value", { enumerable: true, get() { calls++; return 1; } });
  const amountProxy = new Proxy({ value: 1, currency: "EUR" }, { getPrototypeOf() { calls++; return null; } });
  const proxy = new Proxy(fieldPair().pred, { getPrototypeOf() { calls++; return null; } });
  const fieldPath = "raised_amount";
  const ref = { ...fieldPair().ref, value: { value: 1, currency: "EUR" } };
  expectRefusal(buildEquivFieldValueUnits(variedPair({ fieldPath, ref, pred: { ...fieldPair().pred, value: amount } })), UNIT);
  expectRefusal(buildEquivFieldValueUnits(variedPair({ fieldPath, ref, pred: { ...fieldPair().pred, value: amountProxy } })), UNIT);
  expectRefusal(buildEquivFieldValueUnits(variedPair({ pred: proxy })), UNIT);
  expectRefusal(deterministicFieldCheck("buyer", undefined, undefined, proxy), UNIT);
  expect(calls).toBe(0);
});

test("refuses an unknown field even if neither operand is present", () => {
  expectRefusal(deterministicFieldCheck("unknown", undefined, undefined, fieldBinding()), UNIT);
});

test.each([surrogate, "", 2])("rejects malformed frozen source %j", (source) => {
  expectRefusal(deterministicFieldCheck("buyer", undefined, undefined, { ...fieldBinding(), source, loci: [] }), UNIT);
});

test("rejects offsets that split a surrogate pair or use negative zero", () => {
  const ref = { ...fieldPair().ref, quote: quote(0, "\ud83d") };
  const bindings = { ...fieldBinding(), source: "😀", loci: [] };
  expectRefusal(deterministicFieldCheck("buyer", ref, ref, bindings), UNIT);
  const zero = { ...ref, quote: quote(-0, "😀") };
  expectRefusal(deterministicFieldCheck("buyer", zero, zero, bindings), UNIT);
});

test("refuses an invalid bound-locus key, duplicate key and duplicate parsed quote key", () => {
  const bindings = fieldBinding();
  const locus = bindings.loci[1]!;
  expectRefusal(deterministicFieldCheck("buyer", undefined, undefined,
    { ...bindings, loci: [{ ...locus, tx_locus_id: "not-locus" }] }), UNIT);
  expectRefusal(deterministicFieldCheck("buyer", undefined, undefined, { ...bindings, loci: [locus, locus] }), UNIT,
    { conflicts: ["C1#T0"] });
  expectRefusal(deterministicFieldCheck("buyer", undefined, undefined, { ...bindings, loci: [
    { ...locus, clauses: [], parsedQuotes: [] },
  ] }), UNIT);
  expectRefusal(deterministicFieldCheck("buyer", undefined, undefined,
    { ...bindings, loci: [{ ...locus, parsedQuotes: [...locus.parsedQuotes, locus.parsedQuotes[4]] }] }), UNIT,
    { conflicts: ["buyer:17:21"] });
});

test("checks quote offsets against the absolute source and against their registered clause", () => {
  const { pred } = fieldPair();
  const bindings = fieldBinding();
  const locus = bindings.loci[1]!;
  const shifted = { ...pred, quote: quote(18, "Acme") };
  expectRefusal(deterministicFieldCheck("buyer", pred, shifted, bindings), UNIT);
  expectRefusal(deterministicFieldCheck("buyer", pred, pred, { ...bindings, loci: [
    { ...locus, parsedQuotes: [{ fieldPath: "buyer", value: "Zen", quote: quote(7, "Zen") }] },
  ] }), UNIT);
});

test.each([
  [{ acceptable: true, reasonCode: "VALUE_NOT_SUPPORTED_FOR_TRANSACTION", actionCategory: "ACTION_FIELD_UNSUPPORTED" }, {}],
  [{ acceptable: false, reasonCode: "EVENT_EQUIV_UNDECIDABLE", actionCategory: "ACTION_ABSTAIN_UNRESOLVED" }, {}],
  [{ acceptable: false, reasonCode: "VALUE_NOT_SUPPORTED_FOR_TRANSACTION", actionCategory: "ACTION_FIELD_DIFFERENT_VALUE" }, {}],
  [{ acceptable: false, reasonCode: "UNDECIDABLE", actionCategory: "ACTION_ABSTAIN_UNRESOLVED", provenance: "ref" },
    { conflicts: ["provenance"] }],
  [{ acceptable: false, actionCategory: "ACTION_ABSTAIN_UNRESOLVED" }, { missing: ["reasonCode"] }],
] as const)("refuses malformed verdict %#", (raw, detail) => {
  expectRefusal(parseEquivFieldValueVerdict(raw), "INVALID_JUDGE_EXT_VERDICT", { subCause: "malformed_output", ...detail });
});
