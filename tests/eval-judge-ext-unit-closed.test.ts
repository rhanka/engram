// L13bb fixr1: parseExtKeyUnit never throws and rejects hidden own keys, accessors,
// decorated/subclassed/sparse pair arrays and double-read slots (descriptor snapshot).
import { expect, it } from "vitest";
import { parseExtKeyUnit } from "../src/eval/judge-ext-unit.js";
import type { FieldCodec } from "../src/eval/judge-ext-value.js";
const D = (c: string): string => c.repeat(64);
const codec: FieldCodec = { currencies: new Set(["EUR", "USD"]), roundLabels: new Set(["seed", "series-a"]) };
const unit = (extra: object): Record<string, unknown> => ({ sourceSha256: D("a"), cardDigest: D("b"), ...extra });
const classUnit = unit({ kind: "class", tx_locus_id: "C1#T2", eventType: "acquisition", itemDigest: D("c"), excerptDigest: D("d"), cardExcerptDigest: D("e") });
const pairUnit = unit({ kind: "event-pair", tx_locus_ids: ["C2#T3", "C1#T1"], itemsDigest: D("c"), excerptDigest: D("d"), cardExcerptDigest: D("e") });
const absenceUnit = unit({ kind: "absence", token: "token-1", scope: "verified-region", regionDigest: D("c") });
const fieldUnit = (valueX: unknown, valueY: unknown, tx: unknown = ["C1#T1", "C2#T1"]) =>
  unit({ kind: "field-value", fieldPath: "raised_amount", valueX, valueY, tx_locus_ids: tx,
    quotesDigest: D("f"), excerptDigest: D("d"), cardExcerptDigest: D("e") });
const amount = (value: number): object => ({ value, currency: "EUR" });
const revokedProxy = (target: object): object => {
  const r = Proxy.revocable(target, {});
  r.revoke();
  return r.proxy;
};
const withThrowingGetter = (base: Record<string, unknown>, key: string): Record<string, unknown> => {
  const copy = { ...base };
  Object.defineProperty(copy, key, { enumerable: true, configurable: true, get: () => { throw new Error("boom"); } });
  return copy;
};
const withHiddenExtra = (base: Record<string, unknown>): Record<string, unknown> => {
  const copy = { ...base };
  Object.defineProperty(copy, "extra", { value: 1 });
  return copy;
};
const withAccessor = (base: Record<string, unknown>, key: string, value: unknown): Record<string, unknown> => {
  const copy = { ...base };
  Object.defineProperty(copy, key, { enumerable: true, configurable: true, get: () => value });
  return copy;
};
const accessorPair = (): string[] => {
  let reads = 0;
  const pair: string[] = ["C1#T1", "C2#T1"];
  Object.defineProperty(pair, "0", { enumerable: true, configurable: true, get: () => (++reads === 1 ? "C1#T1" : "BAD") });
  return pair;
};
const throwingPair = (): string[] => {
  const pair: string[] = ["C1#T1", "C2#T1"];
  Object.defineProperty(pair, "0", { enumerable: true, configurable: true, get: () => { throw new Error("boom"); } });
  return pair;
};
const subclassPair = (): string[] => new (class extends Array<string> {})("C1#T1", "C2#T1");
const sparsePair = (): string[] => {
  const pair: string[] = [];
  pair.length = 2;
  pair[1] = "C2#T1";
  return pair;
};
const symbolAmount = (): Record<string, unknown> => ({ ...(amount(2) as object), [Symbol("x")]: 1 });
const withJsonProtoKey = (base: object, protoValue: string): Record<string, unknown> => {
  const text = JSON.stringify(base).slice(0, -1);
  return JSON.parse(`${text},"__proto__":${protoValue}}`) as Record<string, unknown>;
};
const protoCodec = (protoValue: string): FieldCodec => {
  const parsed = JSON.parse(`{"__proto__":${protoValue}}`) as Record<string, unknown>;
  return Object.assign(parsed, {
    currencies: codec.currencies,
    roundLabels: codec.roundLabels,
  }) as unknown as FieldCodec;
};
it("extension_unit_never_throws", () => {
  const badUnits: unknown[] = [revokedProxy({}), withThrowingGetter(classUnit, "sourceSha256"), withThrowingGetter(classUnit, "kind"),
    { ...pairUnit, tx_locus_ids: throwingPair() }, { ...classUnit, eventType: undefined }];
  for (const bad of badUnits) {
    expect(() => parseExtKeyUnit(bad, codec)).not.toThrow();
    expect(parseExtKeyUnit(bad, codec).ok).toBe(false);
  }
  const badCodecs: unknown[] = [revokedProxy({}), withThrowingGetter(codec as unknown as Record<string, unknown>, "currencies"),
    withThrowingGetter(codec as unknown as Record<string, unknown>, "roundLabels")];
  for (const badCodec of badCodecs) {
    expect(() => parseExtKeyUnit(classUnit, badCodec as FieldCodec)).not.toThrow();
    expect(parseExtKeyUnit(classUnit, badCodec as FieldCodec).ok).toBe(false);
  }
  expect(() => parseExtKeyUnit(fieldUnit(withThrowingGetter(amount(1) as Record<string, unknown>, "value"), amount(2)), codec)).not.toThrow();
  expect(parseExtKeyUnit(fieldUnit(withThrowingGetter(amount(1) as Record<string, unknown>, "value"), amount(2)), codec).ok).toBe(false);
  expect(parseExtKeyUnit(revokedProxy({}), codec)).toEqual({ ok: false, reason: "eval-judge-ext-unit: unit is malformed" });
});
it("extension_unit_closed_own_keys", () => {
  const bad: unknown[] = [{ ...classUnit, [Symbol("x")]: 1 }, withHiddenExtra(classUnit), withAccessor(classUnit, "eventType", "acquisition"),
    withAccessor(classUnit, "sourceSha256", D("a")), { ...absenceUnit, [Symbol("s")]: 1 }, { ...pairUnit, [Symbol("s")]: 1 }];
  for (const value of bad) { expect(parseExtKeyUnit(value, codec).ok).toBe(false); }
  const badCodecs: unknown[] = [{ ...codec, [Symbol("x")]: 1 }, withHiddenExtra(codec as unknown as Record<string, unknown>),
    withAccessor(codec as unknown as Record<string, unknown>, "currencies", codec.currencies)];
  for (const badCodec of badCodecs) { expect(parseExtKeyUnit(classUnit, badCodec as FieldCodec).ok).toBe(false); }
  expect(parseExtKeyUnit(fieldUnit(amount(1), symbolAmount()), codec).ok).toBe(false);
  expect(parseExtKeyUnit(fieldUnit(symbolAmount(), amount(2)), codec).ok).toBe(false);
});
it("extension_unit_closed_pair_array", () => {
  const badPairs: unknown[] = [accessorPair(), throwingPair(), subclassPair(), sparsePair(),
    Object.assign(["C1#T1", "C2#T1"], { extra: 1 }), Object.assign(["C1#T1", "C2#T1"], { [Symbol("x")]: 1 })];
  for (const tx of badPairs) {
    expect(parseExtKeyUnit({ ...pairUnit, tx_locus_ids: tx }, codec).ok).toBe(false);
    expect(parseExtKeyUnit(fieldUnit(amount(1), amount(2), tx), codec).ok).toBe(false);
  }
});
it("extension_unit_closed_proto_key", () => {
  const badUnits: unknown[] = [
    withJsonProtoKey(classUnit, "1"),
    withJsonProtoKey(classUnit, '{"x":1}'),
  ];
  for (const bad of badUnits) {
    expect(parseExtKeyUnit(bad, codec).ok).toBe(false);
  }
  for (const protoValue of ["1", '{"x":1}']) {
    expect(parseExtKeyUnit(classUnit, protoCodec(protoValue)).ok).toBe(false);
  }
  expect(parseExtKeyUnit(fieldUnit(withJsonProtoKey(amount(1), "1"), amount(2)), codec).ok).toBe(false);
  expect(parseExtKeyUnit(fieldUnit(amount(1), withJsonProtoKey(amount(2), '{"x":1}')), codec).ok).toBe(false);
});
it("extension_field_valueY_and_absence_scope", () => {
  expect(parseExtKeyUnit(fieldUnit(amount(1), amount(-1)), codec).ok).toBe(false);
  expect(parseExtKeyUnit(fieldUnit(amount(1), { value: 2, currency: "GBP" }), codec).ok).toBe(false);
  expect(parseExtKeyUnit({ ...absenceUnit, scope: "whole-source" }, codec)).toEqual({ ok: true, unit: { ...absenceUnit, scope: "whole-source" } });
  expect(parseExtKeyUnit(fieldUnit(amount(10), amount(2)), codec).ok).toBe(true);
  expect(parseExtKeyUnit(fieldUnit(amount(2), amount(10)), codec).ok).toBe(false);
});
