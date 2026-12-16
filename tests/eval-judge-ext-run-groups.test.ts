// L14bc (SPEC §9.2, §9.4, §13.4): evidence grouping without budget multiplication. A group binds the
// full registered pair and the full third identity, K_max is one per-scope computation over
// deduplicated headline occurrences, and every refusal is a value carrying a constant reason.
import { expect, it } from "vitest";
import { GROUPING_ABORTED, groupExtRunOccurrences } from "../src/eval/judge-ext-run-groups.js";
const id = (model: string, d: string, rubric = "r1", v = "1") => ({ model, modelVersion: v, promptDigest: d.repeat(64), rubricVersion: rubric });
const a = id("model-a", "2"), b = id("model-b", "3"), c = id("model-c", "4"), d3 = id("model-d", "5"), pair = [a, b] as const;
const p2 = [a, id("model-b", "3", "r2")] as const, K = (ch: string) => ch.repeat(64);
const occ = (judgeKey: string, population = "residual", budgetScopeId = "scope-a", primaryJudges: unknown = pair, tieBreaker?: unknown) => ({ judgeKey, population, budgetScopeId, primaryJudges, ...(tieBreaker === undefined ? {} : { tieBreaker }) });
const run = (v: unknown, budget: unknown = { maxTieBreakRate: 0.5 }) => groupExtRunOccurrences(v, budget as Parameters<typeof groupExtRunOccurrences>[1]);
const ok = (v: unknown, budget?: unknown) => { const r = run(v, budget); if (!r.ok) { throw new Error(r.reason); } return r; };
const gt = (p: unknown, q: unknown = p, t?: unknown, u: unknown = t) => { const r = run([occ(K("0"), "residual", "scope-a", p, t), occ(K("1"), "residual", "scope-a", q, u)]); return r.ok ? r.groups.length : -1; };
it("groups_bind_identity_and_report_exact_totals", () => {
  expect([gt([a, id("model-b", "3", "r2")], pair), gt([id("model-a", "9"), b], pair), gt([a, id("model-b", "3", "r1", "2")], pair), gt(pair, pair, c, id("model-c", "4", "r2")),
    gt(pair, pair, c, id("model-c", "4", "r1", "2")), gt(pair, pair, c, d3), gt(pair, pair, c, c), ok([occ(K("0"))]).groups[0]?.files.map((f) => f.population)]).toEqual([2, 2, 2, 2, 2, 2, 1, ["residual"]]);
  expect(ok([occ(K("1")), occ(K("0")), occ(K("0")), occ(K("2"), "audit"), occ(K("3"), "diagnostic")]).groups.map((g) => [g.occurrenceCount, g.files.map((f) => [f.population, f.judgeKeys, f.occurrenceCount])])).toEqual([[5, [["residual", [K("0"), K("1")], 3], ["audit", [K("2")], 1], ["diagnostic", [K("3")], 1]]]]);
});
it("headline_occurrences_dedupe_once_per_scope", () => {
  const r = ok([occ(K("0")), occ(K("0"), "audit"), occ(K("1"), "residual", "scope-a", p2), occ(K("2"), "audit"), occ(K("2"), "residual", "scope-a", p2), occ(K("2")), occ(K("3"), "diagnostic"), occ(K("3"), "diagnostic", "scope-a", p2)], { maxTieBreakRate: 0.75, maxTieBreakCalls: 5 });
  expect([r.scopes, r.groups.map((g) => g.occurrenceCount)]).toEqual([[{ budgetScopeId: "scope-a", headlineCount: 6, uniqueHeadlineJudgeKeyCount: 3, kMax: 4 }], [5, 3]]);
});
it("budget_scoped_and_never_multiplied", () => {
  const six = [K("0"), K("1"), K("2")].map((k) => occ(k)), same = [K("3"), K("4"), K("5")].map((k) => occ(k, "residual", "scope-a", p2));
  const r = ok([...six, ...same, occ(K("6"), "diagnostic"), occ(K("7"), "diagnostic"), occ(K("6"), "diagnostic")]), s = ok([...six, ...same, occ(K("8"), "residual", "scope-b"), occ(K("9"), "residual", "scope-b")]);
  expect([r.scopes, r.groups.length, s.scopes.map((x) => [x.budgetScopeId, x.kMax]), s.groups.length]).toEqual([[{ budgetScopeId: "scope-a", headlineCount: 6, uniqueHeadlineJudgeKeyCount: 6, kMax: 3 }], 2, [["scope-a", 3], ["scope-b", 1]], 3]);
});
it("never_throws_and_reasons_stay_tenant_free", () => {
  const secret = "tenant-canary-scope-9f2", boom = Object.defineProperty(occ(K("0")), "judgeKey", { get() { throw new Error(secret); } }), { proxy, revoke } = Proxy.revocable({}, {}); revoke();
  const reasons = [[boom], proxy, [proxy], [occ(K("1"), "residual", secret, [{ model: secret, promptDigest: secret, rubricVersion: secret }, b])], [occ(K("2"), "residual", secret, pair, a)]].map((v) => { const r = run(v); return r.ok ? "accepted" : r.reason; });
  expect([reasons.slice(0, 3), reasons.every((r) => r.startsWith("eval-judge-ext-run-groups: ") && !r.includes(secret))]).toEqual([[GROUPING_ABORTED, GROUPING_ABORTED, GROUPING_ABORTED], true]);
});
it("own_key_closure_rejects_hidden_extras", () => {
  const hidden = (o: object) => Object.defineProperty(o, Symbol("x"), { value: 1 }), invisible = (o: object) => Object.defineProperty(o, "extra", { value: 1 });
  expect([run([hidden(occ(K("0")))]).ok, run([invisible(occ(K("0")))]).ok, run([occ(K("0"), "residual", "scope-a", hidden([a, b]))]).ok, run([occ(K("0"), "residual", "scope-a", invisible([a, b]))]).ok]).toEqual([false, false, false, false]);
});
it("closed_refusals_never_throw", () => {
  const bad: unknown[] = [null, "x", [null], [{ ...occ(K("0")), extra: 1 }], [occ("zz")], [occ(K("0"), "bogus")], [occ(K("0"), "residual", " ")], [occ(K("0"), "residual", "scope-a", [b, a])],
    [occ(K("0"), "residual", "scope-a", [a, a])], [occ(K("0"), "residual", "scope-a", [a])], [occ(K("0"), "residual", "scope-a", pair, a)], [occ(K("0"), "residual", "scope-a", pair, b)],
    [occ(K("0"), "residual", "scope-a", [id("model-a", "2"), id("model-a", "5")])], [occ(K("0"), "residual", "scope-a", [{ ...a, promptId: "p" }, b])], [occ(K("0"), "residual", "scope-a", [a, { model: "model-b", promptDigest: "zz", rubricVersion: "r1" }])]];
  for (const value of bad) { expect(() => run(value)).not.toThrow(); expect(run(value).ok).toBe(false); }
  expect(run([occ(K("0"))], { maxTieBreakRate: 0.5, maxTieBreakCalls: 1, extra: 1 }).ok).toBe(false);
  expect(run([])).toEqual({ ok: true, groups: [], scopes: [] });
});
