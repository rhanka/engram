import { expect, expectTypeOf, it } from "vitest";
import * as r from "../src/eval/judge-ext-reasons.js";
const triples = (rows: readonly r.ExtReasonRow<string, string>[]) => rows.map((row) => [row.reasonCode, row.acceptable, row.actionCategory]);
it("reason_inventory_closed", () => {
  expect(triples(r.CLASS_REASON_ROWS)).toEqual([
    ["CLASS_SUPPORTED", true, "ACTION_CLASS_CONFIRM"], ["CLASS_SUPPORTED_NORMALIZED", true, "ACTION_CLASS_CONFIRM"],
    ["CLASS_WRONG_TYPE", false, "ACTION_CLASS_RETYPE"], ["CLASS_WRONG_MENTION_ROLE", false, "ACTION_CLASS_REROLE"],
    ["CLASS_NOT_EVENT", false, "ACTION_CLASS_EXCLUDE"], ["CLASS_UNDECIDABLE", false, "ACTION_ABSTAIN_UNRESOLVED"],
  ]);
  expect(triples(r.EVENT_PAIR_REASON_ROWS)).toEqual([
    ["SAME_TRANSACTION", true, "ACTION_EQUIV_SAME_EVENT"], ["SAME_TRANSACTION_NORMALIZED", true, "ACTION_EQUIV_SAME_EVENT"],
    ["DISTINCT_TRANSACTION", false, "ACTION_EQUIV_DISTINCT_EVENT"], ["CONFLICTING_DESCRIPTION_SAME_TRANSACTION", false, "ACTION_EQUIV_CONFLICT"],
    ["EVENT_EQUIV_UNDECIDABLE", false, "ACTION_ABSTAIN_UNRESOLVED"],
  ]);
  expect(triples(r.FIELD_VALUE_REASON_ROWS)).toEqual([
    ["SAME_VALUE", true, "ACTION_FIELD_SAME_VALUE"], ["DIFFERENT_VALUE", false, "ACTION_FIELD_DIFFERENT_VALUE"],
    ["VALUE_NOT_SUPPORTED_FOR_TRANSACTION", false, "ACTION_FIELD_UNSUPPORTED"], ["UNDECIDABLE", false, "ACTION_ABSTAIN_UNRESOLVED"],
  ]);
  expect(triples(r.ABSENCE_REASON_ROWS)).toEqual([
    ["ABSENCE_SUPPORTED", true, "ACTION_ABSENCE_CONFIRM"], ["ABSENCE_CONTRADICTED", false, "ACTION_ABSENCE_REJECT"],
    ["ABSENCE_UNDECIDABLE", false, "ACTION_ABSTAIN_UNRESOLVED"],
  ]);
});
it("reason_tables_are_frozen", () => {
  expect(Object.isFrozen(r.REASON_ROWS_BY_KIND)).toBe(true);
  expect(Object.values(r.REASON_ROWS_BY_KIND).every((rows) => Object.isFrozen(rows) && rows.every((row) => Object.isFrozen(row)))).toBe(true);
  expect(Object.values(r.REASON_ROWS_BY_KIND)).toEqual([r.CLASS_REASON_ROWS, r.EVENT_PAIR_REASON_ROWS, r.FIELD_VALUE_REASON_ROWS, r.ABSENCE_REASON_ROWS]);
});
it("derived_unions_are_closed", () => {
  expectTypeOf<r.ExtReasonCode>().toEqualTypeOf<r.ClassReason | r.EventPairReason | r.FieldValueReason | r.AbsenceReason>();
  expectTypeOf<r.ExtActionCategory>().toEqualTypeOf<r.ClassAction | r.EventPairAction | r.FieldValueAction | r.AbsenceAction>();
  expectTypeOf<Extract<r.ExtReasonCode, "CLASS_UNDECIDABLE">>().toEqualTypeOf<"CLASS_UNDECIDABLE">();
  expectTypeOf<Extract<r.ExtActionCategory, "ACTION_ABSTAIN_UNRESOLVED">>().toEqualTypeOf<"ACTION_ABSTAIN_UNRESOLVED">();
  expectTypeOf<r.AbstainAction>().toEqualTypeOf<"ACTION_ABSTAIN_UNRESOLVED">();
});
