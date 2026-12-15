// L13bc (SPEC §4.6, §5.1-§5.2, §13.2): closed extension verdict-record parsing. The
// acceptable/reasonCode/actionCategory triple must equal one complete row of the unit kind's
// table (never the Cartesian product of the unions), and the persisted judgeKey must recompute
// from the parsed unit and judge. Unit checks delegate to L13bb, identity checks to L13ae. The
// whole parsing boundary is guarded: a hostile or throwing record yields one fixed refusal, never
// an exception, and no diagnostic echoes a refused member or value.
import { isDigest } from "../ontology-guardian/types.js";
import { parseExtJudgeIdentity } from "./judge-ext-identity.js";
import { extJudgeKey } from "./judge-ext-key.js";
import { REASON_ROWS_BY_KIND, type ExtActionCategory, type ExtReasonCode } from "./judge-ext-reasons.js";
import { parseExtKeyUnit } from "./judge-ext-unit.js";
import type { FieldCodec } from "./judge-ext-value.js";
import type { Digest, ExtJudgeIdentity, ExtKeyUnit, ExtUnitKind } from "./judge-ext-types.js";
export interface ExtModelVerdict {
  readonly acceptable: boolean;
  readonly reasonCode: ExtReasonCode;
  readonly actionCategory: ExtActionCategory;
}
export interface ExtJudgeVerdictRecord extends ExtModelVerdict {
  readonly judgeKey: Digest;
  readonly unit: ExtKeyUnit;
  readonly judge: ExtJudgeIdentity;
  readonly runRef: string;
}
export type ExtJudgeVerdictRecordResult =
  | { readonly ok: true; readonly record: ExtJudgeVerdictRecord }
  | { readonly ok: false; readonly reason: string };
const RECORD_KEYS: readonly string[] = ["acceptable", "reasonCode", "actionCategory", "judgeKey", "unit", "judge", "runRef"];
const isPlain = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const trimmed = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0 && value === value.trim();
const exactKeys = (value: object, keys: readonly string[]): boolean =>
  Reflect.ownKeys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
const fail = (reason: string): ExtJudgeVerdictRecordResult => ({ ok: false, reason: `eval-judge-ext-record: ${reason}` });
const ok = (record: ExtJudgeVerdictRecord): ExtJudgeVerdictRecordResult => ({ ok: true, record: Object.freeze(record) });
const UNREADABLE = "record must be plain readable JSON data";
export function parseExtModelVerdict(kind: ExtUnitKind, value: unknown): ExtModelVerdict | undefined {
  if (!isPlain(value) || !exactKeys(value, ["acceptable", "reasonCode", "actionCategory"])) { return undefined; }
  return REASON_ROWS_BY_KIND[kind].find((row) =>
    row.acceptable === value.acceptable && row.reasonCode === value.reasonCode && row.actionCategory === value.actionCategory);
}

const parseRecord = (value: unknown, codec: FieldCodec): ExtJudgeVerdictRecordResult => {
  if (!isPlain(value) || !exactKeys(value, RECORD_KEYS)) {
    return fail("record must be a closed {acceptable, reasonCode, actionCategory, judgeKey, unit, judge, runRef} object");
  }
  const acceptable = value.acceptable;
  const reasonCode = value.reasonCode;
  const actionCategory = value.actionCategory;
  const judgeKey = value.judgeKey;
  const runRef = value.runRef;
  if (typeof acceptable !== "boolean") { return fail("acceptable must be a boolean"); }
  if (!trimmed(reasonCode)) { return fail("reasonCode must be a trimmed non-empty string"); }
  if (!trimmed(actionCategory)) { return fail("actionCategory must be a trimmed non-empty string"); }
  if (!isDigest(judgeKey)) { return fail("judgeKey must be 64 lowercase hexadecimal digits"); }
  if (!trimmed(runRef)) { return fail("runRef must be a trimmed non-empty string"); }
  const parsedUnit = parseExtKeyUnit(value.unit, codec);
  if (!parsedUnit.ok) { return parsedUnit; }
  const parsedJudge = parseExtJudgeIdentity(value.judge);
  if (!parsedJudge.ok) { return parsedJudge; }
  if (parsedJudge.identity.modelVersion !== undefined && !trimmed(parsedJudge.identity.modelVersion)) { return fail("modelVersion must be trimmed"); }
  const row = parseExtModelVerdict(parsedUnit.unit.kind, { acceptable, reasonCode, actionCategory });
  if (!row) { return fail("verdict triple is not a complete closed row for the unit kind"); }
  const expected = extJudgeKey(parsedUnit.unit, parsedJudge.identity);
  if (expected !== judgeKey) { return fail("judgeKey does not recompute from the parsed unit and judge"); }
  return ok({ acceptable, reasonCode: row.reasonCode, actionCategory: row.actionCategory, judgeKey,
    unit: parsedUnit.unit, judge: parsedJudge.identity, runRef });
};
export function parseExtJudgeVerdictRecord(value: unknown, codec: FieldCodec): ExtJudgeVerdictRecordResult {
  try { return parseRecord(value, codec); } catch { return fail(UNREADABLE); }
}
