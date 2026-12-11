// EM-M1b1 (L11a, SPEC §3:164-219; v6 Step 1 498-503 and the audit-weights paragraph 476): the
// `engram.eval.dataset/v1` manifest core — the top-level contract, its digest, and the core
// verification against the card. Blocks live by responsibility in ./dataset-blocks.js (frame,
// strata, partitions) and ./dataset-groups.js (duplicate groups, split commitments, exposures);
// the closedness kernel is ./dataset-closed.js; source passes in ./dataset-sourcepass.js and the
// provenance commitments of NOTE-D-L11b §3 in ./dataset-anchors.js. Pure: no clock, no egress, no randomness.
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import { isDigest } from "../ontology-guardian/types.js";
import type { Sha256Hex } from "./judge-types.js";
import { parseCustodianAttestationDigest, parseFieldSupport, parseSealedGroupCommitments } from "./dataset-anchors.js";
import { checkFrameCounts, parseFrame, parsePartitions, parseStrata } from "./dataset-blocks.js";
import { closed, instantValue, need } from "./dataset-closed.js";
import type { Rec } from "./dataset-closed.js";
import { parseExposures, parseGroups, parseSplitCommitments } from "./dataset-groups.js";
import { parseGoldProvenance } from "./dataset-sourcepass.js";
import { DATASET_SCHEMA } from "./dataset-types.js";
import type { DatasetManifest, DatasetManifestPayload } from "./dataset-types.js";

export { DATASET_SCHEMA } from "./dataset-types.js";
export { devItemIds, itemIdsDigestOf, strataDigestOf } from "./dataset-blocks.js";
export { parseGoldProvenance, sourcePassBlockDigestOf } from "./dataset-sourcepass.js";
export { parseCustodianAttestationDigest, parseFieldSupport, parseSealedGroupCommitments } from "./dataset-anchors.js";
export type { DatasetManifest, DatasetManifestPayload, DatasetPartition, DevPartitionItems, DuplicateGroup, ExposureFlag,
  FrameDefinition, PartitionItems, SealedPartitionItems, SplitCommitment, StratumRow } from "./dataset-types.js";
export type { ArbiterIdentity, GoldProvenance, ReplayBinding, SourcePassArbitration, SourcePassBlock } from "./dataset-sourcepass.js";
export type { FieldSupportCell, FieldSupportCommitments, Instant, SealedGroupCommitment } from "./dataset-anchors.js";

const TOP_KEYS: readonly string[] = ["schema", "cardDigest", "frame", "strata", "strataDigest", "partitions",
  "duplicateGroups", "splitCommitments", "auditSampleSeedCommitment", "exposures", "goldProvenance",
  "custodianAttestationDigest", "devFrozenAt", "fieldSupport", "sealedGroupCommitments", "manifestDigest"];

// NOTE-D-L11b §3: every commitment above is in this preimage, so a manifest digest is the one root
// a provenance record can be anchored on.
export function datasetManifestDigest(payload: DatasetManifestPayload | DatasetManifest): Sha256Hex {
  const { schema, cardDigest, frame, strata, strataDigest, partitions, duplicateGroups, splitCommitments,
    auditSampleSeedCommitment, exposures, goldProvenance, custodianAttestationDigest, devFrozenAt, fieldSupport,
    sealedGroupCommitments } = payload;
  return digestOfPreimage({ schema, cardDigest, frame, strata, strataDigest, partitions, duplicateGroups,
    splitCommitments, auditSampleSeedCommitment, exposures, goldProvenance, custodianAttestationDigest, devFrozenAt,
    fieldSupport, sealedGroupCommitments } as unknown as Rec);
}

export function parseDatasetManifest(value: unknown): DatasetManifest {
  const rec = closed(value, TOP_KEYS, "dataset manifest");
  need(rec.schema === DATASET_SCHEMA, "schema", `dataset schema must be ${DATASET_SCHEMA}`);
  need(isDigest(rec.cardDigest), "card_digest", "cardDigest must be 64-hex");
  const cardDigest = rec.cardDigest;
  const frame = parseFrame(rec.frame);
  need(isDigest(rec.strataDigest), "digest", "strataDigest must be 64-hex");
  const strata = parseStrata(rec.strata, rec.strataDigest);
  const partitions = parsePartitions(rec.partitions);
  checkFrameCounts(strata, partitions);
  const duplicateGroups = parseGroups(rec.duplicateGroups, strata, partitions);
  const splitCommitments = parseSplitCommitments(rec.splitCommitments);
  const commitment = rec.auditSampleSeedCommitment;
  need(commitment === null || isDigest(commitment), "seed", "auditSampleSeedCommitment must be 64-hex or null");
  const exposures = parseExposures(rec.exposures, partitions);
  const goldProvenance = parseGoldProvenance(rec.goldProvenance);
  const custodianAttestationDigest = parseCustodianAttestationDigest(rec.custodianAttestationDigest);
  const devFrozenAt = instantValue(rec.devFrozenAt);
  const fieldSupport = parseFieldSupport(rec.fieldSupport);
  const sealedGroupCommitments = parseSealedGroupCommitments(rec.sealedGroupCommitments);
  const payload: DatasetManifestPayload = { schema: DATASET_SCHEMA, cardDigest, frame, strata,
    strataDigest: rec.strataDigest, partitions, duplicateGroups, splitCommitments,
    auditSampleSeedCommitment: commitment, exposures, goldProvenance, custodianAttestationDigest, devFrozenAt,
    fieldSupport, sealedGroupCommitments };
  need(isDigest(rec.manifestDigest), "digest", "manifestDigest must be 64-hex");
  const manifestDigest = rec.manifestDigest;
  need(manifestDigest === datasetManifestDigest(payload), "digest",
    "manifestDigest mismatch: recompute it from the manifest content");
  return Object.freeze({ ...payload, manifestDigest });
}

// The card shape (EM-M1a1) carries no audit block yet, so the card's declaration is passed
// explicitly rather than guessed: the commitment may only be absent when the card declares no
// audit sample, so no audit draw can be seeded after its verdicts are known.
export function verifyDatasetCore(value: unknown, cardDigest: unknown, auditSampleDeclared: unknown): DatasetManifest {
  need(isDigest(cardDigest), "card_digest", "expected cardDigest must be 64-hex");
  need(typeof auditSampleDeclared === "boolean", "audit_sample", "auditSampleDeclared must be boolean");
  const manifest = parseDatasetManifest(value);
  need(manifest.cardDigest === cardDigest, "card_digest", "manifest cardDigest differs from the card it claims");
  const commitment = manifest.auditSampleSeedCommitment;
  need(!auditSampleDeclared || commitment !== null, "audit_sample",
    "auditSampleSeedCommitment is required when the card declares an audit sample");
  need(!(commitment !== null && !auditSampleDeclared), "audit_sample",
    "auditSampleSeedCommitment present but the card declares no audit sample");
  return manifest;
}
