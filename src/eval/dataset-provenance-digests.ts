// EM-M1b2 (L11b) T-PROV record digests: every evidence record the custodian attestation
// binds is digested over a kind-tagged canonical preimage, so L11b recomputes each digest
// from received bytes and never trusts a self-declared value.
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import type { FrameDefinition, SplitCommitment } from "./dataset-types.js";
import type { CustodianAttestation, HistoricalExposureEntry, SplitProvenanceCheck } from "./dataset-provenance-types.js";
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
