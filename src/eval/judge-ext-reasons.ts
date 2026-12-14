// L13ac (SPEC §4, §4.6): the four closed reason/action tables of the v1.1 judge extension and the
// unions they derive. Each unit kind owns exactly one table, and every row is a complete
// {reasonCode, acceptable, actionCategory} triple frozen at construction. The runtime contract is
// that set of complete rows, never the Cartesian product of the derived unions: the record parser
// (L13b) validates the whole triple against the applicable kind, so a reason code can never borrow
// another row's boolean or action category. `acceptable` is a function of `actionCategory`
// (SPEC §4.1) by construction of the rows below; boolean disagreement therefore implies category
// disagreement. No resolution, analysis or repair lives here: pure data, no port, no clock.
import type { ExtUnitKind } from "./judge-ext-types.js";

export const ABSTAIN_ACTION = "ACTION_ABSTAIN_UNRESOLVED";
export type AbstainAction = typeof ABSTAIN_ACTION;

export interface ExtReasonRow<R extends string, A extends string> {
  readonly reasonCode: R;
  readonly acceptable: boolean;
  readonly actionCategory: A;
}

const frozenRows = <T extends readonly object[]>(rows: T): T => {
  for (const row of rows) {
    Object.freeze(row);
  }
  return Object.freeze(rows) as T;
};

export const CLASS_REASON_ROWS = frozenRows([
  { reasonCode: "CLASS_SUPPORTED", acceptable: true, actionCategory: "ACTION_CLASS_CONFIRM" },
  { reasonCode: "CLASS_SUPPORTED_NORMALIZED", acceptable: true, actionCategory: "ACTION_CLASS_CONFIRM" },
  { reasonCode: "CLASS_WRONG_TYPE", acceptable: false, actionCategory: "ACTION_CLASS_RETYPE" },
  { reasonCode: "CLASS_WRONG_MENTION_ROLE", acceptable: false, actionCategory: "ACTION_CLASS_REROLE" },
  { reasonCode: "CLASS_NOT_EVENT", acceptable: false, actionCategory: "ACTION_CLASS_EXCLUDE" },
  { reasonCode: "CLASS_UNDECIDABLE", acceptable: false, actionCategory: ABSTAIN_ACTION },
] as const);

export const EVENT_PAIR_REASON_ROWS = frozenRows([
  { reasonCode: "SAME_TRANSACTION", acceptable: true, actionCategory: "ACTION_EQUIV_SAME_EVENT" },
  { reasonCode: "SAME_TRANSACTION_NORMALIZED", acceptable: true, actionCategory: "ACTION_EQUIV_SAME_EVENT" },
  { reasonCode: "DISTINCT_TRANSACTION", acceptable: false, actionCategory: "ACTION_EQUIV_DISTINCT_EVENT" },
  { reasonCode: "CONFLICTING_DESCRIPTION_SAME_TRANSACTION", acceptable: false, actionCategory: "ACTION_EQUIV_CONFLICT" },
  { reasonCode: "EVENT_EQUIV_UNDECIDABLE", acceptable: false, actionCategory: ABSTAIN_ACTION },
] as const);

export const FIELD_VALUE_REASON_ROWS = frozenRows([
  { reasonCode: "SAME_VALUE", acceptable: true, actionCategory: "ACTION_FIELD_SAME_VALUE" },
  { reasonCode: "DIFFERENT_VALUE", acceptable: false, actionCategory: "ACTION_FIELD_DIFFERENT_VALUE" },
  { reasonCode: "VALUE_NOT_SUPPORTED_FOR_TRANSACTION", acceptable: false, actionCategory: "ACTION_FIELD_UNSUPPORTED" },
  { reasonCode: "UNDECIDABLE", acceptable: false, actionCategory: ABSTAIN_ACTION },
] as const);

export const ABSENCE_REASON_ROWS = frozenRows([
  { reasonCode: "ABSENCE_SUPPORTED", acceptable: true, actionCategory: "ACTION_ABSENCE_CONFIRM" },
  { reasonCode: "ABSENCE_CONTRADICTED", acceptable: false, actionCategory: "ACTION_ABSENCE_REJECT" },
  { reasonCode: "ABSENCE_UNDECIDABLE", acceptable: false, actionCategory: ABSTAIN_ACTION },
] as const);

export type ClassReason = (typeof CLASS_REASON_ROWS)[number]["reasonCode"];
export type ClassAction = (typeof CLASS_REASON_ROWS)[number]["actionCategory"];
export type EventPairReason = (typeof EVENT_PAIR_REASON_ROWS)[number]["reasonCode"];
export type EventPairAction = (typeof EVENT_PAIR_REASON_ROWS)[number]["actionCategory"];
export type FieldValueReason = (typeof FIELD_VALUE_REASON_ROWS)[number]["reasonCode"];
export type FieldValueAction = (typeof FIELD_VALUE_REASON_ROWS)[number]["actionCategory"];
export type AbsenceReason = (typeof ABSENCE_REASON_ROWS)[number]["reasonCode"];
export type AbsenceAction = (typeof ABSENCE_REASON_ROWS)[number]["actionCategory"];
export type ExtReasonCode = ClassReason | EventPairReason | FieldValueReason | AbsenceReason;
export type ExtActionCategory = ClassAction | EventPairAction | FieldValueAction | AbsenceAction;

export const REASON_ROWS_BY_KIND = Object.freeze({
  class: CLASS_REASON_ROWS,
  "event-pair": EVENT_PAIR_REASON_ROWS,
  "field-value": FIELD_VALUE_REASON_ROWS,
  absence: ABSENCE_REASON_ROWS,
} satisfies Record<ExtUnitKind, readonly ExtReasonRow<string, string>[]>);
