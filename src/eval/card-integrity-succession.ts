import { isDigest } from "../ontology-guardian/types.js";
import { parseIntegrityCard, refuse, type IntegrityRefusal, type SuccessionVerdict } from "./card-integrity-common.js";
import type { Sha256Hex } from "./judge-types.js";
import { trimmed } from "./task-card.js";
import { ruleObject } from "./task-card-rules.js";

const REGISTRATION_SCHEMA = "engram.eval.card-registration/v1";
const REGISTRATION_KEYS = ["schema", "taskId", "cardVersion", "cardDigest"];
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export interface CardRegistration {
  readonly schema: typeof REGISTRATION_SCHEMA;
  readonly taskId: string;
  readonly cardVersion: string;
  readonly cardDigest: Sha256Hex;
}

export interface CardRegistryPort {
  resolve(cardDigest: Sha256Hex): unknown;
}

type CardIdentity = Omit<CardRegistration, "schema">;

function registeredPredecessor(digest: Sha256Hex, registry?: CardRegistryPort): CardIdentity | IntegrityRefusal {
  const row = registry?.resolve(digest) ?? null;
  if (row === null) {
    return refuse("CARD_SUCCESSION_UNBOUND", `no registered predecessor for ${digest}`);
  }
  const record = ruleObject(row, REGISTRATION_KEYS, [], "card registration");
  if (typeof record === "string") {
    return refuse("CARD_SHAPE_REFUSED", record);
  }
  const { schema, taskId, cardVersion, cardDigest } = record;
  if (schema !== REGISTRATION_SCHEMA || !trimmed(taskId) || typeof cardVersion !== "string" ||
    !SEMVER.test(cardVersion) || !isDigest(cardDigest)) {
    return refuse("CARD_SHAPE_REFUSED", "card registration needs a valid schema, taskId, cardVersion and cardDigest");
  }
  if (cardDigest !== digest) {
    return refuse("CARD_SUCCESSION_UNBOUND", `registry returned ${cardDigest} for lookup ${digest}`);
  }
  return { taskId, cardVersion, cardDigest };
}

function fullPredecessor(raw: unknown): CardIdentity | IntegrityRefusal {
  const parsed = parseIntegrityCard(raw);
  if (!parsed.ok) {
    return refuse("CARD_SHAPE_REFUSED", parsed.reason);
  }
  const { card, cardDigest } = parsed;
  if (!SEMVER.test(card.cardVersion)) {
    return refuse("CARD_SHAPE_REFUSED", "predecessor cardVersion must be numeric semver MAJOR.MINOR.PATCH");
  }
  return { taskId: card.task.taskId, cardVersion: card.cardVersion, cardDigest };
}

function strictlyIncreases(previous: string, next: string): boolean {
  const oldParts = previous.split(".").map(BigInt);
  const newParts = next.split(".").map(BigInt);
  for (const [index, part] of oldParts.entries()) {
    const newPart = newParts[index]!;
    if (part !== newPart) {
      return part < newPart;
    }
  }
  return false;
}

/** Pass a full predecessor card, or let the host resolve the successor's registered predecessor. */
export function verifyCardSuccession(
  previousRaw: unknown,
  nextRaw: unknown,
  registry?: CardRegistryPort,
): SuccessionVerdict {
  const parsed = parseIntegrityCard(nextRaw);
  if (!parsed.ok) {
    return refuse("CARD_SHAPE_REFUSED", parsed.reason);
  }
  const { card: next, cardDigest } = parsed;
  const { cardVersion, predecessorCardDigest } = next;
  if (!SEMVER.test(cardVersion)) {
    return refuse("CARD_SHAPE_REFUSED", "successor cardVersion must be numeric semver MAJOR.MINOR.PATCH");
  }
  const accepted = { ok: true, cardDigest, cardVersion } as const;
  let previous: CardIdentity | IntegrityRefusal;
  if (previousRaw !== undefined) {
    previous = fullPredecessor(previousRaw);
  } else if (predecessorCardDigest === null) {
    return accepted;
  } else if (predecessorCardDigest === undefined) {
    return refuse("CARD_SUCCESSION_UNBOUND", "successor must declare predecessorCardDigest or explicit null for genesis");
  } else {
    previous = registeredPredecessor(predecessorCardDigest, registry);
  }
  if ("ok" in previous) {
    return previous;
  }
  if (previous.taskId !== next.task.taskId) {
    return refuse("CARD_SUCCESSION_UNBOUND", "predecessor and successor taskId must match");
  }
  if (previous.cardDigest === cardDigest) {
    if (previous.cardVersion !== cardVersion) {
      return refuse("CARD_SUCCESSION_UNBOUND", "identical card digests must have identical cardVersion");
    }
    return accepted;
  }
  if (previous.cardDigest !== predecessorCardDigest) {
    return refuse("CARD_SUCCESSION_UNBOUND", `predecessorCardDigest must match ${previous.cardDigest}`);
  }
  if (!strictlyIncreases(previous.cardVersion, cardVersion)) {
    return refuse("CARD_SUCCESSION_UNBOUND", `cardVersion must increase: ${previous.cardVersion} -> ${cardVersion}`);
  }
  return accepted;
}
