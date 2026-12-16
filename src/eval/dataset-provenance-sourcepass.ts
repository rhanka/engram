// EM-M1b2 (L11b fix r1) B1, B3 and M3 (NOTE D-L11b §1, §3): R54-2 source passes verified against the
// manifest's own blocks, the canonical dev lists and the R54-2.6 attestations; the replay prefix is
// read from the digest-verified predecessor manifest, never from a supplied block list, and only the
// appended block is new (older `replay` blocks are history: v1 -> v2 -> v3). The verified blocks and
// their governing-item mapping are exposed frozen, replacing the public index over raw lists.
import { isDigest } from "../ontology-guardian/types.js";
import { need } from "./dataset-closed.js";
import { itemIdsDigestOf } from "./dataset-blocks.js";
import { parseDatasetManifest } from "./dataset.js";
import { sourcePassAttestationDigestOf } from "./dataset-provenance-attestation.js";
import { fail } from "./dataset-provenance-closed.js";
import { sourcePassBlockDigestOf } from "./dataset-sourcepass.js";
import type { SourcePassBlock } from "./dataset-sourcepass.js";
import type { DatasetManifest } from "./dataset-types.js";
import type { GoverningBlock, ParsedEvidence, SourcePassEvidenceRow, SourcePassResult } from "./dataset-provenance-types.js";
import type { TaskCard } from "./task-card-card-types.js";

export interface SourcePassInput {
  readonly manifest: DatasetManifest;
  readonly evidence: ParsedEvidence;
  readonly card: TaskCard;
  readonly devItemIds: readonly string[];
}

// R54-2.5: membership is decided on lists, never inferred from a digest; the total is the tenant's
// count of the whole pass, so `n <= total` and `n = 0` iff the total is 0.
function checkRow(block: SourcePassBlock, row: SourcePassEvidenceRow, devIds: ReadonlySet<string>): void {
  if (row.sourcePassManifestDigest !== block.sourcePassManifestDigest) {
    fail("SOURCE_PASS_COVERAGE", "the evidence row names a different pass than the manifest block at its index");
  }
  if (sourcePassBlockDigestOf(row.attestation.block) !== sourcePassBlockDigestOf(block)) {
    fail("SOURCE_PASS_ATTESTATION", "the attestation binds a block other than the manifest block it covers");
  }
  if (block.passItemsDigest !== itemIdsDigestOf(row.passItems)) {
    fail("SOURCE_PASS_DIGEST", "passItemsDigest mismatch: recompute it from the canonical pass item list");
  }
  if (block.disagreementItemsDigest !== itemIdsDigestOf(row.disagreementItems)) {
    fail("SOURCE_PASS_DIGEST", "disagreementItemsDigest mismatch: recompute it from the canonical disagreement list");
  }
  const passSet = new Set(row.passItems);
  for (const itemId of row.passItems) {
    if (!devIds.has(itemId)) {
      fail("SOURCE_PASS_DEV_ONLY", "a source pass item is outside dev: only dev carries public item ids");
    }
  }
  for (const itemId of row.disagreementItems) {
    if (!passSet.has(itemId)) {
      fail("SOURCE_PASS_CONSISTENCY", "a disagreement item is outside the pass items");
    }
  }
  const counted = row.disagreementItems.length;
  const total = block.arbitration.disagreementTotal;
  if (counted > total || (counted === 0) !== (total === 0)) {
    fail("SOURCE_PASS_CONSISTENCY", `disagreement items ${counted} inconsistent with disagreementTotal ${total}`);
  }
}

// R54-V.3-4: required iff the card names a predecessor; the new list is the predecessor list,
// byte-identical and in order, plus exactly one block carrying the replay binding.
function checkReplay(manifest: DatasetManifest, evidence: ParsedEvidence, card: TaskCard): void {
  const blocks = manifest.goldProvenance.sourcePasses;
  const successorOf = card.predecessorCardDigest ?? null;
  if (successorOf === null) {
    if (evidence.predecessorManifest !== undefined) {
      fail("SOURCE_PASS_REPLAY", "a genesis card carries no predecessor dataset manifest");
    }
    if (blocks.some((block) => block.replay !== undefined)) {
      fail("SOURCE_PASS_REPLAY", "a genesis card may not carry a replay block");
    }
    return;
  }
  need(isDigest(successorOf), "source_pass", "card.predecessorCardDigest must be 64-hex when present");
  if (evidence.predecessorManifest === undefined) {
    fail("SOURCE_PASS_REPLAY", "a successor card requires the digest-verified predecessor dataset manifest");
  }
  const predecessor = parseDatasetManifest(evidence.predecessorManifest);
  const appended = blocks.at(-1);
  if (appended === undefined || appended.replay === undefined) {
    fail("SOURCE_PASS_REPLAY", "the appended block must carry the replay binding");
  }
  const before = predecessor.goldProvenance.sourcePasses;
  if (blocks.length !== before.length + 1) {
    fail("SOURCE_PASS_REPLAY", "a replay appends exactly one block after the whole predecessor list");
  }
  for (const [index, block] of before.entries()) {
    if (sourcePassBlockDigestOf(blocks[index]!) !== sourcePassBlockDigestOf(block)) {
      fail("SOURCE_PASS_REPLAY", `predecessor prefix block ${index} is not byte-identical in the successor`);
    }
  }
  const binding = appended.replay;
  if (binding.predecessorDatasetDigest !== predecessor.manifestDigest) {
    fail("SOURCE_PASS_REPLAY", "replay predecessorDatasetDigest differs from the digest-verified predecessor manifest");
  }
  if (binding.successorCardDigest !== manifest.cardDigest) {
    fail("SOURCE_PASS_REPLAY", "replay successorCardDigest differs from the successor dataset cardDigest");
  }
  if (successorOf !== predecessor.cardDigest) {
    fail("SOURCE_PASS_REPLAY", "successor card predecessorCardDigest differs from the predecessor dataset cardDigest");
  }
}

// R54-3.4: an item's governing block is the last block whose pass read it.
function governingOf(rows: readonly SourcePassEvidenceRow[]): readonly GoverningBlock[] {
  const last = new Map<string, number>();
  rows.forEach((row, index) => {
    for (const itemId of row.passItems) {
      last.set(itemId, index);
    }
  });
  return Object.freeze([...last.entries()]
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([itemId, blockIndex]) => Object.freeze({ itemId, blockIndex,
      disagreement: rows[blockIndex]!.disagreementItems.includes(itemId) })));
}

// R54-2.6: each block needs exactly one attestation, admitted only when the custodian attestation
// lists its recomputed digest; the two sets must therefore coincide.
function checkAttestations(rows: readonly SourcePassEvidenceRow[], admitted: readonly string[]): void {
  const attested = rows.map((row) => sourcePassAttestationDigestOf(row.attestation)).sort();
  if (attested.length !== admitted.length || attested.some((digest, index) => digest !== admitted[index])) {
    fail("SOURCE_PASS_ATTESTATION",
      "the source pass attestation digests must equal the set the custodian attestation lists");
  }
}

export function verifySourcePasses(input: SourcePassInput): SourcePassResult {
  const blocks = input.manifest.goldProvenance.sourcePasses;
  const rows = input.evidence.sourcePasses;
  if (rows.length !== blocks.length) {
    fail("SOURCE_PASS_COVERAGE", "one source pass evidence row per manifest block is required");
  }
  const devIds = new Set(input.devItemIds);
  for (const [index, block] of blocks.entries()) {
    checkRow(block, rows[index]!, devIds);
  }
  checkAttestations(rows, input.evidence.custodianAttestation.sourcePassAttestationDigests);
  checkReplay(input.manifest, input.evidence, input.card);
  return Object.freeze({ blocks, governing: governingOf(rows) });
}
