// L13ah (SPEC §2.2-§2.8, §3.2-§3.3, §12.4, §13.1): payload-to-key-unit projection and digests.
import { expect, it } from "vitest";
import { digestOfPreimage, sha256Hex } from "../src/ontology-guardian/canonical.js";
import { extJudgeKeyFromPayload, projectPayloadToKeyUnit } from "../src/eval/judge-ext-key-unit.js";
import type { AbsencePayload, ClassPayload, EventPairPayload, FieldValuePayload, MaskedEvent } from "../src/eval/judge-ext-payload-types.js";
import type { AbsenceKeyUnit, ClassKeyUnit, EventPairKeyUnit, ExtJudgeIdentity, ExtKeyBase, FieldValueKeyUnit } from "../src/eval/judge-ext-types.js";
const ex = { start: 0, end: 27, text: "Aster raised EUR 5 million." };
const base: ExtKeyBase = { sourceSha256: sha256Hex(ex.text), cardDigest: "1".repeat(64) };
const judge: ExtJudgeIdentity = { model: "fixture-a", modelVersion: "1", promptDigest: "2".repeat(64), rubricVersion: "r1" };
const [q1, q2] = [{ start: 13, end: 26, quote: "EUR 5 million" }, { start: 0, end: 5, quote: "Aster" }];
const ev = (tx_locus_id: string, entity: string, quote = q2): MaskedEvent =>
  ({ tx_locus_id, eventType: "t", mentionRole: "r", entity, anchors: { buyer_norm: entity, raised_amount_eur: 5 }, evidence: [quote] });
const classP: ClassPayload = { kind: "class", item: ev("C1#T1", "Alpha"), sourceExcerpt: ex, cardExcerpt: "Rule A" };
const pA: EventPairPayload = { kind: "event-pair", itemX: ev("C2#T1", "Beta", q1), itemY: ev("C1#T2", "Alpha", q2), sourceExcerpt: ex, cardExcerpt: "B" };
const fv: FieldValuePayload = { kind: "field-value", fieldPath: "raised_amount", valueX: { value: 5000000, currency: "EUR" },
  valueY: { value: 5000000, currency: "EUR" }, tx_locus_ids: ["C1#T1", "C1#T1"], quotes: [q1, q1], sourceExcerpt: ex,
  cardExcerpt: "Amounts must have equal currency and value." };
const absP: AbsencePayload = { kind: "absence", token: "tok-a", scope: "whole-source", checkedRegion: ex };
it("payload_component_digests", () => {
  expect(projectPayloadToKeyUnit(classP, base) satisfies ClassKeyUnit).toEqual({ ...base, kind: "class", tx_locus_id: "C1#T1", eventType: "t",
    itemDigest: digestOfPreimage(classP.item), excerptDigest: digestOfPreimage(ex), cardExcerptDigest: digestOfPreimage("Rule A") });
  const fu: FieldValueKeyUnit = projectPayloadToKeyUnit(fv, base);
  expect([fu.quotesDigest, fu.excerptDigest, fu.cardExcerptDigest, extJudgeKeyFromPayload(fv, base, judge)]).toEqual([
    "4d8bf655fb598cf14749a0f458bb3ff0f342eaaa87e9483b26cf6d7023f71dae", "0eb41c0745f338160d30764a6d26fe2490a8348801d03f00ef53c2f1bfb759aa",
    "2fb4c09d0c0c99ce0cdc0b984b5dc58d1b275290c8d85b295afe5657189bf648", "b257c3bf7605d9f38e747015e53d2f99b25cc997e8b675c8cc4183480fd7b8db"]);
  expect(projectPayloadToKeyUnit({ ...fv, quotes: [{ start: 12, end: 25, quote: "EUR 5 million" }, q1] }, base).quotesDigest).not.toBe(fu.quotesDigest);
  expect(projectPayloadToKeyUnit({ ...fv, cardExcerpt: "Rule C" }, base).cardExcerptDigest).not.toBe(fu.cardExcerptDigest);
  const au: AbsenceKeyUnit = projectPayloadToKeyUnit(absP, base);
  expect(au).toEqual({ ...base, kind: "absence", token: "tok-a", scope: "whole-source", regionDigest: digestOfPreimage(ex) });
  for (const [p, b] of [[classP, { ...base, stubDigest: "1".repeat(64) }], [{ ...classP, extra: 1 }, base], [{ ...fv, valueX: null }, base],
    [{ ...classP, item: { ...classP.item, evidence: [q1, q2] } }, base], [{ ...classP, item: { ...classP.item, anchors: { bad: "x" } } }, base],
    [{ ...fv, quotes: [{ ...q1, end: 99 }, q1] }, base], [{ ...absP, checkedRegion: { ...ex, start: 1 } }, base], [{ kind: "other" }, base]] as const) {
    expect(() => projectPayloadToKeyUnit(p as never, b as never)).toThrow();
  }
});
it("payload_swap_key_invariant", () => {
  const pu: EventPairKeyUnit = projectPayloadToKeyUnit(pA, base);
  const pB: EventPairPayload = { ...pA, itemX: pA.itemY, itemY: pA.itemX };
  expect([pu, pu.tx_locus_ids, pu.itemsDigest]).toEqual([projectPayloadToKeyUnit(pB, base), ["C1#T2", "C2#T1"], digestOfPreimage([pA.itemY, pA.itemX])]);
  const f1: FieldValuePayload = { ...fv, fieldPath: "buyer", valueX: "B", valueY: "A", tx_locus_ids: ["C2#T1", "C1#T2"], quotes: [q1, q2] };
  const f2: FieldValuePayload = { ...f1, valueX: "A", valueY: "B", tx_locus_ids: ["C1#T2", "C2#T1"], quotes: [q2, q1] };
  expect(projectPayloadToKeyUnit(f1, base)).toEqual({ ...projectPayloadToKeyUnit(f2, base), valueX: "A", valueY: "B", tx_locus_ids: ["C1#T2", "C2#T1"] });
  for (const [a, b] of [[pA, pB], [f1, f2], [{ ...f1, valueX: "S", valueY: "S" }, { ...f2, valueX: "S", valueY: "S" }]] as const) {
    expect(extJudgeKeyFromPayload(a, base, judge)).toBe(extJudgeKeyFromPayload(b, base, judge));
  }
});
