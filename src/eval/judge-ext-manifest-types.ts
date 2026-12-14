// L14bd (SPEC §0.4, §1.4, §3.6, §7.6, §9.2-§9.5, §13.4): closed types for
// `engram.eval.judge-run-manifest/v1.1`. Types only: closed parsing is L14be, verification L14bg.
// The v1 payload is inherited by `Omit` except where the v1.1 delta replaces it: extension
// seat/identity projections (§1.4), per-group semantic and raw-file digests (§9.2, §9.3),
// occurrence-to-key obligation mappings (§3.6), L14bc budget scopes, the §7.6 deterministic
// registry binding, immutable cache-origin evidence (§9.3), L14bb semantic unresolved entries
// (§9.4.5) and the separate §9.4.1-§9.4.2 counters (inherited `primaryCompletedUnits` and
// `disagreementUnits` are N_prim and D_units there). `datasetDigest` is frozen explicitly: the
// v1 payload type omits a member its parser already requires. Discovery stays barred (§0.4) by
// narrowing `claimLevel` at the type level; the parser still refuses it on the wire.
import type { DigestOrNull, JudgeClaimLevel, JudgePartition, JudgeRunManifestPayload } from "./judge-manifest.js";
import type { Digest, ExtJudgeIdentity, PrimaryJudges } from "./judge-ext-types.js";
import type { ExtBudgetScope, ExtEvidencePopulation } from "./judge-ext-run-groups.js";
import type { ExtUnresolvedEntry } from "./judge-ext-run-ledger.js";
export const EXT_JUDGE_RUN_MANIFEST_SCHEMA = "engram.eval.judge-run-manifest/v1.1" as const;
export type ExtJudgeRunManifestSchema = typeof EXT_JUDGE_RUN_MANIFEST_SCHEMA;
export const EXT_EVIDENCE_POPULATIONS: readonly ExtEvidencePopulation[] = Object.freeze(["residual", "audit", "diagnostic"]);
export interface ExtSeatBinding {
  readonly provider: string; readonly seatId: string;
  readonly maker: string; readonly identity: ExtJudgeIdentity;
}
export interface ExtEvidenceFileBinding {
  readonly population: ExtEvidencePopulation; readonly semanticDigest: Digest;
  readonly fileSha256: Digest;
}
export interface ExtEvidenceGroupBinding {
  readonly budgetScopeId: string; readonly primaryJudges: PrimaryJudges;
  readonly tieBreaker?: ExtJudgeIdentity; readonly files: readonly ExtEvidenceFileBinding[];
}
export interface ExtObligationMapping {
  readonly unitId: string; readonly judgeKey: Digest; readonly population: ExtEvidencePopulation;
}
export interface ExtDeterministicRegistryBinding {
  readonly deterministicUnresolvedDigest: Digest; readonly deterministicUnresolvedSha256: Digest;
}
export interface ExtCacheProvenanceEntry {
  readonly manifestDigest: Digest; readonly fileSha256: Digest;
  readonly partition: JudgePartition; readonly claimLevel: JudgeClaimLevel;
}
export type ExtJudgeRunManifestPayload = Omit<JudgeRunManifestPayload,
  "schema" | "claimLevel" | "primarySeats" | "tieBreakerSeat" | "primaryJudges" | "tieBreaker" |
  "primaryJudgeFileDigest" | "primaryJudgeFileSha256" | "auditPrimaryJudgeFileDigest" |
  "auditPrimaryJudgeFileSha256" | "tieBreakFileDigest" | "tieBreakFileSha256" |
  "inputCacheProvenance" | "unresolvedLedger"> & {
  readonly schema: ExtJudgeRunManifestSchema; readonly claimLevel: Exclude<JudgeClaimLevel, "discovery">;
  readonly datasetDigest: DigestOrNull;
  readonly primarySeats: readonly [ExtSeatBinding, ExtSeatBinding]; readonly tieBreakerSeat: ExtSeatBinding;
  readonly primaryJudges: PrimaryJudges; readonly tieBreaker: ExtJudgeIdentity;
  readonly evidenceGroups: readonly ExtEvidenceGroupBinding[];
  readonly obligationMappings: readonly ExtObligationMapping[];
  readonly budgetScopes: readonly ExtBudgetScope[];
  readonly deterministicRegistry: ExtDeterministicRegistryBinding;
  readonly inputCacheProvenance: readonly ExtCacheProvenanceEntry[];
  readonly unresolvedLedger: Readonly<Record<string, ExtUnresolvedEntry>>;
  readonly diagnosticJudgeUnitCount: number;
  readonly booleanDisagreementUnits: number; readonly categoryOnlyDisagreementUnits: number;
  readonly booleanTieBreakKeyCount: number; readonly categoryTieBreakKeyCount: number;
  readonly categoryOnlyTieBreakKeyCount: number;
};
export type ExtJudgeRunManifest = ExtJudgeRunManifestPayload & { readonly manifestDigest: Digest };
