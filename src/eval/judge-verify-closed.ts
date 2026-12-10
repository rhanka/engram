// EM-J1b2 closed-input validation at the verifier boundary (SPEC s5.2):
// bundle and registration shapes are closed at runtime; execution
// capabilities stay outside the evidence contract and are rejected here.
import { JUDGE_CLAIM_LEVELS, JUDGE_PARTITIONS, OPEN_JUDGE_PARTITIONS } from "./judge-manifest.js";
import { isDigest } from "../ontology-guardian/types.js";
type Rec = Record<string, unknown>;
const fail = (code: string, msg: string): never => { throw Object.assign(new Error(`eval-judge-verify: ${code}: ${msg}`), { code }); };
const need = (cond: unknown, code: string, msg: string): void => { if (!cond) fail(code, msg); };
const isObj = (v: unknown): boolean => typeof v === "object" && v !== null && !Array.isArray(v);
const txt = (v: unknown): boolean => typeof v === "string" && v.trim().length > 0 && v === v.trim();
const dig = (v: unknown): boolean => isDigest(v);
const digN = (v: unknown): boolean => v === null || isDigest(v);
const nat = (v: unknown): boolean => Number.isInteger(v) && (v as number) >= 0;
const REGISTERED_CORE = ["schema", "cardDigest", "stubDigest", "extractionRunDigest", "sourceBundleDigest", "partition",
  "claimLevel", "judgeConfigId", "judgeConfigDigest", "tieBreakPartitions", "makerMapVersion", "makerMapDigest",
  "primarySeats", "tieBreakerSeat", "primaryJudges", "tieBreaker", "sealedMakerAllowlist", "tieBreakBudget"] as const;
const REGISTERED_REQUIRED = [...REGISTERED_CORE, "datasetDigest", "eligibleUnits"] as const;
const SNAPSHOT_KEYS = ["tuningRecordDigest", "testSelectionDigest", "slateId", "slateDigest", "receiptDigest", "runAttemptId",
  "eligibleUnitsDigest", "judgeableUnitCount", "residualJudgeUnitCount", "auditJudgeUnitCount", "primaryJudgeFileDigest",
  "primaryJudgeFileSha256", "auditPrimaryJudgeFileDigest", "auditPrimaryJudgeFileSha256", "tieBreakFileDigest",
  "tieBreakFileSha256", "inputCacheProvenance", "primaryCompletedUnits", "disagreementUnits", "uniqueTieBreakKeys", "K_max",
  "cachedTieBreakHits", "attemptedLiveTieBreakCalls", "uncalledDisagreements", "tieBreakCapStopped"] as const;
const REGISTERED_OPTIONAL = ["bundleOnlyDiscovery", "sourceCaches", ...SNAPSHOT_KEYS] as const;
const DIG_REQUIRED = ["sourceBundleDigest", "judgeConfigDigest", "makerMapDigest"] as const;
const DIG_NULL_REQUIRED = ["cardDigest", "stubDigest", "extractionRunDigest", "datasetDigest"] as const;
const SNAPSHOT_DIGESTS = ["eligibleUnitsDigest", "primaryJudgeFileDigest", "primaryJudgeFileSha256"] as const;
const SNAPSHOT_DIGESTS_NULL = ["tuningRecordDigest", "testSelectionDigest", "slateDigest", "receiptDigest",
  "auditPrimaryJudgeFileDigest", "auditPrimaryJudgeFileSha256", "tieBreakFileDigest", "tieBreakFileSha256"] as const;
const SNAPSHOT_COUNTERS = ["judgeableUnitCount", "residualJudgeUnitCount", "auditJudgeUnitCount", "primaryCompletedUnits",
  "disagreementUnits", "uniqueTieBreakKeys", "K_max", "cachedTieBreakHits", "attemptedLiveTieBreakCalls",
  "uncalledDisagreements"] as const;
function checkKeys(value: unknown, required: readonly string[], optional: readonly string[], what: string): Rec {
  need(isObj(value), "closed_input_mismatch", `${what} must be an object`);
  const obj = value as Rec;
  const allowed = [...required, ...optional];
  for (const key of Object.keys(obj)) {
    need(allowed.includes(key), "closed_input_mismatch", `${what}.${key} is not closed`);
  }
  for (const key of required) {
    need(Object.hasOwn(obj, key), "closed_input_mismatch", `${what}.${key} is required`);
  }
  return obj;
}
function checkEligibleUnits(value: unknown): void {
  need(Array.isArray(value), "closed_input_mismatch", "registered.eligibleUnits must be an array");
  const seen = new Set<string>();
  for (const raw of value as unknown[]) {
    const unit = checkKeys(raw, ["unitId", "isAudit", "keyPrimaryA", "keyPrimaryB", "keyTieBreaker"], [], "eligibleUnit");
    need(txt(unit.unitId), "closed_input_mismatch", "eligibleUnit.unitId must be trimmed non-empty");
    need(!seen.has(unit.unitId as string), "closed_input_mismatch", "eligibleUnit.unitId must be unique");
    seen.add(unit.unitId as string);
    need(typeof unit.isAudit === "boolean", "closed_input_mismatch", "eligibleUnit.isAudit must be boolean");
    need(dig(unit.keyPrimaryA) && dig(unit.keyPrimaryB) && dig(unit.keyTieBreaker),
      "closed_input_mismatch", "eligibleUnit keys must be digests");
  }
}
function checkSnapshotDomains(reg: Rec): void {
  for (const key of SNAPSHOT_DIGESTS) {
    need(reg[key] === undefined || dig(reg[key]), "closed_input_mismatch", `registered.${key} must be a digest`);
  }
  for (const key of SNAPSHOT_DIGESTS_NULL) {
    need(reg[key] === undefined || digN(reg[key]), "closed_input_mismatch", `registered.${key} must be a digest or null`);
  }
  for (const key of SNAPSHOT_COUNTERS) {
    need(reg[key] === undefined || nat(reg[key]), "closed_input_mismatch", `registered.${key} must be a non-negative integer`);
  }
  need(reg.slateId === undefined || reg.slateId === null || txt(reg.slateId),
    "closed_input_mismatch", "registered.slateId must be a string or null");
  need(reg.runAttemptId === undefined || reg.runAttemptId === null || txt(reg.runAttemptId),
    "closed_input_mismatch", "registered.runAttemptId must be a string or null");
  need(reg.tieBreakCapStopped === undefined || typeof reg.tieBreakCapStopped === "boolean",
    "closed_input_mismatch", "registered.tieBreakCapStopped must be boolean");
  need(reg.inputCacheProvenance === undefined || Array.isArray(reg.inputCacheProvenance),
    "closed_input_mismatch", "registered.inputCacheProvenance must be an array");
}
function checkSourceCaches(reg: Rec, checkEntries: boolean): void {
  need(reg.sourceCaches === undefined || Array.isArray(reg.sourceCaches),
    "closed_input_mismatch", "registered.sourceCaches must be an array");
  if (!checkEntries || reg.sourceCaches === undefined) return;
  for (const raw of reg.sourceCaches as unknown[]) {
    const entry = checkKeys(raw, ["bundle", "registered"], [], "sourceCache");
    checkBundle(entry.bundle);
    checkRegistered(entry.registered, false);
  }
}
function checkBundle(value: unknown): void {
  checkKeys(value, ["primaryFile", "tieBreakFile", "manifest"], ["auditPrimaryFile"], "bundle");
}
function checkRegistered(value: unknown, checkCaches: boolean): Rec {
  const reg = checkKeys(value, REGISTERED_REQUIRED, REGISTERED_OPTIONAL, "registered");
  need(reg.schema === "engram.eval.judge-run-manifest/v1", "closed_input_mismatch", "registered.schema is not closed");
  need((JUDGE_PARTITIONS as readonly unknown[]).includes(reg.partition),
    "closed_input_mismatch", "registered.partition is not a closed value");
  need((JUDGE_CLAIM_LEVELS as readonly unknown[]).includes(reg.claimLevel),
    "closed_input_mismatch", "registered.claimLevel is not a closed value");
  need(txt(reg.judgeConfigId) && txt(reg.makerMapVersion), "closed_input_mismatch", "registered ids must be trimmed non-empty");
  need(Array.isArray(reg.tieBreakPartitions) && reg.tieBreakPartitions.length > 0,
    "closed_input_mismatch", "registered.tieBreakPartitions must be a non-empty array");
  for (const part of reg.tieBreakPartitions as unknown[]) {
    need((OPEN_JUDGE_PARTITIONS as readonly unknown[]).includes(part),
      "closed_input_mismatch", "registered.tieBreakPartitions must hold open partitions");
  }
  for (const key of DIG_REQUIRED) {
    need(dig(reg[key]), "closed_input_mismatch", `registered.${key} must be a digest`);
  }
  for (const key of DIG_NULL_REQUIRED) {
    need(digN(reg[key]), "closed_input_mismatch", `registered.${key} must be a digest or null`);
  }
  checkSnapshotDomains(reg);
  const budget = checkKeys(reg.tieBreakBudget, ["maxTieBreakRate"], ["maxTieBreakCalls"], "registered.tieBreakBudget");
  need(typeof budget.maxTieBreakRate === "number" && Number.isFinite(budget.maxTieBreakRate)
    && budget.maxTieBreakRate >= 0 && budget.maxTieBreakRate <= 1,
  "closed_input_mismatch", "registered.tieBreakBudget.maxTieBreakRate must be in [0, 1]");
  need(budget.maxTieBreakCalls === undefined || nat(budget.maxTieBreakCalls),
    "closed_input_mismatch", "registered.tieBreakBudget.maxTieBreakCalls must be a non-negative integer");
  need(Array.isArray(reg.primarySeats) && reg.primarySeats.length === 2,
    "closed_input_mismatch", "registered.primarySeats must hold two seats");
  need(Array.isArray(reg.primaryJudges) && reg.primaryJudges.length === 2,
    "closed_input_mismatch", "registered.primaryJudges must hold two judges");
  need(isObj(reg.tieBreakerSeat) && isObj(reg.tieBreaker), "closed_input_mismatch", "registered tie-breaker bindings must be objects");
  need(Array.isArray(reg.sealedMakerAllowlist)
    && (reg.sealedMakerAllowlist as unknown[]).every((item) => txt(item)),
  "closed_input_mismatch", "registered.sealedMakerAllowlist must hold trimmed strings");
  checkEligibleUnits(reg.eligibleUnits);
  need(reg.bundleOnlyDiscovery === undefined || typeof reg.bundleOnlyDiscovery === "boolean",
    "closed_input_mismatch", "registered.bundleOnlyDiscovery must be boolean");
  checkSourceCaches(reg, checkCaches);
  return reg;
}
export function assertClosedVerifyInputs(bundle: unknown, registered: unknown): void {
  checkBundle(bundle);
  checkRegistered(registered, true);
}
