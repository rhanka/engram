// L13bb (SPEC §3.2, §5.5, §13.2): closed four-kind key-unit parsing. Only ascertainable field-value
// order is refused: JCS(valueX) must not exceed JCS(valueY); equal values tie-break on digested quotes.
import { expect, it } from "vitest";
import { parseExtKeyUnit } from "../src/eval/judge-ext-unit.js";
import type { FieldCodec } from "../src/eval/judge-ext-value.js";
const D = (c: string): string => c.repeat(64);
const codec: FieldCodec = { currencies: new Set(["EUR", "USD"]), roundLabels: new Set(["seed", "series-a"]) };
const unit = (extra: object): Record<string, unknown> => ({ sourceSha256: D("a"), cardDigest: D("b"), ...extra });
const classUnit = unit({ kind: "class", tx_locus_id: "C1#T2", eventType: "acquisition", itemDigest: D("c"), excerptDigest: D("d"), cardExcerptDigest: D("e") });
const pairUnit = unit({ kind: "event-pair", tx_locus_ids: ["C2#T3", "C1#T1"], itemsDigest: D("c"), excerptDigest: D("d"), cardExcerptDigest: D("e") });
const absenceUnit = unit({ kind: "absence", token: "token-1", scope: "verified-region", regionDigest: D("c") });
const missingDigest = unit({ kind: "class", tx_locus_id: "C1#T2", eventType: "acquisition", excerptDigest: D("d"), cardExcerptDigest: D("e") });
const fieldUnit = (valueX: unknown, valueY: unknown, fieldPath = "raised_amount", tx_locus_ids: unknown = ["C1#T1", "C2#T1"]) =>
  unit({ kind: "field-value", fieldPath, valueX, valueY, tx_locus_ids, quotesDigest: D("f"), excerptDigest: D("d"), cardExcerptDigest: D("e") });
const amount = (value: number): object => ({ value, currency: "EUR" });
it("extension_unit_closed", () => {
  for (const u of [classUnit, pairUnit, absenceUnit, { ...absenceUnit, scope: "whole-source" }, fieldUnit(amount(1), amount(2))]) {
    expect(parseExtKeyUnit(u, codec)).toEqual({ ok: true, unit: u });
  }
  for (const bad of [null, undefined, [], "x", 7, missingDigest, { ...classUnit, kind: "struct" }, { ...classUnit, extra: 1 },
    { ...absenceUnit, tx_locus_id: "C1#T1" }, { ...classUnit, sourceSha256: "zz" }, { ...classUnit, cardDigest: D("A") },
    { ...classUnit, tx_locus_id: "C02#T1" }, { ...classUnit, tx_locus_id: "c1#t1" }, { ...classUnit, eventType: "" },
    { ...pairUnit, tx_locus_ids: ["C1#T1"] }, { ...pairUnit, tx_locus_ids: ["C1#T1", "C1#T1", "C1#T1"] },
    { ...pairUnit, tx_locus_ids: "C1#T1" }, { ...pairUnit, tx_locus_ids: ["C1#T1", "bad"] }, { ...absenceUnit, scope: "whole" },
    { ...absenceUnit, token: " token" }, { ...absenceUnit, token: null }, fieldUnit(null, amount(2)),
    fieldUnit({ value: 1, currency: "EUR", extra: 1 }, amount(2)), fieldUnit(amount(-1), amount(2)),
    fieldUnit({ value: 1, currency: "GBP" }, amount(2)), fieldUnit({ value: 1, currency: "eur" }, amount(2)),
    fieldUnit(7, 8, "buyer"), fieldUnit(amount(1), amount(-1)), fieldUnit(amount(1), { value: 2, currency: "GBP" }),
    { ...fieldUnit(amount(1), amount(2)), fieldPath: "other" }]) {
    expect(parseExtKeyUnit(bad, codec).ok).toBe(false);
  }
  expect(parseExtKeyUnit(classUnit, { currencies: ["EUR"], roundLabels: ["seed"] } as unknown as FieldCodec).ok).toBe(false);
});
it("extension_field_order", () => {
  expect(parseExtKeyUnit(fieldUnit(amount(1), amount(2)), codec).ok).toBe(true);
  expect(parseExtKeyUnit(fieldUnit(amount(2), amount(1)), codec).ok).toBe(false);
  expect(parseExtKeyUnit(fieldUnit(amount(10), amount(2)), codec).ok).toBe(true);
  expect(parseExtKeyUnit(fieldUnit(amount(2), amount(10)), codec).ok).toBe(false);
  expect(parseExtKeyUnit(fieldUnit("alpha", "zeta", "buyer"), codec).ok).toBe(true);
  expect(parseExtKeyUnit(fieldUnit("zeta", "alpha", "buyer"), codec).ok).toBe(false);
  expect(parseExtKeyUnit(fieldUnit(amount(1), amount(1), "raised_amount", ["C2#T1", "C1#T1"]), codec).ok).toBe(true);
  expect(parseExtKeyUnit(fieldUnit(amount(1), amount(1), "raised_amount", ["C1#T1", "C2#T1"]), codec).ok).toBe(true);
});
