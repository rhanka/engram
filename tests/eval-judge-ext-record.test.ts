// L13bc (SPEC §4.6, §5.1-§5.2, §13.2): closed verdict records. The acceptable/reasonCode/actionCategory
// triple must be one complete row of the unit kind's table; the persisted judgeKey must recompute.
import { expect, it } from "vitest";
import { parseExtJudgeVerdictRecord } from "../src/eval/judge-ext-record.js";
import { extJudgeKey } from "../src/eval/judge-ext-key.js";
import { FIELD_VALUE_REASON_ROWS, REASON_ROWS_BY_KIND as R, type ExtReasonRow } from "../src/eval/judge-ext-reasons.js";
import type { ExtJudgeIdentity, ExtKeyUnit, ExtUnitKind } from "../src/eval/judge-ext-types.js";
const D = (c: string): string => c.repeat(64);
const unit = (extra: object): Record<string, unknown> => ({ sourceSha256: D("a"), cardDigest: D("b"), ...extra });
const classUnit = unit({ kind: "class", tx_locus_id: "C1#T2", eventType: "deal", itemDigest: D("c"), excerptDigest: D("d"), cardExcerptDigest: D("e") });
const pairUnit = unit({ kind: "event-pair", tx_locus_ids: ["C2#T3", "C1#T1"], itemsDigest: D("c"), excerptDigest: D("d"), cardExcerptDigest: D("e") });
const amount = (value: number): object => ({ value, currency: "EUR" });
const fieldUnit = unit({ kind: "field-value", fieldPath: "raised_amount", valueX: amount(1), valueY: amount(2),
  tx_locus_ids: ["C1#T1", "C2#T1"], quotesDigest: D("f"), excerptDigest: D("d"), cardExcerptDigest: D("e") });
const absenceUnit = unit({ kind: "absence", token: "t1", scope: "verified-region", regionDigest: D("c") });
const units: Record<ExtUnitKind, Record<string, unknown>> = { class: classUnit, "event-pair": pairUnit, "field-value": fieldUnit, absence: absenceUnit };
const judge: ExtJudgeIdentity = { model: "model-a", modelVersion: "1.2.3", promptDigest: D("8"), rubricVersion: "rubric-1" };
const rec = (u: Record<string, unknown>, row: ExtReasonRow<string, string>, j: ExtJudgeIdentity = judge): Record<string, unknown> =>
  ({ ...row, judgeKey: extJudgeKey(u as unknown as ExtKeyUnit, j), unit: u, judge: j, runRef: "run-1" });
const parse = (v: unknown) => parseExtJudgeVerdictRecord(v, { currencies: new Set(["EUR", "USD"]), roundLabels: new Set(["seed", "series-a"]) });
const goodClass = rec(classUnit, R.class[0]);
it("extension_reason_action_matrix", () => {
  for (const kind of Object.keys(units) as ExtUnitKind[]) {
    for (const row of R[kind]) { expect(parse(rec(units[kind], row)).ok).toBe(true); }
    for (const row of R[kind]) { expect(parse({ ...rec(units[kind], row), acceptable: !row.acceptable }).ok).toBe(false); }
  }
  const bad = [rec(classUnit, R["field-value"][0]), rec(fieldUnit, R.class[0]), rec(pairUnit, R.absence[0]),
    rec(absenceUnit, R["event-pair"][0]), { ...goodClass, actionCategory: "ACTION_CLASS_RETYPE" },
    { ...goodClass, actionCategory: "ACTION_NO_CHANGE" }, { ...goodClass, acceptable: "true" }, { ...goodClass, reasonCode: "CLASS_MAYBE" }];
  for (const b of bad) { expect(parse(b).ok).toBe(false); }
});
it("field_closed_four_outcomes", () => {
  expect(FIELD_VALUE_REASON_ROWS).toHaveLength(4);
  for (const row of FIELD_VALUE_REASON_ROWS) { expect(parse(rec(fieldUnit, row)).ok).toBe(true); }
  expect(parse({ ...rec(fieldUnit, FIELD_VALUE_REASON_ROWS[0]), acceptable: false }).ok).toBe(false);
});
it("extension_key_recomputed", () => {
  expect(parse(goodClass)).toEqual({ ok: true, record: goodClass });
  const bad = [{ ...goodClass, unit: { ...classUnit, eventType: "other" } }, { ...goodClass, judgeKey: D("0") },
    { ...rec(fieldUnit, R["field-value"][0]), unit: { ...fieldUnit, valueX: amount(0) } }];
  for (const b of bad) { expect(parse(b).ok).toBe(false); }
});
it("extension_optional_exact", () => {
  const noVersion: ExtJudgeIdentity = { model: "model-a", promptDigest: D("8"), rubricVersion: "rubric-1" };
  expect(parse(rec(classUnit, R.class[0], noVersion)).ok).toBe(true);
  const bad = [{ ...goodClass, judge: { ...judge, modelVersion: null } }, { ...goodClass, judge: { ...judge, modelVersion: "" } },
    { ...goodClass, judge: { ...judge, modelVersion: 7 } }, { ...goodClass, runRef: null }, { ...goodClass, acceptable: null },
    { ...goodClass, judgeKey: null }, { ...goodClass, reasonCode: null }];
  for (const b of bad) { expect(parse(b).ok).toBe(false); }
});
it("extension_closed_nested_keys", () => {
  expect(parse(goodClass).ok).toBe(true);
  const { actionCategory: _drop, ...missingAction } = goodClass;
  const bad = [null, undefined, [], "x", 7, { ...goodClass, extra: 1 }, { ...goodClass, judgeType: "J-CLASS" },
    { ...goodClass, judge: { ...judge, promptId: "prompt-1" } }, { ...goodClass, unit: { ...classUnit, extra: 1 } }, missingAction];
  for (const b of bad) { expect(parse(b).ok).toBe(false); }
});
