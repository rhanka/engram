import { expect, expectTypeOf, it, vi } from "vitest";
import { planExtTieBreakPolicy, type ExtTieBreakPolicyPlan, type ExtPolicyOccurrence, type ExtTieBreakPolicyInput }
  from "../src/eval/judge-ext-tiebreak-policy.js";
const [k1, k2, k3, k4] = ["1", "2", "3", "4"].map((c) => c.repeat(64)) as [string, string, string, string];
const bool = (tieKey: string, scope = "headline") => ({ scope, disagreement: "boolean", tieKey });
const cat = (tieKey: string) => ({ scope: "headline", disagreement: "category_only", tieKey }), none = { scope: "headline", disagreement: "none" };
const base = (arg?: object) => ({ partition: "dev", claimLevel: "selection", budgetScope: "headline", tieBreakPartitions: ["dev", "eval-open"], nJudge: 4,
  tieBreakBudget: { maxTieBreakRate: .5, maxTieBreakCalls: 1 }, occurrences: [], isCached: () => false, ...(Array.isArray(arg) ? { occurrences: arg } : arg) });
const cap = { K_max: 1, liveCandidateKeys: [k1, k2], liveDispatchKeys: [k1], tieBreakCapStopped: true };
const [schema, key] = ["INVALID_JUDGE_EXT_SCHEMA", "INVALID_JUDGE_EXT_KEY"] as const;
it.each<[string, unknown[], Partial<ExtTieBreakPolicyPlan>, object?, string[]?, string[]?]>([
  ["category hit", [cat(k1)], { cachedKeys: [k1], liveCandidateKeys: [], missedCategoryOnlyKeys: [], tieBreakCapStopped: false }, {}, [k1]],
  ["category miss", [cat(k2)], { K_max: 0, categoryOnlyOnlyKeys: [k2], missedCategoryOnlyKeys: [k2], liveCandidateKeys: [], tieBreakCapStopped: false },
    {tieBreakBudget:{maxTieBreakRate:0}}],["shared miss",[bool(k2),cat(k2),cat(k1)],{booleanKeys:[k2],categoryOnlyKeys:[k1,k2],unionKeys:[k1,k2],
    categoryOnlyOnlyKeys:[k1],liveDispatchKeys:[k2]}],["shared hit",[bool(k2),cat(k2)],{cachedKeys:[k2],liveCandidateKeys:[],tieBreakCapStopped:false},{},[k2]],
  ["category additions", [bool(k1), cat(k2), cat(k3), cat(k4)], { tieBreakCapStopped: false, liveDispatchKeys: [k1], missedCategoryOnlyKeys: [k2, k3, k4] }],
  ["below cap", [bool(k1)], { tieBreakCapStopped: false }], ["rate cap", [bool(k2), bool(k1)], cap, { tieBreakBudget: { maxTieBreakRate: 0.5 }, nJudge: 3 }],
  ["absolute cap", [bool(k2), bool(k1)], cap], ["absolute cap with categories", [bool(k2), bool(k1), cat(k2), cat(k3)], cap],
  ["diagnostic", [bool(k1, "diagnostic")], { booleanKeys: [k1] }, { budgetScope: "diagnostic" }],
  ["telemetry", [{ ...none, disagreement: "incomplete" }, { ...none, tieKey: k4 }, bool(k3), bool(k3), cat(k1)],
    { primaryCompletedUnits: 4, booleanDisagreementUnits: 2, categoryOnlyDisagreementUnits: 1, disagreementUnits: 3,
      booleanKeys: [k3], categoryOnlyKeys: [k1], unionKeys: [k1, k3], categoryOnlyOnlyKeys: [k1] }],
  ["distinct union once", [bool(k3), bool(k2), bool(k3), cat(k3), cat(k2), cat(k1), cat(k3)],
    { cachedKeys: [k2], liveDispatchKeys: [k3], missedCategoryOnlyKeys: [k1] }, {}, [k2], [k1, k2, k3]],
  ...["eval-sealed", "test"].map((partition) => [partition, [bool(k1), cat(k2)], { tieBreakEnabled: false, booleanDisagreementUnits: 1, unionKeys: [],
    categoryOnlyDisagreementUnits: 1, liveDispatchKeys: [] }, { partition }, [k1], []] satisfies [string, object[], object, object, string[], string[]]),
])("plans %s", (_, occurrences, plan, overrides, hits = [], lookups) => { const isCached = vi.fn((digest: string) => hits.includes(digest));
  expect(planExtTieBreakPolicy(base({ ...overrides, occurrences, isCached }))).toMatchObject({ ok: true, plan });
  if (lookups) expect(isCached.mock.calls).toEqual(lookups.map((digest) => [digest])); });
it.each<[string, unknown, string?, true?]>([
  ["null", null], ["extra input", base({ extra: 1 })], ["discovery claim", base({ claimLevel: "discovery" })], ["units", base({ nJudge: -1 })],
  ["discovery partition", base({ partition: "discovery" })], ...[[], ["eval-open", "dev"], ["discovery"], ["eval-sealed"]].map(
    (tieBreakPartitions): [string, object] => ["registration", base({ tieBreakPartitions })]), ["r3_budget_scope_unknown", base({ budgetScope: "unknown" })],
  ["bad Boolean key", base([bool("x")]), key], ["bad none key", base([{ ...none, tieKey: "x" }]), key],
  ["non-Boolean result", base({ isCached: () => 1, occurrences: [bool(k1)] })], ["non-function cache", base({ isCached: false })],
  ["input accessor", { ...base(), get nJudge() { return 1; } }], ["sparse array", base(new Array(1))],
  ["overridden map", base(Object.assign([null], { map: () => [] }))], ["extra array", base(Object.assign([none], { x: 1 }))],
  ["array accessor", base(Object.defineProperty([null], "0", { get: () => none }))], ["invalid scope", base([{ ...none, scope: "unknown" }])],
  ["unknown disagreement", base([{ ...none, disagreement: "unknown" }])], ["extra occurrence field", base([{ ...none, extra: true }])],
  ["missing tie key", base([{ ...none, disagreement: "boolean" }]), key], ["scope mismatch", base([bool(k1, "diagnostic")]), "JUDGE_EXT_UNAUTHORIZED_TIEBREAK"],
  ["null-prototype exception", base({ occurrences: [bool(k1)], isCached: () => { throw Object.create(null); } }), schema, true],
  ["tenant error", base({ occurrences: [bool(k1)], isCached() { throw Object.assign(new Error("tenant-value"), { code: "tenant-code" }); } }), schema, true],
])("refuses %s", (_, input, code = schema, thrown) => expect(planExtTieBreakPolicy(input)).toEqual({
  ok: false, code, reason: thrown ? "invalid tie-break policy input or cache outcome" : expect.any(String) }));
it("r3_exact_types", () => { expectTypeOf<Extract<ReturnType<typeof planExtTieBreakPolicy>, { ok: false }>>().toEqualTypeOf<
  { readonly ok: false; readonly code: typeof schema | typeof key | "JUDGE_EXT_UNAUTHORIZED_TIEBREAK"; readonly reason: string }>();
expectTypeOf<Extract<ReturnType<typeof planExtTieBreakPolicy>,{ok:true}>>().toEqualTypeOf<{readonly ok:true;readonly plan:ExtTieBreakPolicyPlan}>();
expectTypeOf<ExtPolicyOccurrence>().toEqualTypeOf<{readonly scope:"headline"|"diagnostic";
  readonly disagreement:"incomplete"|"none"|"boolean"|"category_only";readonly tieKey?:string}>();
expectTypeOf<[ExtTieBreakPolicyPlan,ExtTieBreakPolicyInput]>().toEqualTypeOf<[Readonly<ExtTieBreakPolicyPlan>,Readonly<ExtTieBreakPolicyInput>]>(); });
