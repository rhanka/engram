// EM-M1b2 (L11b fix r1) T-PROV record digests: every evidence record is digested over a kind-tagged
// canonical preimage, so a digest can be recomputed from received bytes and compared with the one
// member of the manifest that admits it (NOTE D-L11b §0). The field-population and field-row
// digests (B5) are the tenant's only commitments over T-FIELD rows: ids and rows, never span text.
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import type { FieldSupportRow, CustodianAttestation, HistoricalExposureEntry, SplitProvenanceCheck } from "./dataset-provenance-types.js";
import type { FrameDefinition, SplitCommitment } from "./dataset-types.js";
import type { Sha256Hex } from "./judge-types.js";

export function frameDefinitionDigestOf(frame: FrameDefinition): Sha256Hex {
  return digestOfPreimage({
    kind: "engram.eval.dataset.frame/v1", inclusion: frame.inclusion, exclusion: frame.exclusion,
  }) as Sha256Hex;
}

export function exposureLedgerDigestOf(entries: readonly HistoricalExposureEntry[]): Sha256Hex {
  return digestOfPreimage({
    kind: "engram.eval.dataset.exposure-ledger/v1",
    entries: entries.map((entry) => ({ exposedAt: entry.exposedAt, itemId: entry.itemId })),
  }) as Sha256Hex;
}

export function splitCommitmentsDigestOf(commitments: readonly SplitCommitment[],
  auditSampleSeedCommitment: Sha256Hex | null): Sha256Hex {
  return digestOfPreimage({
    kind: "engram.eval.dataset.split-commitments/v1",
    splitCommitments: commitments.map((row) => ({ commitment: row.commitment, splitId: row.splitId })),
    auditSampleSeedCommitment,
  }) as Sha256Hex;
}

export function splitProvenanceCheckDigestOf(check: SplitProvenanceCheck): Sha256Hex {
  return digestOfPreimage({
    kind: "engram.eval.dataset.split-provenance-check/v1",
    digestMismatches: check.digestMismatches,
    duplicateIds: check.duplicateIds,
    cardinalityMismatches: check.cardinalityMismatches,
    crossPartitionIds: check.crossPartitionIds,
    exposedOutsideDev: check.exposedOutsideDev,
    listLengths: {
      dev: check.listLengths.dev,
      "eval-open": check.listLengths["eval-open"],
      "eval-sealed": check.listLengths["eval-sealed"],
      test: check.listLengths.test,
    },
    passed: check.passed,
    reason: check.reason ?? null,
  }) as Sha256Hex;
}

export function custodianAttestationDigestOf(attestation: CustodianAttestation): Sha256Hex {
  return digestOfPreimage({
    kind: "engram.eval.dataset.custodian-attestation/v1",
    frameDefinitionDigest: attestation.frameDefinitionDigest,
    exposureLedgerDigest: attestation.exposureLedgerDigest,
    splitCommitmentsDigest: attestation.splitCommitmentsDigest,
    splitProvenanceCheckDigest: attestation.splitProvenanceCheckDigest,
    sourcePassAttestationDigests: [...attestation.sourcePassAttestationDigests],
  }) as Sha256Hex;
}

export function fieldSupportPopulationDigestOf(eventIds: readonly string[]): Sha256Hex {
  return digestOfPreimage({
    kind: "engram.eval.dataset.field-population/v1", eventIds: [...eventIds],
  }) as Sha256Hex;
}

export function fieldSupportAttestationDigestOf(rows: readonly FieldSupportRow[]): Sha256Hex {
  return digestOfPreimage({
    kind: "engram.eval.dataset.field-support-rows/v1",
    rows: rows.map((row) => ({ citedFields: [...row.citedFields], eventId: row.eventId,
      eventType: row.eventType, itemId: row.itemId })),
  }) as Sha256Hex;
}
