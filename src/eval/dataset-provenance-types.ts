// EM-M1b2 (L11b fix r1) T-PROV evidence and result types. Every evidence member is either recomputed
// from the manifest preimage or bound to a digest inside it (NOTE D-L11b §0): no record carries its
// own expected digest, so `custodianAttestationDigest`, `devFreeze`, `sourcePassEvidence` and
// `replayPredecessor` are gone. `tenantAttested` names what the tenant asserts and engram never
// verifies (NOTE §4); it is published alongside the computed flags, never instead of one.
import type { Rec } from "./dataset-closed.js";
import type { SourcePassAttestation } from "./dataset-provenance-attestation.js";
import type { SourcePassBlock } from "./dataset-sourcepass.js";
import type { ClassifiedFieldCell } from "./field-support.js";
import type { Sha256Hex } from "./judge-types.js";
import type { CardPartition } from "./task-card-types.js";

export interface HistoricalExposureEntry {
  readonly itemId: string;
  readonly exposedAt: string;
}
export interface SplitProvenanceCheck {
  readonly digestMismatches: number;
  readonly duplicateIds: number;
  readonly cardinalityMismatches: number;
  readonly crossPartitionIds: number;
  readonly exposedOutsideDev: number;
  readonly listLengths: Readonly<Record<CardPartition, number>>;
  readonly passed: boolean;
  readonly reason?: string;
}
export interface CustodianAttestation {
  readonly frameDefinitionDigest: Sha256Hex;
  readonly exposureLedgerDigest: Sha256Hex;
  readonly splitCommitmentsDigest: Sha256Hex;
  readonly splitProvenanceCheckDigest: Sha256Hex;
  readonly sourcePassAttestationDigests: readonly Sha256Hex[];
}
// R54-2.5: the canonical dev lists the pass read, aligned one-for-one with the manifest blocks, plus
// the R54-2.6 attestation that binds the block itself.
export interface SourcePassEvidenceRow {
  readonly sourcePassManifestDigest: Sha256Hex;
  readonly passItems: readonly string[];
  readonly disagreementItems: readonly string[];
  readonly attestation: SourcePassAttestation;
}
// T-FIELD rows (NOTE §3, §8 Q4): counted in the runner, published only as a verdict; no span text.
export interface FieldSupportRow {
  readonly eventId: string;
  readonly itemId: string;
  readonly eventType: string;
  readonly citedFields: readonly string[];
}
export interface ParsedEvidence {
  readonly custodianAttestation: CustodianAttestation;
  readonly historicalExposureLedger: readonly HistoricalExposureEntry[];
  readonly splitProvenanceCheck: SplitProvenanceCheck;
  readonly sourcePasses: readonly SourcePassEvidenceRow[];
  readonly fieldSupportRows?: readonly FieldSupportRow[];
  readonly predecessorManifest?: Rec;
  readonly claimed?: { readonly splitProvenanceVerified: boolean; readonly testEligible: boolean };
}
// R54-3.4: an item's governing block is the last block whose pass read it.
export interface GoverningBlock {
  readonly itemId: string;
  readonly blockIndex: number;
  readonly disagreement: boolean;
}
export interface SourcePassResult {
  readonly blocks: readonly SourcePassBlock[];
  readonly governing: readonly GoverningBlock[];
}
export interface ProvenanceResult {
  readonly datasetDigest: Sha256Hex;
  readonly devItemDigest: Sha256Hex;
  readonly fieldSupportPopulationDigest: Sha256Hex | null;
  readonly tenantAttested: readonly TenantAttestedFact[];
  readonly sourcePasses: SourcePassResult;
  readonly splitProvenanceVerified: boolean;
  readonly testEligible: boolean;
  readonly devFresh: boolean;
  readonly failureCodes: readonly string[];
  readonly accessoryFieldCells: readonly ClassifiedFieldCell[];
}

export const TENANT_ATTESTED_FACTS = Object.freeze([
  "ledger_completeness",
  "dev_freeze_instant",
  "split_check_execution",
  "non_dev_group_disjointness",
  "source_pass_execution",
  "field_span_citation",
  "field_population_excludes_additions",
] as const);
export type TenantAttestedFact = (typeof TENANT_ATTESTED_FACTS)[number];
