// L13bd (SPEC §5.3-§5.5, §12.4, §13.2): closed extension file envelope — header cardinality and
// ordering, record membership, third-judge optionality, record-key order and semantic file digest.
import { expect, it } from "vitest";
import { digestOfPreimage } from "../src/ontology-guardian/canonical.js";
import { parseExtJudgeVerdictsFile } from "../src/eval/judge-ext.js";
import { extJudgeKey } from "../src/eval/judge-ext-key.js";
import type { ExtJudgeIdentity, ExtKeyUnit } from "../src/eval/judge-ext-types.js";
const D = (c: string): string => c.repeat(64);
const parse = (v: unknown) => parseExtJudgeVerdictsFile(v, { currencies: new Set(["EUR"]), roundLabels: new Set(["seed"]) });
const id = (model: string, d: string): ExtJudgeIdentity => ({ model, modelVersion: "1", promptDigest: D(d), rubricVersion: "r1" });
const a = id("model-a", "2"), b = id("model-b", "3"), c = id("model-c", "4"), fa = id("fixture-a", "2"), fb = id("fixture-b", "3");
const aNoVer: ExtJudgeIdentity = { model: "model-a", promptDigest: D("2"), rubricVersion: "r1" };
const unit: ExtKeyUnit = { sourceSha256: D("a"), cardDigest: D("b"), kind: "class", tx_locus_id: "C1#T1",
  eventType: "deal", itemDigest: D("c"), excerptDigest: D("d"), cardExcerptDigest: D("e") };
const rec = (judge: ExtJudgeIdentity) => ({ acceptable: true, reasonCode: "CLASS_SUPPORTED",
  actionCategory: "ACTION_CLASS_CONFIRM", judgeKey: extJudgeKey(unit, judge), unit, judge, runRef: "run-1" });
const pg = (p: unknown, r: unknown, t?: unknown): Record<string, unknown> => ({ schema: "engram.eval.judge-verdicts/v1.1", primaryJudges: p,
  records: r, judgeDigest: digestOfPreimage(t === undefined ? { primaryJudges: p, records: r } : { primaryJudges: p, tieBreaker: t, records: r }),
  ...(t === undefined ? {} : { tieBreaker: t }) });
const sortedPair = [rec(a), rec(b)].sort((x, y) => (x.judgeKey < y.judgeKey ? -1 : 1));
const good = pg([a, b], sortedPair);
const { judgeDigest: _dropDigest, ...noDigest } = good;
const thirdFile = pg([a, b], [rec(c)], c);
const twoMemberDigest = { ...thirdFile, judgeDigest: digestOfPreimage({ primaryJudges: [a, b], records: [rec(c)] }) };
const fixtureRecord = { judgeKey: "b257c3bf7605d9f38e747015e53d2f99b25cc997e8b675c8cc4183480fd7b8db", unit: { kind: "field-value",
  sourceSha256: "2a774f0a09dcbdfe7e4cf3e44e6e2ea07afec783f52c16f09f80cb82e38247f3", cardDigest: D("1"), fieldPath: "raised_amount",
  valueX: { value: 5000000, currency: "EUR" }, valueY: { value: 5000000, currency: "EUR" }, tx_locus_ids: ["C1#T1", "C1#T1"],
  quotesDigest: "4d8bf655fb598cf14749a0f458bb3ff0f342eaaa87e9483b26cf6d7023f71dae",
  excerptDigest: "0eb41c0745f338160d30764a6d26fe2490a8348801d03f00ef53c2f1bfb759aa",
  cardExcerptDigest: "2fb4c09d0c0c99ce0cdc0b984b5dc58d1b275290c8d85b295afe5657189bf648" }, judge: fa, runRef: "fixture-run",
  acceptable: true, reasonCode: "SAME_VALUE", actionCategory: "ACTION_FIELD_SAME_VALUE" };
it("extension_optional_exact", () => { for (const [x, w] of [[good, true], [pg([aNoVer, b], [rec(aNoVer)]), true], [pg([a, b], [], null), false],
  [pg([a, b], [], 7), false], [pg([{ ...a, modelVersion: null }, b], []), false]]) { expect(parse(x).ok).toBe(w); } });
it("extension_closed_nested_keys", () => { for (const [x, w] of [[good, true], [{ ...good, extra: 1 }, false], [noDigest, false],
  [{ ...good, schema: "engram.eval.judge-verdicts/v1" }, false], [null, false]]) { expect(parse(x).ok).toBe(w); } });
it("extension_identity_membership", () => { for (const [x, w] of [[good, true], [pg([a], []), false], [pg([a, b, c], []), false],
  [pg([b, a], sortedPair), false], [pg([a, a], [rec(a)]), false], [pg([a, b], [rec(c)]), false],
  [pg([a, b], [rec({ ...a, promptDigest: D("9") })]), false]]) { expect(parse(x).ok).toBe(w); } });
it("extension_tiebreak_optional", () => { for (const [x, w] of [[pg([a, b], [], c), true], [pg([a, b], [rec(c)], c), true],
  [pg([a, b], [rec(c)]), false], [pg([a, b], [], a), false]]) { expect(parse(x).ok).toBe(w); } });
it("extension_records_order_unique", () => { for (const [x, w] of [[good, true], [pg([a, b], [...sortedPair].reverse()), false],
  [pg([a, b], [sortedPair[0], sortedPair[0]]), false]]) { expect(parse(x).ok).toBe(w); } });
it("extension_empty_records", () => { expect(parse(pg([a, b], []))).toEqual({ ok: true, file: pg([a, b], []) }); });
it("extension_file_digest_vector", () => { const fg = pg([fa, fb], [fixtureRecord]);
  expect([fg.judgeDigest, parse(fg)]).toEqual(["bebf62bed9c11582ffd8e10844d1dcffd8b47b599cdc7778cf0afe6305a4ef59", { ok: true, file: fg }]); });
it("extension_file_digest_with_third", () => { for (const [x, w] of [[thirdFile, true], [pg([a, b], sortedPair, c), true],
  [{ ...thirdFile, judgeDigest: D("0") }, false], [twoMemberDigest, false]]) { expect(parse(x).ok).toBe(w); } });
