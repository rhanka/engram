// EM-J1b1 RED->GREEN: closed tie-break + judge-run-manifest parsers (SPEC s5.1/s5.2, PLAN s0.3 item 3).
import { describe, expect, it } from "vitest";
import { parseJudgeVerdicts } from "../src/citation-validator/schemas.js";
import { judgeKeyOf } from "../src/eval/judge-key.js";
import { judgeRunManifestDigest, parseJudgeRunManifest, type JudgeRunManifest, type JudgeRunManifestPayload } from "../src/eval/judge-manifest.js";
import { judgeTieBreakDigest, parseJudgeTieBreak, tieBreakKeyOf } from "../src/eval/judge-tiebreak.js";
import { digestOfPreimage } from "../src/ontology-guardian/canonical.js";
import type { JudgeCiteUnit, JudgeIdentity, JudgeVerdictRecord } from "../src/eval/judge-types.js";
type Obj = Record<string, unknown>;
const d = (c: string): string => c.repeat(64);
const A: JudgeIdentity = { model: "model-a", modelVersion: null, promptDigest: d("a"), promptId: "rubric-1" };
const B: JudgeIdentity = { model: "model-b", modelVersion: "v1", promptDigest: d("a"), promptId: "rubric-1" };
const T: JudgeIdentity = { model: "model-c", modelVersion: "v2", promptDigest: d("c"), promptId: "rubric-1" };
const unit = (n: number): JudgeCiteUnit => ({
  citationId: `cit-${n}`, quote: `${n} rue Exemple`, sourceSha256: d("b"), value: `${n} rue Exemple`, fieldPath: "office.street",
});
const rec = (u: JudgeCiteUnit, judge: JudgeIdentity, acceptable: boolean): JudgeVerdictRecord => ({
  judgeKey: judgeKeyOf(u, judge), entityId: "e1", slotKey: "office.street", citationId: u.citationId, value: u.value,
  sourceSha256: u.sourceSha256, judge, runRef: "run-1", acceptable, reasonCode: acceptable ? "paraphrase-support" : "contradicted",
});
const tbRecords = (): JudgeVerdictRecord[] => [rec(unit(1), T, true), rec(unit(2), T, false), rec(unit(3), T, true)]
  .sort((x, y) => (x.judgeKey < y.judgeKey ? -1 : 1));
const tbFile = (records: JudgeVerdictRecord[] = tbRecords(), over: Obj = {}): Obj => ({
  schema: "engram.eval.judge-tiebreak/v1", primaryJudges: [A, B], tieBreaker: T, records,
  judgeDigest: judgeTieBreakDigest([A, B], T, records), ...over,
});
const K = ["1", "2", "3", "4", "5", "6", "7", "8", "9"].map(d);
const SRC = d("e");
const seat = (seatId: string, maker: string, identity: JudgeIdentity): Obj => ({ provider: "mesh", seatId, maker, identity });
const seatA = seat("atlas-seat-1", "atlas", A), seatB = seat("boreal-seat-1", "boreal", B), seatT = seat("coral-seat-1", "coral", T);
const prov = [{
  manifestDigest: SRC, primaryJudgeFileSha256: d("b"), auditPrimaryJudgeFileSha256: d("d"),
  tieBreakFileSha256: d("f"), partition: "dev", claimLevel: "selection",
}];
const primLedger = (): Obj[] => [
  { seat: "primaryA", judgeKey: K[0], isAudit: false, disposition: "cache_hit", sourceManifestDigest: SRC },
  { seat: "primaryB", judgeKey: K[0], isAudit: false, disposition: "live_resolved" },
  { seat: "primaryA", judgeKey: K[1], isAudit: true, disposition: "failed", subCause: "timeout" },
  { seat: "primaryB", judgeKey: K[1], isAudit: true, disposition: "abstained" },
  { seat: "primaryA", judgeKey: K[2], isAudit: false, disposition: "unavailable" },
  { seat: "primaryB", judgeKey: K[2], isAudit: false, disposition: "missing_record" },
];
const tieLedger = (): Obj[] => [
  { judgeKey: K[3], disposition: "cache_hit", sourceManifestDigest: SRC },
  { judgeKey: K[4], disposition: "live_resolved" },
  { judgeKey: K[5], disposition: "live_abstained" },
  { judgeKey: K[6], disposition: "live_failed", subCause: "malformed_output" },
  { judgeKey: K[7], disposition: "unavailable" },
  { judgeKey: K[8], disposition: "budget_cap_stopped" },
];
const basePayload = (): Obj => ({
  schema: "engram.eval.judge-run-manifest/v1", cardDigest: d("a"), stubDigest: null, datasetDigest: d("b"), extractionRunDigest: d("c"),
  sourceBundleDigest: d("d"), partition: "dev", claimLevel: "selection", judgeConfigId: "cfg-1", judgeConfigDigest: d("9"),
  tieBreakPartitions: ["dev"], makerMapVersion: "em-j1.2", makerMapDigest: d("f"), tuningRecordDigest: null, testSelectionDigest: null,
  slateId: null, slateDigest: null, receiptDigest: null, runAttemptId: null, primarySeats: [seatA, seatB], tieBreakerSeat: seatT,
  primaryJudges: [A, B], tieBreaker: T, sealedMakerAllowlist: [], eligibleUnitsDigest: d("0"), judgeableUnitCount: 10,
  residualJudgeUnitCount: 7, auditJudgeUnitCount: 3, primaryJudgeFileDigest: d("1"), primaryJudgeFileSha256: d("2"),
  auditPrimaryJudgeFileDigest: d("3"), auditPrimaryJudgeFileSha256: d("4"), tieBreakFileDigest: d("5"), tieBreakFileSha256: d("6"),
  inputCacheProvenance: prov, tieBreakBudget: { maxTieBreakRate: 0.5, maxTieBreakCalls: 3 }, primaryCompletedUnits: 9,
  disagreementUnits: 8, uniqueTieBreakKeys: 6, K_max: 3, cachedTieBreakHits: 1, attemptedLiveTieBreakCalls: 3,
  uncalledDisagreements: 2, tieBreakCapStopped: true, keyLedger: { primary: primLedger(), tieBreak: tieLedger() },
  unresolvedLedger: {
    "unit-failed": { stage: "primary", status: "primary_failed", subCause: "timeout" },
    "unit-split": { stage: "tiebreak", status: "budget_cap_stopped" },
  },
});
const sealedPayload = (): Obj => ({
  ...basePayload(), partition: "eval-sealed", claimLevel: "confirmation", tuningRecordDigest: d("8"), testSelectionDigest: d("7"),
  slateId: "slate-1", slateDigest: d("6"), receiptDigest: d("5"), runAttemptId: "attempt-1", tieBreakFileDigest: null, tieBreakFileSha256: null,
  inputCacheProvenance: [], disagreementUnits: 4, uniqueTieBreakKeys: 0, K_max: 0, cachedTieBreakHits: 0, attemptedLiveTieBreakCalls: 0,
  uncalledDisagreements: 4, tieBreakCapStopped: false,
  keyLedger: {
    primary: primLedger().map((e) => (e.disposition === "cache_hit" ?
      { seat: e.seat, judgeKey: e.judgeKey, isAudit: e.isAudit, disposition: "live_resolved" } : e)),
    tieBreak: [],
  },
  unresolvedLedger: { "unit-split": { stage: "tiebreak", status: "sealed_custody_excluded" } },
});
const disabledPayload = (): Obj => ({
  ...basePayload(), partition: "test", tuningRecordDigest: d("8"), disagreementUnits: 3, uniqueTieBreakKeys: 2, cachedTieBreakHits: 0,
  attemptedLiveTieBreakCalls: 0, uncalledDisagreements: 2, tieBreakCapStopped: false,
  keyLedger: {
    primary: primLedger(),
    tieBreak: [
      { judgeKey: K[3], disposition: "third_seat_disabled_partition" },
      { judgeKey: K[4], disposition: "third_seat_disabled_partition" },
    ],
  },
  unresolvedLedger: { "unit-split": { stage: "tiebreak", status: "third_seat_disabled_partition" } },
});
const withDigest = (payload: Obj): Obj => ({ ...payload, manifestDigest: judgeRunManifestDigest(payload as unknown as JudgeRunManifestPayload) });
const parseManifest = (payload: Obj): Obj => parseJudgeRunManifest(withDigest(payload)) as unknown as Obj;
describe("eval judge tiebreak + manifest parsers (EM-J1b1)", () => {
  it("tiebreak_file_closed_shape_and_digest", () => {
    const f = tbFile(), parsed = parseJudgeTieBreak(f);
    expect(parsed.schema).toBe("engram.eval.judge-tiebreak/v1");
    expect(parsed.judgeDigest).toBe(digestOfPreimage({ primaryJudges: [A, B], tieBreaker: T, records: parsed.records }));
    expect(parsed.judgeDigest).toBe(judgeTieBreakDigest([A, B], T, parsed.records));
    expect(() => parseJudgeTieBreak({ ...f, extra: 1 })).toThrow();
    expect(() => parseJudgeTieBreak({ ...f, judgeDigest: d("0") })).toThrow();
    expect(() => parseJudgeTieBreak(tbFile(tbRecords(), { primaryJudges: [B, A] }))).toThrow();
    expect(() => parseJudgeTieBreak(tbFile(tbRecords(), {
      primaryJudges: [A, { ...A, promptId: "rubric-2" }],
    }))).toThrow();
    expect(() => parseJudgeTieBreak(tbFile(tbRecords(), { tieBreaker: { ...T, model: "model-a" } }))).toThrow();
    const reversed = [...tbRecords()].reverse();
    expect(() => parseJudgeTieBreak(tbFile(reversed))).toThrow();
    expect(() => parseJudgeTieBreak(tbFile([tbRecords()[0]!, tbRecords()[0]!]))).toThrow();
    const wrongJudge = [{ ...tbRecords()[0]!, judge: A }];
    expect(() => parseJudgeTieBreak(tbFile(wrongJudge))).toThrow();
    const badPolarity = [{ ...tbRecords()[0]!, acceptable: true, reasonCode: "no-support" }];
    expect(() => parseJudgeTieBreak(tbFile(badPolarity as unknown as JudgeVerdictRecord[]))).toThrow();
    const extraRecField = [{ ...tbRecords()[0]!, cardDigest: d("a") }];
    expect(() => parseJudgeTieBreak(tbFile(extraRecField as unknown as JudgeVerdictRecord[]))).toThrow();
    expect(parseJudgeTieBreak(tbFile([])).records).toEqual([]);
    const noCode = [{ ...tbRecords()[0]! }];
    delete (noCode[0] as unknown as Obj).reasonCode;
    expect(parseJudgeTieBreak(tbFile(noCode as unknown as JudgeVerdictRecord[])).records[0]!.reasonCode).toBeUndefined();
    const altPrompt = [{ ...tbRecords()[0]!, judge: { ...T, promptId: "rubric-2" } }];
    expect(parseJudgeTieBreak(tbFile(altPrompt)).records).toHaveLength(1);
  });
  it("tiebreak_keys_delegate_to_v1_judge_key_domain", () => {
    const parsed = parseJudgeTieBreak(tbFile()), u = unit(1);
    const tRec = parsed.records.find((r) => r.citationId === u.citationId)!;
    expect(tieBreakKeyOf(u, T)).toBe(judgeKeyOf(u, T));
    expect(tieBreakKeyOf(u, T)).toBe(tRec.judgeKey);
    const original = [tbRecords()[0]!];
    const forged = [{ ...original[0]!, judgeKey: d("9") }];
    expect(() => parseJudgeTieBreak({
      ...tbFile(forged), judgeDigest: judgeTieBreakDigest([A, B], T, original),
    })).toThrow();
    expect(parseJudgeTieBreak(tbFile(forged)).records).toEqual(forged);
  });
  it("manifest_key_ledger_closed_dispositions_incl_disabled_partition", () => {
    const m = parseManifest(basePayload());
    expect(m.judgeConfigDigest).toBe(d("9"));
    expect(m.tieBreakPartitions).toEqual(["dev"]);
    expect(m.manifestDigest).toBe(judgeRunManifestDigest(m as unknown as JudgeRunManifest));
    const dis = parseManifest(disabledPayload());
    expect((dis.keyLedger as Obj).tieBreak).toEqual([
      { judgeKey: K[3], disposition: "third_seat_disabled_partition" },
      { judgeKey: K[4], disposition: "third_seat_disabled_partition" },
    ]);
    const disc = parseManifest({
      ...disabledPayload(), partition: "discovery", claimLevel: "discovery",
      stubDigest: d("a"), cardDigest: null, datasetDigest: null,
    });
    expect(disc.stubDigest).toBe(d("a"));
    expect(disc.cardDigest).toBeNull();
    expect(disc.datasetDigest).toBeNull();
    expect(parseManifest({ ...basePayload(), sealedMakerAllowlist: ["atlas", "boreal"] }).sealedMakerAllowlist)
      .toEqual(["atlas", "boreal"]);
    const led = (tie: Obj[]): Obj => ({ ...basePayload(), keyLedger: { primary: primLedger(), tieBreak: tie } });
    expect(() => parseManifest(led([{ judgeKey: K[3], disposition: "third_seat_disabled_partition" }]))).toThrow();
    expect(() => parseManifest({
      ...disabledPayload(),
      keyLedger: { primary: primLedger(), tieBreak: [{ judgeKey: K[3], disposition: "live_resolved" }] },
    })).toThrow();
    expect(() => parseManifest({
      ...disabledPayload(),
      keyLedger: {
        primary: primLedger(),
        tieBreak: [{ judgeKey: K[3], disposition: "cache_hit", sourceManifestDigest: SRC }],
      },
    })).toThrow();
    expect(() => parseManifest(led([{ judgeKey: K[3], disposition: "live_timeout" }]))).toThrow();
    expect(() => parseManifest({
      ...basePayload(),
      keyLedger: {
        primary: [{ seat: "primaryA", judgeKey: K[0], isAudit: false, disposition: "timeout" }],
        tieBreak: [],
      },
    })).toThrow();
    expect(() => parseManifest(led([{
      judgeKey: K[3], disposition: "live_resolved", sourceManifestDigest: SRC,
    }]))).toThrow();
    expect(() => parseManifest(led([{ judgeKey: K[3], disposition: "cache_hit" }]))).toThrow();
    expect(() => parseManifest(led([{
      judgeKey: K[3], disposition: "live_failed", subCause: "exploded",
    }]))).toThrow();
    expect(() => parseManifest({
      ...basePayload(),
      keyLedger: {
        primary: primLedger(),
        tieBreak: [{ judgeKey: K[3], disposition: "cache_hit", sourceManifestDigest: SRC, subCause: "timeout" }],
      },
      uniqueTieBreakKeys: 1, cachedTieBreakHits: 1, attemptedLiveTieBreakCalls: 0,
    })).toThrow();
    expect(() => parseManifest({
      ...basePayload(),
      keyLedger: {
        primary: primLedger(),
        tieBreak: [{ judgeKey: K[3], disposition: "live_resolved", subCause: "timeout" }],
      },
      uniqueTieBreakKeys: 1, cachedTieBreakHits: 0, attemptedLiveTieBreakCalls: 1,
    })).toThrow();
    expect(() => parseManifest({
      ...basePayload(),
      keyLedger: {
        primary: primLedger().map((e, i) => (i === 0 ?
          { seat: e.seat, judgeKey: e.judgeKey, isAudit: e.isAudit, disposition: "live_resolved", subCause: "timeout" } : e)),
        tieBreak: tieLedger(),
      },
    })).toThrow();
    expect(() => parseManifest({ ...basePayload(), cachedTieBreakHits: 2 })).toThrow();
    expect(() => parseManifest({ ...basePayload(), uniqueTieBreakKeys: 5 })).toThrow();
    expect(() => parseManifest({ ...basePayload(), attemptedLiveTieBreakCalls: 2 })).toThrow();
    expect(() => parseManifest({ ...basePayload(), tieBreakPartitions: ["eval-sealed"] })).toThrow();
    expect(() => parseManifest({ ...basePayload(), tieBreakPartitions: [] })).toThrow();
    expect(() => parseManifest({ ...basePayload(), sealedMakerAllowlist: ["coral"] })).toThrow();
    expect(() => parseManifest({ ...basePayload(), sealedMakerAllowlist: ["atlas", "boreal", "coral"] })).toThrow();
  });
  it("manifest_refuses_cache_hit_on_eval_sealed", () => {
    const m = parseManifest(sealedPayload());
    expect(m.partition).toBe("eval-sealed");
    expect(m.tieBreakFileDigest).toBeNull();
    expect(m.inputCacheProvenance).toEqual([]);
    const primCache = { seat: "primaryA", judgeKey: K[0], isAudit: false, disposition: "cache_hit", sourceManifestDigest: SRC };
    expect(() => parseManifest({ ...sealedPayload(), keyLedger: { primary: [primCache], tieBreak: [] } })).toThrow();
    expect(() => parseManifest({
      ...sealedPayload(),
      keyLedger: { primary: [], tieBreak: [{ judgeKey: K[3], disposition: "cache_hit", sourceManifestDigest: SRC }] },
    })).toThrow();
    expect(() => parseManifest({
      ...sealedPayload(), uniqueTieBreakKeys: 1,
      keyLedger: {
        primary: (sealedPayload().keyLedger as Obj).primary,
        tieBreak: [{ judgeKey: K[3], disposition: "unavailable" }],
      },
    })).toThrow();
    expect(() => parseManifest({ ...sealedPayload(), tieBreakFileDigest: d("5") })).toThrow();
    expect(() => parseManifest({ ...sealedPayload(), inputCacheProvenance: prov })).toThrow();
    expect(() => parseManifest({ ...sealedPayload(), receiptDigest: null })).toThrow();
    expect(() => parseManifest({ ...basePayload(), inputCacheProvenance: [] })).toThrow();
    expect(() => parseManifest({
      ...basePayload(),
      inputCacheProvenance: [{ ...prov[0], partition: "eval-sealed", claimLevel: "confirmation" }],
    })).toThrow();
    expect(() => parseManifest({
      ...basePayload(),
      inputCacheProvenance: [{ ...prov[0], claimLevel: "discovery" }],
    })).toThrow();
    expect(() => parseManifest({
      ...basePayload(), partition: "dev", claimLevel: "discovery",
      stubDigest: d("a"), cardDigest: null, datasetDigest: null,
      inputCacheProvenance: [{ ...prov[0], claimLevel: "discovery" }],
    })).toThrow();
    expect(parseManifest({
      ...basePayload(), partition: "discovery", claimLevel: "discovery",
      stubDigest: d("a"), cardDigest: null, datasetDigest: null, tieBreakPartitions: ["dev", "discovery"],
      inputCacheProvenance: [{ ...prov[0], partition: "discovery", claimLevel: "discovery" }],
    }).partition).toBe("discovery");
  });
  it("manifest_refuses_unknown_fields_and_nonboolean_v1_records", () => {
    expect(() => parseManifest({ ...basePayload(), surprise: 1 })).toThrow();
    expect(() => parseManifest({
      ...basePayload(), tieBreakBudget: { maxTieBreakRate: 0.5, maxTieBreakCalls: 3, extra: 1 },
    })).toThrow();
    expect(() => parseManifest({
      ...basePayload(),
      keyLedger: { primary: [{ ...primLedger()[0], extra: 1 }], tieBreak: [] },
    })).toThrow();
    expect(() => parseManifest({
      ...basePayload(),
      unresolvedLedger: { "unit-x": { stage: "primary", status: "primary_failed", extra: 1 } },
    })).toThrow();
    expect(() => parseManifest({
      ...basePayload(), inputCacheProvenance: [{ ...prov[0], extra: 1 }],
    })).toThrow();
    expect((withDigest(basePayload()) as Obj).manifestDigest).toMatch(/^[0-9a-f]{64}$/);
    const tampered = { ...withDigest(basePayload()), primaryCompletedUnits: 8 };
    expect(() => parseJudgeRunManifest(tampered)).toThrow();
    expect(() => parseManifest({ ...basePayload(), tieBreakCapStopped: "false" })).toThrow();
    expect(() => parseManifest({ ...basePayload(), judgeableUnitCount: 10.5 })).toThrow();
    expect(() => parseManifest({ ...basePayload(), K_max: -1 })).toThrow();
    const strBool = [{ ...tbRecords()[0]!, acceptable: "true" }];
    expect(() => parseJudgeTieBreak(tbFile(strBool as unknown as JudgeVerdictRecord[]))).toThrow();
    const numBool = [{ ...tbRecords()[0]!, acceptable: 1 }];
    expect(() => parseJudgeTieBreak(tbFile(numBool as unknown as JudgeVerdictRecord[]))).toThrow();
    const primRecs = [{ ...rec(unit(1), A, true), acceptable: "true" }];
    const prim = { schema: "engram.citation-validator.judge-verdicts/v1", judges: [A, B], records: primRecs, judgeDigest: d("0") };
    expect(() => parseJudgeVerdicts(prim)).toThrow();
  });
  it("manifest_closedness_requires_enumerable_required_keys", () => {
    const hiddenTop = withDigest(basePayload());
    Object.defineProperty(hiddenTop, "schema", { value: hiddenTop.schema, enumerable: false });
    hiddenTop.manifestDigest = judgeRunManifestDigest(hiddenTop as unknown as JudgeRunManifestPayload);
    expect(() => parseJudgeRunManifest(hiddenTop)).toThrow(/must be closed/);
    const hiddenNested = withDigest(basePayload());
    const entry = ((hiddenNested.keyLedger as Obj).primary as Obj[])[0]!;
    Object.defineProperty(entry, "judgeKey", { value: entry.judgeKey, enumerable: false });
    expect(() => parseJudgeRunManifest(hiddenNested)).toThrow(/must be closed/);
  });
});
