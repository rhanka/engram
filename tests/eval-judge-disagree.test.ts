// L14aa (SPEC §6.1, §6.3, §13.3): the shared primary disagreement predicates, their disjoint
// boolean / category-only split, closed vote validation, and the complete §6.8 truth table.
// Rows keep the spec order with the third column named for traceability; a third vote cannot move
// a classification. Votes are the frozen CLASS reason rows, so no tenant value appears here.
import { expect, expectTypeOf, it } from "vitest";
import { CLASS_REASON_ROWS, type ExtActionCategory } from "../src/eval/judge-ext-reasons.js";
import { classifyDisagreement, isBooleanDisagreement, isCategoryOnlyDisagreement, isPrimaryDisagreement,
  isV1PrimaryDisagreement, type BooleanVote, type CompletedVote, type DisagreementKind } from "../src/eval/judge-disagree.js";
// A = true/CONFIRM, B = false/RETYPE, C = false/REROLE, U = false/ABSTAIN, undefined = no verdict.
const [A, A2, B, C, , U] = CLASS_REASON_ROWS;
const TABLE = [["01:AA-", A, A, undefined, false], ["02:AAA", A, A, A, false], ["03:AAB", A, A, B, false], ["04:AAU", A, A, U, false], ["05:ABA", A, B, A, true],
  ["06:ABB", A, B, B, true], ["07:ABC", A, B, C, true], ["08:AB-", A, B, undefined, true], ["09:ABU", A, B, U, true], ["10:UAA", U, A, A, true],
  ["11:UAB", U, A, B, true], ["12:UAU", U, A, U, true], ["13:AUA", A, U, A, true], ["14:AUB", A, U, B, true], ["15:AUU", A, U, U, true],
  ["16:UU-", U, U, undefined, false], ["17:UUA", U, U, A, false], ["18:UUU", U, U, U, false], ["19:UA-", U, A, undefined, true],
  ["20:AU-", A, U, undefined, true], ["21:-AA", undefined, A, A, false], ["22:A-A", A, undefined, A, false], ["23:-", undefined, undefined, undefined, false]] as const;
it("truth_table_6_8_row_count", () => expect(TABLE).toHaveLength(23));
it.each(TABLE)("truth_table_6_8_disagreement_column %s", (_n, p1, p2, _p3, exp) => expect(isPrimaryDisagreement(p1, p2)).toBe(exp));
it.each([[A, B, true], [B, A, true], [U, A, true], [A, U, true], [B, C, false], [B, U, false], [A, A, false],
  [undefined, A, false], [A, undefined, false], [undefined, undefined, false]] as const)("v1_boolean_disagreement_unchanged %#", (a, b, exp) => expect(isV1PrimaryDisagreement(a, b)).toBe(exp));
it.each([[A, B], [B, A], [U, A], [A, U]] as const)("boolean_classification_and_predicates %#", (a, b) => {
  expect([classifyDisagreement(a, b), isBooleanDisagreement(a, b), isCategoryOnlyDisagreement(a, b)]).toEqual(["boolean", true, false]);
  expect(isPrimaryDisagreement(a, b)).toBe(true); });
it("same_boolean_different_action_splits", () => {
  expect([classifyDisagreement(B, C), isBooleanDisagreement(B, C), isCategoryOnlyDisagreement(B, C)]).toEqual(["category-only", false, true]);
  expect([isPrimaryDisagreement(B, C), isV1PrimaryDisagreement(B, C)]).toEqual([true, false]); });
it("different_reason_same_action_no_split", () => {
  expect(A2.reasonCode).not.toBe(A.reasonCode);
  expect([classifyDisagreement(A, A2), isBooleanDisagreement(A, A2), isCategoryOnlyDisagreement(A, A2)]).toEqual(["none", false, false]);
  expect(isPrimaryDisagreement(A, A2)).toBe(false); });
it.each([A, B, C, U])("primary_incomplete_never_split %#", (p) => {
  expect([isPrimaryDisagreement(p, undefined), classifyDisagreement(undefined, p), isCategoryOnlyDisagreement(p, undefined)]).toEqual([false, "none", false]);
  expect(classifyDisagreement(undefined, undefined)).toBe("none"); });
it("disagreement_populations_disjoint", () => { const votes = [A, B, C, U, undefined] as const;
  for (const [a, b] of votes.flatMap((x) => votes.map((y) => [x, y] as const))) {
    expect(isBooleanDisagreement(a, b) && isCategoryOnlyDisagreement(a, b)).toBe(false);
    expect(isPrimaryDisagreement(a, b)).toBe(isBooleanDisagreement(a, b) || isCategoryOnlyDisagreement(a, b)); }
  for (const [, a, b] of TABLE) { expect(classifyDisagreement(a, b) === "none").toBe(!isPrimaryDisagreement(a, b)); } });
it.each([null, {}, [], 42, Object.assign(new Date(), { acceptable: true }), { acceptable: "true" }, { acceptable: new Boolean(true) },
  { get acceptable() { throw new Error("trap"); } }] as unknown[])("malformed_vote_never_throws %#", (bad) => {
  expect([isV1PrimaryDisagreement(bad as BooleanVote, A), isV1PrimaryDisagreement(A, bad as BooleanVote)]).toEqual([false, false]);
  expect([classifyDisagreement(bad as CompletedVote, A), classifyDisagreement(A, bad as CompletedVote)]).toEqual(["none", "none"]);
});
it.each([{ acceptable: true, actionCategory: "BOGUS" }, { acceptable: true, actionCategory: ["ACTION_CLASS_CONFIRM"] },
  { acceptable: true, actionCategory: "ACTION_CLASS_RETYPE" }] as unknown[])("malformed_category_fails_closed %#", (bad) =>
  expect([classifyDisagreement(bad as CompletedVote, B), classifyDisagreement(A, bad as CompletedVote)]).toEqual(["none", "none"]));
it("disagree_types_exact", () => {
  expectTypeOf<BooleanVote>().toEqualTypeOf<{ readonly acceptable: boolean }>();
  expectTypeOf<CompletedVote>().toEqualTypeOf<{ readonly acceptable: boolean } & { readonly actionCategory: ExtActionCategory }>();
  expectTypeOf<DisagreementKind>().toEqualTypeOf<"none" | "boolean" | "category-only">(); });
const revokedProxy = (target: object) => { const r = Proxy.revocable(target, {}); r.revoke(); return r.proxy; };
it("r3_revoked_proxy_vote_never_throws_both_positions", () => {
  for (const b of [revokedProxy({}), revokedProxy([])] as CompletedVote[]) {
    expect([isV1PrimaryDisagreement(b, A), isV1PrimaryDisagreement(A, b)]).toEqual([false, false]);
    expect([classifyDisagreement(b, A), classifyDisagreement(A, b)]).toEqual(["none", "none"]);
    expect([isPrimaryDisagreement(b, A), isPrimaryDisagreement(A, b), isBooleanDisagreement(b, A), isBooleanDisagreement(A, b),
      isCategoryOnlyDisagreement(b, A), isCategoryOnlyDisagreement(A, b)]).toEqual([false, false, false, false, false, false]); } });
it("r3_revoked_proxy_both_operands", () => expect([classifyDisagreement(revokedProxy({}) as CompletedVote, revokedProxy([]) as CompletedVote),
  isV1PrimaryDisagreement(revokedProxy({}) as BooleanVote, revokedProxy([]) as BooleanVote)]).toEqual(["none", false]));
