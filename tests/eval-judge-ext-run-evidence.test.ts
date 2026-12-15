import { expect, it, vi } from "vitest";
import { createOpenCacheStore } from "../src/eval/judge-custody-cache.js";
import { extJudgeKey } from "../src/eval/judge-ext-key.js";
import { CLASS_REASON_ROWS as rows } from "../src/eval/judge-ext-reasons.js";
import { buildExtEvidence } from "../src/eval/judge-ext-run-evidence.js";
const d = "a".repeat(64), pin = "b".repeat(64), codec = { currencies: new Set<string>(), roundLabels: new Set<string>() };
const unit = { kind: "class", sourceSha256: d, cardDigest: d, tx_locus_id: "C1#T2", eventType: "x",
  itemDigest: d, excerptDigest: d, cardExcerptDigest: d } as const;
const judge = { model: "m", promptDigest: d, rubricVersion: "r" }, judgeKey = extJudgeKey(unit, judge);
const record = { unit, judge, judgeKey, runRef: "run", ...rows[2] };
const origin = { schema: "engram.eval.judge-run-manifest/v1.1", partition: "dev", claimLevel: "selection", budgetScopeId: "s", manifestDigest: pin };
const build = (records: unknown[], patch = {}) => buildExtEvidence("dev", "s", [pin], () => ({ ...origin, records, ...patch }), codec);
it("round trips scoped category", () => {
  const index = build([record]);
  expect(index.ok && index.lookup("s", judgeKey)).toStrictEqual({ record, sourceManifestDigest: pin });
  expect(index.ok && index.lookup("other", judgeKey)).toBeNull();
});
it("rejects forged origin", () => expect(build([record], { manifestDigest: d })).toEqual({ ok: false, code: "INVALID_JUDGE_EXT_ORIGIN" }));
it.each([rows[3], rows[0]])("rejects conflict $reasonCode", row => {
  expect(build([record, { ...record, ...row }])).toEqual({ ok: false, code: "JUDGE_EXT_CONFLICT" });
});
it("isolates both versions", () => {
  const v1 = { judgeKey: d, acceptable: false, runRef: "run", sourceManifestDigest: pin, partition: "dev", claimLevel: "selection" } as const;
  expect(build(createOpenCacheStore([v1]).entries.slice())).toEqual({ ok: false, code: "INVALID_JUDGE_EXT_SCHEMA" });
  expect(build([{ ...record, judgeKey: d }])).toEqual({ ok: false, code: "INVALID_JUDGE_EXT_SCHEMA" });
  const index = build([record]);
  const mixed = { ...v1, judgeKey, ...(index.ok && index.lookup("s", judgeKey)) };
  expect(() => createOpenCacheStore([mixed])).toThrow();
});
it.each(["eval-sealed", "discovery"])("isolates %s", partition => {
  const read = vi.fn(() => ({ ...origin, records: [record] }));
  expect(buildExtEvidence(partition, "s", [pin], read, codec)).toEqual({ ok: false, code: "JUDGE_EXT_CUSTODY" });
  expect(read).not.toHaveBeenCalled();
  expect(build([record], { partition })).toEqual({ ok: false, code: "JUDGE_EXT_CUSTODY" });
});
