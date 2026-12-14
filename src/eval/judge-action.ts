// L14ab (SPEC §6.3-§6.10, §10.1, §13.3): the pure extension action resolver, closed quorum handling
// and the independent boolean/action result contract. The action member alone is authoritative for
// reference categories; the boolean member is the separate closed projection (a completed abstention
// votes false, §6.1) and neither member is derived from the other. Unknown quorum literals raise
// INVALID_JUDGE_EXT_QUORUM before any early return. No I/O, no clock, no cache, no mutation: the
// runner (L14b) and the offline verifier (L30) replay the same function.
import { ABSTAIN_ACTION, type ExtActionCategory } from "./judge-ext-reasons.js";
import type { Quorum } from "./judge-ext-types.js";

export interface ActionVote {
  readonly acceptable: boolean;
  readonly actionCategory: ExtActionCategory;
}

export interface ResolvedExtUnit {
  readonly booleanAccepted: boolean;
  readonly actionCategory: ExtActionCategory;
}

const QUORUM_CODE = "INVALID_JUDGE_EXT_QUORUM";
const fail = (reason: string): never => {
  throw Object.assign(new Error(`${QUORUM_CODE}: ${reason}`), { code: QUORUM_CODE });
};
const assertQuorum = (quorum: Quorum): void => {
  if (quorum !== "unanimous_2of2" && quorum !== "majority_2of3") { fail(`unknown quorum ${String(quorum)}`); }
};

export function resolveActionCategory(quorum: Quorum, primaryA: ActionVote | undefined,
  primaryB: ActionVote | undefined, tieBreaker?: ActionVote): ExtActionCategory {
  assertQuorum(quorum);
  if (primaryA === undefined || primaryB === undefined) { return ABSTAIN_ACTION; }
  const a = primaryA.actionCategory;
  const b = primaryB.actionCategory;
  if (a === ABSTAIN_ACTION || b === ABSTAIN_ACTION) { return ABSTAIN_ACTION; }
  if (a === b) { return a; }
  if (quorum === "unanimous_2of2" || tieBreaker === undefined) { return ABSTAIN_ACTION; }
  const t = tieBreaker.actionCategory;
  if (t === ABSTAIN_ACTION) { return ABSTAIN_ACTION; }
  if (t === a || t === b) { return t; }
  return ABSTAIN_ACTION;
}

const resolveBoolean = (quorum: Quorum, primaryA: ActionVote | undefined, primaryB: ActionVote | undefined, tieBreaker: ActionVote | undefined): boolean => {
  if (primaryA === undefined || primaryB === undefined) { return false; }
  if (primaryA.acceptable === primaryB.acceptable) { return primaryA.acceptable; }
  if (quorum === "unanimous_2of2" || tieBreaker === undefined) { return false; }
  return tieBreaker.acceptable;
};

export function resolveExtUnit(quorum: Quorum, primaryA: ActionVote | undefined, primaryB: ActionVote | undefined, tieBreaker?: ActionVote): ResolvedExtUnit {
  const actionCategory = resolveActionCategory(quorum, primaryA, primaryB, tieBreaker);
  return Object.freeze({ booleanAccepted: resolveBoolean(quorum, primaryA, primaryB, tieBreaker), actionCategory });
}
