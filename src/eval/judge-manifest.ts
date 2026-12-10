// EM-J1b1 (SPEC s5.2 + PLAN s0.3 item 3): closed `engram.eval.judge-run-manifest/v1` parser.
// Pure structural parser (partition/disposition bindings, ledger-internal
// reconciliations only); independent registration, budget replay and
// source-cache verification belong to the verifier lot (L04).
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import { isDigest } from "../ontology-guardian/types.js";
import { judgeOrder, validateJudgePair } from "./judge-key.js";
import { JUDGE_SUB_CAUSES, PRIMARY_DISPOSITIONS, TIE_BREAK_DISPOSITIONS, parseKeyLedgerAndProvenance } from "./judge-manifest-ledger.js";
import type { CacheProvenanceEntry, JudgeKeyLedger, JudgeSubCause } from "./judge-manifest-ledger.js";
import type { JudgeIdentity, Sha256Hex } from "./judge-types.js";
export { JUDGE_SUB_CAUSES, PRIMARY_DISPOSITIONS, TIE_BREAK_DISPOSITIONS };
export type { CacheProvenanceEntry, JudgeKeyLedger, JudgeSubCause };
export type { PrimaryDisposition, PrimaryKeyLedgerEntry, TieBreakDisposition, TieBreakKeyLedgerEntry } from "./judge-manifest-ledger.js";
export const JUDGE_PARTITIONS = ["discovery", "dev", "test", "eval-open", "eval-sealed"] as const;
export const OPEN_JUDGE_PARTITIONS = ["discovery", "dev", "test", "eval-open"] as const;
export const JUDGE_CLAIM_LEVELS = ["discovery", "selection", "confirmation"] as const;
export const PRIMARY_UNRESOLVED_STATUSES = ["primary_missing_record", "primary_unavailable", "primary_failed", "primary_abstained"] as const;
export const TIE_BREAK_UNRESOLVED_STATUSES = ["sealed_custody_excluded", "budget_cap_stopped", "third_judge_unavailable",
  "third_judge_failed", "third_judge_abstained", "third_seat_disabled_partition"] as const;
export type JudgePartition = (typeof JUDGE_PARTITIONS)[number];
export type JudgeClaimLevel = (typeof JUDGE_CLAIM_LEVELS)[number];
export type DigestOrNull = Sha256Hex | null;
export interface TieBreakBudget { readonly maxTieBreakRate: number; readonly maxTieBreakCalls?: number; }
export interface JudgeSeatBinding { readonly provider: string; readonly seatId: string; readonly maker: string; readonly identity: JudgeIdentity; }
export interface UnresolvedLedgerEntry { readonly stage: "primary" | "tiebreak";
  readonly status: (typeof PRIMARY_UNRESOLVED_STATUSES)[number] | (typeof TIE_BREAK_UNRESOLVED_STATUSES)[number]; readonly subCause?: JudgeSubCause; }
export interface JudgeRunManifestPayload { readonly schema: "engram.eval.judge-run-manifest/v1"; readonly cardDigest: DigestOrNull;
  readonly stubDigest: DigestOrNull; readonly extractionRunDigest: DigestOrNull; readonly sourceBundleDigest: Sha256Hex;
  readonly partition: JudgePartition; readonly claimLevel: JudgeClaimLevel; readonly judgeConfigId: string; readonly judgeConfigDigest: Sha256Hex;
  readonly tieBreakPartitions: readonly JudgePartition[]; readonly makerMapVersion: string; readonly makerMapDigest: Sha256Hex;
  readonly tuningRecordDigest: DigestOrNull; readonly testSelectionDigest: DigestOrNull; readonly slateId: string | null;
  readonly slateDigest: DigestOrNull; readonly receiptDigest: DigestOrNull; readonly runAttemptId: string | null;
  readonly primarySeats: readonly [JudgeSeatBinding, JudgeSeatBinding]; readonly tieBreakerSeat: JudgeSeatBinding;
  readonly primaryJudges: readonly [JudgeIdentity, JudgeIdentity]; readonly tieBreaker: JudgeIdentity; readonly sealedMakerAllowlist: readonly string[];
  readonly eligibleUnitsDigest: Sha256Hex; readonly judgeableUnitCount: number; readonly residualJudgeUnitCount: number;
  readonly auditJudgeUnitCount: number; readonly primaryJudgeFileDigest: Sha256Hex; readonly primaryJudgeFileSha256: Sha256Hex;
  readonly auditPrimaryJudgeFileDigest: DigestOrNull; readonly auditPrimaryJudgeFileSha256: DigestOrNull; readonly tieBreakFileDigest: DigestOrNull;
  readonly tieBreakFileSha256: DigestOrNull; readonly inputCacheProvenance: readonly CacheProvenanceEntry[]; readonly tieBreakBudget: TieBreakBudget;
  readonly primaryCompletedUnits: number; readonly disagreementUnits: number; readonly uniqueTieBreakKeys: number; readonly K_max: number;
  readonly cachedTieBreakHits: number; readonly attemptedLiveTieBreakCalls: number; readonly uncalledDisagreements: number;
  readonly tieBreakCapStopped: boolean; readonly keyLedger: JudgeKeyLedger; readonly unresolvedLedger: Readonly<Record<string, UnresolvedLedgerEntry>>; }
export type JudgeRunManifest = JudgeRunManifestPayload & { readonly manifestDigest: Sha256Hex };
type Rec = Record<string, unknown>;
const TOP_KEYS = ["schema", "cardDigest", "stubDigest", "datasetDigest", "extractionRunDigest", "sourceBundleDigest", "partition",
  "claimLevel", "judgeConfigId", "judgeConfigDigest", "tieBreakPartitions", "makerMapVersion", "makerMapDigest", "tuningRecordDigest",
  "testSelectionDigest", "slateId", "slateDigest", "receiptDigest", "runAttemptId", "primarySeats", "tieBreakerSeat", "primaryJudges",
  "tieBreaker", "sealedMakerAllowlist", "eligibleUnitsDigest", "judgeableUnitCount", "residualJudgeUnitCount", "auditJudgeUnitCount",
  "primaryJudgeFileDigest", "primaryJudgeFileSha256", "auditPrimaryJudgeFileDigest", "auditPrimaryJudgeFileSha256", "tieBreakFileDigest",
  "tieBreakFileSha256", "inputCacheProvenance", "tieBreakBudget", "primaryCompletedUnits", "disagreementUnits", "uniqueTieBreakKeys",
  "K_max", "cachedTieBreakHits", "attemptedLiveTieBreakCalls", "uncalledDisagreements", "tieBreakCapStopped", "keyLedger", "unresolvedLedger",
  "manifestDigest"] as const;
const fail = (msg: string): never => { throw new Error(`eval-judge-run-manifest: ${msg}`); };
const need: (cond: unknown, msg: string) => asserts cond = (cond, msg) => { if (!cond) fail(msg); };
const isObj = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const exactOpt = (v: unknown, req: readonly string[], opt: readonly string[], what: string): Rec =>
  !isObj(v) ? fail(`${what} must be an object`) :
  Object.keys(v as Rec).every((k) => [...req, ...opt].includes(k)) && req.every((k) => Object.keys(v as Rec).includes(k)) ? v as Rec :
  fail(`${what} must be closed`);
const exact = (v: unknown, keys: readonly string[], what: string): Rec => exactOpt(v, keys, [], what);
const txt = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0 && v === v.trim();
const dig = (v: unknown): v is Sha256Hex => isDigest(v);
const digN = (v: unknown): boolean => v === null || isDigest(v);
const nat = (v: unknown): boolean => Number.isInteger(v) && (v as number) >= 0;
const one = (v: unknown, set: readonly string[]): boolean => typeof v === "string" && set.includes(v);
const digs = (o: Rec, ks: readonly string[]): boolean => ks.every((k) => dig(o[k]));
const judgeOk = (v: unknown): boolean => isObj(v) &&
  Object.keys(v).every((k) => ["model", "modelVersion", "promptDigest", "promptId"].includes(k)) && txt(v.model) &&
  Object.hasOwn(v, "modelVersion") && (v.modelVersion === null || txt(v.modelVersion)) &&
  isDigest(v.promptDigest) && (v.promptId === undefined || txt(v.promptId));
const sameJudge = (a: JudgeIdentity, b: JudgeIdentity): boolean => a.model === b.model && a.modelVersion === b.modelVersion &&
  a.promptDigest === b.promptDigest && (a.promptId ?? null) === (b.promptId ?? null);
const seatOk = (v: unknown): boolean => isObj(v) && Object.keys(v).sort().join(",") === "identity,maker,provider,seatId" &&
  txt(v.provider) && txt(v.seatId) && txt(v.maker) && judgeOk(v.identity);
export function judgeRunManifestDigest(payload: JudgeRunManifestPayload | JudgeRunManifest): Sha256Hex {
  const copy: Rec = { ...(payload as unknown as Rec) };
  delete copy.manifestDigest;
  return digestOfPreimage(copy);
}
export function parseJudgeRunManifest(value: unknown): JudgeRunManifest {
  const m = exact(value, TOP_KEYS, "manifest");
  need(m.schema === "engram.eval.judge-run-manifest/v1", "schema must be engram.eval.judge-run-manifest/v1");
  const part = m.partition, claim = m.claimLevel, sealed = part === "eval-sealed", discovery = claim === "discovery";
  need(one(part, JUDGE_PARTITIONS) && one(claim, JUDGE_CLAIM_LEVELS), "partition and claimLevel must be closed values");
  need(digN(m.cardDigest) && digN(m.stubDigest), "cardDigest and stubDigest must be digests or null");
  need(discovery ? dig(m.stubDigest) && m.cardDigest === null : dig(m.cardDigest) && m.stubDigest === null, "stubDigest iff discovery, else cardDigest");
  need(discovery ? m.datasetDigest === null : dig(m.datasetDigest), "datasetDigest must be null iff discovery");
  need(discovery ? digN(m.extractionRunDigest) : dig(m.extractionRunDigest), "extractionRunDigest may be null only on discovery");
  need(digs(m, ["sourceBundleDigest", "eligibleUnitsDigest", "judgeConfigDigest", "makerMapDigest"]), "upstream digests must be 64-hex");
  need(txt(m.judgeConfigId) && txt(m.makerMapVersion), "judgeConfigId and makerMapVersion must be trimmed non-empty");
  need(Array.isArray(m.tieBreakPartitions) && m.tieBreakPartitions.length > 0, "tieBreakPartitions is required and non-empty");
  const tbp = m.tieBreakPartitions as unknown[];
  need(tbp.every((x) => one(x, OPEN_JUDGE_PARTITIONS)) && tbp.every((x, i) => i === 0 || (tbp[i - 1] as string) < (x as string)),
    "tieBreakPartitions must be a sorted unique open-partition subset");
  need(digN(m.tuningRecordDigest) && (sealed || part === "test" || part === "eval-open" ? dig(m.tuningRecordDigest) : true),
    "tuningRecordDigest required on test/eval-open/eval-sealed");
  need(digN(m.testSelectionDigest) && (part === "eval-open" || sealed ? dig(m.testSelectionDigest) : m.testSelectionDigest === null),
    "testSelectionDigest required only on eval-open/eval-sealed");
  need(sealed ? txt(m.slateId) && dig(m.slateDigest) && dig(m.receiptDigest) && txt(m.runAttemptId) :
    m.slateId === null && m.slateDigest === null && m.receiptDigest === null && m.runAttemptId === null, "sealed slate bindings required iff eval-sealed");
  ["judgeableUnitCount", "residualJudgeUnitCount", "auditJudgeUnitCount", "primaryCompletedUnits", "disagreementUnits", "uniqueTieBreakKeys", "K_max",
    "cachedTieBreakHits", "attemptedLiveTieBreakCalls", "uncalledDisagreements"].forEach((k) => need(nat(m[k]), `${k} must be a non-negative integer`));
  need(typeof m.tieBreakCapStopped === "boolean", "tieBreakCapStopped must be boolean");
  const n = (k: string): number => m[k] as number;
  need(n("judgeableUnitCount") === n("residualJudgeUnitCount") + n("auditJudgeUnitCount"), "judgeableUnitCount must equal residual + audit");
  need(n("primaryCompletedUnits") <= n("judgeableUnitCount") && n("disagreementUnits") <= n("primaryCompletedUnits"), "completed/disagreement out of range");
  need(n("uniqueTieBreakKeys") <= n("disagreementUnits") && n("uncalledDisagreements") <= n("disagreementUnits"), "tie-break counts out of range");
  need(dig(m.primaryJudgeFileDigest) && dig(m.primaryJudgeFileSha256), "primary file digest and sha256 must be 64-hex");
  need(n("auditJudgeUnitCount") === 0 ? m.auditPrimaryJudgeFileDigest === null && m.auditPrimaryJudgeFileSha256 === null :
    dig(m.auditPrimaryJudgeFileDigest) && dig(m.auditPrimaryJudgeFileSha256), "audit file digests iff audit units exist");
  need(sealed ? m.tieBreakFileDigest === null && m.tieBreakFileSha256 === null :
    dig(m.tieBreakFileDigest) && dig(m.tieBreakFileSha256), "tie-break file digests iff open partition");
  const budget = exactOpt(m.tieBreakBudget, ["maxTieBreakRate"], ["maxTieBreakCalls"], "tieBreakBudget");
  need(typeof budget.maxTieBreakRate === "number" && Number.isFinite(budget.maxTieBreakRate) &&
    budget.maxTieBreakRate >= 0 && budget.maxTieBreakRate <= 1, "maxTieBreakRate must be in [0, 1]");
  need(budget.maxTieBreakCalls === undefined || nat(budget.maxTieBreakCalls), "maxTieBreakCalls must be an integer >= 0");
  need(Array.isArray(m.primarySeats) && m.primarySeats.length === 2 && (m.primarySeats as unknown[]).every(seatOk), "primarySeats two closed bindings");
  need(seatOk(m.tieBreakerSeat), "tieBreakerSeat must be a closed seat binding");
  need(Array.isArray(m.primaryJudges) && m.primaryJudges.length === 2, "primaryJudges must hold exactly two judges");
  const primaries = m.primaryJudges as [JudgeIdentity, JudgeIdentity], pairRes = validateJudgePair(primaries);
  need(pairRes.ok, pairRes.reason ?? "primaryJudges malformed");
  need(judgeOrder(primaries[0]!, primaries[1]!) < 0, "primaryJudges must be sorted");
  need(judgeOk(m.tieBreaker), "tieBreaker identity must be closed");
  const tie = m.tieBreaker as JudgeIdentity;
  need(tie.model !== primaries[0]!.model && tie.model !== primaries[1]!.model, "tieBreaker model must differ from primaries");
  const seats = m.primarySeats as JudgeSeatBinding[], seatIdentities = [...seats].sort((a, b) => judgeOrder(a.identity, b.identity)).map((s) => s.identity);
  need(seatIdentities.every((j, i) => sameJudge(j, primaries[i]!)), "primarySeats identities must equal primaryJudges");
  need(sameJudge((m.tieBreakerSeat as JudgeSeatBinding).identity, tie), "tieBreakerSeat identity must equal tieBreaker");
  const makers = [seats[0]!.maker, seats[1]!.maker, (m.tieBreakerSeat as JudgeSeatBinding).maker];
  need(new Set(makers).size === 3, "the three seat makers must be distinct");
  need(Array.isArray(m.sealedMakerAllowlist) && (m.sealedMakerAllowlist as unknown[]).every(txt), "sealedMakerAllowlist must be strings");
  const allow = m.sealedMakerAllowlist as string[];
  need(allow.every((x, i) => i === 0 || allow[i - 1]! < x), "sealedMakerAllowlist must be sorted unique");
  need(allow.length === 0 || (allow.length === 2 && allow.join("\u0000") === [...makers.slice(0, 2)].sort().join("\u0000")),
    "sealedMakerAllowlist must be [] or the primary makers");
  const enabled = tbp.includes(part as string);
  parseKeyLedgerAndProvenance(m, sealed, enabled, discovery && part === "discovery", JUDGE_PARTITIONS, JUDGE_CLAIM_LEVELS);
  need(isObj(m.unresolvedLedger), "unresolvedLedger must be a map");
  const unres = m.unresolvedLedger as Rec, ukeys = Object.keys(unres);
  need(ukeys.every(txt) && ukeys.every((x, i) => i === 0 || ukeys[i - 1]! < x), "unresolvedLedger keys must be sorted trimmed unitIds");
  for (const k of ukeys) {
    const e = exactOpt(unres[k], ["stage", "status"], ["subCause"], "unresolved entry");
    need(one(e.stage, ["primary", "tiebreak"]), "unresolved stage must be closed");
    need(one(e.status, e.stage === "primary" ? PRIMARY_UNRESOLVED_STATUSES : TIE_BREAK_UNRESOLVED_STATUSES), "unresolved status must be closed for its stage");
    need(e.subCause === undefined || one(e.subCause, JUDGE_SUB_CAUSES), "unresolved subCause must be closed");
    need(e.stage !== "tiebreak" || (sealed ? e.status === "sealed_custody_excluded" : enabled ? e.status !== "third_seat_disabled_partition" :
      e.status === "third_seat_disabled_partition"), "unresolved tiebreak status inconsistent with partition custody");
  }
  need(dig(m.manifestDigest) && m.manifestDigest === judgeRunManifestDigest(m as unknown as JudgeRunManifestPayload), "manifestDigest mismatch");
  return value as JudgeRunManifest;
}
