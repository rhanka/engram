// L14ab (SPEC §6.3-§6.10, §10.1, §13.3): the pure extension action resolver, closed quorum handling
// and the independent boolean/action result contract. The action member alone is authoritative for
// reference categories; the boolean member is the separate closed projection (a completed abstention
// votes false, §6.1) and neither member is derived from the other. Unknown quorum literals return
// INVALID_JUDGE_EXT_QUORUM and invalid votes return INVALID_JUDGE_EXT_VERDICT without throwing,
// before any early return. No I/O, no clock, no cache, no mutation: replayable in L14b and L30.
import { ABSTAIN_ACTION, REASON_ROWS_BY_KIND, type ExtActionCategory } from "./judge-ext-reasons.js";
import type { Quorum } from "./judge-ext-types.js";

export interface ActionVote { readonly acceptable: boolean; readonly actionCategory: ExtActionCategory; }
export interface ResolvedExtUnit { readonly booleanAccepted: boolean; readonly actionCategory: ExtActionCategory; }
export type ActionRefusalCode = "INVALID_JUDGE_EXT_QUORUM" | "INVALID_JUDGE_EXT_VERDICT";
export type ResolveActionResult = { readonly ok: true; readonly actionCategory: ExtActionCategory } | { readonly ok: false; readonly code: ActionRefusalCode };
export type ResolveExtUnitResult = { readonly ok: true; readonly unit: ResolvedExtUnit } | { readonly ok: false; readonly code: ActionRefusalCode };

const ACTIONS: ReadonlySet<string> = new Set(Object.values(REASON_ROWS_BY_KIND).flat().map((row) => row.actionCategory));
const fail = (code: ActionRefusalCode): { readonly ok: false; readonly code: ActionRefusalCode } => Object.freeze({ ok: false, code });
const okCat = (actionCategory: ExtActionCategory): ResolveActionResult => Object.freeze({ ok: true, actionCategory });
const isPlain = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v) &&
  (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const isVote = (v: unknown): v is ActionVote | undefined => {
  if (v === undefined) { return true; }
  if (!isPlain(v) || Object.keys(v).length !== 2) { return false; }
  if (!Object.hasOwn(v, "acceptable") || !Object.hasOwn(v, "actionCategory")) { return false; }
  return typeof v.acceptable === "boolean" && typeof v.actionCategory === "string" && ACTIONS.has(v.actionCategory);
};

export function resolveActionCategory(quorum: Quorum, primaryA: ActionVote | undefined,
  primaryB: ActionVote | undefined, tieBreaker?: ActionVote): ResolveActionResult {
  if (quorum !== "unanimous_2of2" && quorum !== "majority_2of3") { return fail("INVALID_JUDGE_EXT_QUORUM"); }
  if (!isVote(primaryA) || !isVote(primaryB) || !isVote(tieBreaker)) { return fail("INVALID_JUDGE_EXT_VERDICT"); }
  if (primaryA === undefined || primaryB === undefined) { return okCat(ABSTAIN_ACTION); }
  const a = primaryA.actionCategory;
  const b = primaryB.actionCategory;
  if (a === ABSTAIN_ACTION || b === ABSTAIN_ACTION) { return okCat(ABSTAIN_ACTION); }
  if (a === b) { return okCat(a); }
  if (quorum === "unanimous_2of2" || tieBreaker === undefined) { return okCat(ABSTAIN_ACTION); }
  const t = tieBreaker.actionCategory;
  return okCat(t === a || t === b ? t : ABSTAIN_ACTION);
}

const resolveBoolean = (q: Quorum, a: ActionVote | undefined, b: ActionVote | undefined, t?: ActionVote): boolean => {
  if (a === undefined || b === undefined) { return false; }
  if (a.acceptable === b.acceptable) { return a.acceptable; }
  if (q === "unanimous_2of2" || t === undefined) { return false; }
  return t.acceptable;
};

export function resolveExtUnit(quorum: Quorum, primaryA: ActionVote | undefined,
  primaryB: ActionVote | undefined, tieBreaker?: ActionVote): ResolveExtUnitResult {
  const action = resolveActionCategory(quorum, primaryA, primaryB, tieBreaker);
  if (!action.ok) { return action; }
  const unit = Object.freeze({ booleanAccepted: resolveBoolean(quorum, primaryA, primaryB, tieBreaker), actionCategory: action.actionCategory });
  return Object.freeze({ ok: true, unit });
}
