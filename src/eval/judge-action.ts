// L14ab (SPEC §6.3-§6.10, §10.1, §13.3): the pure extension action resolver, closed quorum handling
// and the independent boolean/action result contract. The action member alone is authoritative for
// reference categories; the boolean member is the separate closed projection (a completed abstention
// votes false, §6.1) and neither member is derived from the other. Unknown quorum literals return
// INVALID_JUDGE_EXT_QUORUM and invalid votes return INVALID_JUDGE_EXT_VERDICT without throwing,
// before any early return. Each vote is snapshotted once from enumerable own data descriptors
// (Reflect.ownKeys; no getter runs), so hostile proxies or accessors refuse and never throw.
// No I/O, no clock, no cache, no mutation: replayable in L14b and L30.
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
const snapVote = (v: unknown): ActionVote | undefined | null => {
  try {
    if (v === undefined) { return undefined; }
    if (typeof v !== "object" || v === null || Array.isArray(v)) { return null; }
    const proto: unknown = Object.getPrototypeOf(v);
    if (proto !== Object.prototype && proto !== null) { return null; }
    const keys = Reflect.ownKeys(v);
    if (keys.length !== 2 || !keys.includes("acceptable") || !keys.includes("actionCategory")) { return null; }
    const descriptors = Object.getOwnPropertyDescriptors(v);
    const acc = descriptors.acceptable;
    const cat = descriptors.actionCategory;
    if (acc === undefined || cat === undefined || !acc.enumerable || !cat.enumerable) { return null; }
    if (!Object.hasOwn(acc, "value") || !Object.hasOwn(cat, "value")) { return null; }
    const acceptable: unknown = acc.value;
    const actionCategory: unknown = cat.value;
    if (typeof acceptable !== "boolean" || typeof actionCategory !== "string" || !ACTIONS.has(actionCategory)) { return null; }
    return Object.freeze({ acceptable, actionCategory: actionCategory as ExtActionCategory });
  } catch { return null; }
};

export function resolveActionCategory(quorum: Quorum, primaryA: ActionVote | undefined,
  primaryB: ActionVote | undefined, tieBreaker?: ActionVote): ResolveActionResult {
  if (quorum !== "unanimous_2of2" && quorum !== "majority_2of3") { return fail("INVALID_JUDGE_EXT_QUORUM"); }
  const sa = snapVote(primaryA);
  const sb = snapVote(primaryB);
  const st = snapVote(tieBreaker);
  if (sa === null || sb === null || st === null) { return fail("INVALID_JUDGE_EXT_VERDICT"); }
  if (sa === undefined || sb === undefined) { return okCat(ABSTAIN_ACTION); }
  const a = sa.actionCategory;
  const b = sb.actionCategory;
  if (a === ABSTAIN_ACTION || b === ABSTAIN_ACTION) { return okCat(ABSTAIN_ACTION); }
  if (a === b) { return okCat(a); }
  if (quorum === "unanimous_2of2" || st === undefined) { return okCat(ABSTAIN_ACTION); }
  const t = st.actionCategory;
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
  if (quorum !== "unanimous_2of2" && quorum !== "majority_2of3") { return fail("INVALID_JUDGE_EXT_QUORUM"); }
  const sa = snapVote(primaryA);
  const sb = snapVote(primaryB);
  const st = snapVote(tieBreaker);
  if (sa === null || sb === null || st === null) { return fail("INVALID_JUDGE_EXT_VERDICT"); }
  const action = resolveActionCategory(quorum, sa, sb, st);
  if (!action.ok) { return action; }
  const unit = Object.freeze({ booleanAccepted: resolveBoolean(quorum, sa, sb, st), actionCategory: action.actionCategory });
  return Object.freeze({ ok: true, unit });
}
