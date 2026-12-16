// L14bf (SPEC §9.1, §9.4, §9.5, §13.4): shared test fixtures for extension run adapter tests.
import { adaptExtUnitsToRunPath, executeExtRunAdapter, type ExtRunExecOutcome } from "../src/eval/judge-ext-run-adapter.js";
import type { ActionVote } from "../src/eval/judge-action.js";
import { createOpenCacheStore } from "../src/eval/judge-custody.js";
import { extJudgeKey } from "../src/eval/judge-ext-key.js";

export const D = "a".repeat(64);
export const S = "INVALID_JUDGE_EXT_SCHEMA";
export const T = "TEST_REQUIRES_EM_T2";
export const O = "INVALID_JUDGE_EXT_ORDER";
export const UNAUTH = "JUDGE_EXT_UNAUTHORIZED_TIEBREAK";

const id = (model: string) => ({ model, modelVersion: "1", promptDigest: D, rubricVersion: "r1" });
export const group = {
  budgetScopeId: "scope-a",
  primaryJudges: [id("A"), id("B")] as const,
  tieBreaker: id("C"),
  files: [],
  occurrenceCount: 0,
};
export const unit = {
  sourceSha256: D,
  cardDigest: D,
  kind: "absence" as const,
  token: "t",
  scope: "verified-region" as const,
  regionDigest: D,
};
export const tieKey = extJudgeKey(unit, group.tieBreaker);
const hit = createOpenCacheStore([
  { judgeKey: tieKey, acceptable: true, runRef: "r", sourceManifestDigest: D, partition: "dev", claimLevel: "selection" },
]);

export const entry = (unitId: string, population = "residual") => ({ unitId, population, group, unit });
export const raw = (extra: Record<string, unknown> = {}) => adaptExtUnitsToRunPath({
  partition: "dev",
  claimLevel: "selection",
  budgetScopeId: "scope-a",
  tieBreakBudget: { maxTieBreakRate: 0.5 },
  tieBreakPartitions: ["dev"],
  cacheStore: hit,
  units: [entry("u1")],
  ...extra,
});

export const planOf = (extra: Record<string, unknown> = {}) => {
  const r = raw(extra);
  if (!r.ok) {
    throw new Error(r.reason);
  }
  return r.plan;
};

export const codeOf = (extra: Record<string, unknown>) => {
  const r = raw(extra);
  return r.ok ? "ok" : r.code;
};

export const clsUnit = (locus: string) => ({
  sourceSha256: D,
  cardDigest: D,
  kind: "class" as const,
  tx_locus_id: locus,
  eventType: "kind-a",
  itemDigest: D,
  excerptDigest: D,
  cardExcerptDigest: D,
});
export const clsEntry = (unitId: string, locus: string, population = "residual") => ({
  unitId,
  population,
  group,
  unit: clsUnit(locus),
});
export const clsTie = (locus: string) => extJudgeKey(clsUnit(locus), group.tieBreaker);

export const CONFIRM: ActionVote = { acceptable: true, actionCategory: "ACTION_CLASS_CONFIRM" };
export const RETYPE: ActionVote = { acceptable: false, actionCategory: "ACTION_CLASS_RETYPE" };
export const REROLE: ActionVote = { acceptable: false, actionCategory: "ACTION_CLASS_REROLE" };
export const EXCLUDE: ActionVote = { acceptable: false, actionCategory: "ACTION_CLASS_EXCLUDE" };
export const ABSTAIN: ActionVote = { acceptable: false, actionCategory: "ACTION_ABSTAIN_UNRESOLVED" };

export const runExec = async (extra: Record<string, unknown> = {}) => {
  const cacheReads: string[] = [];
  const dispatches: string[] = [];
  const cache = (extra.cache ?? {}) as Readonly<Record<string, ActionVote>>;
  const live = (extra.live ?? {}) as Readonly<Record<string, ActionVote | null>>;
  const { cache: _c, live: _l, ...rest } = extra;
  const res = await executeExtRunAdapter({
    partition: "dev",
    claimLevel: "selection",
    budgetScopeId: "scope-a",
    budgetScope: "headline",
    tieBreakBudget: { maxTieBreakRate: 1 },
    tieBreakPartitions: ["dev"],
    cacheStore: createOpenCacheStore([]),
    units: [clsEntry("u1", "C1#T1")],
    primaryVotes: { u1: { primaryA: RETYPE, primaryB: REROLE } },
    lookupCategoryCache: (k: string) => {
      cacheReads.push(k);
      return cache[k] ?? null;
    },
    dispatchThird: (k: string) => {
      dispatches.push(k);
      return Object.hasOwn(live, k) ? live[k]! : null;
    },
    ...rest,
  });
  return { res, cacheReads, dispatches };
};

export const okOutcome = (res: Awaited<ReturnType<typeof executeExtRunAdapter>>): ExtRunExecOutcome => {
  if (!res.ok) {
    throw new Error(`${res.code}: ${res.reason}`);
  }
  return res.outcome;
};
