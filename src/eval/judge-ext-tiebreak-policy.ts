// L14ba (SPEC §0.4, §9.4, §9.5, §13.4): extension tie-break permitted-key classification and budget policy.
import { isDigest, type Digest } from "../ontology-guardian/types.js";
import { computeKMax, partitionByCacheKeys, strictRecord, uniqueAscendingKeys, type TieBreakBudget } from "./judge-budget.js";
import { isOpenPartition, parsePartitions, type OpenPartition } from "./task-card.js";
export type ExtBudgetScope = "headline" | "diagnostic";
export type ExtDisagreementKind = "incomplete" | "none" | "boolean" | "category_only";
export interface ExtPolicyOccurrence { readonly scope: ExtBudgetScope; readonly disagreement: ExtDisagreementKind; readonly tieKey?: Digest; }
export interface ExtTieBreakPolicyInput { readonly partition: OpenPartition | "eval-sealed"; readonly claimLevel: "selection" | "confirmation";
  readonly budgetScope: ExtBudgetScope; readonly nJudge: number; readonly tieBreakPartitions: readonly OpenPartition[];
  readonly tieBreakBudget: TieBreakBudget; readonly occurrences: readonly ExtPolicyOccurrence[]; readonly isCached: (key: Digest) => boolean; }
export interface ExtTieBreakPolicyPlan { readonly tieBreakEnabled: boolean; readonly K_max: number; readonly primaryCompletedUnits: number;
  readonly booleanDisagreementUnits: number; readonly categoryOnlyDisagreementUnits: number; readonly disagreementUnits: number;
  readonly booleanKeys: readonly Digest[]; readonly categoryOnlyKeys: readonly Digest[]; readonly unionKeys: readonly Digest[];
  readonly categoryOnlyOnlyKeys: readonly Digest[]; readonly cachedKeys: readonly Digest[]; readonly missedCategoryOnlyKeys: readonly Digest[];
  readonly liveCandidateKeys: readonly Digest[]; readonly liveDispatchKeys: readonly Digest[]; readonly tieBreakCapStopped: boolean; }
export type ExtTieBreakPolicyResult = { readonly ok: true; readonly plan: ExtTieBreakPolicyPlan }
  | { readonly ok: false; readonly code: string; readonly reason: string };
const S = "INVALID_JUDGE_EXT_SCHEMA";
const EMPTY: readonly Digest[] = Object.freeze([]);
const IN_KEYS = ["partition", "claimLevel", "tieBreakPartitions", "tieBreakBudget", "budgetScope", "nJudge", "occurrences", "isCached"];
const isScope = (v: unknown): v is ExtBudgetScope => v === "headline" || v === "diagnostic";
function need(c: unknown, code: string, msg: string): asserts c { if (!c) { throw Object.assign(new Error(msg), { code }); } }
const boolHit = (v: unknown): boolean => { need(typeof v === "boolean", S, "isCached must return boolean"); return v; };
export function planExtTieBreakPolicy(input: unknown): ExtTieBreakPolicyResult {
  try {
    const rec = strictRecord(input, IN_KEYS, [], "tiebreak policy input");
    const parts = parsePartitions(rec.tieBreakPartitions);
    need(typeof parts !== "string" && isScope(rec.budgetScope) && (isOpenPartition(rec.partition) || rec.partition === "eval-sealed"), S, "bad policy");
    need((rec.claimLevel === "selection" || rec.claimLevel === "confirmation") && Number.isSafeInteger(rec.nJudge), S, "bad claimLevel/nJudge");
    need(typeof rec.isCached === "function" && Array.isArray(rec.occurrences), S, "bad isCached/occurrences");
    const kMax = computeKMax(rec.tieBreakBudget as TieBreakBudget, rec.nJudge as number);
    const occs = rec.occurrences.map((raw): ExtPolicyOccurrence => {
      const o = strictRecord(raw, ["scope", "disagreement"], ["tieKey"], "occurrence");
      need(isScope(o.scope) && ["incomplete", "none", "boolean", "category_only"].includes(o.disagreement as string), S, "bad occurrence");
      need(o.scope === rec.budgetScope, "JUDGE_EXT_UNAUTHORIZED_TIEBREAK", "occurrence scope differs from budgetScope");
      need(o.disagreement === "boolean" || o.disagreement === "category_only" ? isDigest(o.tieKey)
        : !Object.hasOwn(o, "tieKey") || isDigest(o.tieKey), "INVALID_JUDGE_EXT_KEY", "invalid tieKey");
      return o as unknown as ExtPolicyOccurrence;
    });
    const rawB = occs.filter((o) => o.disagreement === "boolean").map((o) => o.tieKey!);
    const rawC = occs.filter((o) => o.disagreement === "category_only").map((o) => o.tieKey!);
    const enabled = rec.partition !== "eval-sealed" && parts.includes(rec.partition as OpenPartition);
    const [B, C] = enabled ? [uniqueAscendingKeys(rawB), uniqueAscendingKeys(rawC)] : [EMPTY, EMPTY];
    const unionKeys = enabled ? uniqueAscendingKeys([...B, ...C]) : EMPTY;
    const { cachedKeys, missedKeys } = enabled
      ? partitionByCacheKeys(unionKeys, (k) => boolHit((rec.isCached as (x: Digest) => unknown)(k))) : { cachedKeys: EMPTY, missedKeys: EMPTY };
    const live = Object.freeze(missedKeys.filter((k) => B.includes(k)));
    return { ok: true, plan: Object.freeze({ tieBreakEnabled: enabled, K_max: kMax, booleanDisagreementUnits: rawB.length,
      primaryCompletedUnits: occs.filter((o) => o.disagreement !== "incomplete").length, categoryOnlyDisagreementUnits: rawC.length,
      disagreementUnits: rawB.length + rawC.length, booleanKeys: B, categoryOnlyKeys: C, unionKeys, cachedKeys, liveCandidateKeys: live,
      categoryOnlyOnlyKeys: Object.freeze(C.filter((k) => !B.includes(k))), missedCategoryOnlyKeys: Object.freeze(missedKeys.filter((k) => !B.includes(k))),
      liveDispatchKeys: Object.freeze(live.slice(0, kMax)), tieBreakCapStopped: live.length > kMax }) };
  } catch (err) {
    return { ok: false, code: err instanceof Error && "code" in err && typeof err.code === "string" ? err.code : S, reason: String(err) };
  }
}
