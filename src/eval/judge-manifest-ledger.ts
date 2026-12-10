// EM-J1b1: judge-run-manifest key ledger and input-cache provenance rules.
// Owns keyLedger (primary and tieBreak entries, sealed rule B1) and the
// inputCacheProvenance isolation (M1) reconciliations for the manifest parser.
import { isDigest } from "../ontology-guardian/types.js";
import type { DigestOrNull, JudgeClaimLevel, JudgePartition } from "./judge-manifest.js";
import type { Sha256Hex } from "./judge-types.js";
export const PRIMARY_DISPOSITIONS = ["cache_hit", "live_resolved", "unavailable", "failed", "abstained", "missing_record"] as const;
export const TIE_BREAK_DISPOSITIONS = ["cache_hit", "live_resolved", "live_abstained", "live_failed", "unavailable",
  "budget_cap_stopped", "third_seat_disabled_partition"] as const;
export const JUDGE_SUB_CAUSES = ["timeout", "transport_error", "malformed_output"] as const;
export type PrimaryDisposition = (typeof PRIMARY_DISPOSITIONS)[number];
export type TieBreakDisposition = (typeof TIE_BREAK_DISPOSITIONS)[number];
export type JudgeSubCause = (typeof JUDGE_SUB_CAUSES)[number];
export interface CacheProvenanceEntry { readonly manifestDigest: Sha256Hex; readonly primaryJudgeFileSha256: Sha256Hex;
  readonly auditPrimaryJudgeFileSha256: DigestOrNull; readonly tieBreakFileSha256: DigestOrNull; readonly partition: JudgePartition;
  readonly claimLevel: JudgeClaimLevel; }
export interface PrimaryKeyLedgerEntry { readonly seat: "primaryA" | "primaryB"; readonly judgeKey: Sha256Hex; readonly isAudit: boolean;
  readonly disposition: PrimaryDisposition; readonly sourceManifestDigest?: Sha256Hex; readonly subCause?: JudgeSubCause; }
export interface TieBreakKeyLedgerEntry { readonly judgeKey: Sha256Hex; readonly disposition: TieBreakDisposition;
  readonly sourceManifestDigest?: Sha256Hex; readonly subCause?: JudgeSubCause; }
export interface JudgeKeyLedger { readonly primary: readonly PrimaryKeyLedgerEntry[]; readonly tieBreak: readonly TieBreakKeyLedgerEntry[]; }
type Rec = Record<string, unknown>;
const fail = (msg: string): never => { throw new Error(`eval-judge-run-manifest: ${msg}`); };
const need: (cond: unknown, msg: string) => asserts cond = (cond, msg) => { if (!cond) fail(msg); };
const isObj = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const exactOpt = (v: unknown, req: readonly string[], opt: readonly string[], what: string): Rec =>
  !isObj(v) ? fail(`${what} must be an object`) :
  Object.keys(v as Rec).every((k) => [...req, ...opt].includes(k)) && req.every((k) => Object.keys(v as Rec).includes(k)) ? v as Rec :
  fail(`${what} must be closed`);
const exact = (v: unknown, keys: readonly string[], what: string): Rec => exactOpt(v, keys, [], what);
const dig = (v: unknown): v is Sha256Hex => isDigest(v);
const digN = (v: unknown): boolean => v === null || isDigest(v);
const one = (v: unknown, set: readonly string[]): boolean => typeof v === "string" && set.includes(v);
const srcOk = (e: Rec): boolean => e.disposition === "cache_hit" ? dig(e.sourceManifestDigest) : !Object.hasOwn(e, "sourceManifestDigest");
const subOk = (e: Rec, ok: readonly string[]): boolean => e.subCause === undefined ||
  (ok.includes(e.disposition as string) && one(e.subCause, JUDGE_SUB_CAUSES));
export function parseKeyLedgerAndProvenance(m: Rec, sealed: boolean, enabled: boolean, discoveryRun: boolean,
  partitions: readonly string[], claimLevels: readonly string[]): void {
  const ledger = exact(m.keyLedger, ["primary", "tieBreak"], "keyLedger");
  need(Array.isArray(ledger.primary) && Array.isArray(ledger.tieBreak), "keyLedger primary/tieBreak must be arrays");
  const primary = ledger.primary as Rec[], tieEntries = ledger.tieBreak as Rec[];
  const num = (k: string): number => m[k] as number;
  let prev = "", prevKey = "", prevProv = "";
  for (const raw of primary) {
    const e = exactOpt(raw, ["seat", "judgeKey", "isAudit", "disposition"], ["sourceManifestDigest", "subCause"], "primary ledger entry");
    need(one(e.seat, ["primaryA", "primaryB"]) && dig(e.judgeKey) && typeof e.isAudit === "boolean" &&
      one(e.disposition, PRIMARY_DISPOSITIONS), "primary ledger entry fields malformed");
    need(srcOk(e), "primary sourceManifestDigest iff cache_hit");
    need(subOk(e, ["failed", "unavailable"]), "primary subCause only on failed/unavailable");
    const tup = `${e.judgeKey as string}|${e.seat as string}`;
    need(prev < tup, "primary ledger must be sorted unique by (judgeKey, seat)");
    prev = tup;
  }
  for (const raw of tieEntries) {
    const e = exactOpt(raw, ["judgeKey", "disposition"], ["sourceManifestDigest", "subCause"], "tieBreak ledger entry");
    need(dig(e.judgeKey) && one(e.disposition, TIE_BREAK_DISPOSITIONS), "tieBreak ledger entry fields malformed");
    need(srcOk(e), "tieBreak sourceManifestDigest iff cache_hit");
    need(subOk(e, ["live_failed", "unavailable"]), "tieBreak subCause only on live_failed/unavailable");
    need(prevKey < (e.judgeKey as string), "tieBreak ledger must be sorted unique by judgeKey");
    prevKey = e.judgeKey as string;
  }
  need(!sealed || [...primary, ...tieEntries].every((e) => e.disposition !== "cache_hit"), "cache_hit is forbidden on eval-sealed");
  need(!sealed || tieEntries.length === 0, "keyLedger.tieBreak must be [] on eval-sealed");
  for (const e of tieEntries) need(sealed || (enabled ? e.disposition !== "third_seat_disabled_partition" : e.disposition === "third_seat_disabled_partition"),
    "third-seat disposition inconsistent with tieBreakPartitions");
  need(num("uniqueTieBreakKeys") === tieEntries.length, "uniqueTieBreakKeys must equal the tieBreak ledger length");
  need(num("cachedTieBreakHits") === tieEntries.filter((e) => e.disposition === "cache_hit").length, "cachedTieBreakHits must reconcile with the ledger");
  need(num("attemptedLiveTieBreakCalls") === tieEntries.filter((e) =>
    ["live_resolved", "live_abstained", "live_failed"].includes(e.disposition as string)).length, "attemptedLiveTieBreakCalls must reconcile with the ledger");
  if (sealed) need(num("uncalledDisagreements") === num("disagreementUnits"), "sealed uncalledDisagreements must equal disagreementUnits");
  need(Array.isArray(m.inputCacheProvenance), "inputCacheProvenance must be an array");
  const provs = m.inputCacheProvenance as unknown[];
  if (sealed) need(provs.length === 0, "inputCacheProvenance must be [] on eval-sealed");
  for (const raw of provs) {
    const e = exact(raw, ["manifestDigest", "primaryJudgeFileSha256", "auditPrimaryJudgeFileSha256",
      "tieBreakFileSha256", "partition", "claimLevel"], "provenance entry");
    need(dig(e.manifestDigest) && dig(e.primaryJudgeFileSha256) && digN(e.auditPrimaryJudgeFileSha256) &&
      digN(e.tieBreakFileSha256), "provenance digests malformed");
    need(one(e.partition, partitions) && one(e.claimLevel, claimLevels), "provenance partition/claimLevel malformed");
    need(e.partition !== "eval-sealed", "provenance must never reference an eval-sealed bundle");
    need(prevProv < (e.manifestDigest as string), "inputCacheProvenance must be sorted unique by manifestDigest");
    prevProv = e.manifestDigest as string;
  }
  need(discoveryRun || provs.every((p) => (p as Rec).claimLevel !== "discovery" &&
    (p as Rec).partition !== "discovery"), "discovery bundles may seed only discovery runs");
  const refs = new Set<string>();
  for (const e of [...primary, ...tieEntries]) if (e.disposition === "cache_hit") refs.add(e.sourceManifestDigest as string);
  need(refs.size === provs.length && provs.every((p) => refs.has((p as Rec).manifestDigest as string)), "provenance must equal cache_hit references");
}
