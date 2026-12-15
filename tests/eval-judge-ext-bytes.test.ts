// L13be (SPEC §1.1, §1.3, §5.3-§5.5, §12.4, §13.2): canonical byte reader, raw-file digest, schema disjointness, v1 regression.
import { expect, expectTypeOf, it } from "vitest";
import { parseJudgeVerdicts } from "../src/citation-validator/schemas.js";
import { canonicalBytes, sha256Hex } from "../src/ontology-guardian/canonical.js";
import { judgeFileDigest, judgeKeyOf } from "../src/eval/judge-key.js";
import * as jb from "../src/eval/judge-ext-bytes.js";
import { parseExtJudgeVerdictsFile, type ExtJudgeVerdictsFile } from "../src/eval/judge-ext.js";
import type { Digest } from "../src/eval/judge-ext-types.js";
import type { JudgeIdentity, JudgeVerdictRecord, JudgeVerdictsFile } from "../src/eval/judge-types.js";
const D = (c: string): string => c.repeat(64), codec = { currencies: new Set(["EUR"]), roundLabels: new Set(["seed"]) };
const fa = { model: "fixture-a", modelVersion: "1", promptDigest: D("2"), rubricVersion: "r1" }, fb = { ...fa, model: "fixture-b", promptDigest: D("3") };
const fixtureRecord = { judgeKey: "b257c3bf7605d9f38e747015e53d2f99b25cc997e8b675c8cc4183480fd7b8db", unit: { kind: "field-value",
  sourceSha256: "2a774f0a09dcbdfe7e4cf3e44e6e2ea07afec783f52c16f09f80cb82e38247f3", cardDigest: D("1"), fieldPath: "raised_amount",
  valueX: { value: 5000000, currency: "EUR" }, valueY: { value: 5000000, currency: "EUR" }, tx_locus_ids: ["C1#T1", "C1#T1"],
  quotesDigest: "4d8bf655fb598cf14749a0f458bb3ff0f342eaaa87e9483b26cf6d7023f71dae",
  excerptDigest: "0eb41c0745f338160d30764a6d26fe2490a8348801d03f00ef53c2f1bfb759aa",
  cardExcerptDigest: "2fb4c09d0c0c99ce0cdc0b984b5dc58d1b275290c8d85b295afe5657189bf648" }, judge: fa, runRef: "fixture-run", acceptable: true,
  reasonCode: "SAME_VALUE", actionCategory: "ACTION_FIELD_SAME_VALUE" };
const envelope = { schema: "engram.eval.judge-verdicts/v1.1", primaryJudges: [fa, fb], records: [fixtureRecord],
  judgeDigest: "bebf62bed9c11582ffd8e10844d1dcffd8b47b599cdc7778cf0afe6305a4ef59" };
const ser = (patch: object): string => jb.serializeExtJudgeVerdictsFile({ ...envelope, ...patch } as unknown as ExtJudgeVerdictsFile);
const bytes = ser({}), enc = new TextEncoder().encode(bytes), read = (b: string | Uint8Array) => jb.readExtJudgeVerdictsBytes(b, codec);
const vA: JudgeIdentity = { model: "model-a", modelVersion: null, promptDigest: D("a"), promptId: "rubric-1" };
const vB: JudgeIdentity = { model: "model-b", modelVersion: "v1", promptDigest: D("a"), promptId: "rubric-1" };
const vUnit = { citationId: "cit-1", quote: "12 rue Exemple", sourceSha256: D("b"), value: "12 rue Exemple", fieldPath: "office.street" };
const vRec = (j: JudgeIdentity, acceptable: boolean): JudgeVerdictRecord => ({ judgeKey: judgeKeyOf(vUnit, j), entityId: "e1", slotKey: "office.street",
  citationId: "cit-1", value: "12 rue Exemple", sourceSha256: D("b"), judge: j, runRef: "run-1", acceptable,
  reasonCode: acceptable ? "paraphrase-support" : "no-support" });
const vRecords = [vRec(vA, true), vRec(vB, false)].sort((x, y) => (x.judgeKey < y.judgeKey ? -1 : 1));
const vFiled: JudgeVerdictsFile = { schema: "engram.citation-validator.judge-verdicts/v1", judges: [vA, vB], records: vRecords,
  judgeDigest: judgeFileDigest([vA, vB], vRecords) };
const vBytes = `${canonicalBytes(vFiled)}\n`, rawDigest = "d4d5cd0ecd16ae81c10f5d9aa6f0b5bc4ca780c5ffb2c18fad9133b9ee8a665c";
it("extension_raw_file_digest_vector", () => {
  expect(sha256Hex(bytes)).toBe(rawDigest);
  expect([jb.extJudgeFileSha256(bytes), jb.extJudgeFileSha256(enc)]).toEqual([{ ok: true, fileSha256: rawDigest }, { ok: true, fileSha256: rawDigest }]);
  expect([read(bytes), read(enc)]).toEqual([{ ok: true, file: envelope, fileSha256: rawDigest }, { ok: true, file: envelope, fileSha256: rawDigest }]);
  type ShaRes = { readonly ok: true; readonly fileSha256: Digest } | { readonly ok: false; readonly reason: string };
  type BytesRes = { readonly ok: true; readonly file: ExtJudgeVerdictsFile; readonly fileSha256: Digest } | { readonly ok: false; readonly reason: string };
  expectTypeOf<[jb.ExtJudgeFileSha256Result, jb.ExtJudgeVerdictsBytesResult]>().toEqualTypeOf<[ShaRes, BytesRes]>();
  expectTypeOf<[ReturnType<typeof jb.extJudgeFileSha256>, ReturnType<typeof jb.readExtJudgeVerdictsBytes>]>().toEqualTypeOf<[ShaRes, BytesRes]>();
});
it("extension_canonical_bytes", () => {
  const body = bytes.slice(0, -1), dup = `{"judgeDigest":"${D("0")}",${body.slice(1)}\n`;
  const pretty = `${JSON.stringify(JSON.parse(body) as unknown, null, 2)}\n`, bomRaw = new Uint8Array([0xef, 0xbb, 0xbf, ...enc]);
  const rev = Proxy.revocable(new Uint8Array([1]), {});
  rev.revoke();
  const bad: Array<[string | Uint8Array, RegExp]> = [[body, /exactly one LF/], [`${bytes}\n`, /exactly one LF/], [`${body}\r\n`, /canonical/],
    [`${body} `, /exactly one LF/], ["", /exactly one LF/], ["\uFEFF" + bytes, /BOM/], [bomRaw, /BOM/], [pretty, /canonical/], [dup, /canonical/],
    [new Uint8Array([0xff, 0xfe, 0x0a]), /well-formed/], ["[1,2]\n", /canonical/], [bytes.replace("fixture-run", "\\ud800"), /canonical/],
    [bytes.replace("fixture-run", "\ud800"), /well-formed/], [bytes.replace("fixture-run", "\udc00"), /well-formed/],
    [rev.proxy, /well-formed/], [7 as unknown as string, /well-formed/]];
  for (const [b, why] of bad) { expect(read(b)).toEqual({ ok: false, reason: expect.stringMatching(why) }); }
  const canary = "CANARY_TENANT_9F3A", malformed = read(`{"x":${canary}}\n`);
  expect(malformed).toEqual({ ok: false, reason: "eval-judge-ext-bytes: bytes are not canonical JSON followed by exactly one LF" });
  expect(JSON.stringify(malformed)).not.toContain(canary);
  expect(jb.extJudgeFileSha256(new Uint8Array([0xff]))).toEqual({ ok: false, reason: expect.stringMatching(/well-formed/) });
  expect([jb.extJudgeFileSha256(rev.proxy).ok, jb.extJudgeFileSha256("\ud800").ok, jb.extJudgeFileSha256("\udc00").ok]).toEqual([false, false, false]);
  expect([read(ser({ judgeDigest: D("0") })).ok, read(bytes).ok]).toEqual([false, true]);
});
it("extension_schema_disjoint", () => {
  expect(read(vBytes)).toEqual({ ok: false, reason: expect.stringMatching(/disjoint/) });
  expect(parseExtJudgeVerdictsFile(vFiled, codec).ok).toBe(false);
  expect(() => parseJudgeVerdicts(JSON.parse(bytes.slice(0, -1)))).toThrow();
  expect(read(ser({ schema: "engram.citation-validator.judge-verdicts/v1" })).ok).toBe(false);
  expect(read(ser({ schema: "engram.eval.judge-verdicts/v9" }))).toEqual(
    { ok: false, reason: "eval-judge-ext-bytes: schema must be engram.eval.judge-verdicts/v1.1" });
});
it("extension_v1_regression", () => {
  expect(judgeKeyOf(vUnit, vA)).toBe("c511213743a40936a4d6b91e92d86ad50763d751cfb0b8d743132e34eaa71812");
  expect(vFiled.judgeDigest).toBe("99654cd6d31dd2af4bdf9fa5d9481cb52f7d9cdb45dcbc885c63c0052c91ef8f");
  expect(Object.keys(vFiled).sort()).toEqual(["judgeDigest", "judges", "records", "schema"]);
  expect(parseJudgeVerdicts(JSON.parse(vBytes.slice(0, -1)))).toEqual(vFiled);
  expect(jb.extJudgeFileSha256(vBytes)).toEqual({ ok: true, fileSha256: "f62e6444bf5ff8d79eb1680a1e28ab98234f2c593a11bd3449fe3c12b4fc0b24" });
  expect([vBytes.includes("primaryJudges"), bytes.includes("citationId")]).toEqual([false, false]);
});
