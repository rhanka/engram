// L13ba (SPEC §2.6, §5.5, §13.2): closed field-value algebra, amount validation and the registered codec interface. Inventories are registered inputs; no tenant currency or round list is pinned here.
// Every public parser is closed and never throws: hostile accessors, revoked proxies and structural fake Sets are refused as closed failures instead of escaping to the caller; genuine Sets are accepted by internal-slot brand check (cross-realm included) and membership consumes only the validated codec snapshot.
import type { AmountValue, FieldValue } from "./judge-ext-types.js";
export interface FieldCodec {
  readonly currencies: Set<string>;
  readonly roundLabels: Set<string>;
}
export type ExtFieldValueResult =
  | { readonly ok: true; readonly value: FieldValue }
  | { readonly ok: false; readonly reason: string };
export type ExtAmountResult =
  | { readonly ok: true; readonly value: AmountValue }
  | { readonly ok: false; readonly reason: string };
const CODEC_KEYS: readonly string[] = ["currencies", "roundLabels"]; const AMOUNT_KEYS: readonly string[] = ["value", "currency"];
const currencyPattern = /^[A-Z]{3}$/;
const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;
const isPlain = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const trimmed = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0 && value === value.trim();
const fail = (reason: string): { readonly ok: false; readonly reason: string } => ({ ok: false, reason: `eval-judge-ext-value: ${reason}` });
const okValue = (value: FieldValue): ExtFieldValueResult => ({ ok: true, value });
const okAmount = (amount: AmountValue): ExtAmountResult => ({ ok: true, value: Object.freeze({ ...amount }) });
const exactData = (value: unknown, keys: readonly string[]): Record<string, unknown> | undefined => {
  if (!isPlain(value)) { return undefined; }
  const own = Reflect.ownKeys(value); if (own.length !== keys.length || !keys.every((key) => own.includes(key))) { return undefined; }
  const out: Record<string, unknown> = {}; for (const key of keys) { const desc = Object.getOwnPropertyDescriptor(value, key); if (desc === undefined || !("value" in desc) || !desc.enumerable) { return undefined; } out[key] = desc.value; }
  return out;
};
const isGenuineSet = (value: unknown): value is Set<string> => { try { Set.prototype.has.call(value, ""); return true; } catch { return false; } };
const snapshotCodec = (value: unknown): FieldCodec | undefined => { const data = exactData(value, CODEC_KEYS); if (data === undefined || !isGenuineSet(data.currencies) || !isGenuineSet(data.roundLabels)) { return undefined; } const copySet = (set: Set<string>): Set<string> => { const copy = new Set<string>(); Set.prototype.forEach.call(set, (entry: string) => { copy.add(entry); }); return copy; }; return Object.freeze({ currencies: copySet(data.currencies), roundLabels: copySet(data.roundLabels) }); };
const codecReason = "registered field codec {currencies, roundLabels} inventories are required";
const hostileReason = "refused: hostile, revoked or throwing accessor";
const parseAmountWithSnapshot = (value: unknown, snapshot: FieldCodec): ExtAmountResult => {
  const data = exactData(value, AMOUNT_KEYS); if (data === undefined) { return fail("amount must be a closed {value, currency} object"); }
  const amount = data.value; const currency = data.currency;
  if (typeof amount !== "number" || !Number.isSafeInteger(amount) || amount < 0) { return fail("amount value must be a safe non-negative integer in base units"); }
  if (typeof currency !== "string" || !currencyPattern.test(currency)) { return fail("amount currency must match /^[A-Z]{3}$/"); }
  if (!Set.prototype.has.call(snapshot.currencies, currency)) { return fail("amount currency is not in the registered ISO-4217 inventory"); }
  return okAmount({ value: amount, currency });
};
export function parseAmountValue(value: unknown, codec: FieldCodec): ExtAmountResult {
  try {
    const snapshot = snapshotCodec(codec); if (snapshot === undefined) { return fail(codecReason); } return parseAmountWithSnapshot(value, snapshot);
  } catch { return fail(hostileReason); }
}
export function parseFieldValue(value: unknown, codec: FieldCodec): ExtFieldValueResult {
  try {
    const snapshot = snapshotCodec(codec); if (snapshot === undefined) { return fail(codecReason); }
    if (trimmed(value)) { return okValue(value); }
    if (typeof value === "boolean") { return okValue(value); }
    if (typeof value === "number" && Number.isFinite(value)) { return okValue(value); }
    if (isPlain(value)) { return parseAmountWithSnapshot(value, snapshot); }
    return fail("field value must be a canonical string, finite number, boolean or closed amount");
  } catch { return fail(hostileReason); }
}
export function parseFieldValueForPath(fieldPath: unknown, value: unknown, codec: FieldCodec): ExtFieldValueResult {
  try {
    const snapshot = snapshotCodec(codec); if (snapshot === undefined) { return fail(codecReason); }
    if (fieldPath === "buyer" || fieldPath === "investors[]") { if (trimmed(value)) { return okValue(value); }
      return fail("buyer and investors[] values must be canonical non-empty names"); }
    if (fieldPath === "raised_amount" || fieldPath === "valuation_amount") { return parseAmountWithSnapshot(value, snapshot); }
    if (fieldPath === "round") { if (trimmed(value) && Set.prototype.has.call(snapshot.roundLabels, value)) { return okValue(value); }
      return fail("round values must belong to the registered round-label inventory"); }
    if (fieldPath === "event_month") { if (trimmed(value) && monthPattern.test(value)) { return okValue(value); }
      return fail("event_month values must be canonical YYYY-MM with month 01-12"); }
    return fail("fieldPath must be buyer, raised_amount, valuation_amount, round, event_month or investors[]");
  } catch { return fail(hostileReason); }
}
