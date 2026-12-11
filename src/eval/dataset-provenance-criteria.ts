// EM-M1b2 (L11b) criteria (a)-(d) plus DEV freshness over the parsed manifest and evidence:
// every failure appends one closed code in fixed order; the flags are computed from the
// code list by the caller. The R54-4 split-provenance check lengths must equal the manifest
// partition counts, which is an integrity refusal rather than a criterion failure.
import { strataDigestOf } from "./dataset.js";
import { fail } from "./dataset-provenance-closed.js";
import {
  exposureLedgerDigestOf, frameDefinitionDigestOf, splitCommitmentsDigestOf, splitProvenanceCheckDigestOf,
} from "./dataset-provenance-digests.js";
import type { ParsedEvidence } from "./dataset-provenance-types.js";
import type { DatasetManifest } from "./dataset-types.js";
import { ALL_PARTITIONS } from "./task-card-types.js";

export interface CriteriaOutcome {
  readonly failureCodes: readonly string[];
  readonly devFresh: boolean;
}

function partitionOf(manifest: DatasetManifest, itemId: string): string {
  for (const row of manifest.partitions) {
    if (row.itemIds.includes(itemId)) {
      return row.partition;
    }
  }
  return "unknown";
}

function groupsDisjoint(manifest: DatasetManifest): boolean {
  const itemsByPartition = new Map(manifest.partitions.map((row) => [row.partition, new Set(row.itemIds)] as const));
  for (const group of manifest.duplicateGroups) {
    const items = itemsByPartition.get(group.partition) ?? new Set<string>();
    for (const member of group.memberIds) {
      if (!items.has(member)) {
        return false;
      }
    }
  }
  return true;
}

function strataCountsMatch(manifest: DatasetManifest): boolean {
  if (strataDigestOf(manifest.strata) !== manifest.strataDigest) {
    return false;
  }
  for (const row of manifest.partitions) {
    const drawn = manifest.strata.reduce((sum, stratum) => sum + stratum.sample[row.partition], 0);
    if (drawn !== row.itemIds.length) {
      return false;
    }
  }
  return true;
}

export function evaluateCriteria(manifest: DatasetManifest, evidence: ParsedEvidence): CriteriaOutcome {
  const custodian = evidence.custodianAttestation;
  const failureCodes: string[] = [];
  if (custodian.frameDefinitionDigest !== frameDefinitionDigestOf(manifest.frame)) {
    failureCodes.push("FRAME_DIGEST_MISMATCH");
  }
  if (!strataCountsMatch(manifest)) {
    failureCodes.push("STRATA_COUNTS_MISMATCH");
  }
  if (manifest.splitCommitments.length === 0) {
    failureCodes.push("COMMITMENTS_MISSING");
  }
  const commitmentsDigest = splitCommitmentsDigestOf(manifest.splitCommitments, manifest.auditSampleSeedCommitment);
  if (custodian.splitCommitmentsDigest !== commitmentsDigest) {
    failureCodes.push("COMMITMENTS_MISMATCH");
  }
  if (custodian.exposureLedgerDigest !== exposureLedgerDigestOf(evidence.historicalExposureLedger)) {
    failureCodes.push("EXPOSURE_LEDGER_MISMATCH");
  }
  const check = evidence.splitProvenanceCheck;
  if (custodian.splitProvenanceCheckDigest !== splitProvenanceCheckDigestOf(check)) {
    failureCodes.push("SPLIT_PROVENANCE_CHECK_MISMATCH");
  }
  if (!groupsDisjoint(manifest)) {
    failureCodes.push("DUPLICATE_GROUP_DISJOINTNESS");
  }
  let exposureOutsideDev = false;
  let exposureUnknown = false;
  let staleExposure = false;
  for (const entry of evidence.historicalExposureLedger) {
    const partition = partitionOf(manifest, entry.itemId);
    if (partition === "unknown") {
      exposureUnknown = true;
    }
    if (partition !== "dev") {
      exposureOutsideDev = true;
    }
    if (entry.exposedAt > evidence.devFrozenAt && partition !== "dev") {
      staleExposure = true;
    }
  }
  if (exposureOutsideDev) {
    failureCodes.push("EXPOSURE_OUTSIDE_DEV");
  }
  if (exposureUnknown) {
    failureCodes.push("EXPOSURE_UNKNOWN_ITEM");
  }
  const devRow = manifest.partitions.find((row) => row.partition === "dev")!;
  const devFresh = evidence.cardFrozenDevItemDigest === devRow.itemIdsDigest && !staleExposure;
  if (evidence.cardFrozenDevItemDigest !== devRow.itemIdsDigest) {
    failureCodes.push("DEV_STALE_DIGEST");
  }
  if (staleExposure) {
    failureCodes.push("DEV_STALE_EXPOSURE");
  }
  for (const partition of ALL_PARTITIONS) {
    const row = manifest.partitions.find((candidate) => candidate.partition === partition)!;
    if (check.listLengths[partition] !== row.itemIds.length) {
      fail("SPLIT_PROVENANCE_CHECK", "splitProvenanceCheck listLengths must equal the manifest partition counts");
    }
  }
  if (!check.passed) {
    failureCodes.push("SPLIT_PROVENANCE_CHECK_FAILED");
  }
  return Object.freeze({ failureCodes: Object.freeze(failureCodes), devFresh });
}
