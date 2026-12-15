// L13ag (SPEC §3, §12.4, §13.1): closed extension key domain and exact hash preimage.
import { expect, expectTypeOf, it } from "vitest";
import { digestOfPreimage } from "../src/ontology-guardian/canonical.js";
import { EXT_KEY_DOMAIN, extJudgeKey } from "../src/eval/judge-ext-key.js";
import { judgeKeyOf } from "../src/eval/judge-key.js";
import type { JudgeCiteUnit, JudgeIdentity } from "../src/eval/judge-types.js";
import type { Digest, ExtJudgeIdentity, ExtKeyUnit } from "../src/eval/judge-ext-types.js";
const D = (c: string): string => c.repeat(64);
const make = (extra: object): ExtKeyUnit => ({ sourceSha256: D("a"), cardDigest: D("b"), ...extra } as ExtKeyUnit);
const judge: ExtJudgeIdentity = { model: "fixture-a", modelVersion: "1", promptDigest: D("2"), rubricVersion: "r1" };
const classUnit = make({ kind: "class", tx_locus_id: "C1#T2", eventType: "type-1", itemDigest: D("c"), excerptDigest: D("d"), cardExcerptDigest: D("e") });
const pairUnit = make({ kind: "event-pair", tx_locus_ids: ["C1#T1", "C2#T3"], itemsDigest: D("c"), excerptDigest: D("d"), cardExcerptDigest: D("e") });
const fieldUnit = make({ kind: "field-value", sourceSha256: "2a774f0a09dcbdfe7e4cf3e44e6e2ea07afec783f52c16f09f80cb82e38247f3", cardDigest: D("1"), fieldPath: "raised_amount", valueX: { value: 5000000, currency: "EUR" }, valueY: { value: 5000000, currency: "EUR" }, tx_locus_ids: ["C1#T1", "C1#T1"], quotesDigest: "4d8bf655fb598cf14749a0f458bb3ff0f342eaaa87e9483b26cf6d7023f71dae", excerptDigest: "0eb41c0745f338160d30764a6d26fe2490a8348801d03f00ef53c2f1bfb759aa", cardExcerptDigest: "2fb4c09d0c0c99ce0cdc0b984b5dc58d1b275290c8d85b295afe5657189bf648" });
const absenceUnit = make({ kind: "absence", token: "token-1", scope: "verified-region", regionDigest: D("c") });
const units: ExtKeyUnit[] = [classUnit, pairUnit, fieldUnit, absenceUnit];
const replacements: Record<string, unknown> = { tx_locus_id: "C9#T9", tx_locus_ids: ["C9#T9", "C1#T1"], scope: "whole-source", eventType: "type-2", token: "token-2", fieldPath: "other-field", valueX: { value: 7, currency: "USD" } };
const replacement = (name: string): unknown => replacements[name] ?? (name === "valueY" ? replacements.valueX : D("9"));
it("key_fixed_digest_vector", () => {
  expect(extJudgeKey(fieldUnit, judge)).toBe("b257c3bf7605d9f38e747015e53d2f99b25cc997e8b675c8cc4183480fd7b8db");
  const noVersion: ExtJudgeIdentity = { model: "fixture-a", promptDigest: D("2"), rubricVersion: "r1" };
  expect(extJudgeKey(classUnit, noVersion)).toBe(digestOfPreimage({ domain: EXT_KEY_DOMAIN, ...classUnit, judge: noVersion })); });
it("key_exact_preimage_all_kinds", () => {
  expect(EXT_KEY_DOMAIN).toBe("engram.eval.judge-key/v1.1"); expectTypeOf<typeof EXT_KEY_DOMAIN>().toEqualTypeOf<"engram.eval.judge-key/v1.1">();
  for (const unit of units) expect(extJudgeKey(unit, judge)).toBe(digestOfPreimage({ domain: "engram.eval.judge-key/v1.1", ...unit, judge }));
  expectTypeOf<ExtJudgeIdentity>().toEqualTypeOf<{ readonly model: string; readonly modelVersion?: string; readonly promptDigest: Digest; readonly rubricVersion: string }>(); });
it("optional_identity_member_absent_only", () => {
  expect(() => extJudgeKey(classUnit, { ...judge, modelVersion: undefined } as unknown as ExtJudgeIdentity)).toThrow(/modelVersion/);
  expect(() => extJudgeKey(classUnit, { ...judge, modelVersion: null } as unknown as ExtJudgeIdentity)).toThrow(/modelVersion/); });
it("unit_kinds_discriminated", () => {
  expect(new Set(units.map((unit) => extJudgeKey(unit, judge))).size).toBe(4);
  const v1Judge: JudgeIdentity = { model: "model-a", modelVersion: null, promptDigest: D("a"), promptId: "rubric-1" };
  const v1Unit: JudgeCiteUnit = { citationId: "cit-1", quote: "12 rue Exemple", sourceSha256: D("b"), value: "12 rue Exemple", fieldPath: "office.street" };
  expect(judgeKeyOf(v1Unit, v1Judge)).toBe("c511213743a40936a4d6b91e92d86ad50763d751cfb0b8d743132e34eaa71812");
  expect(() => extJudgeKey({ ...classUnit, tx_locus_id: "C02#T1" } as ExtKeyUnit, judge)).toThrow(); expect(() => extJudgeKey({ ...classUnit, sourceSha256: "zz" } as ExtKeyUnit, judge)).toThrow(); expect(() => extJudgeKey(classUnit, { ...judge, promptId: "p" } as ExtJudgeIdentity)).toThrow();
  for (const kind of ["unknown-kind", "J-CITE", "J-STRUCT", "discovery"]) expect(() => extJudgeKey({ sourceSha256: D("a"), cardDigest: D("b"), kind } as unknown as ExtKeyUnit, judge)).toThrow(/unit kind/);
  expect(() => extJudgeKey({ sourceSha256: D("a"), cardDigest: D("b"), judgeType: "J-CITE" } as unknown as ExtKeyUnit, judge)).toThrow(/unit kind/); expect(() => extJudgeKey(v1Unit as unknown as ExtKeyUnit, judge)).toThrow(/cardDigest/);
  const stubbed = { sourceSha256: D("a"), stubDigest: D("f"), kind: "class", tx_locus_id: "C1#T2", eventType: "type-1", itemDigest: D("c"), excerptDigest: D("d"), cardExcerptDigest: D("e") }; expect(() => extJudgeKey(stubbed as unknown as ExtKeyUnit, judge)).toThrow(/cardDigest/); expect(() => extJudgeKey({ ...absenceUnit, cardDigest: null, stubDigest: D("f") } as unknown as ExtKeyUnit, judge)).toThrow(/cardDigest/); });
it("key_binds_semantic_inputs", () => {
  for (const unit of units) { const key = extJudgeKey(unit, judge); for (const name of Object.keys(unit).filter((member) => member !== "kind")) { expect(extJudgeKey({ ...unit, [name]: replacement(name) } as ExtKeyUnit, judge)).not.toBe(key); } }
  for (const mutated of [{ ...judge, model: "z9" }, { ...judge, modelVersion: "9" }, { ...judge, promptDigest: D("9") }, { ...judge, rubricVersion: "r9" }]) { expect(extJudgeKey(fieldUnit, mutated)).not.toBe(extJudgeKey(fieldUnit, judge)); } });
it("key_excludes_execution_metadata", () => {
  const withMeta = { ...fieldUnit, runRef: "run-9", unitId: "occurrence-9", seatRole: "primary" } as unknown as ExtKeyUnit; expect(extJudgeKey(withMeta, judge)).toBe(extJudgeKey(fieldUnit, judge));
  for (const extra of [{ runRef: "run-9" }, { unitId: "occurrence-9" }, { seatRole: "primary" }, { seatRole: "third-seat" }, { referenceRole: "reference" }, { predictionRole: "prediction" }, { extractorArm: "arm-1" }, { humanDecision: "accept" }, { disagreementStatus: "disagreed" }]) for (const unit of units) expect(extJudgeKey({ ...unit, ...extra } as unknown as ExtKeyUnit, judge)).toBe(extJudgeKey(unit, judge));
  expect(extJudgeKey({ ...fieldUnit, seatRole: "primary" } as unknown as ExtKeyUnit, judge)).toBe(extJudgeKey({ ...fieldUnit, seatRole: "third-seat" } as unknown as ExtKeyUnit, judge));
  for (const unit of units) expect(extJudgeKey(Object.fromEntries(Object.entries(unit).reverse()) as unknown as ExtKeyUnit, judge)).toBe(extJudgeKey(unit, judge));
  expect(extJudgeKey(fieldUnit, Object.fromEntries(Object.entries(judge).reverse()) as unknown as ExtJudgeIdentity)).toBe(extJudgeKey(fieldUnit, judge)); });
it("key_refuses_bad_field_value_and_scope", () => {
  for (const bad of ["", " x", "x ", null, undefined, [], {}, NaN, Infinity, -Infinity, { value: -1, currency: "EUR" }, { value: 1.5, currency: "EUR" }, { value: 9007199254740992, currency: "EUR" }, { value: 1, currency: "eur" }, { value: 1, currency: "EURO" }, { value: 1, currency: "EU" }, { value: 1 }, { value: 1, currency: "EUR", extra: 2 }, { value: "1", currency: "EUR" }, { value: 1, currency: 7 }]) expect(() => extJudgeKey({ ...fieldUnit, valueX: bad } as unknown as ExtKeyUnit, judge)).toThrow(/field value/);
  expect(() => extJudgeKey({ ...fieldUnit, valueY: { value: 1, currency: "eur" } } as unknown as ExtKeyUnit, judge)).toThrow(/field value/);
  for (const bad of ["", "whole", "WHOLE-SOURCE", "verified_region", null, undefined, 7]) expect(() => extJudgeKey({ ...absenceUnit, scope: bad } as unknown as ExtKeyUnit, judge)).toThrow(/scope/); });
