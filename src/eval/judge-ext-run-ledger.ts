// L14bb (SPEC §9.4.5, §6.3-§6.5, §9.6 items 11-12, §13.4): the exact unresolved ledger of an extension
// run, projected for the most permissive authorized active estimator. This is a projection, not a
// resolver: it consumes the action-resolution facts the run already decided and never dispatches,
// consults a cache or calls `resolveActionCategory`. Two semantic statuses join the ledger vocabulary;
// the closed v1 stage lists are untouched, so the v1 manifest parser keeps refusing both.
//
// Precedence is the specification's: an applicable operational status of the occurrence is retained
// unchanged, otherwise a consulted semantic abstention yields `action_abstained`, otherwise an
// unresolved category yields `action_category_unresolved`, otherwise the unit counts as resolved under
// the most permissive estimator and earns no row. A category-only occurrence holds no live authority
// (§9.4.2 `C \ B`), so it cannot inherit a live attempt or cap-stop disposition of the shared
// boolean-disagreement key: that input is a caller error and fails closed instead of being recorded.
//
// The strict arm is separate by construction. Absence from this ledger says nothing about
// `unanimous_2of2`, so `strictUnresolvedUnitIds` recomputes those units from the primary categories
// alone (§6.4: identical substantive categories resolve, every other case stays unresolved).
import { ABSTAIN_ACTION, type ExtActionCategory } from "./judge-ext-reasons.js";
import type { UnresolvedLedgerEntry } from "./judge-manifest.js";
import { byString } from "./judge-run-closed.js";

export const EXT_SEMANTIC_UNRESOLVED_STATUSES = Object.freeze(["action_abstained", "action_category_unresolved"] as const);
export type ExtSemanticUnresolvedStatus = (typeof EXT_SEMANTIC_UNRESOLVED_STATUSES)[number];
/** Semantic rows describe the action-resolution stage, spelled `tiebreak` as in v1; never a transport fault. */
export interface ExtSemanticUnresolvedEntry { readonly stage: "tiebreak"; readonly status: ExtSemanticUnresolvedStatus; }
export type ExtUnresolvedEntry = UnresolvedLedgerEntry | ExtSemanticUnresolvedEntry;
/** `boolean` owns a live obligation; `category-only` is `C \ B` and never dispatches (§9.4.2-§9.4.3). */
export type ExtOccurrencePopulation = "boolean" | "category-only";
export interface ExtUnitUnresolvedFacts {
  readonly unitId: string; readonly population: ExtOccurrencePopulation;
  readonly operational?: UnresolvedLedgerEntry; readonly consultedAbstention?: boolean; readonly categoryUnresolved?: boolean;
}
export interface ExtPrimaryCategories { readonly unitId: string; readonly primaryA?: ExtActionCategory; readonly primaryB?: ExtActionCategory; }
const semantic = (status: ExtSemanticUnresolvedStatus): ExtSemanticUnresolvedEntry => Object.freeze({ stage: "tiebreak", status });
const fail = (reason: string): never => { throw new Error(`eval-judge-ext-run-ledger: ${reason}`); };
const trimmed = (unitId: string): boolean => unitId.length > 0 && unitId.trim() === unitId;
function entryOf(facts: ExtUnitUnresolvedFacts): ExtUnresolvedEntry | null {
  if (facts.operational !== undefined) {
    if (facts.population === "category-only" && facts.operational.stage !== "primary") {
      fail(`unit ${facts.unitId} cannot inherit ${facts.operational.status}: category-only keys never dispatch live`);
    }
    return facts.operational;
  }
  if (facts.consultedAbstention === true) {
    return semantic("action_abstained");
  }
  if (facts.categoryUnresolved === true) {
    return semantic("action_category_unresolved");
  }
  return null;
}
export function projectExtUnresolvedLedger(units: readonly ExtUnitUnresolvedFacts[]): Readonly<Record<string, ExtUnresolvedEntry>> {
  const rows = new Map<string, ExtUnresolvedEntry>();
  for (const facts of units) {
    if (!trimmed(facts.unitId) || rows.has(facts.unitId)) {
      fail(`duplicate or untrimmed unitId in the extension ledger: ${JSON.stringify(facts.unitId)}`);
    }
    const entry = entryOf(facts);
    if (entry !== null) {
      rows.set(facts.unitId, entry);
    }
  }
  const sorted = [...rows.entries()].sort((left, right) => byString(left[0], right[0]));
  return Object.freeze(Object.fromEntries(sorted));
}
export function strictUnresolvedUnitIds(units: readonly ExtPrimaryCategories[]): readonly string[] {
  const resolved = (facts: ExtPrimaryCategories): boolean =>
    facts.primaryA !== undefined && facts.primaryA === facts.primaryB && facts.primaryA !== ABSTAIN_ACTION;
  const ids = units.filter((facts) => !resolved(facts)).map((facts) => facts.unitId);
  return Object.freeze([...new Set(ids)].sort(byString));
}
