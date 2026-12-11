// EM-M1b2 (L11b, SPEC section 3; v6 Step 1 criteria a-d): evidence-based split provenance.
// Criteria are decided from T-PROV evidence records, never from self-declared flags: (a) the
// frame definition digest plus strata counts recomputed from the manifest, (b) split
// commitments bound by the custodian attestation digest, (c) duplicate-group disjointness
// recomputed, (d) the historical exposure ledger resolving into dev only. DEV freshness
// binds the card-frozen dev item digest and post-freeze exposures. The two flags are
// computed; a claimed value that disagrees is refused. Pure: no clock read, no egress.
import { parseDatasetManifest } from "./dataset.js";
import type { Rec } from "./dataset-closed.js";
import { fail } from "./dataset-provenance-closed.js";
import { evaluateCriteria } from "./dataset-provenance-criteria.js";
import { custodianAttestationDigestOf } from "./dataset-provenance-digests.js";
import { parseEvidence } from "./dataset-provenance-evidence.js";
import type { ParsedEvidence } from "./dataset-provenance-types.js";
import { verifyFieldCells } from "./dataset-provenance-fields.js";
import { verifySourcePasses } from "./dataset-provenance-sourcepass.js";
import type { DatasetManifest } from "./dataset-types.js";
import type { ProvenanceResult } from "./dataset-provenance-types.js";
import type { TaskCard } from "./task-card-card-types.js";
import { cardDigestOf } from "./task-card-card-types.js";

export type { CustodianAttestation, HistoricalExposureEntry, ProvenanceResult, SplitProvenanceCheck } from "./dataset-provenance-types.js";
export {
  custodianAttestationDigestOf, exposureLedgerDigestOf, frameDefinitionDigestOf,
  splitCommitmentsDigestOf, splitProvenanceCheckDigestOf,
} from "./dataset-provenance-digests.js";

function verifySourcePassEvidence(manifest: DatasetManifest, evidence: ParsedEvidence,
  card: TaskCard, devItemIds: readonly string[]): void {
  const admitted = evidence.custodianAttestation.sourcePassAttestationDigests;
  if (evidence.sourcePassEvidence === undefined) {
    if (evidence.replayPredecessor !== undefined) {
      fail("SOURCE_PASS_REPLAY", "replay predecessor evidence requires source pass evidence");
    }
    if (admitted.length > 0) {
      fail("SOURCE_PASS_ATTESTATION", "custodian attestation lists attestations without source pass blocks");
    }
    return;
  }
  const input: Rec = {
    blocks: evidence.sourcePassEvidence.blocks,
    lists: evidence.sourcePassEvidence.lists,
    attestations: evidence.sourcePassEvidence.attestations,
    devItemIds,
    admittedAttestationDigests: admitted,
  };
  if (evidence.replayPredecessor !== undefined) {
    input.replay = {
      predecessorManifest: evidence.replayPredecessor.manifest,
      predecessorBlocks: evidence.replayPredecessor.blocks,
      successorCardDigest: manifest.cardDigest,
      successorPredecessorCardDigest: card.predecessorCardDigest ?? null,
    };
  }
  verifySourcePasses(input);
}

export function verifyProvenance(manifestValue: unknown, evidenceValue: unknown, card: TaskCard): ProvenanceResult {
  const manifest = parseDatasetManifest(manifestValue);
  if (manifest.cardDigest !== cardDigestOf(card)) {
    fail("CARD_DIGEST", "manifest cardDigest differs from the registered cardDigest");
  }
  const evidence = parseEvidence(evidenceValue);
  if (custodianAttestationDigestOf(evidence.custodianAttestation) !== evidence.custodianAttestationDigest) {
    fail("CUSTODIAN_ATTESTATION", "custodianAttestationDigest mismatch: recompute it from the custodian attestation");
  }
  const outcome = evaluateCriteria(manifest, evidence);
  const devRow = manifest.partitions.find((row) => row.partition === "dev")!;
  verifySourcePassEvidence(manifest, evidence, card, devRow.itemIds);
  const accessoryFieldCells = verifyFieldCells(card, evidence.fieldEvidence);
  const splitProvenanceVerified = outcome.failureCodes.length === 0;
  const testEligible = splitProvenanceVerified;
  if (evidence.claimed !== undefined
    && (evidence.claimed.splitProvenanceVerified !== splitProvenanceVerified
      || evidence.claimed.testEligible !== testEligible)) {
    fail("TEST_INELIGIBLE_UNVERIFIED_SPLIT",
      "claimed splitProvenanceVerified/testEligible disagree with the computed provenance");
  }
  return Object.freeze({
    splitProvenanceVerified,
    testEligible,
    devFresh: outcome.devFresh,
    failureCodes: outcome.failureCodes,
    accessoryFieldCells,
  });
}
