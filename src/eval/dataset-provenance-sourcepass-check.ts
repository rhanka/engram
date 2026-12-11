// EM-M1b2 (L11b) R54 source-pass consistency checks over parsed blocks: unique pass
// manifests, item digests recomputed from the canonical dev lists, disagreement items
// consistent with the counted total, the single-replay predecessor prefix rule, and the
// one-attestation-per-block custodian binding. All refusals fail closed.
import { parseDatasetManifest } from "./dataset.js";
import { closedArray, need } from "./dataset-closed.js";
import { itemIdsDigestOf } from "./dataset-blocks.js";
import { fail } from "./dataset-provenance-closed.js";
import { parseAttestation, parseBlocksArray } from "./dataset-provenance-sourcepass-parse.js";
import { sourcePassAttestationDigestOf, sourcePassBlockDigestOf } from "./dataset-provenance-sourcepass-digests.js";
import type {
  SourcePassAttestation, SourcePassBlock, SourcePassLists,
} from "./dataset-provenance-sourcepass-parse.js";
import { isDigest } from "../ontology-guardian/types.js";
import { closed } from "./dataset-closed.js";

export interface ReplayContext {
  readonly predecessorManifest: unknown;
  readonly predecessorBlocks: unknown;
  readonly successorCardDigest: string;
  readonly successorPredecessorCardDigest: string | null;
}

export function parseReplayContext(value: unknown): ReplayContext {
  const replay = closed(value, ["predecessorManifest", "predecessorBlocks",
    "successorCardDigest", "successorPredecessorCardDigest"], "source pass replay context");
  need(isDigest(replay.successorCardDigest), "source_pass", "replay.successorCardDigest must be 64-hex");
  need(replay.successorPredecessorCardDigest === null || isDigest(replay.successorPredecessorCardDigest),
    "source_pass", "replay.successorPredecessorCardDigest must be 64-hex or null");
  return {
    predecessorManifest: replay.predecessorManifest,
    predecessorBlocks: replay.predecessorBlocks,
    successorCardDigest: replay.successorCardDigest as string,
    successorPredecessorCardDigest: replay.successorPredecessorCardDigest as string | null,
  };
}

export function checkBlockLists(blocks: readonly SourcePassBlock[], lists: readonly SourcePassLists[],
  devIds: readonly string[]): void {
  need(lists.length === blocks.length, "source_pass",
    "source pass lists must align one-to-one with the source pass blocks");
  const dev = new Set(devIds);
  const seenManifests = new Set<string>();
  for (const [index, block] of blocks.entries()) {
    if (seenManifests.has(block.sourcePassManifestDigest)) {
      fail("SOURCE_PASS_DUPLICATE", "duplicate sourcePassManifestDigest in sourcePasses");
    }
    seenManifests.add(block.sourcePassManifestDigest);
    const pair = lists[index]!;
    if (block.passItemsDigest !== itemIdsDigestOf(pair.passItems)) {
      fail("SOURCE_PASS_DIGEST", "passItemsDigest mismatch: recompute it from the canonical pass item list");
    }
    if (block.disagreementItemsDigest !== itemIdsDigestOf(pair.disagreementItems)) {
      fail("SOURCE_PASS_DIGEST", "disagreementItemsDigest mismatch: recompute it from the canonical disagreement list");
    }
    for (const itemId of pair.passItems) {
      if (!dev.has(itemId)) {
        fail("SOURCE_PASS_DEV_ONLY", `source pass item ${itemId} is outside dev`);
      }
    }
    const passSet = new Set(pair.passItems);
    for (const itemId of pair.disagreementItems) {
      if (!passSet.has(itemId)) {
        fail("SOURCE_PASS_CONSISTENCY", `disagreement item ${itemId} is outside the pass items`);
      }
    }
    const total = block.arbitration.disagreementTotal;
    const counted = pair.disagreementItems.length;
    if (counted > total || (counted === 0) !== (total === 0)) {
      fail("SOURCE_PASS_CONSISTENCY",
        `disagreement items ${counted} inconsistent with disagreementTotal ${total}`);
    }
  }
}

export function checkReplay(blocks: readonly SourcePassBlock[], context: ReplayContext): void {
  const predecessor = parseDatasetManifest(context.predecessorManifest);
  const predecessorBlocks = parseBlocksArray(context.predecessorBlocks);
  const replayCounts = blocks.filter((block) => block.replay !== undefined).length;
  if (replayCounts !== 1 || blocks.at(-1)?.replay === undefined) {
    fail("SOURCE_PASS_REPLAY", "exactly one replay block is required, last, on a card succession");
  }
  const binding = blocks.at(-1)!.replay!;
  if (binding.predecessorDatasetDigest !== predecessor.manifestDigest) {
    fail("SOURCE_PASS_REPLAY", "replay predecessorDatasetDigest differs from the predecessor dataset manifest");
  }
  if (binding.successorCardDigest !== context.successorCardDigest) {
    fail("SOURCE_PASS_REPLAY", "replay successorCardDigest differs from the successor dataset cardDigest");
  }
  if (context.successorPredecessorCardDigest !== predecessor.cardDigest) {
    fail("SOURCE_PASS_REPLAY", "successor card predecessorCardDigest differs from the predecessor dataset cardDigest");
  }
  if (blocks.length !== predecessorBlocks.length + 1) {
    fail("SOURCE_PASS_REPLAY", "replay must append exactly one block after the predecessor prefix");
  }
  for (const [index, predecessorBlock] of predecessorBlocks.entries()) {
    if (sourcePassBlockDigestOf(blocks[index]!) !== sourcePassBlockDigestOf(predecessorBlock)) {
      fail("SOURCE_PASS_REPLAY", `predecessor prefix block ${index} is not byte-identical in the successor`);
    }
  }
}

export function checkAttestations(blocks: readonly SourcePassBlock[], value: unknown,
  admitted: readonly string[]): void {
  const attestations: SourcePassAttestation[] = [];
  for (const entry of closedArray(value, "source pass attestations")) {
    attestations.push(parseAttestation(entry));
  }
  need(attestations.length === blocks.length, "source_pass",
    "exactly one source pass attestation per block is required");
  const admittedSet = new Set(admitted);
  for (const block of blocks) {
    const digest = sourcePassBlockDigestOf(block);
    const matches = attestations.filter((attestation) => sourcePassBlockDigestOf(attestation.block) === digest);
    if (matches.length !== 1) {
      fail("SOURCE_PASS_ATTESTATION", "source pass attestation must bind exactly one equal block per pass");
    }
  }
  for (const attestation of attestations) {
    if (!admittedSet.has(sourcePassAttestationDigestOf(attestation))) {
      fail("SOURCE_PASS_ATTESTATION",
        "source pass attestation digest is not listed in the custodian attestation");
    }
  }
}
