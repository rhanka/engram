// L13be (SPEC §1.1, §1.3, §5.3-§5.5, §12.4, §13.2): canonical byte reader, raw-file digest,
// schema disjointness and the frozen v1 citation regression. Persisted bytes are RFC 8785
// canonical JSON followed by exactly one LF; the LF enters only the raw fileSha256.
import { expect, it } from "vitest";
import { canonicalBytes, sha256Hex } from "../src/ontology-guardian/canonical.js";
import { judgeFileDigest, judgeKeyOf } from "../src/eval/judge-key.js";
import { extJudgeFileSha256, readExtJudgeVerdictsBytes, serializeExtJudgeVerdictsFile } from "../src/eval/judge-ext-bytes.js";
import { parseExtJudgeVerdictsFile, type ExtJudgeVerdictsFile } from "../src/eval/judge-ext.js";
import type { JudgeIdentity, JudgeVerdictRecord, JudgeVerdictsFile } from "../src/eval/judge-types.js";
const D = (c: string): string => c.repeat(64);
const codec = { currencies: new Set(["EUR"]), roundLabels: new Set(["seed"]) };
const read = (b: string | Uint8Array) => readExtJudgeVerdictsBytes(b, codec);
const fa = { model: "fixture-a", modelVersion: "1", promptDigest: D("2"), rubricVersion: "r1" };
const fb = { model: "fixture-b", modelVersion: "1", promptDigest: D("3"), rubricVersion: "r1" };
const fixtureRecord = { judgeKey: "b257c3bf7605d9f38e747015e53d2f99b25cc997e8b675c8cc4183480fd7b8db", unit: { kind: "field-value",
  sourceSha256: "2a774f0a09dcbdfe7e4cf3e44e6e2ea07afec783f52c16f09f80cb82e38247f3", cardDigest: D("1"), fieldPath: "raised_amount",
  valueX: { value: 5000000, currency: "EUR" }, valueY: { value: 5000000, currency: "EUR" }, tx_locus_ids: ["C1#T1", "C1#T1"],
  quotesDigest: "4d8bf655fb598cf14749a0f458bb3ff0f342eaaa87e9483b26cf6d7023f71dae",
  excerptDigest: "0eb41c0745f338160d30764a6d26fe2490a8348801d03f00ef53c2f1bfb759aa",
  cardExcerptDigest: "2fb4c09d0c0c99ce0cdc0b984b5dc58d1b275290c8d85b295afe5657189bf648" }, judge: fa, runRef: "fixture-run",
  acceptable: true, reasonCode: "SAME_VALUE", actionCategory: "ACTION_FIELD_SAME_VALUE" };
const envelope = { schema: "engram.eval.judge-verdicts/v1.1", primaryJudges: [fa, fb], records: [fixtureRecord],
  judgeDigest: "bebf62bed9c11582ffd8e10844d1dcffd8b47b599cdc7778cf0afe6305a4ef59" };
const bytes = serializeExtJudgeVerdictsFile(envelope as unknown as ExtJudgeVerdictsFile);
const vA: JudgeIdentity = { model: "model-a", modelVersion: null, promptDigest: D("a"), promptId: "rubric-1" };
const vB: JudgeIdentity = { model: "model-b", modelVersion: "v1", promptDigest: D("a"), promptId: "rubric-1" };
const vUnit = { citationId: "cit-1", quote: "12 rue Exemple", sourceSha256: D("b"), value: "12 rue Exemple", fieldPath: "office.street" };
const vRec = (judge: JudgeIdentity, acceptable: boolean): JudgeVerdictRecord => ({ judgeKey: judgeKeyOf(vUnit, judge), entityId: "e1",
  slotKey: "office.street", citationId: "cit-1", value: "12 rue Exemple", sourceSha256: D("b"), judge, runRef: "run-1",
  acceptable, reasonCode: acceptable ? "paraphrase-support" : "no-support" });
const vRecords = [vRec(vA, true), vRec(vB, false)].sort((x, y) => (x.judgeKey < y.judgeKey ? -1 : 1));
const vFiled: JudgeVerdictsFile = { schema: "engram.citation-validator.judge-verdicts/v1", judges: [vA, vB], records: vRecords,
  judgeDigest: judgeFileDigest([vA, vB], vRecords) };
const vBytes = `${canonicalBytes(vFiled)}\n`;
const rawDigest = "d4d5cd0ecd16ae81c10f5d9aa6f0b5bc4ca780c5ffb2c18fad9133b9ee8a665c";
it("extension_raw_file_digest_vector", () => {
  expect(sha256Hex(bytes)).toBe(rawDigest);
  expect(extJudgeFileSha256(bytes)).toBe(rawDigest);
  expect(extJudgeFileSha256(new TextEncoder().encode(bytes))).toBe(rawDigest);
  expect(read(bytes)).toEqual({ ok: true, file: envelope, fileSha256: rawDigest });
  expect(read(new TextEncoder().encode(bytes)).ok).toBe(true);
});
it("extension_canonical_bytes", () => {
  const body = bytes.slice(0, -1);
  const dup = `{"judgeDigest":"${D("0")}",${body.slice(1)}\n`;
  const pretty = `${JSON.stringify(JSON.parse(body) as unknown, null, 2)}\n`;
  const bomRaw = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode(bytes)]);
  const bad: Array<[string | Uint8Array, RegExp]> = [
    [body, /exactly one LF/], [`${bytes}\n`, /exactly one LF/], [`${body}\r\n`, /canonical/], [`${body} `, /exactly one LF/],
    ["", /exactly one LF/], ["\uFEFF" + bytes, /BOM/], [bomRaw, /BOM/], [pretty, /canonical/], [dup, /canonical/],
    [new Uint8Array([0xff, 0xfe, 0x0a]), /well-formed/], ["[1,2]\n", /canonical/], [bytes.replace("fixture-run", "\\ud800"), /canonical/],
    [7 as unknown as string, /well-formed/],
  ];
  for (const [b, why] of bad) { const r = read(b); expect(r.ok).toBe(false); if (!r.ok) { expect(r.reason).toMatch(why); } }
  const tampered = serializeExtJudgeVerdictsFile({ ...envelope, judgeDigest: D("0") } as unknown as ExtJudgeVerdictsFile);
  expect(read(tampered).ok).toBe(false);
  expect(read(bytes).ok).toBe(true);
});
it("extension_schema_disjoint", () => {
  const v1Read = read(vBytes);
  expect(v1Read.ok).toBe(false);
  if (!v1Read.ok) { expect(v1Read.reason).toMatch(/disjoint/); }
  expect(parseExtJudgeVerdictsFile(vFiled, codec).ok).toBe(false);
  const asV1 = serializeExtJudgeVerdictsFile({ ...envelope, schema: "engram.citation-validator.judge-verdicts/v1" } as unknown as ExtJudgeVerdictsFile);
  expect(read(asV1).ok).toBe(false);
  const asV9 = serializeExtJudgeVerdictsFile({ ...envelope, schema: "engram.eval.judge-verdicts/v9" } as unknown as ExtJudgeVerdictsFile);
  expect(read(asV9).ok).toBe(false);
});
it("extension_v1_regression", () => {
  expect(judgeKeyOf(vUnit, vA)).toBe("c511213743a40936a4d6b91e92d86ad50763d751cfb0b8d743132e34eaa71812");
  expect(vFiled.judgeDigest).toBe("99654cd6d31dd2af4bdf9fa5d9481cb52f7d9cdb45dcbc885c63c0052c91ef8f");
  expect(Object.keys(vFiled).sort()).toEqual(["judgeDigest", "judges", "records", "schema"]);
  expect(`${canonicalBytes(JSON.parse(vBytes.slice(0, -1)) as unknown)}\n`).toBe(vBytes);
  expect(extJudgeFileSha256(vBytes)).toBe(sha256Hex(vBytes));
  expect(vBytes).not.toContain("primaryJudges");
  expect(bytes).not.toContain("citationId");
});
