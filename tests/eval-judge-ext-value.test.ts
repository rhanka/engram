// L13ba (SPEC §2.6, §5.5, §13.2): closed field values, safe-integer base-unit amounts,
// registered ISO-4217 currencies and field-path codec narrowing. The inventories below are
// test registrations only; no currency or round list is pinned in the production module.
import { describe, expect, it } from "vitest";
import { parseAmountValue, parseFieldValue, parseFieldValueForPath, type FieldCodec } from "../src/eval/judge-ext-value.js";
const codec: FieldCodec = { currencies: new Set(["EUR", "USD"]), roundLabels: new Set(["seed", "series-a"]) };
const noInventory: FieldCodec = { currencies: new Set<string>(), roundLabels: new Set<string>() };
const laxCurrency: FieldCodec = { currencies: new Set(["eur"]), roundLabels: new Set<string>() };
const arrayCodec = { currencies: ["EUR"], roundLabels: ["seed"] } as unknown as FieldCodec;
describe("eval judge extension field values (L13ba, SPEC §2.6)", () => {
  it("extension_field_values_closed", () => {
    for (const value of ["Acme", 1.5, true, { value: 1, currency: "EUR" }]) { expect(parseFieldValue(value, codec).ok).toBe(true); }
    for (const value of [null, undefined, [], ["x"], {}, "", " x"]) { expect(parseFieldValue(value, codec).ok).toBe(false); }
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, BigInt(1)]) { expect(parseFieldValue(value, codec).ok).toBe(false); }
    for (const value of [{ value: 1 }, { currency: "EUR" }]) { expect(parseFieldValue(value, codec).ok).toBe(false); }
    for (const value of [{ value: 1, currency: "EUR", extra: 1 }, { value: "1", currency: "EUR" }, new Date(0)]) {
      expect(parseFieldValue(value, codec).ok).toBe(false);
    }
    const amount = { value: 1, currency: "EUR" };
    const parsed = parseAmountValue(amount, codec);
    expect(parsed).toEqual({ ok: true, value: { value: 1, currency: "EUR" } });
    expect(parsed.ok && parsed.value !== amount).toBe(true);
    expect(parseFieldValue(amount, arrayCodec).ok).toBe(false);
  });
  it("amount_safe_integer_base_units", () => {
    for (const value of [0, 1, Number.MAX_SAFE_INTEGER]) { expect(parseAmountValue({ value, currency: "EUR" }, codec).ok).toBe(true); }
    for (const value of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) { expect(parseAmountValue({ value, currency: "EUR" }, codec).ok).toBe(false); }
    expect(parseAmountValue({ value: Number.MAX_SAFE_INTEGER + 1, currency: "EUR" }, codec).ok).toBe(false);
    expect(parseAmountValue({ value: -0, currency: "EUR" }, codec).ok).toBe(false);
    expect(parseAmountValue({ value: 1, currency: "EUR" }, arrayCodec).ok).toBe(false);
    expect(parseAmountValue(null, codec).ok).toBe(false);
  });
  it("amount_currency_closed", () => {
    for (const currency of ["EUR", "USD"]) { expect(parseAmountValue({ value: 1, currency }, codec).ok).toBe(true); }
    for (const currency of ["eur", "EU", "EURO", "E1R", "", " EUR"]) { expect(parseAmountValue({ value: 1, currency }, codec).ok).toBe(false); }
    expect(parseAmountValue({ value: 1, currency: "GBP" }, codec).ok).toBe(false);
    expect(parseAmountValue({ value: 1, currency: "eur" }, laxCurrency).ok).toBe(false);
    expect(parseAmountValue({ value: 1, currency: "EUR" }, noInventory).ok).toBe(false);
    expect(parseAmountValue({ value: 1, currency: 7 }, codec).ok).toBe(false);
  });
  it("field_path_codec_narrowing", () => {
    for (const fieldPath of ["buyer", "investors[]"]) { expect(parseFieldValueForPath(fieldPath, "Fund X", codec).ok).toBe(true); }
    for (const fieldPath of ["buyer", "investors[]"]) { expect(parseFieldValueForPath(fieldPath, " Fund X", codec).ok).toBe(false); }
    for (const fieldPath of ["buyer", "investors[]"]) { expect(parseFieldValueForPath(fieldPath, 7, codec).ok).toBe(false); }
    for (const fieldPath of ["raised_amount", "valuation_amount"]) {
      expect(parseFieldValueForPath(fieldPath, { value: 1, currency: "EUR" }, codec).ok).toBe(true);
    }
    for (const fieldPath of ["raised_amount", "valuation_amount"]) { expect(parseFieldValueForPath(fieldPath, "EUR 1", codec).ok).toBe(false); }
    expect(parseFieldValueForPath("round", "seed", codec).ok).toBe(true);
    for (const label of ["series-b", " seed", ""]) { expect(parseFieldValueForPath("round", label, codec).ok).toBe(false); }
    for (const month of ["2026-12", "0001-01"]) { expect(parseFieldValueForPath("event_month", month, codec).ok).toBe(true); }
    for (const month of ["2026-00", "2026-13", "2026-1", "26-01", "2026-01-01"]) { expect(parseFieldValueForPath("event_month", month, codec).ok).toBe(false); }
    for (const fieldPath of ["other", "", null]) { expect(parseFieldValueForPath(fieldPath, "x", codec).ok).toBe(false); }
  });
});
