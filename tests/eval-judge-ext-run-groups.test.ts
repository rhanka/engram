// L14bc (SPEC §9.2, §9.4, §13.4): evidence grouping without budget multiplication.
import { expect, it } from "vitest";
import { groupExtRunOccurrences } from "../src/eval/judge-ext-run-groups.js";
const id = (model: string, d: string, rubric = "r1") => ({ model, modelVersion: "1", promptDigest: d.repeat(64), rubricVersion: rubric });
const a = id("model-a", "2"), b = id("model-b", "3"), c = id("model-c", "4"), pair = [a, b] as const;
const keys = ["a", "b", "c", "d", "e", "f", "0", "1"].map((ch) => ch.repeat(64));
const occ = (key: string, population = "residual", scope = "scope-a", judges: unknown = pair, tie?: unknown) =>
  ({ judgeKey: key, population, budgetScopeId: scope, primaryJudges: judges, ...(tie === undefined ? {} : { tieBreaker: tie }) });
const run = (v: unknown, rate = 0.5) => groupExtRunOccurrences(v, { maxTieBreakRate: rate });
const ng = (v: unknown): number => { const r = run(v); return r.ok ? r.groups.length : -1; };
it("identity_combinations_separate_groups", () => {
  expect(ng([occ(keys[0]!), occ(keys[1]!, "residual", "scope-a", [a, id("model-b", "3", "r2")])])).toBe(2);
  expect(ng([occ(keys[0]!), occ(keys[1]!, "residual", "scope-a", [id("model-a", "9"), b])])).toBe(2);
  expect(ng([occ(keys[0]!), occ(keys[1]!, "residual", "scope-a", pair, c)])).toBe(2);
  expect(ng([occ(keys[0]!, "residual", "scope-a", pair, c), occ(keys[1]!, "residual", "scope-a", pair, c)])).toBe(1);
});
it("populations_separate_files_audit_iff_nonempty", () => {
  const r = run([occ(keys[1]!), occ(keys[0]!), occ(keys[0]!), occ(keys[2]!, "audit"), occ(keys[3]!, "diagnostic")]);
  expect(r.ok ? r.groups[0]?.files.map((f) => [f.population, f.judgeKeys, f.occurrenceCount]) : null)
    .toEqual([["residual", [keys[0], keys[1]], 3], ["audit", [keys[2]], 1], ["diagnostic", [keys[3]], 1]]);
  expect((() => { const x = run([occ(keys[0]!)]); return x.ok ? x.groups[0]?.files.map((f) => f.population) : null; })()).toEqual(["residual"]);
});
it("budget_not_multiplied_by_grouping", () => {
  const p2 = [a, id("model-b", "3", "r2")] as const;
  const six = [...keys.slice(0, 3).map((k) => occ(k)), ...keys.slice(3, 6).map((k) => occ(k, "residual", "scope-a", p2))];
  const diag = run([...six, occ(keys[6]!, "diagnostic"), occ(keys[7]!, "diagnostic"), occ(keys[6]!, "diagnostic")]);
  expect(diag.ok ? diag.scopes : null).toEqual([expect.objectContaining({ budgetScopeId: "scope-a", headlineCount: 6, kMax: 3 })]);
  expect(diag.ok ? [diag.groups.length, diag.scopes[0]?.uniqueHeadlineJudgeKeyCount] : null).toEqual([2, 6]);
});
it("budget_scopes_do_not_transfer", () => {
  const r = run([...keys.slice(0, 6).map((k) => occ(k)), occ(keys[6]!, "residual", "scope-b"), occ(keys[7]!, "residual", "scope-b")]);
  expect(r.ok ? [r.scopes.map((s) => [s.budgetScopeId, s.kMax]), r.groups.length] : null).toEqual([[["scope-a", 3], ["scope-b", 1]], 2]);
});
it("closed_refusals_never_throw", () => {
  const bad: unknown[] = [null, "x", [null], [{ ...occ(keys[0]!), extra: 1 }], [occ("zz")], [occ(keys[0]!, "bogus")],
    [occ(keys[0]!, "residual", " ")], [occ(keys[0]!, "residual", "scope-a", [b, a])], [occ(keys[0]!, "residual", "scope-a", [a, a])],
    [occ(keys[0]!, "residual", "scope-a", [a])], [occ(keys[0]!, "residual", "scope-a", pair, a)]];
  for (const value of bad) { expect(() => run(value)).not.toThrow(); expect(run(value).ok).toBe(false); }
  expect(groupExtRunOccurrences([], { maxTieBreakRate: 2 }).ok).toBe(false);
  expect(run([])).toEqual({ ok: true, groups: [], scopes: [] });
});
