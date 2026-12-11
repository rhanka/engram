// EM-M1a2 (L10b, SPEC §2; REVIEW A-M2, A-M3): card integrity entry. `verifyCardSuccession` binds a
// successor card to its predecessor (any digest-bound change needs the predecessor digest and a
// numeric semver bump, SPEC §2); `assertCardIntegrity` is the production path: it hard-binds
// PRODUCTION_SEAT_REGISTRY so no caller can pass a private registry that widens the production rows.
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import { isDigest } from "../ontology-guardian/types.js";
import type { Sha256Hex } from "./judge-types.js";
import { PRODUCTION_SEAT_REGISTRY } from "./seat-registry.js";
import { isPlain } from "./task-card.js";
import { refuse, type CompiledPromptPort, type IntegrityVerdict, type SuccessionVerdict } from "./card-integrity-common.js";
import { verifyRuleLockstep } from "./card-integrity-lockstep.js";
import { verifyPromptPinning } from "./card-integrity-prompts.js";

export { refuse, RUBRIC_JUDGE_TYPE } from "./card-integrity-common.js";
export { parsePromptPin, parseRuleRow } from "./card-integrity-parsers.js";
export type { CompiledPromptPort, IntegrityCode, IntegrityRefusal, IntegrityVerdict, LockstepVerdict,
  PromptPin, PromptPinningDeps, PromptPinningVerdict, PromptRef, RuleDeclaration, RuleDigestRow,
  RuleManifest, SuccessionVerdict } from "./card-integrity-common.js";
export { verifyRuleLockstep } from "./card-integrity-lockstep.js";
export { verifyPromptPinning } from "./card-integrity-prompts.js";

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
type Semver = readonly [number, number, number];
type Rec = Record<string, unknown>;

const semverOf = (value: unknown): Semver | null => {
  if (typeof value !== "string" || !SEMVER.test(value)) return null;
  const parts = value.split(".");
  return Object.freeze([Number(parts[0]), Number(parts[1]), Number(parts[2])]) as Semver;
};
// Numeric precedence, not lexical: 1.10.0 follows 1.9.0, which a string comparison would refuse.
function before(previous: Semver, next: Semver): boolean {
  if (previous[0] !== next[0]) return previous[0] < next[0];
  if (previous[1] !== next[1]) return previous[1] < next[1];
  return previous[2] < next[2];
}
// A card is named either by its bytes or by its registered digest; a parsed card never carries a
// cardDigest of its own (the closed card parser would refuse it), so the two cannot be confused.
// Unserializable bytes (a cycle, a stray prototype) refuse here instead of throwing downstream.
const registeredDigestOf = (card: Rec): Sha256Hex | null => {
  try {
    if (!Object.hasOwn(card, "cardDigest")) return digestOfPreimage(card);
    return isDigest(card.cardDigest) ? card.cardDigest : null;
  } catch {
    return null;
  }
};

export function verifyCardSuccession(prev: unknown, next: unknown): SuccessionVerdict {
  if (!isPlain(prev) || !isPlain(next)) return refuse("CARD_SHAPE_REFUSED", "predecessor and successor must be plain card objects");
  const prevDigest = registeredDigestOf(prev);
  if (prevDigest === null) return refuse("CARD_SHAPE_REFUSED", "predecessor cardDigest must be 64-hex");
  const [prevVersion, nextVersion] = [semverOf(prev.cardVersion), semverOf(next.cardVersion)];
  if (prevVersion === null || nextVersion === null)
    return refuse("CARD_SHAPE_REFUSED", "cardVersion must be numeric semver MAJOR.MINOR.PATCH on both cards");
  const nextDigest = registeredDigestOf(next);
  if (nextDigest === null) return refuse("CARD_SHAPE_REFUSED", "successor cardDigest must be 64-hex when present and its bytes must serialize");
  const cardVersion = String(next.cardVersion);
  if (nextDigest === prevDigest) return { ok: true, cardDigest: nextDigest, cardVersion };
  if (next.predecessorCardDigest !== prevDigest)
    return refuse("CARD_SUCCESSION_UNBOUND", `predecessorCardDigest must be the predecessor cardDigest ${prevDigest}`);
  if (!before(prevVersion, nextVersion))
    return refuse("CARD_SUCCESSION_UNBOUND", `cardVersion must increase on a digest-bound change: ${String(prev.cardVersion)} -> ${cardVersion}`);
  return { ok: true, cardDigest: nextDigest, cardVersion };
}

/** Production entry: lockstep first (no port call on a card that cannot lock), then pinning. */
export function assertCardIntegrity(card: unknown, readPrompt: CompiledPromptPort): IntegrityVerdict {
  const lockstep = verifyRuleLockstep(card);
  if (!lockstep.ok) return lockstep;
  const pinned = verifyPromptPinning(card, { rows: PRODUCTION_SEAT_REGISTRY, readPrompt });
  if (!pinned.ok) return pinned;
  return { ok: true, ruleIds: lockstep.ruleIds, verifiedPromptCount: pinned.verifiedPromptCount };
}
