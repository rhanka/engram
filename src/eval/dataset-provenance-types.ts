// EM-M1b2 (L11b) T-PROV evidence and result types for split-provenance verification:
// the historical exposure ledger, the R54-4 split-provenance check totals, the custodian
// attestation binding those records by digest, and the computed provenance result.
import type { Rec } from "./dataset-closed.js";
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
export interface ParsedEvidence {
  readonly custodianAttestation: CustodianAttestation;
  readonly custodianAttestationDigest: Sha256Hex;
  readonly historicalExposureLedger: readonly HistoricalExposureEntry[];
  readonly devFrozenAt: string;
  readonly cardFrozenDevItemDigest: Sha256Hex;
  readonly splitProvenanceCheck: SplitProvenanceCheck;
  readonly claimed?: { readonly splitProvenanceVerified: boolean; readonly testEligible: boolean };
  readonly fieldEvidence?: unknown;
  readonly sourcePassEvidence?: Rec;
  readonly replayPredecessor?: Rec;
}
export interface ProvenanceResult {
  readonly splitProvenanceVerified: boolean;
  readonly testEligible: boolean;
  readonly devFresh: boolean;
  readonly failureCodes: readonly string[];
  readonly accessoryFieldCells: readonly ClassifiedFieldCell[];
}
