import { expect, expectTypeOf, it } from "vitest";
import * as r from "../src/eval/judge-ext-reasons.js";
const TABLES = { class: r.CLASS_REASON_ROWS, "event-pair": r.EVENT_PAIR_REASON_ROWS, "field-value": r.FIELD_VALUE_REASON_ROWS, absence: r.ABSENCE_REASON_ROWS };
type Triple = readonly [string, boolean, string];
type RowsOf<K extends keyof typeof TABLES> = (typeof r.REASON_ROWS_BY_KIND)[K][number];
const rowsOf = (triples: readonly Triple[]) => triples.map(([reasonCode, acceptable, actionCategory]) => ({ reasonCode, acceptable, actionCategory }));
const T = { class: [["CLASS_SUPPORTED", true, "ACTION_CLASS_CONFIRM"], ["CLASS_SUPPORTED_NORMALIZED", true, "ACTION_CLASS_CONFIRM"],
  ["CLASS_WRONG_TYPE", false, "ACTION_CLASS_RETYPE"], ["CLASS_WRONG_MENTION_ROLE", false, "ACTION_CLASS_REROLE"],
  ["CLASS_NOT_EVENT", false, "ACTION_CLASS_EXCLUDE"], ["CLASS_UNDECIDABLE", false, "ACTION_ABSTAIN_UNRESOLVED"]],
  "event-pair": [["SAME_TRANSACTION", true, "ACTION_EQUIV_SAME_EVENT"], ["SAME_TRANSACTION_NORMALIZED", true, "ACTION_EQUIV_SAME_EVENT"],
  ["DISTINCT_TRANSACTION", false, "ACTION_EQUIV_DISTINCT_EVENT"], ["CONFLICTING_DESCRIPTION_SAME_TRANSACTION", false, "ACTION_EQUIV_CONFLICT"],
  ["EVENT_EQUIV_UNDECIDABLE", false, "ACTION_ABSTAIN_UNRESOLVED"]],
  "field-value": [["SAME_VALUE", true, "ACTION_FIELD_SAME_VALUE"], ["DIFFERENT_VALUE", false, "ACTION_FIELD_DIFFERENT_VALUE"],
  ["VALUE_NOT_SUPPORTED_FOR_TRANSACTION", false, "ACTION_FIELD_UNSUPPORTED"], ["UNDECIDABLE", false, "ACTION_ABSTAIN_UNRESOLVED"]],
  absence: [["ABSENCE_SUPPORTED", true, "ACTION_ABSENCE_CONFIRM"], ["ABSENCE_CONTRADICTED", false, "ACTION_ABSENCE_REJECT"],
  ["ABSENCE_UNDECIDABLE", false, "ACTION_ABSTAIN_UNRESOLVED"]] } satisfies Record<keyof typeof TABLES, readonly Triple[]>;
it("reason_inventory_closed", () => {
  expect(r.REASON_ROWS_BY_KIND).toStrictEqual(Object.fromEntries(Object.entries(T).map(([kind, triples]) => [kind, rowsOf(triples)])));
});
it("reason_tables_are_frozen", () => {
  expect(Object.isFrozen(r.REASON_ROWS_BY_KIND)).toBe(true);
  expect(Object.values(r.REASON_ROWS_BY_KIND).every((rows) => Object.isFrozen(rows) && rows.every((row) => Object.isFrozen(row)))).toBe(true);
  expect(Object.entries(TABLES).map(([kind, rows]) => r.REASON_ROWS_BY_KIND[kind as keyof typeof TABLES] === rows)).toStrictEqual([true, true, true, true]);
});
it("derived_unions_are_closed", () => {
  type Pairs = { class: [r.ClassReason, r.ClassAction]; "event-pair": [r.EventPairReason, r.EventPairAction];
    "field-value": [r.FieldValueReason, r.FieldValueAction]; absence: [r.AbsenceReason, r.AbsenceAction] };
  type Projected = { [K in keyof typeof TABLES]: [RowsOf<K>["reasonCode"], RowsOf<K>["actionCategory"]] };
  expectTypeOf<Pairs>().toEqualTypeOf<Projected>();
  expectTypeOf<r.ExtReasonCode>().toEqualTypeOf<RowsOf<keyof typeof TABLES>["reasonCode"]>();
  expectTypeOf<r.ExtActionCategory>().toEqualTypeOf<RowsOf<keyof typeof TABLES>["actionCategory"]>();
  expectTypeOf<Extract<r.ExtReasonCode, "CLASS_UNDECIDABLE">>().toEqualTypeOf<"CLASS_UNDECIDABLE">();
  expectTypeOf<Extract<r.ExtActionCategory, "ACTION_ABSTAIN_UNRESOLVED">>().toEqualTypeOf<"ACTION_ABSTAIN_UNRESOLVED">();
  expectTypeOf<r.AbstainAction>().toEqualTypeOf<"ACTION_ABSTAIN_UNRESOLVED">();
});
