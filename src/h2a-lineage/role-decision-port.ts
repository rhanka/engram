import type { Sha256Digest } from "../metamodel-contracts.js";
import { H2A_ROLES, type H2ARole } from "./contracts.js";

/** Stage-2 floor: the leading score must reach `4_500` bps (`S4 §2.2`, `OQ-S4-2`). */
export const PROACTIVE_ROLE_TOP1_FLOOR_BPS = 4_500;
/** Stage-2 margin: the top-2 gap satisfies `0 < top1 - top2 < 1_500` bps (`S4 §2.2`, `OQ-S4-2`). */
export const PROACTIVE_ROLE_AMBIGUITY_MARGIN_BPS = 1_500;
/** Stage-2 per-attempt budget in milliseconds (`S4 §2.2`, `OQ-S4-2`). */
export const PROACTIVE_ROLE_TIEBREAK_TIMEOUT_MS = 300;
/** Stage-2 choice arity bound (`S4 §2.2`: `2 <= candidates <= 6`). */
export const PROACTIVE_ROLE_MAX_TIEBREAK_OPTIONS = 6;
/** Stage-2 choice arity floor (`S4 §2.2`: `2 <= candidates <= 6`). */
export const PROACTIVE_ROLE_MIN_TIEBREAK_OPTIONS = 2;

export type { H2ARole };
export const PROACTIVE_TIEBREAK_ROLES: readonly H2ARole[] = H2A_ROLES;

/** One Stage-2 choice option: a closed `H2A_ROLES` id plus a static `refs_safe` summary. */
export interface ProactiveTieBreakCandidateV1 {
  readonly roleId: H2ARole;
  readonly description: string;
}

/** Refs-only Stage-2 request: counters, digests and candidate ids, never turn prose. */
export interface ProactiveTieBreakRequestV1 {
  readonly candidates: readonly ProactiveTieBreakCandidateV1[];
  readonly stateDigest: Sha256Digest;
  readonly contentAuthorized: boolean;
  readonly timeoutMs: typeof PROACTIVE_ROLE_TIEBREAK_TIMEOUT_MS;
}

/** Stable Stage-2 refusal codes: every fallback maps to exactly one of these. */
export const PROACTIVE_TIEBREAK_REFUSAL_CODES = Object.freeze([
  "TIEBREAK_PROVIDER_UNAVAILABLE",
  "TIEBREAK_TIMEOUT",
  "TIEBREAK_AMBIGUOUS_DISPATCH",
  "TIEBREAK_DEGRADED",
] as const);
export type ProactiveTieBreakRefusalCode = (typeof PROACTIVE_TIEBREAK_REFUSAL_CODES)[number];

export type ProactiveTieBreakVerdictV1 =
  | { readonly ok: true; readonly roleId: H2ARole }
  | { readonly ok: false; readonly code: ProactiveTieBreakRefusalCode };

/**
 * Injected Stage-2 tie-break port (`S4 §2.2`, lot `4-S1b` owns the runtime adapter).
 * `engram` calls `decide` at most once per analysis and never retries.
 */
export interface H2aRoleTieBreakPortV1 {
  readonly isHealthy: () => boolean;
  readonly decide: (request: ProactiveTieBreakRequestV1) => ProactiveTieBreakVerdictV1;
}

/**
 * Stage-2 activation gate over integer basis points (`S4 §2.2`, `OQ-S4-2`):
 * `top1 >= 4_500` bps and `0 < top1 - top2 < 1_500` bps, as independent alternatives.
 */
export function isAmbiguousTopTwo(top1Bps: number, top2Bps: number): boolean {
  if (!Number.isInteger(top1Bps) || !Number.isInteger(top2Bps)) return false;
  if (top1Bps < PROACTIVE_ROLE_TOP1_FLOOR_BPS) return false;
  const margin = top1Bps - top2Bps;
  if (margin <= 0) return false;
  return margin < PROACTIVE_ROLE_AMBIGUITY_MARGIN_BPS;
}
