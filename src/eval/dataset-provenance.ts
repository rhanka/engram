// EM-M1b2 (L11b fix r1) evidence-based split provenance. `manifestDigest` is the only root (NOTE
// D-L11b §0): every evidence record is recomputed and compared with one commitment inside the
// manifest preimage — the custodian attestation with `custodianAttestationDigest`, the source passes
// with `goldProvenance.sourcePasses`, the freeze with `devFrozenAt` and the `dev` item digest, the
// field cells with `fieldSupport`, the R54-4 record with `splitProvenanceCheckDigest`. No record in
// the bundle carries its own expected digest. Flags are computed; a claimed value that disagrees is
// refused. Pure: no clock read, no egress.
import { devItemIds } from "./dataset-blocks.js";
import { parseDatasetManifest } from "./dataset.js";
import { evaluateCriteria } from "./dataset-provenance-criteria.js";
import { custodianAttestationDigestOf } from "./dataset-provenance-digests.js";
import { parseEvidence } from "./dataset-provenance-evidence.js";
import { fail } from "./dataset-provenance-closed.js";
import { verifyFieldCells } from "./dataset-provenance-fields.js";
import { verifySourcePasses } from "./dataset-provenance-sourcepass.js";
import { TENANT_ATTESTED_FACTS } from "./dataset-provenance-types.js";
import type { ProvenanceResult } from "./dataset-provenance-types.js";
import type { TaskCard } from "./task-card-card-types.js";
import { cardDigestOf } from "./task-card-card-types.js";

export { DEV_STALE_DIGEST, isFreshDev } from "./dataset-provenance-freshness.js";
export { expectedCellsOf } from "./dataset-provenance-fields.js";
export {
  custodianAttestationDigestOf, exposureLedgerDigestOf, fieldSupportAttestationDigestOf,
  fieldSupportPopulationDigestOf, frameDefinitionDigestOf, splitCommitmentsDigestOf,
  splitProvenanceCheckDigestOf,
} from "./dataset-provenance-digests.js";
export { sourcePassAttestationDigestOf } from "./dataset-provenance-attestation.js";
export { TENANT_ATTESTED_FACTS } from "./dataset-provenance-types.js";
export type {
  CustodianAttestation, FieldSupportRow, GoverningBlock, HistoricalExposureEntry, ParsedEvidence,
  ProvenanceResult, SourcePassEvidenceRow, SourcePassResult, SplitProvenanceCheck, TenantAttestedFact,
} from "./dataset-provenance-types.js";

export function verifyProvenance(manifestValue: unknown, evidenceValue: unknown, card: TaskCard): ProvenanceResult {
  const manifest = parseDatasetManifest(manifestValue);
  if (manifest.cardDigest !== cardDigestOf(card)) {
    fail("CARD_DIGEST", "manifest cardDigest differs from the registered cardDigest");
  }
  const evidence = parseEvidence(evidenceValue);
  if (custodianAttestationDigestOf(evidence.custodianAttestation) !== manifest.custodianAttestationDigest) {
    fail("CUSTODIAN_ATTESTATION",
      "custodianAttestationDigest mismatch: the manifest commitment is the only root of the attestation");
  }
  const devItems = devItemIds(manifest.partitions);
  const criteria = evaluateCriteria(manifest, evidence);
  const sourcePasses = verifySourcePasses({ manifest, evidence, card, devItemIds: devItems });
  const field = verifyFieldCells({ manifest, card, rows: evidence.fieldSupportRows, devItemIds: devItems });
  const verified = criteria.failureCodes.length === 0;
  const claimed = evidence.claimed;
  if (claimed !== undefined
    && (claimed.splitProvenanceVerified !== verified || claimed.testEligible !== verified)) {
    fail("TEST_INELIGIBLE_UNVERIFIED_SPLIT",
      "claimed splitProvenanceVerified/testEligible disagree with the computed provenance");
  }
  return Object.freeze({
    datasetDigest: manifest.manifestDigest,
    devItemDigest: manifest.partitions[0]!.itemIdsDigest,
    fieldSupportPopulationDigest: field.populationDigest,
    tenantAttested: TENANT_ATTESTED_FACTS,
    sourcePasses,
    splitProvenanceVerified: verified,
    testEligible: verified,
    devFresh: criteria.devFresh,
    failureCodes: criteria.failureCodes,
    accessoryFieldCells: field.cells,
  });
}
