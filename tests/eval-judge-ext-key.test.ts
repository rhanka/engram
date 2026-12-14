// L13ag (SPEC §3, §12.4, §13.1): closed extension key domain and exact hash preimage.
import { expect, it } from "vitest";
import { digestOfPreimage } from "../src/ontology-guardian/canonical.js";
import { EXT_KEY_DOMAIN, extJudgeKey } from "../src/eval/judge-ext-key.js";
import { judgeKeyOf } from "../src/eval/judge-key.js";
import type { JudgeCiteUnit, JudgeIdentity } from "../src/eval/judge-types.js";
import type { ExtJudgeIdentity, ExtKeyUnit } from "../src/eval/judge-ext-types.js";
const D = (c: string): string => c.repeat(64);
const make = (extra: object): ExtKeyUnit => ({ sourceSha256: D("a"), cardDigest: D("b"), ...extra } as ExtKeyUnit);
const judge: ExtJudgeIdentity = { model: "fixture-a", modelVersion: "1", promptDigest: D("2"), rubricVersion: "r1" };
const classUnit = make({ kind: "class", tx_locus_id: "C1#T2", eventType: "type-1", itemDigest: D("c"), excerptDigest: D("d"), cardExcerptDigest: D("e") });
const pairUnit = make({ kind: "event-pair", tx_locus_ids: ["C1#T1", "C2#T3"], itemsDigest: D("c"), excerptDigest: D("d"), cardExcerptDigest: D("e") });
const fieldUnit = make({ kind: "field-value", sourceSha256: "2a774f0a09dcbdfe7e4cf3e44e6e2ea07afec783f52c16f09f80cb82e38247f3", cardDigest: D("1"),
  fieldPath: "raised_amount", valueX: { value: 5000000, currency: "EUR" }, valueY: { value: 5000000, currency: "EUR" },
  tx_locus_ids: ["C1#T1", "C1#T1"], quotesDigest: "4d8bf655fb598cf14749a0f458bb3ff0f342eaaa87e9483b26cf6d7023f71dae",
  excerptDigest: "0eb41c0745f338160d30764a6d26fe2490a8348801d03f00ef53c2f1bfb759aa",
  cardExcerptDigest: "2fb4c09d0c0c99ce0cdc0b984b5dc58d1b275290c8d85b295afe5657189bf648" });
const absenceUnit = make({ kind: "absence", token: "token-1", scope: "verified-region", regionDigest: D("c") });
const units: ExtKeyUnit[] = [classUnit, pairUnit, fieldUnit, absenceUnit];
const replacements: Record<string, unknown> = { tx_locus_id: "C9#T9", tx_locus_ids: ["C9#T9", "C1#T1"], scope: "whole-source", eventType: "type-2",
  token: "token-2", fieldPath: "other-field", valueX: { value: 7, currency: "USD" } };
const replacement = (name: string): unknown => replacements[name] ?? (name === "valueY" ? replacements.valueX : D("9"));
  it("key_fixed_digest_vector", () => {
    expect(extJudgeKey(fieldUnit, judge)).toBe("b257c3bf7605d9f38e747015e53d2f99b25cc997e8b675c8cc4183480fd7b8db");
    const noVersion: ExtJudgeIdentity = { model: "fixture-a", promptDigest: D("2"), rubricVersion: "r1" };
    expect(extJudgeKey(classUnit, noVersion)).toBe(digestOfPreimage({ domain: EXT_KEY_DOMAIN, ...classUnit, judge: noVersion }));
  });
  it("unit_kinds_discriminated", () => {
    expect(new Set(units.map((unit) => extJudgeKey(unit, judge))).size).toBe(4);
    const v1Judge: JudgeIdentity = { model: "model-a", modelVersion: null, promptDigest: D("a"), promptId: "rubric-1" };
    const v1Unit: JudgeCiteUnit = { citationId: "cit-1", quote: "12 rue Exemple", sourceSha256: D("b"), value: "12 rue Exemple", fieldPath: "office.street" };
    expect(judgeKeyOf(v1Unit, v1Judge)).toBe("c511213743a40936a4d6b91e92d86ad50763d751cfb0b8d743132e34eaa71812");
    expect(() => extJudgeKey({ ...classUnit, tx_locus_id: "C02#T1" } as ExtKeyUnit, judge)).toThrow();
    expect(() => extJudgeKey({ ...classUnit, sourceSha256: "zz" } as ExtKeyUnit, judge)).toThrow();
    expect(() => extJudgeKey(classUnit, { ...judge, promptId: "p" } as ExtJudgeIdentity)).toThrow();
  });
  it("key_binds_semantic_inputs", () => {
    for (const unit of units) {
      const key = extJudgeKey(unit, judge);
      for (const name of Object.keys(unit).filter((member) => member !== "kind")) {
        expect(extJudgeKey({ ...unit, [name]: replacement(name) } as ExtKeyUnit, judge)).not.toBe(key);
      }
    }
    for (const mutated of [{ ...judge, model: "z9" }, { ...judge, modelVersion: "9" }, { ...judge, promptDigest: D("9") }, { ...judge, rubricVersion: "r9" }]) {
      expect(extJudgeKey(fieldUnit, mutated)).not.toBe(extJudgeKey(fieldUnit, judge));
    }
  });
  it("key_excludes_execution_metadata", () => {
    const withMeta = { ...fieldUnit, runRef: "run-9", unitId: "occurrence-9", seatRole: "primary" } as unknown as ExtKeyUnit;
    expect(extJudgeKey(withMeta, judge)).toBe(extJudgeKey(fieldUnit, judge));
  });
