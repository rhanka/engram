// EM-J1b2 (SPEC s5.2 steps 1-4): read-only offline verifier for discovery/dev v1 evidence.
// Parses closed files, cross-binds registered inputs, replays the running budget,
// verifies source-cache provenance; 2-of-2 / 2-of-3 resolution lives in judge-verify-resolver.ts.
import { parseJudgeVerdicts } from "../citation-validator/schemas.js";
import { parseJudgeRunManifest } from "./judge-manifest.js";
import type { DigestOrNull, JudgeRunManifestPayload } from "./judge-manifest.js";
import { parseJudgeTieBreak } from "./judge-tiebreak.js";
import { assertClosedVerifyInputs } from "./judge-verify-closed.js";
import { assertNoTieBreakRecordsOnDisabledPartition, assertPopulationCounters, assertPrimaryLedgerBoundToEligible,
  replayTieBreakBudget, resolveEligibleUnits } from "./judge-verify-resolver.js";
import { canonicalBytes, digestOfPreimage, sha256Hex, tryCanonicalBytes } from "../ontology-guardian/canonical.js";
import type { JudgeVerdictRecord, Sha256Hex } from "./judge-types.js";
export interface JudgeVerifyEligibleUnit { readonly unitId: string; readonly isAudit: boolean;
  readonly keyPrimaryA: Sha256Hex; readonly keyPrimaryB: Sha256Hex; readonly keyTieBreaker: Sha256Hex }
export interface JudgeRunEvidenceBundle { readonly primaryFile: unknown; readonly auditPrimaryFile?: unknown;
  readonly tieBreakFile: unknown; readonly manifest: unknown }
export interface JudgeSourceCache { readonly bundle: JudgeRunEvidenceBundle; readonly registered: RegisteredJudgeRun }
type RegisteredCore = Pick<JudgeRunManifestPayload, "schema" | "cardDigest" | "stubDigest" | "extractionRunDigest" | "sourceBundleDigest" | "partition" |
  "claimLevel" | "judgeConfigId" | "judgeConfigDigest" | "tieBreakPartitions" | "makerMapVersion" | "makerMapDigest" | "primarySeats" |
  "tieBreakerSeat" | "primaryJudges" | "tieBreaker" | "sealedMakerAllowlist" | "tieBreakBudget">;
export interface RegisteredJudgeRun extends RegisteredCore { readonly datasetDigest: DigestOrNull;
  readonly eligibleUnits: readonly JudgeVerifyEligibleUnit[]; readonly bundleOnlyDiscovery?: boolean;
  readonly sourceCaches?: readonly JudgeSourceCache[] }
export interface JudgeUnitResolution { readonly unitId: string; readonly isAudit: boolean;
  readonly outcome: "accepted" | "rejected" | "unresolved"; readonly basis: "unanimous_2of2" | "majority_2of3" | "unresolved";
  readonly status?: string }
export type JudgeVerifyResult = Pick<JudgeRunManifestPayload, "partition" | "claimLevel" | "primaryCompletedUnits" | "disagreementUnits" |
  "uniqueTieBreakKeys" | "K_max" | "cachedTieBreakHits" | "attemptedLiveTieBreakCalls" | "uncalledDisagreements" | "tieBreakCapStopped"> &
  { readonly manifestDigest: Sha256Hex; readonly resolutions: readonly JudgeUnitResolution[] };
type Rec = Record<string, unknown>;
type PrimFile = ReturnType<typeof parseJudgeVerdicts>;
type Manifest = ReturnType<typeof parseJudgeRunManifest>;
interface InternalOut { readonly result: JudgeVerifyResult; readonly primary: PrimFile; readonly audit: PrimFile | null;
  readonly tieRecords: JudgeVerdictRecord[] }
const fail = (code: string, msg: string): never => { throw Object.assign(new Error(`eval-judge-verify: ${code}: ${msg}`), { code }); };
const need = (cond: unknown, code: string, msg: string): void => { if (!cond) fail(code, msg); };
const same = (a: unknown, b: unknown): boolean => tryCanonicalBytes(a) !== null && tryCanonicalBytes(a) === tryCanonicalBytes(b);
const shaOf = (v: unknown): string => sha256Hex(canonicalBytes(v) + "\n");
const setEq = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean => a.size === b.size && [...a].every((x) => b.has(x));
function verifyInternal(bundle: JudgeRunEvidenceBundle, reg: RegisteredJudgeRun, seen: Set<string>): InternalOut {
  assertClosedVerifyInputs(bundle, reg);
  const manifest = parseJudgeRunManifest(bundle.manifest);
  if (manifest.partition === "test") fail("unsupported_until_em_t2", "test partition requires EM-T2");
  if (manifest.partition !== "discovery" && manifest.partition !== "dev" && manifest.partition !== "test") {
    fail("unsupported_until_em_m1c2", "confirmation requires EM-M1c2");
  }
  if (manifest.claimLevel === "confirmation") fail("unsupported_until_em_m1c2", "confirmation requires EM-M1c2");
  need(!seen.has(manifest.manifestDigest), "source_cache_cycle", "provenance cycle");
  seen.add(manifest.manifestDigest);
  try {
    const bindFields = ["cardDigest", "stubDigest", "sourceBundleDigest", "partition", "claimLevel", "judgeConfigId",
      "judgeConfigDigest", "tieBreakPartitions", "makerMapVersion", "makerMapDigest", "primarySeats", "tieBreakerSeat",
      "primaryJudges", "tieBreaker", "sealedMakerAllowlist", "tieBreakBudget"] as const;
    for (const f of bindFields) need(same(manifest[f], reg[f]), "registered_mismatch", `${f} differs from registered input`);
    need(same((manifest as unknown as Rec).datasetDigest, reg.datasetDigest), "registered_mismatch", "datasetDigest differs");
    need(same(manifest.extractionRunDigest, reg.extractionRunDigest), "extractionRunDigest_mismatch",
      "extractionRunDigest differs from registered input");
    need(!(manifest.claimLevel === "discovery" && manifest.extractionRunDigest === null && reg.bundleOnlyDiscovery !== true),
      "extractionRunDigest_mismatch", "null extractionRunDigest only on bundle-only discovery");
    const eligible = [...reg.eligibleUnits].sort((a, b) => (a.unitId < b.unitId ? -1 : 1));
    need(digestOfPreimage(eligible) === manifest.eligibleUnitsDigest, "eligible_digest_mismatch", "eligibleUnitsDigest mismatch");
    const primary = parseJudgeVerdicts(bundle.primaryFile);
    let audit: PrimFile | null = null;
    if (manifest.auditJudgeUnitCount === 0) need(bundle.auditPrimaryFile == null, "audit_file_mismatch", "audit file with zero audit units");
    else {
      need(bundle.auditPrimaryFile != null, "audit_file_mismatch", "auditPrimaryFile required");
      audit = parseJudgeVerdicts(bundle.auditPrimaryFile);
    }
    const tieFile = parseJudgeTieBreak(bundle.tieBreakFile);
    const fileChecks: [PrimFile | null, string, string][] = [[primary, manifest.primaryJudgeFileDigest, manifest.primaryJudgeFileSha256],
      [audit, manifest.auditPrimaryJudgeFileDigest ?? "", manifest.auditPrimaryJudgeFileSha256 ?? ""]];
    for (const [file, digest, sha] of fileChecks) {
      if (file === null) continue;
      need(file.judgeDigest === digest && shaOf(file) === sha && same(file.judges, manifest.primaryJudges), "file_digest_mismatch", "file digest mismatch");
    }
    need(tieFile.judgeDigest === manifest.tieBreakFileDigest && shaOf(tieFile) === manifest.tieBreakFileSha256, "file_digest_mismatch", "tie digest mismatch");
    need(same(tieFile.primaryJudges, manifest.primaryJudges) && same(tieFile.tieBreaker, manifest.tieBreaker), "file_digest_mismatch", "tie judges mismatch");
    need(!primary.records.some((r) => audit?.records.some((a) => a.judgeKey === r.judgeKey)), "primary_audit_overlap", "primary and audit records overlap");
    return verifyLedger(reg, manifest, eligible, primary, audit, tieFile.records as JudgeVerdictRecord[], seen);
  } finally { seen.delete(manifest.manifestDigest); }
}
function verifyLedger(reg: RegisteredJudgeRun, manifest: Manifest, eligible: JudgeVerifyEligibleUnit[], primary: PrimFile,
  audit: PrimFile | null, tieRecords: JudgeVerdictRecord[], seen: Set<string>): InternalOut {
  const resolved = (disp: string): boolean => disp === "cache_hit" || disp === "live_resolved";
  const primLedger = manifest.keyLedger.primary, tieLedger = manifest.keyLedger.tieBreak;
  const primBySlot = new Map(primLedger.map((e) => [`${e.judgeKey}|${e.seat}`, e]));
  assertPrimaryLedgerBoundToEligible(eligible, primLedger);
  const residResolved = new Set(primLedger.filter((e) => resolved(e.disposition) && !e.isAudit).map((e) => e.judgeKey));
  const auditResolved = new Set(primLedger.filter((e) => resolved(e.disposition) && e.isAudit).map((e) => e.judgeKey));
  need(setEq(new Set(primary.records.map((r) => r.judgeKey)), residResolved), "coverage_mismatch", "primaryFile coverage: unlogged missing or extraneous");
  need(setEq(new Set((audit?.records ?? []).map((r) => r.judgeKey)), auditResolved), "coverage_mismatch", "auditPrimaryFile coverage");
  const byKey = new Map<string, JudgeVerdictRecord>([...primary.records, ...(audit?.records ?? [])].map((r) => [r.judgeKey, r]));
  const byTieKey = new Map(tieRecords.map((r) => [r.judgeKey, r]));
  const tieByKey = new Map(tieLedger.map((e) => [e.judgeKey, e]));
  const splitUnits = eligible.filter((e) => byKey.has(e.keyPrimaryA) && byKey.has(e.keyPrimaryB)
    && byKey.get(e.keyPrimaryA)!.acceptable !== byKey.get(e.keyPrimaryB)!.acceptable);
  need(setEq(new Set(tieLedger.map((e) => e.judgeKey)), new Set(splitUnits.map((e) => e.keyTieBreaker))), "coverage_mismatch", "tieBreak ledger keys");
  const enabled = manifest.tieBreakPartitions.includes(manifest.partition);
  assertNoTieBreakRecordsOnDisabledPartition(enabled, tieRecords);
  const tieResolved = new Set(tieLedger.filter((e) => resolved(e.disposition)).map((e) => e.judgeKey));
  need(setEq(new Set(tieRecords.map((r) => r.judgeKey)), tieResolved), "coverage_mismatch", "tieBreakFile coverage");
  const { resolutions, primaryCompleted, unresolvedLedger } = resolveEligibleUnits(eligible, primBySlot, byKey, byTieKey, tieByKey);
  const K_max = Math.min(manifest.tieBreakBudget.maxTieBreakCalls ?? Number.POSITIVE_INFINITY,
    Math.floor(manifest.tieBreakBudget.maxTieBreakRate * manifest.judgeableUnitCount));
  need(K_max === manifest.K_max, "budget_replay_mismatch", "K_max replay");
  need(same(unresolvedLedger, manifest.unresolvedLedger), "unresolved_ledger_mismatch",
    "unresolvedLedger differs from reconstructed ledger");
  assertPopulationCounters(manifest, eligible, primaryCompleted, splitUnits.length);
  const replay = replayTieBreakBudget(tieLedger, enabled, K_max);
  need(manifest.cachedTieBreakHits === replay.cachedTieBreakHits
    && manifest.attemptedLiveTieBreakCalls === replay.attemptedLiveTieBreakCalls
    && manifest.tieBreakCapStopped === replay.tieBreakCapStopped
    && manifest.uncalledDisagreements === replay.uncalledDisagreements, "budget_replay_mismatch", "budget replay");
  verifySourceCaches(reg, manifest, byKey, byTieKey, seen);
  const result: JudgeVerifyResult = { manifestDigest: manifest.manifestDigest, partition: manifest.partition, claimLevel: manifest.claimLevel, resolutions,
    primaryCompletedUnits: primaryCompleted, disagreementUnits: splitUnits.length, uniqueTieBreakKeys: tieLedger.length, K_max,
    cachedTieBreakHits: replay.cachedTieBreakHits, attemptedLiveTieBreakCalls: replay.attemptedLiveTieBreakCalls,
    uncalledDisagreements: replay.uncalledDisagreements, tieBreakCapStopped: replay.tieBreakCapStopped };
  return { result, primary, audit, tieRecords };
}
function verifySourceCaches(reg: RegisteredJudgeRun, manifest: Manifest, byKey: Map<string, JudgeVerdictRecord>,
  byTie: Map<string, JudgeVerdictRecord>, seen: Set<string>): void {
  const refs: { digest: string; record: JudgeVerdictRecord }[] = [];
  for (const e of manifest.keyLedger.primary) if (e.disposition === "cache_hit") refs.push({ digest: e.sourceManifestDigest!, record: byKey.get(e.judgeKey)! });
  for (const x of manifest.keyLedger.tieBreak) if (x.disposition === "cache_hit") refs.push({ digest: x.sourceManifestDigest!,
    record: byTie.get(x.judgeKey)! });
  if (refs.length === 0) return;
  const provByDigest = new Map(manifest.inputCacheProvenance.map((p) => [p.manifestDigest, p]));
  for (const digest of new Set(refs.map((r) => r.digest))) {
    const pair = (reg.sourceCaches ?? []).find((c) => (c.bundle.manifest as Rec)?.manifestDigest === digest);
    need(pair !== undefined, "source_cache_unverified", `no verified source bundle for cache_hit ${digest}`);
    const src = parseJudgeRunManifest(pair!.bundle.manifest);
    const prov = provByDigest.get(digest);
    need(prov !== undefined && same(prov, { manifestDigest: digest, primaryJudgeFileSha256: src.primaryJudgeFileSha256,
      auditPrimaryJudgeFileSha256: src.auditPrimaryJudgeFileSha256, tieBreakFileSha256: src.tieBreakFileSha256,
      partition: src.partition, claimLevel: src.claimLevel }), "source_cache_provenance_mismatch", "provenance differs from source");
    need(src.partition !== "eval-sealed" && !(src.claimLevel === "discovery" && manifest.claimLevel !== "discovery"), "source_cache_unverified", "isolation");
    const out = verifyInternal(pair!.bundle, pair!.registered, seen);
    const pools = [...out.primary.records, ...(out.audit?.records ?? []), ...out.tieRecords];
    for (const ref of refs.filter((r) => r.digest === digest)) {
      const found = pools.find((r) => r.judgeKey === ref.record.judgeKey);
      need(found !== undefined && same(found, ref.record), "source_cache_byte_mismatch", "cache_hit record not byte-identical in source");
    }
  }
}
export function verifyJudgeRunEvidence(bundle: JudgeRunEvidenceBundle, registered: RegisteredJudgeRun): JudgeVerifyResult {
  return verifyInternal(bundle, registered, new Set<string>()).result;
}
