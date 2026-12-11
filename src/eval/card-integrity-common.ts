// EM-M1a2 (L10b, SPEC §2; REVIEW A-M2, A-M3): shared shapes for the read-only card integrity
// checks. Split by responsibility so no file packs its interface members to fit a ceiling: this
// module owns the refusal vocabulary and verdict shapes; ./card-integrity-parsers.js owns the
// closed readers, so the lockstep and pinning checks cannot drift apart.
import { sha256Hex } from "../ontology-guardian/canonical.js";
import type { Sha256Hex } from "./judge-types.js";
import type { SeatRow } from "./seat-registry.js";
import { isPlain } from "./task-card.js";

export type IntegrityCode =
  | "CARD_SHAPE_REFUSED"
  | "LOCKSTEP_RULE_SET_MISMATCH"
  | "LOCKSTEP_RULE_DIGEST_MISMATCH"
  | "PROMPT_DIGEST_UNVERIFIED"
  | "SEAT_IDENTITY_UNREGISTERED"
  | "CARD_SUCCESSION_UNBOUND";
export interface IntegrityRefusal {
  readonly ok: false;
  readonly code: IntegrityCode;
  readonly reason: string;
  readonly conflictingRuleIds: readonly string[];
}
export interface RuleDeclaration {
  readonly ruleId: string;
  readonly ruleText: string;
  readonly ruleTextDigest: Sha256Hex;
}
export interface RuleDigestRow {
  readonly ruleId: string;
  readonly ruleTextDigest: Sha256Hex;
}
export interface RuleManifest {
  readonly ruleDigests: readonly RuleDigestRow[];
}
export interface PromptPin {
  readonly promptId: string;
  readonly promptDigest: Sha256Hex;
  readonly rubricVersion: string;
  readonly promptPath?: string;
  readonly manifest?: RuleManifest;
}
export interface PromptRef {
  readonly judgeConfigId: string;
  readonly seatId: string;
  readonly judgeType: string;
  readonly promptId: string;
  readonly promptDigest: Sha256Hex;
  readonly rubricVersion: string;
  readonly promptPath: string | null;
}
export type CompiledPromptPort = (ref: PromptRef) => string | null;
export interface PromptPinningDeps {
  readonly rows: readonly SeatRow[];
  readonly readPrompt: CompiledPromptPort;
}
export type LockstepVerdict =
  | {
    readonly ok: true;
    readonly ruleIds: readonly string[];
  }
  | IntegrityRefusal;
export type PromptPinningVerdict =
  | {
    readonly ok: true;
    readonly verifiedPromptCount: number;
  }
  | IntegrityRefusal;
export type IntegrityVerdict =
  | {
    readonly ok: true;
    readonly ruleIds: readonly string[];
    readonly verifiedPromptCount: number;
  }
  | IntegrityRefusal;
export type SuccessionVerdict =
  | {
    readonly ok: true;
    readonly cardDigest: Sha256Hex;
    readonly cardVersion: string;
  }
  | IntegrityRefusal;

export const refuse = (code: IntegrityCode, reason: string, conflictingRuleIds: readonly string[] = []): IntegrityRefusal =>
  Object.freeze({ ok: false, code, reason, conflictingRuleIds: Object.freeze([...conflictingRuleIds]) });
export const isRefusal = (value: unknown): value is IntegrityRefusal => isPlain(value) && value.ok === false;

// Hashing refuses lone surrogates instead of serializing them; a verdict must refuse, never throw.
export function trySha256Hex(text: string): string | null {
  try {
    return sha256Hex(text);
  } catch {
    return null;
  }
}
/** Only J-CLASS carries a rubric manifest (SPEC §2: the active rubric reference per judge type). */
export const RUBRIC_JUDGE_TYPE = "J-CLASS";
