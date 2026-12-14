// L13ba (SPEC §2.6, §5.5, §13.2): closed field-value algebra, amount validation and the
// registered codec interface. Currency and round-label inventories are registered inputs
// (a versioned configuration supplies them); no tenant list is pinned in this module.
import type { AmountValue, FieldValue } from "./judge-ext-types.js";
export interface FieldCodec {
  readonly currencies: ReadonlySet<string>;
  readonly roundLabels: ReadonlySet<string>;
}
export type ExtFieldValueResult =
  | { readonly ok: true; readonly value: FieldValue }
  | { readonly ok: false; readonly reason: string };
export type ExtAmountResult =
  | { readonly ok: true; readonly value: AmountValue }
  | { readonly ok: false; readonly reason: string };
const CODEC_KEYS: readonly string[] = ["currencies", "roundLabels"];
const AMOUNT_KEYS: readonly string[] = ["value", "currency"];
const currencyPattern = /^[A-Z]{3}$/;
const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;
const isPlain = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const trimmed = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0 && value === value.trim();
const exactKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean =>
  Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
const fail = (reason: string): { readonly ok: false; readonly reason: string } => ({ ok: false, reason: `eval-judge-ext-value: ${reason}` });
const okValue = (value: FieldValue): ExtFieldValueResult => ({ ok: true, value });
const okAmount = (amount: AmountValue): ExtAmountResult => ({ ok: true, value: Object.freeze({ ...amount }) });
const isCodec = (value: unknown): value is FieldCodec =>
  isPlain(value) && exactKeys(value, CODEC_KEYS) && value.currencies instanceof Set && value.roundLabels instanceof Set;
const codecReason = "registered field codec {currencies, roundLabels} inventories are required";
export function parseAmountValue(value: unknown, codec: FieldCodec): ExtAmountResult {
  if (!isCodec(codec)) { return fail(codecReason); }
  if (!isPlain(value) || !exactKeys(value, AMOUNT_KEYS)) { return fail("amount must be a closed {value, currency} object"); }
  const amount = value.value;
  const currency = value.currency;
  if (typeof amount !== "number" || !Number.isSafeInteger(amount) || amount < 0 || Object.is(amount, -0)) {
    return fail("amount value must be a safe non-negative integer in base units");
  }
  if (typeof currency !== "string" || !currencyPattern.test(currency)) { return fail("amount currency must match /^[A-Z]{3}$/"); }
  if (!codec.currencies.has(currency)) { return fail("amount currency is not in the registered ISO-4217 inventory"); }
  return okAmount({ value: amount, currency });
}
export function parseFieldValue(value: unknown, codec: FieldCodec): ExtFieldValueResult {
  if (!isCodec(codec)) { return fail(codecReason); }
  if (trimmed(value)) { return okValue(value); }
  if (typeof value === "boolean") { return okValue(value); }
  if (typeof value === "number" && Number.isFinite(value)) { return okValue(value); }
  if (isPlain(value)) { return parseAmountValue(value, codec); }
  return fail("field value must be a canonical string, finite number, boolean or closed amount");
}
export function parseFieldValueForPath(fieldPath: unknown, value: unknown, codec: FieldCodec): ExtFieldValueResult {
  if (!isCodec(codec)) { return fail(codecReason); }
  if (fieldPath === "buyer" || fieldPath === "investors[]") {
    if (trimmed(value)) { return okValue(value); }
    return fail("buyer and investors[] values must be canonical non-empty names");
  }
  if (fieldPath === "raised_amount" || fieldPath === "valuation_amount") {
    return parseAmountValue(value, codec);
  }
  if (fieldPath === "round") {
    if (trimmed(value) && codec.roundLabels.has(value)) { return okValue(value); }
    return fail("round values must belong to the registered round-label inventory");
  }
  if (fieldPath === "event_month") {
    if (trimmed(value) && monthPattern.test(value)) { return okValue(value); }
    return fail("event_month values must be canonical YYYY-MM with month 01-12");
  }
  return fail("fieldPath must be buyer, raised_amount, valuation_amount, round, event_month or investors[]");
}
