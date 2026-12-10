// EM-J1b2 evidence types (SPEC s5.2): registered inputs, bundles, resolutions.
import type { DigestOrNull, JudgeRunManifestPayload } from "./judge-manifest.js";
import type { Sha256Hex } from "./judge-types.js";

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
