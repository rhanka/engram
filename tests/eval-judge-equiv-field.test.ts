import { expect, test } from "vitest";
import { buildEquivFieldValueUnits, deterministicFieldCheck, parseEquivFieldValueVerdict } from "../src/eval/judge-equiv.js";
import { excerpt, fieldBinding, fieldInput, fieldPair, quote, expectRefusal } from "./eval-judge-equiv-field-fixture.js";

test("orders field values with their absolute quotes and loci on a proper sub-excerpt", () => {
  const input = fieldInput();
  const pair = fieldPair();
  const expected = {
    kind: "field-value", fieldPath: "buyer", valueX: "Acme", valueY: "Zen",
    tx_locus_ids: ["C1#T0", "C0#T0"], quotes: [quote(17, "Acme"), quote(7, "Zen")],
    sourceExcerpt: { start: 7, end: 29, text: "Zen paid. Acme raised." }, cardExcerpt: "Check support.",
  };
  const entry = {
    unitId: "buyer-1", payload: expected, judgeKey: "bd10a54b10db2f7c9e53836d03b4ae52c1df7bc52fa3558a6e53c40d63f23b99",
    keyUnit: {
      kind: "field-value", fieldPath: "buyer", valueX: "Acme", valueY: "Zen", tx_locus_ids: ["C1#T0", "C0#T0"],
      sourceSha256: "f58eb9521873b5d51d6a5bc69f6960132b351a7844a09c7faee3c89b2553fee5", cardDigest: "a".repeat(64),
      quotesDigest: "1e7acbcb6eac6dc9f1c60f7981e8e6db3d443defb8972f6b839a43198e116e35",
      excerptDigest: "2704cda866d364d6c8b96e5685d379b60d51170c945055152d2fcc95bd59b69f",
      cardExcerptDigest: "9ee8a526087e0f4126da52e298e7ae3f0251a04b4ba25f09d3ea4f3dbbc276fd",
    },
  };
  for (const candidate of [pair, { ...pair, ref: pair.pred, pred: pair.ref }]) {
    expect(buildEquivFieldValueUnits({ ...input, pairs: [candidate] })).toEqual({ ok: true, units: [entry], skipped: [] });
  }
});

test("rejects a shifted quote despite matching text elsewhere in the excerpt", () => {
  const pair = fieldPair();
  expectRefusal(buildEquivFieldValueUnits({ ...fieldInput(), pairs: [
    { ...pair, pred: { ...pair.pred, quote: quote(18, "Acme") } },
  ] }), "INVALID_JUDGE_EXT_UNIT");
});

test("finds the bound clause and parsed value by exact keys", () => {
  const ref = fieldPair().pred;
  expect(deterministicFieldCheck("buyer", ref, ref, fieldBinding())).toBe("satisfied");
  expect(deterministicFieldCheck("investors[]", ref, ref, fieldBinding())).toBe("needs_judge");
  const otherQuote = { ...ref, quote: quote(22, "raised") };
  expect(deterministicFieldCheck("buyer", otherQuote, otherQuote, fieldBinding())).toBe("needs_judge");
  const unparsed = { ...ref, quote: quote(18, "cm") };
  expect(deterministicFieldCheck("buyer", unparsed, unparsed, fieldBinding())).toBe("needs_judge");
  const crossLocus = { ...ref, tx_locus_id: "C0#T0" };
  expect(deterministicFieldCheck("buyer", crossLocus, crossLocus, fieldBinding())).toBe("needs_judge");
});

test.each([
  [true, "SAME_VALUE", "ACTION_FIELD_SAME_VALUE"],
  [false, "DIFFERENT_VALUE", "ACTION_FIELD_DIFFERENT_VALUE"],
  [false, "VALUE_NOT_SUPPORTED_FOR_TRANSACTION", "ACTION_FIELD_UNSUPPORTED"],
  [false, "UNDECIDABLE", "ACTION_ABSTAIN_UNRESOLVED"],
])("accepts the exact field verdict %s / %s / %s", (acceptable, reasonCode, actionCategory) => {
  const verdict = { acceptable, reasonCode, actionCategory };
  expect(parseEquivFieldValueVerdict(verdict)).toEqual({ ok: true, verdict });
});

test("emits only semantic residue and accounts for deterministic satisfaction and missing evidence", () => {
  const pair = fieldPair();
  const { ref, pred, ...base } = pair;
  const input = fieldInput();
  const { judge: _judge, ...noJudge } = input;
  const result = buildEquivFieldValueUnits({ ...noJudge, pairs: [
    { ...base, unitId: "satisfied", ref: pred, pred },
    { ...base, unitId: "absent-pred", ref },
    { ...base, unitId: "absent-ref", pred },
    { ...pair, unitId: "absent-pred-locus", pred: { ...pred, tx_locus_id: "C9#T0" } },
    { ...pair, unitId: "absent-ref-locus", ref: { ...ref, tx_locus_id: "C9#T0" } },
    { ...pair, unitId: "residue", ref: pred, pred: { ...pred, quote: quote(7, "Zen") } },
  ] });
  expect(result).toMatchObject({ ok: true, skipped: [
    { unitId: "satisfied", status: "satisfied" }, { unitId: "absent-pred", status: "missing" },
    { unitId: "absent-ref", status: "missing" }, { unitId: "absent-pred-locus", status: "missing" },
    { unitId: "absent-ref-locus", status: "missing" },
  ] });
  if (!result.ok) { throw result; }
  expect(result.units).toHaveLength(1);
  expect(result.units[0]).toMatchObject({ unitId: "residue", payload: {
    valueX: "Acme", valueY: "Acme", tx_locus_ids: ["C1#T0", "C1#T0"], quotes: [quote(7, "Zen"), quote(17, "Acme")],
  } });
  expect(Object.keys(result.units[0]!)).toEqual(["unitId", "payload", "keyUnit"]);
});

test("returns closed missing dispositions and treats uncertain support as judgeable", () => {
  const { ref, pred } = fieldPair();
  const bindings = fieldBinding();
  expect(deterministicFieldCheck("buyer", undefined, pred, bindings)).toBe("missing");
  expect(deterministicFieldCheck("buyer", ref, undefined, bindings)).toBe("missing");
  const outside = { ...pred, quote: quote(7, "Zen") };
  expect(deterministicFieldCheck("buyer", outside, pred, bindings)).toBe("satisfied");
  expect(deterministicFieldCheck("buyer", pred, outside, bindings)).toBe("needs_judge");
  expect(deterministicFieldCheck("buyer", { ...pred, value: "Other" }, pred, bindings)).toBe("needs_judge");
  expect(deterministicFieldCheck("buyer", { ...ref, value: "Acme" }, pred, bindings)).toBe("needs_judge");
});

test("binds the exact prediction quote to any registered clause for the matched locus", () => {
  const { pred } = fieldPair();
  const bindings = fieldBinding();
  const locus = bindings.loci[1]!;
  const clauses = [excerpt(30, "End."), excerpt(17, "Acme raised.")];
  expect(deterministicFieldCheck("buyer", pred, pred, { ...bindings, loci: [{ ...locus, clauses }] })).toBe("satisfied");
  expectRefusal(buildEquivFieldValueUnits({ ...fieldInput(), bindings: { ...bindings, loci: [
    bindings.loci[0], { ...locus, clauses: [...clauses].reverse() },
  ] } }), "INVALID_JUDGE_EXT_UNIT", { conflicts: ["C1#T0"] });
});

test.each([
  ["investors[]", "Acme", "Zen"],
  ["round", "Series A", "Series A"],
  ["event_month", "2026-01", "2026-02"],
  ["raised_amount", { value: 0, currency: "EUR" }, { value: 1000, currency: "USD" }],
  ["valuation_amount", { value: 100, currency: "EUR" }, { value: 100, currency: "USD" }],
] as const)("accepts %s and preserves its field codec and exact card excerpt bytes", (fieldPath, valueX, valueY) => {
  const pair = fieldPair();
  const candidate = { ...pair, fieldPath, ref: { ...pair.ref, value: valueY }, pred: { ...pair.pred, value: valueX },
    cardExcerpt: " Check support.\n" };
  const expected = fieldPath === "round"
    ? { tx_locus_ids: ["C0#T0", "C1#T0"], quotes: [quote(7, "Zen"), quote(17, "Acme")] }
    : { tx_locus_ids: ["C1#T0", "C0#T0"], quotes: [quote(17, "Acme"), quote(7, "Zen")] };
  expect(buildEquivFieldValueUnits({ ...fieldInput(), pairs: [candidate] })).toMatchObject({
    ok: true, units: [{ payload: { ...expected, fieldPath, valueX, valueY, cardExcerpt: " Check support.\n" } }],
  });
});

test("requires both bound clauses to be visible before emitting residue", () => {
  const pair = fieldPair();
  expectRefusal(buildEquivFieldValueUnits({ ...fieldInput(), pairs: [{ ...pair, sourceExcerpt: excerpt(7, "Zen paid. Acme") }] }),
    "INVALID_JUDGE_EXT_UNIT", { conflicts: ["C1#T0"] });
  expectRefusal(buildEquivFieldValueUnits({ ...fieldInput(), pairs: [{ ...pair, sourceExcerpt: excerpt(8, "en paid. Acme raised."),
    ref: { ...pair.ref, quote: quote(8, "en") } }] }), "INVALID_JUDGE_EXT_UNIT", { conflicts: ["C0#T0"] });
});
