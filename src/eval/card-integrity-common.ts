import type { JudgeType, Sha256Hex } from "./judge-types.js";
import type { SeatRow } from "./seat-registry.js";
import { parseTaskCard, type TaskCardParse } from "./task-card-blocks.js";
import type { PromptPin } from "./task-card-types.js";

export type IntegrityCode =
  | "CARD_SHAPE_REFUSED"
  | "LOCKSTEP_RULE_SET_MISMATCH"
  | "LOCKSTEP_RULE_DIGEST_MISMATCH"
  | "LOCKSTEP_RUBRIC_UNBOUND"
  | "PROMPT_DIGEST_UNVERIFIED"
  | "SEAT_IDENTITY_UNREGISTERED"
  | "CARD_SUCCESSION_UNBOUND";

export interface IntegrityRefusal {
  readonly ok: false;
  readonly code: IntegrityCode;
  readonly reason: string;
  readonly conflictingRuleIds: readonly string[];
}

export interface PromptRef extends PromptPin {
  readonly judgeConfigId: string;
  readonly seatId: string;
  readonly judgeType: JudgeType;
}

export type CompiledPromptPort = (ref: PromptRef) => string | null;

export interface CardIntegrityPorts {
  readonly readPrompt: CompiledPromptPort;
}

export interface PromptPinningDeps extends CardIntegrityPorts {
  readonly rows: readonly SeatRow[];
}

export type LockstepVerdict =
  | { readonly ok: true; readonly ruleIds: readonly string[] }
  | IntegrityRefusal;

export type PromptPinningVerdict =
  | { readonly ok: true; readonly verifiedPromptCount: number }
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

export const RUBRIC_JUDGE_TYPE = "J-CLASS";

export function refuse(
  code: IntegrityCode,
  reason: string,
  conflictingRuleIds: readonly string[] = [],
): IntegrityRefusal {
  return Object.freeze({ ok: false, code, reason, conflictingRuleIds: Object.freeze([...conflictingRuleIds]) });
}

// Card digest canonicalization can refuse malformed Unicode even in fields outside the rule rows.
export function parseIntegrityCard(raw: unknown): TaskCardParse {
  try {
    return parseTaskCard(raw);
  } catch (error) {
    if (error instanceof Error && error.message === "invalid-unicode:lone-surrogate") {
      return { ok: false, reason: error.message };
    }
    throw error;
  }
}
