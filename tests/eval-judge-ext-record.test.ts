// L13bc (SPEC §4.6, §5.1-§5.2, §13.2): closed verdict records: one complete reason/action row per unit kind, recomputed judgeKey.
import { expect, it } from "vitest";
import { parseExtJudgeVerdictRecord } from "../src/eval/judge-ext-record.js";
import { extJudgeKey } from "../src/eval/judge-ext-key.js";
import { FIELD_VALUE_REASON_ROWS, REASON_ROWS_BY_KIND as R, type ExtReasonRow } from "../src/eval/judge-ext-reasons.js";
import type { ExtJudgeIdentity, ExtKeyUnit, ExtUnitKind } from "../src/eval/judge-ext-types.js";
type Row = readonly [string, boolean, string]; const D = (c: string): string => c.repeat(64);
const unit = (extra: object): Record<string, unknown> => ({ sourceSha256: D("a"), cardDigest: D("b"), ...extra });
const classUnit = unit({ kind: "class", tx_locus_id: "C1#T2", eventType: "deal", itemDigest: D("c"), excerptDigest: D("d"), cardExcerptDigest: D("e") });
const pairUnit = unit({ kind: "event-pair", tx_locus_ids: ["C2#T3", "C1#T1"], itemsDigest: D("c"), excerptDigest: D("d"), cardExcerptDigest: D("e") });
const fieldUnit = unit({ kind: "field-value", fieldPath: "raised_amount", valueX: { value: 1, currency: "EUR" },
  valueY: { value: 2, currency: "EUR" }, tx_locus_ids: ["C1#T1", "C2#T1"], quotesDigest: D("f"), excerptDigest: D("d"), cardExcerptDigest: D("e") });
const absenceUnit = unit({ kind: "absence", token: "t1", scope: "verified-region", regionDigest: D("c") });
const units: Record<ExtUnitKind, Record<string, unknown>> = { class: classUnit, "event-pair": pairUnit, "field-value": fieldUnit, absence: absenceUnit };
const judge: ExtJudgeIdentity = { model: "model-a", modelVersion: "1.2.3", promptDigest: D("8"), rubricVersion: "rubric-1" };
const CLASS_ROW: Row = ["CLASS_SUPPORTED", true, "ACTION_CLASS_CONFIRM"];
const FIELD_ROWS = [["SAME_VALUE", true, "ACTION_FIELD_SAME_VALUE"], ["DIFFERENT_VALUE", false, "ACTION_FIELD_DIFFERENT_VALUE"],
  ["VALUE_NOT_SUPPORTED_FOR_TRANSACTION", false, "ACTION_FIELD_UNSUPPORTED"], ["UNDECIDABLE", false, "ACTION_ABSTAIN_UNRESOLVED"]] as const;
const rec = (u: Record<string, unknown>, r: ExtReasonRow<string, string>, j: ExtJudgeIdentity = judge): Record<string, unknown> =>
  ({ ...r, judgeKey: extJudgeKey(u as unknown as ExtKeyUnit, j), unit: u, judge: j, runRef: "run-1" });
const parse = (v: unknown) => parseExtJudgeVerdictRecord(v, { currencies: new Set(["EUR", "USD"]), roundLabels: new Set(["seed", "series-a"]) });
const CLOSED = "record must be a closed {acceptable, reasonCode, actionCategory, judgeKey, unit, judge, runRef} object";
const UNREADABLE = "record must be plain readable JSON data", TRIPLE = "not a complete closed row", KEYS = "does not recompute";
const refuse = (v: unknown, part: string): void => { const r = parse(v); expect(r.ok ? "ok" : r.reason).toContain(part); };
const row = (t: Row) => ({ reasonCode: t[0], acceptable: t[1], actionCategory: t[2] }); const goodClass = rec(classUnit, row(CLASS_ROW));
it("extension_reason_action_matrix", () => {
  expect(Object.values(R).map((rows) => rows.length)).toEqual([6, 5, 4, 3]); expect(R.class[0]).toEqual(row(CLASS_ROW));
  refuse({ ...goodClass, actionCategory: "ACTION_NO_CHANGE" }, TRIPLE); refuse({ ...goodClass, reasonCode: "CLASS_MAYBE" }, TRIPLE);
  for (const kind of Object.keys(R) as ExtUnitKind[]) { for (const each of R[kind]) {
    expect(parse(rec(units[kind], each)).ok).toBe(true); refuse({ ...rec(units[kind], each), acceptable: !each.acceptable }, TRIPLE);
    const foreign = (Object.keys(R) as ExtUnitKind[]).find((candidate) => candidate !== kind)!;
    refuse({ ...rec(units[kind], each), reasonCode: R[foreign][0].reasonCode }, TRIPLE); refuse(rec(units[kind], R[foreign][0]), TRIPLE);
    refuse({ ...rec(units[kind], each), actionCategory: R[kind].find((c) => c.actionCategory !== each.actionCategory)!.actionCategory }, TRIPLE);
  } }
});
it("field_closed_four_outcomes", () => { expect(FIELD_VALUE_REASON_ROWS).toHaveLength(4); expect(FIELD_VALUE_REASON_ROWS).toEqual(FIELD_ROWS.map(row));
  for (const t of FIELD_ROWS) { expect(parse(rec(fieldUnit, row(t))).ok).toBe(true); }
  refuse({ ...rec(fieldUnit, row(FIELD_ROWS[0])), acceptable: false }, TRIPLE);
  refuse({ ...rec(fieldUnit, row(FIELD_ROWS[1])), acceptable: true }, TRIPLE);
});
it("extension_key_recomputed", () => { expect(parse(goodClass)).toEqual({ ok: true, record: goodClass });
  for (const bad of [{ ...goodClass, judge: { ...judge, modelVersion: "9.9.9" } }, { ...goodClass, judge: { ...judge, model: "model-b" } },
    { ...goodClass, unit: { ...classUnit, eventType: "other" } }, { ...goodClass, judgeKey: D("0") },
    { ...rec(fieldUnit, row(FIELD_ROWS[0])), unit: { ...fieldUnit, valueX: { value: 0, currency: "EUR" } } }]) { refuse(bad, KEYS); }
});
it("extension_optional_exact", () => { const noVersion: ExtJudgeIdentity = { model: "model-a", promptDigest: D("8"), rubricVersion: "rubric-1" };
  expect(parse(rec(classUnit, row(CLASS_ROW), noVersion))).toEqual({ ok: true, record: rec(classUnit, row(CLASS_ROW), noVersion) });
  for (const v of [null, "", 7, undefined, " 1.2.3 "]) { refuse({ ...goodClass, judge: { ...judge, modelVersion: v } }, "modelVersion"); }
  for (const v of [null, "", "   ", "run-1 "]) { refuse({ ...goodClass, runRef: v }, "runRef must be a trimmed non-empty string"); }
  for (const [m, v] of [["acceptable", "true"], ["acceptable", null], ["reasonCode", null],
    ["actionCategory", null], ["judgeKey", null]] as const) { refuse({ ...goodClass, [m]: v }, m); }
  refuse({ ...goodClass, judgeKey: D("A") }, "judgeKey must be 64 lowercase hexadecimal digits");
});
it("extension_closed_nested_keys", () => { const { actionCategory: _drop, ...noAction } = goodClass;
  for (const v of [null, undefined, [], "x", 7, { ...goodClass, extra: 1 }, { ...goodClass, judgeType: "J-CLASS" }, noAction]) { refuse(v, CLOSED); }
  refuse({ ...goodClass, judge: { ...judge, promptId: "prompt-1" } }, "promptId");
  refuse({ ...goodClass, unit: { ...classUnit, extra: 1 } }, "closed class members");
  const closedHostile = [Object.defineProperty({ ...goodClass }, "tenant", { value: "acme", enumerable: false }), { ...goodClass, [Symbol("tenant")]: "acme" }];
  const unreadable = [Object.defineProperty({ ...goodClass }, "acceptable", { get() { throw new Error("tenant"); }, enumerable: true }),
    new Proxy({}, { getPrototypeOf() { throw new Error("tenant"); } }),
    new Proxy({}, { getPrototypeOf: () => Object.prototype, ownKeys() { throw new Error("tenant"); } })];
  for (const v of closedHostile) { refuse(v, CLOSED); } for (const v of unreadable) { refuse(v, UNREADABLE); }
  expect(JSON.stringify([...closedHostile, ...unreadable].map(parse))).not.toContain("tenant");
});
