// EM-M1b1 (L11a2, R54-2) gold-provenance source-pass block of `engram.eval.dataset/v1`:
// the block parser, pass-manifest uniqueness and the block digest, moved from the
// unmerged L11b source-pass parser. Engram verifies closed shapes and uniqueness
// here; that a pass ran as attested stays tenant-attested L11b evidence.
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import { isDigest } from "../ontology-guardian/types.js";
import { closed, closedArray, nat, need, text } from "./dataset-closed.js";
import type { Rec } from "./dataset-closed.js";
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
export interface GoldProvenance {
  readonly sourcePasses: readonly SourcePassBlock[];
}

const GOLD_KEYS: readonly string[] = ["sourcePasses"];
const BLOCK_REQUIRED: readonly string[] = ["arbitration", "passItemsDigest", "disagreementItemsDigest", "sourcePassManifestDigest"];
const BLOCK_OPTIONAL: readonly string[] = ["replay"];
const ARBITRATION_KEYS: readonly string[] = ["arbiterIdentity", "disagreementTotal"];
const IDENTITY_REQUIRED: readonly string[] = ["model", "effort"];
const IDENTITY_OPTIONAL: readonly string[] = ["modelVersion"];
const REPLAY_KEYS: readonly string[] = ["predecessorDatasetDigest", "successorCardDigest", "selectionRuleDigest"];

function digestField(value: unknown, what: string): Sha256Hex {
  need(isDigest(value), "source_pass", `${what} must be 64-hex`);
  return value as Sha256Hex;
}

function dataValue(value: object, key: string, what: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  need(descriptor?.enumerable && Object.hasOwn(descriptor, "value"), "closed",
    `${what}.${key} must be an own enumerable data property`);
  return descriptor.value as unknown;
}

// Closed object with required plus optional members, mirroring ./dataset-closed.js:
// prototype exactly Object.prototype, exact own keys, data properties only.
function closedOpt(value: unknown, required: readonly string[],
  optional: readonly string[], what: string): Rec {
  const keys: readonly string[] = [...required, ...optional];
  need(typeof value === "object" && value !== null && !Array.isArray(value), "closed",
    `${what} must be a plain object`);
  need(Object.getPrototypeOf(value) === Object.prototype, "closed", `${what} must be a plain object`);
  const own = Reflect.ownKeys(value);
  const label = `${what} must be closed to {${keys.join(", ")}}`;
  need(own.every((key) => typeof key === "string" && keys.includes(key)), "closed", label);
  need(required.every((key) => own.includes(key)), "closed", label);
  const result: Rec = Object.create(null);
  for (const key of own) {
    result[key as string] = dataValue(value, key as string, what);
  }
  return result;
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

export function parseSourcePassBlock(value: unknown): SourcePassBlock {
  const block = closedOpt(value, BLOCK_REQUIRED, BLOCK_OPTIONAL, "source pass block");
  const base = {
    arbitration: parseArbitration(block.arbitration),
    passItemsDigest: digestField(block.passItemsDigest, "passItemsDigest"),
    disagreementItemsDigest: digestField(block.disagreementItemsDigest, "disagreementItemsDigest"),
    sourcePassManifestDigest: digestField(block.sourcePassManifestDigest, "sourcePassManifestDigest"),
  };
  if (Object.hasOwn(block, "replay")) {
    return Object.freeze({ ...base, replay: parseReplay(block.replay) });
  }
  return Object.freeze(base);
}

export function parseGoldProvenance(value: unknown): GoldProvenance {
  const gold = closed(value, GOLD_KEYS, "gold provenance");
  const blocks: SourcePassBlock[] = [];
  const seen = new Set<string>();
  for (const entry of closedArray(gold.sourcePasses, "goldProvenance.sourcePasses")) {
    const block = parseSourcePassBlock(entry);
    need(!seen.has(block.sourcePassManifestDigest), "source_pass",
      "duplicate sourcePassManifestDigest in sourcePasses: refused");
    seen.add(block.sourcePassManifestDigest);
    blocks.push(block);
  }
  return Object.freeze({ sourcePasses: Object.freeze(blocks) });
}

export function sourcePassBlockDigestOf(block: SourcePassBlock): Sha256Hex {
  const preimage: Rec = {
    kind: "engram.eval.dataset.source-pass-block/v1",
    arbitration: block.arbitration,
    passItemsDigest: block.passItemsDigest,
    disagreementItemsDigest: block.disagreementItemsDigest,
    sourcePassManifestDigest: block.sourcePassManifestDigest,
  };
  if (block.replay !== undefined) {
    preimage.replay = block.replay;
  }
  return digestOfPreimage(preimage) as Sha256Hex;
}
