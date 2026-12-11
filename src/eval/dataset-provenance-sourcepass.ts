// EM-M1b2 (L11b) R54 source-pass verifier facade: parses the blocks, canonical dev lists
// and tenant attestations, recomputes both item digests per block, checks dev-only subset
// relations and disagreement-total consistency, the replay prefix rule, and the custodian
// attestation binding. The governing block of an item is the last block that read it.
import { closedArray, need, text } from "./dataset-closed.js";
import { parseItemIds } from "./dataset-blocks.js";
import { closedOpt, fail } from "./dataset-provenance-closed.js";
import { checkAttestations, checkBlockLists, checkReplay, parseReplayContext } from "./dataset-provenance-sourcepass-check.js";
import { digestField, parseBlocksArray, parseListsArray } from "./dataset-provenance-sourcepass-parse.js";

export type {
  ArbiterIdentity, ReplayBinding, SourcePassArbitration, SourcePassAttestation,
  SourcePassBlock, SourcePassLists,
} from "./dataset-provenance-sourcepass-parse.js";
export { sourcePassAttestationDigestOf, sourcePassBlockDigestOf } from "./dataset-provenance-sourcepass-digests.js";

export interface SourcePassVerification {
  readonly blockCount: number;
}

const INPUT_REQUIRED: readonly string[] = ["blocks", "lists", "attestations", "devItemIds", "admittedAttestationDigests"];
const INPUT_OPTIONAL: readonly string[] = ["replay"];

export function governingBlockIndex(listsValue: unknown, itemId: string): number {
  need(text(itemId), "source_pass", "governing itemId must be a trimmed non-empty string");
  const lists = parseListsArray(listsValue);
  for (let index = lists.length - 1; index >= 0; index--) {
    if (lists[index]!.passItems.includes(itemId)) {
      return index;
    }
  }
  return -1;
}

export function verifySourcePasses(inputValue: unknown): SourcePassVerification {
  const input = closedOpt(inputValue, INPUT_REQUIRED, INPUT_OPTIONAL, "source pass verification input");
  const blocks = parseBlocksArray(input.blocks);
  const lists = parseListsArray(input.lists);
  const devItemIds = parseItemIds(input.devItemIds, "source pass dev items");
  const admitted: string[] = [];
  for (const entry of closedArray(input.admittedAttestationDigests, "admitted attestation digests")) {
    admitted.push(digestField(entry, "admittedAttestationDigests[]"));
  }
  need(new Set(admitted).size === admitted.length, "source_pass",
    "admittedAttestationDigests must be distinct");
  checkBlockLists(blocks, lists, devItemIds);
  const hasReplay = Object.hasOwn(input, "replay");
  if (hasReplay) {
    checkReplay(blocks, parseReplayContext(input.replay));
  }
  const replayBlocks = blocks.filter((block) => block.replay !== undefined).length;
  if (!hasReplay && replayBlocks > 0) {
    fail("SOURCE_PASS_REPLAY", "a replay block requires the predecessor replay context");
  }
  checkAttestations(blocks, input.attestations, admitted);
  return Object.freeze({ blockCount: blocks.length });
}
