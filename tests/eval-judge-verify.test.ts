// EM-J1b2 RED->GREEN: read-only verifyJudgeRunEvidence for discovery/dev (SPEC s5.2 steps 1-4).
import { describe, expect, it, vi } from "vitest";
import { judgeKeyOf } from "../src/eval/judge-key.js";
import { judgeRunManifestDigest, parseJudgeRunManifest } from "../src/eval/judge-manifest.js";
import { judgeTieBreakDigest } from "../src/eval/judge-tiebreak.js";
import { canonicalBytes, digestOfPreimage, sha256Hex } from "../src/ontology-guardian/canonical.js";
import { verifyJudgeRunEvidence } from "../src/eval/judge-verify.js";
import type { JudgeCiteUnit, JudgeIdentity, JudgeVerdictRecord } from "../src/eval/judge-types.js";
type Obj = Record<string, unknown>;
const d = (c: string): string => c.repeat(64);
const A: JudgeIdentity = { model: "model-a", modelVersion: null, promptDigest: d("a"), promptId: "rubric-1" };
const B: JudgeIdentity = { model: "model-b", modelVersion: "v1", promptDigest: d("a"), promptId: "rubric-1" };
const T: JudgeIdentity = { model: "model-c", modelVersion: "v2", promptDigest: d("c"), promptId: "rubric-1" };
const unit = (n: number): JudgeCiteUnit => ({
  citationId: `cit-${n}`, quote: `${n} rue Exemple`, sourceSha256: d("b"), value: `${n} rue Exemple`, fieldPath: "office.street",
});
const rec = (u: JudgeCiteUnit, judge: JudgeIdentity, acceptable: boolean, runRef = "run-active"): JudgeVerdictRecord => ({
  judgeKey: judgeKeyOf(u, judge), entityId: "e1", slotKey: "office.street", citationId: u.citationId, value: u.value,
  sourceSha256: u.sourceSha256, judge, runRef, acceptable, reasonCode: acceptable ? "paraphrase-support" : "contradicted",
});
type Prim = { kind: "ok" | "cache"; acceptable: boolean } | { kind: "failed" | "abstained" | "unavailable" | "missing" };
type TieSpec = boolean | "cache" | "unavailable" | "budget_cap_stopped" | "live_failed" | "live_abstained" | "disabled";
interface UnitSpec { n: number; isAudit: boolean; a: Prim; b: Prim; tie?: TieSpec }
const ok = (acceptable: boolean): Prim => ({ kind: "ok", acceptable });
const cache = (acceptable: boolean): Prim => ({ kind: "cache", acceptable });
const primDisp = (p: Prim): string => p.kind === "ok" ? "live_resolved" : p.kind === "cache" ? "cache_hit" :
  p.kind === "missing" ? "missing_record" : p.kind;
const primSub = (p: Prim): string | undefined => p.kind === "failed" ? "timeout" : p.kind === "unavailable" ? "transport_error" : undefined;
const seat = (seatId: string, maker: string, identity: JudgeIdentity): Obj => ({ provider: "mesh", seatId, maker, identity });
interface BuildOpts { partition?: string; claimLevel?: string; tieBreakPartitions?: string[]; maxTieBreakRate?: number;
  maxTieBreakCalls?: number; extractionRunDigest?: string | null; sourceManifestDigest?: string; provenance?: Obj[];
  liveRunRef?: string; tieSequence?: TieSpec[] }
interface Built { bundle: Obj; registered: Obj; eligible: Obj[]; specs: UnitSpec[] }
const clone = <X>(v: X): X => structuredClone(v) as X;
function buildBundle(specs: UnitSpec[], opts: BuildOpts = {}): Built {
  const partition = opts.partition ?? "dev";
  const claimLevel = opts.claimLevel ?? "selection";
  const discovery = claimLevel === "discovery";
  const srcDigest = opts.sourceManifestDigest ?? d("e");
  const eligible = specs.map((s) => ({ unitId: `unit-${s.n}`, isAudit: s.isAudit, keyPrimaryA: judgeKeyOf(unit(s.n), A),
    keyPrimaryB: judgeKeyOf(unit(s.n), B), keyTieBreaker: judgeKeyOf(unit(s.n), T) }));
  const eligByUnit = new Map(eligible.map((e, i) => [e.unitId, { e, s: specs[i]! }]));
  const primRecords: JudgeVerdictRecord[] = [];
  const auditRecords: JudgeVerdictRecord[] = [];
  const tieRecords: JudgeVerdictRecord[] = [];
  const primLedger: Obj[] = [];
  const unresolved: Obj = {};
  for (const s of specs) {
    const u = unit(s.n);
    for (const [p, judge, seatName] of [[s.a, A, "primaryA"], [s.b, B, "primaryB"]] as const) {
      const entry: Obj = { seat: seatName, judgeKey: judgeKeyOf(u, judge), isAudit: s.isAudit, disposition: primDisp(p) };
      if (p.kind === "cache") entry.sourceManifestDigest = srcDigest;
      const sub = primSub(p);
      if (sub) entry.subCause = sub;
      primLedger.push(entry);
      if (p.kind === "ok" || p.kind === "cache") {
        const r = rec(u, judge, p.acceptable, p.kind === "cache" ? "run-source" : (opts.liveRunRef ?? "run-active"));
        (s.isAudit ? auditRecords : primRecords).push(r);
      }
    }
    void eligByUnit;
  }
  const bothOk = (s: UnitSpec): boolean => (s.a.kind === "ok" || s.a.kind === "cache") && (s.b.kind === "ok" || s.b.kind === "cache");
  const splits = specs.filter((s) => bothOk(s) && (s.a as { acceptable: boolean }).acceptable !== (s.b as { acceptable: boolean }).acceptable);
  const tieKeyOfSpec = (s: UnitSpec): string => judgeKeyOf(unit(s.n), T);
  const sortedSplits = [...splits].sort((x, y) => (tieKeyOfSpec(x) < tieKeyOfSpec(y) ? -1 : 1));
  const tieLedger: Obj[] = [];
  const tieByKey = new Map<string, TieSpec>();
  sortedSplits.forEach((s, i) => {
    const tie = opts.tieSequence?.[i] ?? s.tie ?? true;
    const key = tieKeyOfSpec(s);
    tieByKey.set(key, tie);
    const e: Obj = { judgeKey: key, disposition: tie === true || tie === false ? "live_resolved" : tie === "cache" ? "cache_hit" :
      tie === "disabled" ? "third_seat_disabled_partition" : tie };
    if (tie === "cache") e.sourceManifestDigest = srcDigest;
    if (tie === "live_failed") e.subCause = "timeout";
    tieLedger.push(e);
    if (tie === true || tie === false) tieRecords.push(rec(unit(s.n), T, tie, opts.liveRunRef ?? "run-active"));
    if (tie === "cache") tieRecords.push(rec(unit(s.n), T, true, "run-source"));
  });
  for (const s of specs) {
    const uid = `unit-${s.n}`;
    if (!bothOk(s)) {
      const rank: Record<string, number> = { missing: 0, unavailable: 1, failed: 2, abstained: 3 };
      const bad = [s.a, s.b].filter((p) => p.kind !== "ok" && p.kind !== "cache")
        .sort((x, y) => rank[x.kind]! - rank[y.kind]!)[0]!;
      const status = `primary_${bad.kind === "missing" ? "missing_record" : bad.kind}`;
      const entry: Obj = { stage: "primary", status };
      const sub = primSub(bad);
      if (sub) {
        entry.subCause = sub;
      }
      unresolved[uid] = entry;
    } else if ((s.a as { acceptable: boolean }).acceptable !== (s.b as { acceptable: boolean }).acceptable) {
      const tie = tieByKey.get(tieKeyOfSpec(s))!;
      if (tie !== true && tie !== false && tie !== "cache") {
        const map: Record<string, string> = { unavailable: "third_judge_unavailable", budget_cap_stopped: "budget_cap_stopped",
          live_failed: "third_judge_failed", live_abstained: "third_judge_abstained", disabled: "third_seat_disabled_partition" };
        const entry: Obj = { stage: "tiebreak", status: map[tie as string] };
        if (tie === "live_failed") {
          entry.subCause = "timeout";
        }
        unresolved[uid] = entry;
      }
    }
  }
  primLedger.sort((x, y) => (String(x.judgeKey) + String(x.seat) < String(y.judgeKey) + String(y.seat) ? -1 : 1));
  primRecords.sort((x, y) => (x.judgeKey < y.judgeKey ? -1 : 1));
  auditRecords.sort((x, y) => (x.judgeKey < y.judgeKey ? -1 : 1));
  tieRecords.sort((x, y) => (x.judgeKey < y.judgeKey ? -1 : 1));
  const primaryFile: Obj = { schema: "engram.citation-validator.judge-verdicts/v1", judges: [A, B], records: primRecords,
    judgeDigest: digestOfPreimage({ judges: [A, B], records: primRecords }) };
  const auditFile: Obj | null = specs.some((s) => s.isAudit) ? { schema: "engram.citation-validator.judge-verdicts/v1", judges: [A, B],
    records: auditRecords, judgeDigest: digestOfPreimage({ judges: [A, B], records: auditRecords }) } : null;
  const tieFile: Obj = { schema: "engram.eval.judge-tiebreak/v1", primaryJudges: [A, B], tieBreaker: T, records: tieRecords,
    judgeDigest: judgeTieBreakDigest([A, B], T, tieRecords) };
  const tieEntries = tieLedger as Obj[];
  const cached = tieEntries.filter((e) => e.disposition === "cache_hit").length;
  const attempted = tieEntries.filter((e) => ["live_resolved", "live_abstained", "live_failed"].includes(String(e.disposition))).length;
  const uncalled = tieEntries.filter((e) => ["unavailable", "budget_cap_stopped", "third_seat_disabled_partition"].includes(String(e.disposition))).length;
  const rate = opts.maxTieBreakRate ?? 0.5;
  const maxCalls = opts.maxTieBreakCalls ?? 1;
  const provRefs = new Set<string>([...primLedger, ...tieEntries].filter((e) => e.disposition === "cache_hit")
    .map((e) => String(e.sourceManifestDigest)));
  const provenance = opts.provenance ?? (provRefs.size === 0 ? [] : [{ manifestDigest: srcDigest, primaryJudgeFileSha256: d("b"),
    auditPrimaryJudgeFileSha256: d("d"), tieBreakFileSha256: d("f"), partition: "dev", claimLevel: "selection" }]);
  const payload: Obj = {
    schema: "engram.eval.judge-run-manifest/v1", cardDigest: discovery ? null : d("a"), stubDigest: discovery ? d("a") : null,
    datasetDigest: discovery ? null : d("b"), extractionRunDigest: opts.extractionRunDigest ?? (discovery ? null : d("c")),
    sourceBundleDigest: d("d"), partition, claimLevel, judgeConfigId: "cfg-1", judgeConfigDigest: d("9"),
    tieBreakPartitions: opts.tieBreakPartitions ?? ["dev"], makerMapVersion: "em-j1.2", makerMapDigest: d("f"), tuningRecordDigest: null,
    testSelectionDigest: null, slateId: null, slateDigest: null, receiptDigest: null, runAttemptId: null,
    primarySeats: [seat("atlas-seat-1", "atlas", A), seat("boreal-seat-1", "boreal", B)],
    tieBreakerSeat: seat("coral-seat-1", "coral", T), primaryJudges: [A, B], tieBreaker: T, sealedMakerAllowlist: [],
    eligibleUnitsDigest: digestOfPreimage(eligible), judgeableUnitCount: specs.length,
    residualJudgeUnitCount: specs.filter((s) => !s.isAudit).length, auditJudgeUnitCount: specs.filter((s) => s.isAudit).length,
    primaryJudgeFileDigest: primaryFile.judgeDigest, primaryJudgeFileSha256: sha256Hex(canonicalBytes(primaryFile) + "\n"),
    auditPrimaryJudgeFileDigest: auditFile ? auditFile.judgeDigest : null,
    auditPrimaryJudgeFileSha256: auditFile ? sha256Hex(canonicalBytes(auditFile) + "\n") : null,
    tieBreakFileDigest: tieFile.judgeDigest, tieBreakFileSha256: sha256Hex(canonicalBytes(tieFile) + "\n"),
    inputCacheProvenance: provenance, tieBreakBudget: { maxTieBreakRate: rate, maxTieBreakCalls: maxCalls },
    primaryCompletedUnits: specs.filter(bothOk).length, disagreementUnits: splits.length, uniqueTieBreakKeys: tieLedger.length,
    K_max: Math.min(maxCalls, Math.floor(rate * specs.length)), cachedTieBreakHits: cached, attemptedLiveTieBreakCalls: attempted,
    uncalledDisagreements: uncalled, tieBreakCapStopped: tieEntries.some((e) => e.disposition === "budget_cap_stopped"),
    keyLedger: { primary: primLedger, tieBreak: tieLedger }, unresolvedLedger: unresolved,
  };
  if (partition === "test" || partition === "eval-open" || partition === "eval-sealed") payload.tuningRecordDigest = d("8");
  if (partition === "eval-open" || partition === "eval-sealed") payload.testSelectionDigest = d("7");
  const manifest: Obj = { ...payload, manifestDigest: judgeRunManifestDigest(payload as never) };
  const bundle: Obj = { primaryFile, auditPrimaryFile: auditFile, tieBreakFile: tieFile, manifest };
  const registered: Obj = { ...payload, eligibleUnits: eligible, bundleOnlyDiscovery: false, sourceCaches: [] };
  delete registered.keyLedger;
  delete registered.unresolvedLedger;
  return { bundle, registered, eligible, specs };
}
const shaOf = (v: Obj): string => sha256Hex(canonicalBytes(v) + "\n");
function refile(bundle: Obj): Obj {
  const b = clone(bundle);
  const m = b.manifest as Obj;
  const pf = b.primaryFile as Obj;
  pf.judgeDigest = digestOfPreimage({ judges: pf.judges, records: pf.records });
  m.primaryJudgeFileDigest = pf.judgeDigest;
  m.primaryJudgeFileSha256 = shaOf(pf);
  if (b.auditPrimaryFile) {
    const af = b.auditPrimaryFile as Obj;
    af.judgeDigest = digestOfPreimage({ judges: af.judges, records: af.records });
    m.auditPrimaryJudgeFileDigest = af.judgeDigest;
    m.auditPrimaryJudgeFileSha256 = shaOf(af);
  }
  const tf = b.tieBreakFile as Obj;
  tf.judgeDigest = judgeTieBreakDigest([A, B], T, tf.records as JudgeVerdictRecord[]);
  m.tieBreakFileDigest = tf.judgeDigest;
  m.tieBreakFileSha256 = shaOf(tf);
  return redigest(b);
}
function redigest(b: Obj): Obj {
  const out = clone(b);
  const m = out.manifest as Obj;
  delete m.manifestDigest;
  m.manifestDigest = judgeRunManifestDigest(m as never);
  return out;
}
function tamperManifest(bundle: Obj, fn: (m: Obj) => void): Obj {
  const b = clone(bundle);
  fn(b.manifest as Obj);
  return redigest(b);
}
function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    return String((e as { code?: string }).code ?? (e as Error).message);
  }
  return "no-throw";
}
function deepFreeze(v: unknown): unknown {
  if (typeof v === "object" && v !== null) {
    Object.values(v).forEach(deepFreeze);
    Object.freeze(v);
  }
  return v;
}
const defaultSpecs = (): UnitSpec[] => [
  { n: 1, isAudit: false, a: ok(true), b: ok(true) },
  { n: 2, isAudit: false, a: ok(true), b: ok(false), tie: false },
  { n: 3, isAudit: false, a: ok(true), b: ok(false), tie: "cache" },
  { n: 4, isAudit: true, a: ok(false), b: ok(false) },
  { n: 5, isAudit: false, a: { kind: "failed" }, b: ok(true) },
  { n: 6, isAudit: false, a: { kind: "missing" }, b: { kind: "missing" } },
];
function defaultBuilt(): Built & { source: Built } {
  const source = buildBundle([{ n: 3, isAudit: false, a: ok(true), b: ok(false), tie: true }], { liveRunRef: "run-source", maxTieBreakRate: 1 });
  const srcM = source.bundle.manifest as Obj;
  const provenance = [{ manifestDigest: srcM.manifestDigest, primaryJudgeFileSha256: srcM.primaryJudgeFileSha256,
    auditPrimaryJudgeFileSha256: srcM.auditPrimaryJudgeFileSha256, tieBreakFileSha256: srcM.tieBreakFileSha256,
    partition: srcM.partition, claimLevel: srcM.claimLevel }];
  const built = buildBundle(defaultSpecs(), { sourceManifestDigest: String(srcM.manifestDigest), provenance });
  built.registered.sourceCaches = [{ bundle: source.bundle, registered: source.registered }];
  return { ...built, source };
}
describe("verifyJudgeRunEvidence (EM-J1b2)", () => {
  it("budget_replay_rejects_wrong_cap_dispositions", () => {
    const { bundle, registered } = defaultBuilt();
    expect(() => verifyJudgeRunEvidence(bundle as never, registered as never)).not.toThrow();
    const wrongK = tamperManifest(bundle, (m) => {
      m.K_max = 2;
    });
    expect(parseJudgeRunManifest(wrongK.manifest)).toBeTruthy();
    expect(codeOf(() => verifyJudgeRunEvidence(wrongK as never, registered as never))).toMatch(/K_max|budget/);
    const splitSpecs: UnitSpec[] = [1, 2, 3].map((n) => ({ n, isAudit: false, a: ok(true), b: ok(false) }));
    const capOpts = { maxTieBreakRate: 1, maxTieBreakCalls: 1, tieSequence: [true, "budget_cap_stopped", "budget_cap_stopped"] as TieSpec[] };
    const capped = buildBundle(splitSpecs, capOpts);
    expect(() => verifyJudgeRunEvidence(capped.bundle as never, capped.registered as never)).not.toThrow();
    const lateBuilt = buildBundle(splitSpecs, { maxTieBreakRate: 1, maxTieBreakCalls: 1,
      tieSequence: [true, "unavailable", "budget_cap_stopped"] as TieSpec[] });
    expect(parseJudgeRunManifest(lateBuilt.bundle.manifest)).toBeTruthy();
    expect(codeOf(() => verifyJudgeRunEvidence(lateBuilt.bundle as never, lateBuilt.registered as never))).toMatch(/budget/);
    const earlyBuilt = buildBundle(splitSpecs, { maxTieBreakRate: 1, maxTieBreakCalls: 1,
      tieSequence: ["budget_cap_stopped", true, true] as TieSpec[] });
    expect(parseJudgeRunManifest(earlyBuilt.bundle.manifest)).toBeTruthy();
    expect(codeOf(() => verifyJudgeRunEvidence(earlyBuilt.bundle as never, earlyBuilt.registered as never))).toMatch(/budget/);
    const zeroCap = buildBundle(splitSpecs.slice(0, 1), { maxTieBreakRate: 1, maxTieBreakCalls: 0, tieSequence: ["unavailable"] });
    expect(parseJudgeRunManifest(zeroCap.bundle.manifest)).toBeTruthy();
    expect(codeOf(() => verifyJudgeRunEvidence(zeroCap.bundle as never, zeroCap.registered as never))).toMatch(/budget/);
  });
  it("open_cache_hit_requires_verified_source_provenance", () => {
    const { bundle, registered } = defaultBuilt();
    const noSource = clone(registered);
    noSource.sourceCaches = [];
    expect(codeOf(() => verifyJudgeRunEvidence(bundle as never, noSource as never))).toMatch(/source/);
    const forged = clone(bundle);
    const trecs = (forged.tieBreakFile as Obj).records as Obj[];
    trecs.find((r) => r.runRef === "run-source")!.runRef = "run-forged";
    expect(codeOf(() => verifyJudgeRunEvidence(refile(forged) as never, registered as never))).toMatch(/source|byte|provenance/);
    const badProv = tamperManifest(bundle, (m) => {
      ((m.inputCacheProvenance as Obj[])[0]!).tieBreakFileSha256 = d("0");
    });
    expect(codeOf(() => verifyJudgeRunEvidence(badProv as never, registered as never))).toMatch(/provenance|source/);
    const cyclic = clone(registered);
    cyclic.sourceCaches = [{ bundle, registered: clone(registered) }];
    expect(codeOf(() => verifyJudgeRunEvidence(bundle as never, cyclic as never))).toMatch(/cycle|source/);
    expect(() => verifyJudgeRunEvidence(bundle as never, registered as never)).not.toThrow();
  });
  it("primary_audit_file_disjointness_and_audit_rejection_in_primary", () => {
    const { bundle, registered } = defaultBuilt();
    const withAuditInPrimary = clone(bundle);
    const precs = (withAuditInPrimary.primaryFile as Obj).records as Obj[];
    const arecs = (withAuditInPrimary.auditPrimaryFile as Obj).records as Obj[];
    precs.push(clone(arecs[0]!));
    precs.sort((x, y) => (String(x.judgeKey) < String(y.judgeKey) ? -1 : 1));
    expect(codeOf(() => verifyJudgeRunEvidence(refile(withAuditInPrimary) as never, registered as never)))
      .toMatch(/overlap|disjoint|audit|coverage/);
    const withResidInAudit = clone(bundle);
    const arecs2 = (withResidInAudit.auditPrimaryFile as Obj).records as Obj[];
    const precs2 = (withResidInAudit.primaryFile as Obj).records as Obj[];
    arecs2.push(clone(precs2[0]!));
    arecs2.sort((x, y) => (String(x.judgeKey) < String(y.judgeKey) ? -1 : 1));
    expect(codeOf(() => verifyJudgeRunEvidence(refile(withResidInAudit) as never, registered as never)))
      .toMatch(/overlap|disjoint|audit|coverage/);
  });
  it("offline_resolver_unanimous_and_majority", () => {
    const { bundle, registered } = defaultBuilt();
    const wrongCfg = clone(registered);
    wrongCfg.judgeConfigDigest = d("0");
    expect(codeOf(() => verifyJudgeRunEvidence(bundle as never, wrongCfg as never))).toMatch(/registered|judgeConfigDigest/);
    const out = verifyJudgeRunEvidence(bundle as never, registered as never) as unknown as Obj;
    const byUnit = new Map((out.resolutions as Obj[]).map((r) => [r.unitId, r]));
    expect(byUnit.get("unit-1")).toMatchObject({ outcome: "accepted", basis: "unanimous_2of2" });
    expect(byUnit.get("unit-2")).toMatchObject({ outcome: "rejected", basis: "majority_2of3" });
    expect(byUnit.get("unit-3")).toMatchObject({ outcome: "accepted", basis: "majority_2of3" });
    expect(byUnit.get("unit-4")).toMatchObject({ isAudit: true, outcome: "rejected", basis: "unanimous_2of2" });
    expect(byUnit.get("unit-5")).toMatchObject({ outcome: "unresolved", status: "primary_failed" });
    expect(byUnit.get("unit-6")).toMatchObject({ outcome: "unresolved", status: "primary_missing_record" });
    expect(out).toMatchObject({ primaryCompletedUnits: 4, disagreementUnits: 2, K_max: 1, attemptedLiveTieBreakCalls: 1 });
  });
  it("third_seat_on_disabled_partition_rejected", () => {
    const specs: UnitSpec[] = [{ n: 1, isAudit: false, a: ok(true), b: ok(true) },
      { n: 2, isAudit: false, a: ok(true), b: ok(false), tie: "disabled" }];
    const built = buildBundle(specs, { tieBreakPartitions: ["discovery"] });
    const out = verifyJudgeRunEvidence(built.bundle as never, built.registered as never) as unknown as Obj;
    expect(out.resolutions).toContainEqual(expect.objectContaining({ unitId: "unit-2", outcome: "unresolved",
      status: "third_seat_disabled_partition" }));
    const consumed = clone(built.bundle);
    const tf = consumed.tieBreakFile as Obj;
    tf.records = [rec(unit(2), T, true)];
    tf.judgeDigest = judgeTieBreakDigest([A, B], T, tf.records as JudgeVerdictRecord[]);
    const consumedM = consumed.manifest as Obj;
    consumedM.tieBreakFileDigest = tf.judgeDigest;
    consumedM.tieBreakFileSha256 = shaOf(tf);
    expect(codeOf(() => verifyJudgeRunEvidence(redigest(consumed) as never, built.registered as never)))
      .toMatch(/third_seat_disabled_partition|disabled/);
    // L03 parser already rejects live/cached ledger dispositions on a disabled partition.
    const liveBuilt = buildBundle(specs, { tieBreakPartitions: ["discovery"], tieSequence: [true] });
    expect(() => parseJudgeRunManifest(liveBuilt.bundle.manifest)).toThrow(/third-seat|third_seat/);
    expect(codeOf(() => verifyJudgeRunEvidence(liveBuilt.bundle as never, liveBuilt.registered as never)))
      .toMatch(/third-seat|third_seat|third_seat_disabled_partition/);
    const cachedBuilt = buildBundle(specs, { tieBreakPartitions: ["discovery"], tieSequence: ["cache"] });
    expect(() => parseJudgeRunManifest(cachedBuilt.bundle.manifest)).toThrow(/third-seat|third_seat/);
    expect(codeOf(() => verifyJudgeRunEvidence(cachedBuilt.bundle as never, cachedBuilt.registered as never)))
      .toMatch(/third-seat|third_seat|third_seat_disabled_partition/);
    const wrongReg = clone(built.registered);
    wrongReg.tieBreakPartitions = ["dev", "discovery"];
    expect(codeOf(() => verifyJudgeRunEvidence(built.bundle as never, wrongReg as never))).toMatch(/registered|tieBreakPartitions/);
  });
  it("verify_makes_zero_port_calls_and_zero_mutations", () => {
    const { bundle, registered } = defaultBuilt();
    let fetchCalls = 0;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((): never => {
      fetchCalls += 1;
      throw new Error("egress-fetch");
    });
    try {
      expect(() => verifyJudgeRunEvidence(bundle as never, registered as never)).not.toThrow();
    } finally {
      fetchSpy.mockRestore();
    }
    expect(fetchCalls).toBe(0);
    const portCall = vi.fn((): never => {
      throw new Error("egress-port");
    });
    const withPort = { ...clone(registered), executionPort: { call: portCall } };
    expect(codeOf(() => verifyJudgeRunEvidence(bundle as never, withPort as never))).toMatch(/closed/);
    expect(portCall).not.toHaveBeenCalled();
    const before = JSON.stringify({ bundle, registered });
    expect(() => verifyJudgeRunEvidence(bundle as never, registered as never)).not.toThrow();
    expect(JSON.stringify({ bundle, registered })).toBe(before);
    const frozenBundle = deepFreeze(clone(bundle));
    const frozenReg = deepFreeze(clone(registered));
    expect(() => verifyJudgeRunEvidence(frozenBundle as never, frozenReg as never)).not.toThrow();
  });
  it("test_partition_unsupported_until_em_t2", () => {
    const built = buildBundle([{ n: 1, isAudit: false, a: ok(true), b: ok(true) }], { partition: "test", tieBreakPartitions: ["test"] });
    expect(parseJudgeRunManifest(built.bundle.manifest)).toBeTruthy();
    expect(codeOf(() => verifyJudgeRunEvidence(built.bundle as never, built.registered as never))).toMatch(/unsupported_until_em_t2/);
  });
  it("confirmation_unsupported_until_em_m1c2", () => {
    const open = buildBundle([{ n: 1, isAudit: false, a: ok(true), b: ok(true) }],
      { partition: "eval-open", claimLevel: "confirmation", tieBreakPartitions: ["eval-open"] });
    expect(codeOf(() => verifyJudgeRunEvidence(open.bundle as never, open.registered as never))).toMatch(/unsupported_until_em_m1c2/);
    const devConf = buildBundle([{ n: 1, isAudit: false, a: ok(true), b: ok(true) }], { claimLevel: "confirmation" });
    expect(codeOf(() => verifyJudgeRunEvidence(devConf.bundle as never, devConf.registered as never))).toMatch(/unsupported_until_em_m1c2/);
  });
  it("bundle_only_discovery_null_extraction_run_digest", () => {
    const specs: UnitSpec[] = [{ n: 1, isAudit: false, a: ok(true), b: ok(true) }];
    const opts = { partition: "discovery", claimLevel: "discovery", tieBreakPartitions: ["discovery"] };
    const bundleOnly = buildBundle(specs, opts);
    const regTrue: Obj = { ...clone(bundleOnly.registered), bundleOnlyDiscovery: true };
    expect(() => verifyJudgeRunEvidence(bundleOnly.bundle as never, regTrue as never)).not.toThrow();
    expect(codeOf(() => verifyJudgeRunEvidence(bundleOnly.bundle as never, bundleOnly.registered as never))).toMatch(/extractionRunDigest/);
    const withExtraction = buildBundle(specs, { ...opts, extractionRunDigest: d("c") });
    expect(() => verifyJudgeRunEvidence(withExtraction.bundle as never, withExtraction.registered as never)).not.toThrow();
    const wrongNullReg = clone(regTrue);
    wrongNullReg.extractionRunDigest = d("0");
    expect(codeOf(() => verifyJudgeRunEvidence(bundleOnly.bundle as never, wrongNullReg as never)))
      .toMatch(/extractionRunDigest/);
    const differingNonNull = clone(withExtraction.registered);
    differingNonNull.extractionRunDigest = d("0");
    expect(codeOf(() => verifyJudgeRunEvidence(withExtraction.bundle as never, differingNonNull as never)))
      .toMatch(/extractionRunDigest/);
    const nullReg = clone(withExtraction.registered);
    nullReg.extractionRunDigest = null;
    expect(codeOf(() => verifyJudgeRunEvidence(withExtraction.bundle as never, nullReg as never)))
      .toMatch(/extractionRunDigest/);
  });
  it("s3_records_primary_missing_and_offline_rejects_unlogged_absence", () => {
    const { bundle, registered } = defaultBuilt();
    const out = verifyJudgeRunEvidence(bundle as never, registered as never) as unknown as Obj;
    expect(out.resolutions).toContainEqual(expect.objectContaining({ unitId: "unit-6", status: "primary_missing_record" }));
    const unlogged = clone(bundle);
    const recs = (unlogged.primaryFile as Obj).records as Obj[];
    recs.splice(0, 1);
    expect(codeOf(() => verifyJudgeRunEvidence(refile(unlogged) as never, registered as never))).toMatch(/coverage|missing/);
    const extra = clone(bundle);
    const recs2 = (extra.primaryFile as Obj).records as Obj[];
    recs2.push(clone(recs2[0]!));
    recs2.sort((x, y) => (String(x.judgeKey) < String(y.judgeKey) ? -1 : 1));
    expect(() => verifyJudgeRunEvidence(refile(extra) as never, registered as never)).toThrow();
  });
  it("primary_ledger_audit_residual_swap_rejected", () => {
    const { bundle, registered } = defaultBuilt();
    const swapped = clone(bundle);
    const primRecs = (swapped.primaryFile as Obj).records as Obj[];
    const auditRecs = (swapped.auditPrimaryFile as Obj).records as Obj[];
    const unit1Keys = new Set([judgeKeyOf(unit(1), A), judgeKeyOf(unit(1), B)]);
    const unit4Keys = new Set([judgeKeyOf(unit(4), A), judgeKeyOf(unit(4), B)]);
    const fromPrimary = primRecs.filter((r) => unit1Keys.has(String(r.judgeKey)));
    const fromAudit = auditRecs.filter((r) => unit4Keys.has(String(r.judgeKey)));
    const newPrim = [...primRecs.filter((r) => !unit1Keys.has(String(r.judgeKey))), ...fromAudit];
    const newAudit = [...auditRecs.filter((r) => !unit4Keys.has(String(r.judgeKey))), ...fromPrimary];
    newPrim.sort((x, y) => (String(x.judgeKey) < String(y.judgeKey) ? -1 : 1));
    newAudit.sort((x, y) => (String(x.judgeKey) < String(y.judgeKey) ? -1 : 1));
    (swapped.primaryFile as Obj).records = newPrim;
    (swapped.auditPrimaryFile as Obj).records = newAudit;
    const ledger = ((swapped.manifest as Obj).keyLedger as Obj).primary as Obj[];
    for (const entry of ledger) {
      if (unit1Keys.has(String(entry.judgeKey)) || unit4Keys.has(String(entry.judgeKey))) {
        entry.isAudit = !(entry.isAudit as boolean);
      }
    }
    const refilled = refile(swapped);
    expect(parseJudgeRunManifest(refilled.manifest)).toBeTruthy();
    expect(codeOf(() => verifyJudgeRunEvidence(refilled as never, registered as never))).toMatch(/coverage|eligible/);
  });
  it("unresolved_ledger_swapped_entries_rejected", () => {
    const { bundle, registered } = defaultBuilt();
    const swapped = tamperManifest(bundle, (m) => {
      const ledger = m.unresolvedLedger as Obj;
      const five = clone(ledger["unit-5"]);
      ledger["unit-5"] = clone(ledger["unit-6"]);
      ledger["unit-6"] = five;
    });
    expect(parseJudgeRunManifest(swapped.manifest)).toBeTruthy();
    expect(codeOf(() => verifyJudgeRunEvidence(swapped as never, registered as never))).toMatch(/unresolved/);
    const wrongCompleted = tamperManifest(bundle, (m) => {
      m.primaryCompletedUnits = 5;
    });
    expect(parseJudgeRunManifest(wrongCompleted.manifest)).toBeTruthy();
    expect(codeOf(() => verifyJudgeRunEvidence(wrongCompleted as never, registered as never)))
      .toMatch(/population|primaryCompleted|unresolved/);
    const wrongResidual = tamperManifest(bundle, (m) => {
      m.residualJudgeUnitCount = 6;
      m.judgeableUnitCount = 7;
    });
    expect(parseJudgeRunManifest(wrongResidual.manifest)).toBeTruthy();
    expect(codeOf(() => verifyJudgeRunEvidence(wrongResidual as never, registered as never)))
      .toMatch(/population|residual|judgeable/);
  });
  it("closed_inputs_reject_unknown_and_malformed_registered", () => {
    const { bundle, registered } = defaultBuilt();
    const bundleExtra = { ...clone(bundle), executionPort: { call: () => undefined } };
    expect(codeOf(() => verifyJudgeRunEvidence(bundleExtra as never, registered as never))).toMatch(/closed/);
    const regExtra = { ...clone(registered), executionPort: { call: () => undefined } };
    expect(codeOf(() => verifyJudgeRunEvidence(bundle as never, regExtra as never))).toMatch(/closed/);
    const regBogus = { ...clone(registered), bogus: 1 };
    expect(codeOf(() => verifyJudgeRunEvidence(bundle as never, regBogus as never))).toMatch(/closed/);
    const regMissing = clone(registered);
    delete regMissing.judgeConfigDigest;
    expect(codeOf(() => verifyJudgeRunEvidence(bundle as never, regMissing as never))).toMatch(/closed/);
    const regBadPartition = clone(registered);
    regBadPartition.partition = "nope";
    expect(codeOf(() => verifyJudgeRunEvidence(bundle as never, regBadPartition as never))).toMatch(/closed|partition/);
    const eligExtra = clone(registered);
    const eligList = eligExtra.eligibleUnits as Obj[];
    eligList[0] = { ...eligList[0]!, bogus: 1 };
    expect(codeOf(() => verifyJudgeRunEvidence(bundle as never, eligExtra as never))).toMatch(/closed/);
    const eligBad = clone(registered);
    const badList = eligBad.eligibleUnits as Obj[];
    badList[0]!.isAudit = "yes";
    expect(codeOf(() => verifyJudgeRunEvidence(bundle as never, eligBad as never))).toMatch(/closed|eligible/);
    const eligMissing = clone(registered);
    const missList = eligMissing.eligibleUnits as Obj[];
    delete missList[0]!.keyPrimaryB;
    expect(codeOf(() => verifyJudgeRunEvidence(bundle as never, eligMissing as never))).toMatch(/closed/);
    const regBadBundleOnly = clone(registered);
    regBadBundleOnly.bundleOnlyDiscovery = "yes";
    expect(codeOf(() => verifyJudgeRunEvidence(bundle as never, regBadBundleOnly as never))).toMatch(/closed|bundleOnly/);
    const cacheExtra = clone(registered);
    cacheExtra.sourceCaches = [{ bundle: clone(bundle), registered: clone(registered), bogus: 1 }];
    expect(codeOf(() => verifyJudgeRunEvidence(bundle as never, cacheExtra as never))).toMatch(/closed/);
  });
  it("primary_cache_hit_verified_against_source", () => {
    const source = buildBundle([{ n: 11, isAudit: false, a: ok(true), b: ok(false), tie: true }],
      { liveRunRef: "run-source", maxTieBreakRate: 1 });
    const srcM = source.bundle.manifest as Obj;
    const provenance = [{ manifestDigest: srcM.manifestDigest, primaryJudgeFileSha256: srcM.primaryJudgeFileSha256,
      auditPrimaryJudgeFileSha256: srcM.auditPrimaryJudgeFileSha256, tieBreakFileSha256: srcM.tieBreakFileSha256,
      partition: srcM.partition, claimLevel: srcM.claimLevel }];
    const built = buildBundle([{ n: 11, isAudit: false, a: cache(true), b: ok(true) }],
      { sourceManifestDigest: String(srcM.manifestDigest), provenance });
    built.registered.sourceCaches = [{ bundle: source.bundle, registered: source.registered }];
    expect(() => verifyJudgeRunEvidence(built.bundle as never, built.registered as never)).not.toThrow();
    const noSource = clone(built.registered);
    noSource.sourceCaches = [];
    expect(codeOf(() => verifyJudgeRunEvidence(built.bundle as never, noSource as never))).toMatch(/source/);
    const forged = clone(built.bundle);
    const precs = (forged.primaryFile as Obj).records as Obj[];
    const target = precs.find((r) => r.runRef === "run-source");
    target!.runRef = "run-forged";
    expect(codeOf(() => verifyJudgeRunEvidence(refile(forged) as never, built.registered as never)))
      .toMatch(/source|byte|provenance/);
  });
  it("non_plain_prototype_closed_inputs_rejected", () => {
    const { bundle, registered } = defaultBuilt();
    const fakeRegistered = Object.create(Date.prototype) as Obj;
    Object.assign(fakeRegistered, clone(registered));
    expect(codeOf(() => verifyJudgeRunEvidence(bundle as never, fakeRegistered as never))).toMatch(/closed/);
    const badSeatReg = clone(registered);
    const badSeat = Object.create(Date.prototype) as Obj;
    Object.assign(badSeat, (badSeatReg.primarySeats as Obj[])[0]!);
    (badSeatReg.primarySeats as Obj[])[0] = badSeat;
    expect(codeOf(() => verifyJudgeRunEvidence(bundle as never, badSeatReg as never))).toMatch(/closed/);
    const badJudgeReg = clone(registered);
    const badJudge = Object.create(Date.prototype) as Obj;
    Object.assign(badJudge, (badJudgeReg.primaryJudges as Obj[])[0]!);
    (badJudgeReg.primaryJudges as Obj[])[0] = badJudge;
    expect(codeOf(() => verifyJudgeRunEvidence(bundle as never, badJudgeReg as never))).toMatch(/closed/);
    const badIdentityReg = clone(registered);
    const badIdentity = Object.create(Date.prototype) as Obj;
    Object.assign(badIdentity, ((badIdentityReg.primarySeats as Obj[])[0]!).identity as Obj);
    (((badIdentityReg.primarySeats as Obj[])[0]!) as Obj).identity = badIdentity;
    expect(codeOf(() => verifyJudgeRunEvidence(bundle as never, badIdentityReg as never))).toMatch(/closed/);
    const badTieSeatReg = clone(registered);
    const badTieSeat = Object.create(Date.prototype) as Obj;
    Object.assign(badTieSeat, badTieSeatReg.tieBreakerSeat as Obj);
    badTieSeatReg.tieBreakerSeat = badTieSeat;
    expect(codeOf(() => verifyJudgeRunEvidence(bundle as never, badTieSeatReg as never))).toMatch(/closed/);
    const badTieReg = clone(registered);
    const badTie = Object.create(Date.prototype) as Obj;
    Object.assign(badTie, badTieReg.tieBreaker as Obj);
    badTieReg.tieBreaker = badTie;
    expect(codeOf(() => verifyJudgeRunEvidence(bundle as never, badTieReg as never))).toMatch(/closed/);
  });
  it("malformed_deeply_nested_source_cache_registered_rejected", () => {
    const { bundle, registered, source } = defaultBuilt();
    const deepBad = clone(source.registered);
    deepBad.bogus = 1;
    const levelC = clone(source.registered);
    levelC.sourceCaches = [{ bundle: clone(source.bundle), registered: deepBad }];
    const levelB = clone(source.registered);
    levelB.sourceCaches = [{ bundle: clone(source.bundle), registered: levelC }];
    const regNested = clone(registered);
    regNested.sourceCaches = [{ bundle: clone(source.bundle), registered: levelB }];
    expect(codeOf(() => verifyJudgeRunEvidence(bundle as never, regNested as never))).toMatch(/closed/);
    const regCycle = clone(registered);
    regCycle.sourceCaches = [{ bundle: clone(bundle), registered: regCycle }];
    expect(codeOf(() => verifyJudgeRunEvidence(bundle as never, regCycle as never))).toMatch(/closed/);
  });
  it("input_cache_provenance_closed_and_bound_to_manifest", () => {
    const { bundle, registered } = defaultBuilt();
    const extraKey = clone(registered);
    const provExtra = extraKey.inputCacheProvenance as Obj[];
    provExtra[0] = { ...provExtra[0]!, bogus: 1 };
    expect(codeOf(() => verifyJudgeRunEvidence(bundle as never, extraKey as never))).toMatch(/closed/);
    const provMissingReg = clone(registered);
    const provMissing = provMissingReg.inputCacheProvenance as Obj[];
    delete provMissing[0]!.claimLevel;
    expect(codeOf(() => verifyJudgeRunEvidence(bundle as never, provMissingReg as never))).toMatch(/closed/);
    const badProtoReg = clone(registered);
    const provBad = badProtoReg.inputCacheProvenance as Obj[];
    const fakeProv = Object.create(Date.prototype) as Obj;
    Object.assign(fakeProv, provBad[0]!);
    provBad[0] = fakeProv;
    expect(codeOf(() => verifyJudgeRunEvidence(bundle as never, badProtoReg as never))).toMatch(/closed/);
    const tamperedReg = clone(registered);
    const provTampered = tamperedReg.inputCacheProvenance as Obj[];
    provTampered[0]!.tieBreakFileSha256 = d("0");
    expect(codeOf(() => verifyJudgeRunEvidence(bundle as never, tamperedReg as never)))
      .toMatch(/closed|provenance|registered/);
  });
});
