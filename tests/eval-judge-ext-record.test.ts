import { expect, it } from "vitest";
import { parseExtJudgeVerdictRecord } from "../src/eval/judge-ext-record.js";
import { extJudgeKey } from "../src/eval/judge-ext-key.js";
import { FIELD_VALUE_REASON_ROWS, REASON_ROWS_BY_KIND as R, type ExtReasonRow } from "../src/eval/judge-ext-reasons.js";
import type { ExtJudgeIdentity, ExtKeyUnit, ExtUnitKind } from "../src/eval/judge-ext-types.js";
type Row = readonly [string, boolean, string]; const D = (c: string): string => c.repeat(64); const row = (t: Row) => ({ reasonCode: t[0], acceptable: t[1], actionCategory: t[2] });
const unit = (extra: object): Record<string, unknown> => ({ sourceSha256: D("a"), cardDigest: D("b"), ...extra });
const classUnit = unit({ kind: "class", tx_locus_id: "C1#T2", eventType: "deal", itemDigest: D("c"), excerptDigest: D("d"), cardExcerptDigest: D("e") });
const fieldUnit = unit({ kind: "field-value", fieldPath: "raised_amount", valueX: { value: 1, currency: "EUR" }, valueY: { value: 2, currency: "EUR" }, tx_locus_ids: ["C1#T1", "C2#T1"], quotesDigest: D("f"), excerptDigest: D("d"), cardExcerptDigest: D("e") });
const units: Record<ExtUnitKind, Record<string, unknown>> = { class: classUnit, "event-pair": unit({ kind: "event-pair", tx_locus_ids: ["C2#T3", "C1#T1"], itemsDigest: D("c"), excerptDigest: D("d"), cardExcerptDigest: D("e") }), "field-value": fieldUnit, absence: unit({ kind: "absence", token: "t1", scope: "verified-region", regionDigest: D("c") }) };
const judge: ExtJudgeIdentity = { model: "model-a", modelVersion: "1.2.3", promptDigest: D("8"), rubricVersion: "rubric-1" };
const FIELD_ROWS = [["SAME_VALUE", true, "ACTION_FIELD_SAME_VALUE"], ["DIFFERENT_VALUE", false, "ACTION_FIELD_DIFFERENT_VALUE"], ["VALUE_NOT_SUPPORTED_FOR_TRANSACTION", false, "ACTION_FIELD_UNSUPPORTED"], ["UNDECIDABLE", false, "ACTION_ABSTAIN_UNRESOLVED"]] as const;
const rec = (u: Record<string, unknown>, r: ExtReasonRow<string, string>, j: ExtJudgeIdentity = judge): Record<string, unknown> => ({ ...r, judgeKey: extJudgeKey(u as unknown as ExtKeyUnit, j), unit: u, judge: j, runRef: "run-1" });
const parse = (v: unknown) => parseExtJudgeVerdictRecord(v, { currencies: new Set(["EUR", "USD"]), roundLabels: new Set(["seed", "series-a"]) });
// The unit parser (L13bb) refuses unit accessors and undeclared unit members first; its refusal is delegated as is.
const UNIT_PREFIX = "eval-judge-ext-unit: ", UNIT_PLAIN = "unit must be a plain object";
const CLOSED = "record must be a closed {acceptable, reasonCode, actionCategory, judgeKey, unit, judge, runRef} object";
const UNREADABLE = "record must be plain readable JSON data", TRIPLE = "verdict triple is not a complete closed row for the unit kind", KEYS = "judgeKey does not recompute from the parsed unit and judge";
const refuse = (v: unknown, reason: string, prefix = "eval-judge-ext-record: "): void => { const result = parse(v); expect(result).toEqual({ ok: false, reason: prefix + reason });
  const diagnostic = JSON.stringify(result); expect(diagnostic).not.toContain("tenant"); expect(diagnostic).not.toContain("acme"); };
const CLASS_ROW: Row = ["CLASS_SUPPORTED", true, "ACTION_CLASS_CONFIRM"]; const goodClass = rec(classUnit, row(CLASS_ROW));
const hidden = (v: object, k: string): object => Object.defineProperty(v, k, { value: "acme", enumerable: false });
const alternating = (key: "unit" | "judge", first: object, second: object, record = goodClass): object => { let reads = 0;
  return Object.defineProperty({ ...record }, key, { get: () => reads++ % 2 === 0 ? first : second }); };
it("extension_reason_action_matrix", () => {
  expect(Object.values(R).map((rows) => rows.length)).toEqual([6, 5, 4, 3]); expect(R.class[0]).toEqual(row(CLASS_ROW));
  refuse({ ...goodClass, actionCategory: "ACTION_NO_CHANGE" }, TRIPLE); refuse({ ...goodClass, reasonCode: "CLASS_MAYBE" }, TRIPLE);
  for (const kind of Object.keys(R) as ExtUnitKind[]) { const foreign = (Object.keys(R) as ExtUnitKind[]).find((candidate) => candidate !== kind)!; for (const each of R[kind]) {
    expect(parse(rec(units[kind], each)).ok).toBe(true); refuse({ ...rec(units[kind], each), acceptable: !each.acceptable }, TRIPLE);
    refuse({ ...rec(units[kind], each), reasonCode: R[foreign][0].reasonCode }, TRIPLE); refuse(rec(units[kind], R[foreign][0]), TRIPLE);
    refuse({ ...rec(units[kind], each), actionCategory: R[kind].find((c) => c.actionCategory !== each.actionCategory)!.actionCategory }, TRIPLE);
  } } });
it("field_closed_four_outcomes", () => { expect(FIELD_VALUE_REASON_ROWS).toHaveLength(4); expect(FIELD_VALUE_REASON_ROWS).toEqual(FIELD_ROWS.map(row));
  for (const t of FIELD_ROWS) { expect(parse(rec(fieldUnit, row(t))).ok).toBe(true); }
  refuse({ ...rec(fieldUnit, row(FIELD_ROWS[0])), acceptable: false }, TRIPLE); refuse({ ...rec(fieldUnit, row(FIELD_ROWS[1])), acceptable: true }, TRIPLE); });
it("extension_key_recomputed", () => { expect(parse(goodClass)).toEqual({ ok: true, record: goodClass });
  for (const bad of [{ ...goodClass, judge: { ...judge, modelVersion: "9.9.9" } }, { ...goodClass, judge: { ...judge, model: "model-b" } },
    { ...goodClass, unit: { ...classUnit, eventType: "other" } }, { ...goodClass, judgeKey: D("0") },
    { ...rec(fieldUnit, row(FIELD_ROWS[0])), unit: { ...fieldUnit, valueX: { value: 0, currency: "EUR" } } }]) { refuse(bad, KEYS); } });
it("extension_optional_exact", () => { const noVersion: ExtJudgeIdentity = { model: "model-a", promptDigest: D("8"), rubricVersion: "rubric-1" };
  expect(parse(rec(classUnit, row(CLASS_ROW), noVersion))).toEqual({ ok: true, record: rec(classUnit, row(CLASS_ROW), noVersion) });
  for (const v of [null, "", 7, undefined, " 1.2.3 "]) { refuse({ ...goodClass, judge: { ...judge, modelVersion: v } }, "judge identity modelVersion must be a trimmed non-empty string: null is refused", "eval-judge-ext-identity: "); }
  for (const v of [null, "", "   ", "run-1 "]) { refuse({ ...goodClass, runRef: v }, "runRef must be a trimmed non-empty string"); }
  for (const [m, v, why] of [["acceptable", "true", "acceptable must be a boolean"], ["acceptable", null, "acceptable must be a boolean"], ["reasonCode", null, "reasonCode must be a trimmed non-empty string"],
    ["actionCategory", null, "actionCategory must be a trimmed non-empty string"], ["judgeKey", null, "judgeKey must be 64 lowercase hexadecimal digits"]] as const) { refuse({ ...goodClass, [m]: v }, why); }
  refuse({ ...goodClass, judgeKey: D("A") }, "judgeKey must be 64 lowercase hexadecimal digits"); });
it("extension_closed_nested_keys", () => { const { actionCategory: _drop, ...noAction } = goodClass;
  for (const v of [null, undefined, [], "x", 7, { ...goodClass, extra: 1 }, { ...goodClass, judgeType: "J-CLASS" }, noAction, hidden({ ...goodClass }, "tenant"), { ...goodClass, [Symbol("tenant")]: "acme" }]) { refuse(v, CLOSED); }
  for (const v of [Object.defineProperty({ ...goodClass }, "acceptable", { get() { throw new Error("tenant"); }, enumerable: true }),
    new Proxy({}, { getPrototypeOf() { throw new Error("tenant"); } }), new Proxy({}, { getPrototypeOf: () => Object.prototype, ownKeys() { throw new Error("tenant"); } }),
    ]) { refuse(v, UNREADABLE); }
  refuse({ ...goodClass, unit: Object.defineProperty({ ...classUnit }, "eventType", { get() { throw new Error("acme"); }, enumerable: true }) }, UNIT_PLAIN, UNIT_PREFIX); });
it.each([["unit", classUnit], ["judge", judge]] as const)("r3_alternating_%s_getter", (key, clean) => {
  for (const extra of [hidden({ ...clean }, "tenant"), { ...clean, [Symbol("tenant")]: "acme" }]) {
    for (const v of [{ ...goodClass, [key]: extra }, alternating(key, extra, clean)]) { if (key === "unit") { refuse(v, UNIT_PLAIN, UNIT_PREFIX); } else { refuse(v, `${key} must have no undeclared own members`); } } } });
it("r3_delegated_refusals", () => { const badJudge = { ...goodClass, judge: { ...judge, promptId: "tenant" } };
  refuse({ ...goodClass, unit: { ...classUnit, tenant: "acme" } }, "class unit must have exactly the closed class members", "eval-judge-ext-unit: ");
  for (const v of [badJudge, alternating("unit", classUnit, hidden({ ...classUnit }, "tenant"), badJudge)]) { refuse(v, "judge identity must be closed {model, modelVersion, promptDigest, rubricVersion}: promptId is registration-only", "eval-judge-ext-identity: "); } });
