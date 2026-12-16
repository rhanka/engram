// EM-M1b2 (L11b fix r1) criteria (a)-(d) and DEV freshness over the parsed manifest and evidence.
// NOTE D-L11b §3 B6: `dev` is the only item list a manifest publishes, so duplicate-group
// disjointness and the exposure ledger are decided against that list alone, and a custody partition
// count is its strata sample sum — no sealed id is read or compared. A reported verification
// failure, unequal list lengths included, is a computed false (M2); only a self-contradicting check
// record throws, and that happens at parse time.
import { strataDigestOf } from "./dataset.js";
import { devItemIds } from "./dataset-blocks.js";
import {
  exposureLedgerDigestOf, frameDefinitionDigestOf, splitCommitmentsDigestOf, splitProvenanceCheckDigestOf,
} from "./dataset-provenance-digests.js";
import type { ParsedEvidence } from "./dataset-provenance-types.js";
import type { DatasetManifest } from "./dataset-types.js";
import { ALL_PARTITIONS } from "./task-card-types.js";
import type { CardPartition } from "./task-card-types.js";

export interface CriteriaOutcome {
  readonly failureCodes: readonly string[];
  readonly devFresh: boolean;
}

// SPEC §3: a partition count is the strata sample sum; the dev list is the only one a manifest
// publishes, so this is the only count the verifier can compare a R54-4 list length with.
export function partitionCounts(manifest: DatasetManifest): Readonly<Record<CardPartition, number>> {
  const counts = {} as Record<CardPartition, number>;
  for (const partition of ALL_PARTITIONS) {
    counts[partition] = manifest.strata.reduce((sum, stratum) => sum + stratum.sample[partition], 0);
  }
  return Object.freeze(counts);
}

function groupsDisjoint(manifest: DatasetManifest, devIds: ReadonlySet<string>): boolean {
  const owned = new Set<string>();
  for (const group of manifest.duplicateGroups) {
    for (const member of group.memberIds) {
      if (!devIds.has(member) || owned.has(member)) {
        return false;
      }
      owned.add(member);
    }
  }
  return true;
}

export function evaluateCriteria(manifest: DatasetManifest, evidence: ParsedEvidence): CriteriaOutcome {
  const custodian = evidence.custodianAttestation;
  const devIds = devItemIds(manifest.partitions);
  const devSet = new Set(devIds);
  const failureCodes: string[] = [];
  if (custodian.frameDefinitionDigest !== frameDefinitionDigestOf(manifest.frame)) {
    failureCodes.push("FRAME_DIGEST_MISMATCH");
  }
  if (strataDigestOf(manifest.strata) !== manifest.strataDigest
    || partitionCounts(manifest).dev !== devIds.length) {
    failureCodes.push("STRATA_COUNTS_MISMATCH");
  }
  if (manifest.splitCommitments.length === 0) {
    failureCodes.push("COMMITMENTS_MISSING");
  }
  const commitments = splitCommitmentsDigestOf(manifest.splitCommitments, manifest.auditSampleSeedCommitment);
  if (custodian.splitCommitmentsDigest !== commitments) {
    failureCodes.push("COMMITMENTS_MISMATCH");
  }
  if (custodian.exposureLedgerDigest !== exposureLedgerDigestOf(evidence.historicalExposureLedger)) {
    failureCodes.push("EXPOSURE_LEDGER_MISMATCH");
  }
  const check = evidence.splitProvenanceCheck;
  if (custodian.splitProvenanceCheckDigest !== splitProvenanceCheckDigestOf(check)) {
    failureCodes.push("SPLIT_PROVENANCE_CHECK_MISMATCH");
  }
  if (!groupsDisjoint(manifest, devSet)) {
    failureCodes.push("DUPLICATE_GROUP_DISJOINTNESS");
  }
  let exposureOutsideDev = false;
  let staleExposure = false;
  for (const entry of evidence.historicalExposureLedger) {
    if (!devSet.has(entry.itemId)) {
      exposureOutsideDev = true;
      staleExposure = staleExposure || entry.exposedAt > manifest.devFrozenAt;
    }
  }
  if (exposureOutsideDev) {
    failureCodes.push("EXPOSURE_OUTSIDE_DEV");
  }
  if (staleExposure) {
    failureCodes.push("DEV_STALE_EXPOSURE");
  }
  const counts = partitionCounts(manifest);
  if (ALL_PARTITIONS.some((partition) => check.listLengths[partition] !== counts[partition])) {
    failureCodes.push("SPLIT_PROVENANCE_LENGTH_MISMATCH");
  }
  if (!check.passed) {
    failureCodes.push("SPLIT_PROVENANCE_CHECK_FAILED");
  }
  return Object.freeze({ failureCodes: Object.freeze(failureCodes), devFresh: !staleExposure });
}
