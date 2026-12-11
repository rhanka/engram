// EM-M1b2 (L11b) R54 source-pass types, digests and closed parsers: one arbiter identity
// per pass (a seat-shaped identity is refused by the closed shape), the counted
// disagreement total, replay bindings, and tenant attestations with literal-true flags.
// Engram never parses the tenant source-pass manifest; it verifies only these records.
import { isDigest } from "../ontology-guardian/types.js";
import { closed, closedArray, nat, need, text } from "./dataset-closed.js";
import { parseItemIds } from "./dataset-blocks.js";
import { closedOpt, fail } from "./dataset-provenance-closed.js";
import type { Sha256Hex } from "./judge-types.js";

export interface ArbiterIdentity {
  readonly model: string;
  readonly modelVersion?: string;
  readonly effort: string;
}
export interface SourcePassArbitration {
  readonly arbiterIdentity: ArbiterIdentity;
  readonly disagreementTotal: number;
}
export interface ReplayBinding {
  readonly predecessorDatasetDigest: Sha256Hex;
  readonly successorCardDigest: Sha256Hex;
  readonly selectionRuleDigest: Sha256Hex;
}
export interface SourcePassBlock {
  readonly arbitration: SourcePassArbitration;
  readonly passItemsDigest: Sha256Hex;
  readonly disagreementItemsDigest: Sha256Hex;
  readonly sourcePassManifestDigest: Sha256Hex;
  readonly replay?: ReplayBinding;
}
export interface SourcePassAttestation {
  readonly block: SourcePassBlock;
  readonly countedBeforeArbitration: true;
  readonly singleArbiterExecuted: true;
  readonly listFixedBeforeReplay?: true;
}
export interface SourcePassLists {
  readonly passItems: readonly string[];
  readonly disagreementItems: readonly string[];
}
const BLOCK_REQUIRED: readonly string[] = ["arbitration", "passItemsDigest", "disagreementItemsDigest", "sourcePassManifestDigest"];
const BLOCK_OPTIONAL: readonly string[] = ["replay"];
const ARBITRATION_KEYS: readonly string[] = ["arbiterIdentity", "disagreementTotal"];
const IDENTITY_REQUIRED: readonly string[] = ["model", "effort"];
const IDENTITY_OPTIONAL: readonly string[] = ["modelVersion"];
const REPLAY_KEYS: readonly string[] = ["predecessorDatasetDigest", "successorCardDigest", "selectionRuleDigest"];
const LISTS_KEYS: readonly string[] = ["passItems", "disagreementItems"];
const ATTESTATION_REQUIRED: readonly string[] = ["block", "countedBeforeArbitration", "singleArbiterExecuted"];
const ATTESTATION_OPTIONAL: readonly string[] = ["listFixedBeforeReplay"];

export function digestField(value: unknown, what: string): Sha256Hex {
  need(isDigest(value), "source_pass", `${what} must be 64-hex`);
  return value as Sha256Hex;
}

function parseIdentity(value: unknown): ArbiterIdentity {
  const identity = closedOpt(value, IDENTITY_REQUIRED, IDENTITY_OPTIONAL, "arbiter identity");
  need(text(identity.model), "source_pass", "arbiterIdentity.model must be a trimmed non-empty string");
  need(text(identity.effort), "source_pass", "arbiterIdentity.effort must be a trimmed non-empty string");
  if (Object.hasOwn(identity, "modelVersion")) {
    need(text(identity.modelVersion), "source_pass",
      "arbiterIdentity.modelVersion must be a trimmed non-empty string (null refused)");
    return Object.freeze({ model: identity.model, modelVersion: identity.modelVersion, effort: identity.effort });
  }
  return Object.freeze({ model: identity.model, effort: identity.effort });
}

function parseArbitration(value: unknown): SourcePassArbitration {
  const arbitration = closed(value, ARBITRATION_KEYS, "source pass arbitration");
  const arbiterIdentity = parseIdentity(arbitration.arbiterIdentity);
  need(nat(arbitration.disagreementTotal), "source_pass",
    "arbitration.disagreementTotal must be a safe integer >= 0");
  return Object.freeze({ arbiterIdentity, disagreementTotal: arbitration.disagreementTotal });
}

function parseReplay(value: unknown): ReplayBinding {
  const replay = closed(value, REPLAY_KEYS, "source pass replay binding");
  return Object.freeze({
    predecessorDatasetDigest: digestField(replay.predecessorDatasetDigest, "replay.predecessorDatasetDigest"),
    successorCardDigest: digestField(replay.successorCardDigest, "replay.successorCardDigest"),
    selectionRuleDigest: digestField(replay.selectionRuleDigest, "replay.selectionRuleDigest"),
  });
}

export function parseBlock(value: unknown): SourcePassBlock {
  const block = closedOpt(value, BLOCK_REQUIRED, BLOCK_OPTIONAL, "source pass block");
  const arbitration = parseArbitration(block.arbitration);
  const base = {
    arbitration,
    passItemsDigest: digestField(block.passItemsDigest, "passItemsDigest"),
    disagreementItemsDigest: digestField(block.disagreementItemsDigest, "disagreementItemsDigest"),
    sourcePassManifestDigest: digestField(block.sourcePassManifestDigest, "sourcePassManifestDigest"),
  };
  if (Object.hasOwn(block, "replay")) {
    return Object.freeze({ ...base, replay: parseReplay(block.replay) });
  }
  return Object.freeze(base);
}

export function parseLists(value: unknown): SourcePassLists {
  const lists = closed(value, LISTS_KEYS, "source pass item lists");
  return Object.freeze({
    passItems: parseItemIds(lists.passItems, "source pass passItems"),
    disagreementItems: parseItemIds(lists.disagreementItems, "source pass disagreementItems"),
  });
}

export function parseAttestation(value: unknown): SourcePassAttestation {
  const attestation = closedOpt(value, ATTESTATION_REQUIRED, ATTESTATION_OPTIONAL, "source pass attestation");
  need(attestation.countedBeforeArbitration === true, "source_pass",
    "source pass attestation countedBeforeArbitration must be literally true");
  need(attestation.singleArbiterExecuted === true, "source_pass",
    "source pass attestation singleArbiterExecuted must be literally true");
  const block = parseBlock(attestation.block);
  const hasFixed = Object.hasOwn(attestation, "listFixedBeforeReplay");
  if (hasFixed) {
    need(attestation.listFixedBeforeReplay === true, "source_pass",
      "source pass attestation listFixedBeforeReplay must be literally true");
  }
  if (block.replay !== undefined && !hasFixed) {
    fail("SOURCE_PASS_ATTESTATION", "replay block attestation must carry listFixedBeforeReplay true");
  }
  if (block.replay === undefined && hasFixed) {
    fail("SOURCE_PASS_ATTESTATION", "listFixedBeforeReplay is allowed only on a replay block attestation");
  }
  if (hasFixed) {
    return Object.freeze({ block, countedBeforeArbitration: true, singleArbiterExecuted: true, listFixedBeforeReplay: true });
  }
  return Object.freeze({ block, countedBeforeArbitration: true, singleArbiterExecuted: true });
}

export function parseListsArray(value: unknown): readonly SourcePassLists[] {
  const lists: SourcePassLists[] = [];
  for (const entry of closedArray(value, "source pass lists")) {
    lists.push(parseLists(entry));
  }
  return Object.freeze(lists);
}

export function parseBlocksArray(value: unknown): readonly SourcePassBlock[] {
  const blocks: SourcePassBlock[] = [];
  for (const entry of closedArray(value, "source pass blocks")) {
    blocks.push(parseBlock(entry));
  }
  return Object.freeze(blocks);
}


