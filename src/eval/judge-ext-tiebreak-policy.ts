import { isDigest, type Digest } from "../ontology-guardian/types.js";
import { closedArray, nat, need } from "./dataset-closed.js";
import { computeKMax, partitionByCacheKeys, strictRecord, uniqueAscendingKeys, type TieBreakBudget } from "./judge-budget.js";
import { isOpenPartition, parsePartitions, type OpenPartition } from "./task-card.js";
export type ExtBudgetScope = "headline" | "diagnostic";
export type ExtDisagreementKind = "incomplete" | "none" | "boolean" | "category_only";
export interface ExtPolicyOccurrence { readonly scope: ExtBudgetScope; readonly disagreement: ExtDisagreementKind; readonly tieKey?: Digest; }
export interface ExtTieBreakPolicyInput { readonly partition: OpenPartition | "eval-sealed"; readonly claimLevel: "selection" | "confirmation";
  readonly budgetScope: ExtBudgetScope; readonly nJudge: number; readonly tieBreakPartitions: readonly OpenPartition[];
  readonly tieBreakBudget: TieBreakBudget; readonly occurrences: readonly ExtPolicyOccurrence[]; readonly isCached: (key: Digest) => boolean; }
export interface ExtTieBreakPolicyPlan extends Readonly<Record<"booleanKeys" | "categoryOnlyKeys" | "unionKeys" | "categoryOnlyOnlyKeys"
  | "cachedKeys" | "missedCategoryOnlyKeys" | "liveCandidateKeys" | "liveDispatchKeys", readonly Digest[]>> {
  readonly tieBreakEnabled: boolean; readonly K_max: number; readonly primaryCompletedUnits: number; readonly tieBreakCapStopped: boolean;
  readonly booleanDisagreementUnits: number; readonly categoryOnlyDisagreementUnits: number; readonly disagreementUnits: number; }
export type ExtTieBreakPolicyResult = { readonly ok: true; readonly plan: ExtTieBreakPolicyPlan }
  | Readonly<{ ok: false; code: "INVALID_JUDGE_EXT_SCHEMA" | "INVALID_JUDGE_EXT_KEY" | "JUDGE_EXT_UNAUTHORIZED_TIEBREAK"; reason: string }>;
const isScope = (value: unknown) => value === "headline" || value === "diagnostic";
export function planExtTieBreakPolicy(input: unknown): ExtTieBreakPolicyResult {
  try {
    const { partition, claimLevel, budgetScope, nJudge, tieBreakPartitions, tieBreakBudget, occurrences, isCached } =
      strictRecord(input, ["partition", "claimLevel", "tieBreakPartitions", "tieBreakBudget", "budgetScope", "nJudge", "occurrences", "isCached"], [], "input");
    const parts = parsePartitions(closedArray(tieBreakPartitions, "tieBreakPartitions"));
    need(typeof parts !== "string" && isScope(budgetScope) && (isOpenPartition(partition) || partition === "eval-sealed"), "policy", "invalid scope");
    need((claimLevel === "selection" || claimLevel === "confirmation") && nat(nJudge) && typeof isCached === "function", "policy", "invalid input");
    const K_max = computeKMax(tieBreakBudget as TieBreakBudget, nJudge);
    const tieBreakEnabled = partition !== "eval-sealed" && parts.includes(partition);
    const units = { completed: 0, boolean: [] as Digest[], category_only: [] as Digest[] };
    for (const raw of closedArray(occurrences, "occurrences")) {
      const occ = strictRecord(raw, ["scope", "disagreement"], ["tieKey"], "occurrence");
      need(isScope(occ.scope) && ["incomplete", "none", "boolean", "category_only"].includes(occ.disagreement as string), "policy", "invalid occurrence");
      if (occ.scope !== budgetScope) return { ok: false, code: "JUDGE_EXT_UNAUTHORIZED_TIEBREAK", reason: "occurrence scope differs from budgetScope" };
      const needsKey = occ.disagreement === "boolean" || occ.disagreement === "category_only";
      if ((needsKey || Object.hasOwn(occ, "tieKey")) && !isDigest(occ.tieKey)) return { ok: false, code: "INVALID_JUDGE_EXT_KEY", reason: "invalid tieKey" };
      if (needsKey) units[occ.disagreement as "boolean" | "category_only"].push(occ.tieKey as Digest);
      if (occ.disagreement !== "incomplete") units.completed++;
    }
    const booleanKeys = uniqueAscendingKeys(tieBreakEnabled ? units.boolean : []);
    const categoryOnlyKeys = uniqueAscendingKeys(tieBreakEnabled ? units.category_only : []);
    const unionKeys = uniqueAscendingKeys([...booleanKeys, ...categoryOnlyKeys]);
    const { cachedKeys, missedKeys } = partitionByCacheKeys(unionKeys, (key) => {
      const hit: unknown = isCached(key);
      need(typeof hit === "boolean", "policy", "isCached must return boolean");
      return hit;
    });
    const liveCandidateKeys = Object.freeze(missedKeys.filter((key) => booleanKeys.includes(key)));
    return { ok: true, plan: Object.freeze({ tieBreakEnabled, K_max, primaryCompletedUnits: units.completed, booleanDisagreementUnits: units.boolean.length,
      categoryOnlyDisagreementUnits: units.category_only.length, disagreementUnits: units.boolean.length + units.category_only.length,
      booleanKeys, categoryOnlyKeys, unionKeys, cachedKeys, liveCandidateKeys, tieBreakCapStopped: liveCandidateKeys.length > K_max,
      categoryOnlyOnlyKeys: Object.freeze(categoryOnlyKeys.filter((key) => !booleanKeys.includes(key))),
      missedCategoryOnlyKeys: Object.freeze(missedKeys.filter((key) => !booleanKeys.includes(key))),
      liveDispatchKeys: Object.freeze(liveCandidateKeys.slice(0, K_max)) }) };
  } catch {
    return { ok: false, code: "INVALID_JUDGE_EXT_SCHEMA", reason: "invalid tie-break policy input or cache outcome" };
  }
}
