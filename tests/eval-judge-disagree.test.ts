// L14aa (SPEC §6.1, §6.3, §13.3): the shared primary disagreement predicates, their disjoint
// boolean / category-only split, and the complete §6.8 truth table projected on its Disagreement
// column. Rows keep the spec order, two per line. The third column is carried but never consulted:
// the predicates take two primaries only, so a third vote cannot move a classification. Votes are the
// frozen CLASS reason rows themselves, so no hand-written triple and no tenant value appears here.
import { expect, it } from "vitest";
import { CLASS_REASON_ROWS } from "../src/eval/judge-ext-reasons.js";
import { classifyDisagreement, isBooleanDisagreement, isCategoryOnlyDisagreement, isPrimaryDisagreement,
  isV1PrimaryDisagreement } from "../src/eval/judge-disagree.js";
// A = true/CONFIRM, B = false/RETYPE, C = false/REROLE, U = false/ABSTAIN, undefined = no verdict.
// CLASS_REASON_ROWS[1] is the second true/CONFIRM row (same action, different reason code).
const A = CLASS_REASON_ROWS[0];
const B = CLASS_REASON_ROWS[2];
const C = CLASS_REASON_ROWS[3];
const U = CLASS_REASON_ROWS[5];
const VOTES = [A, B, C, U, undefined] as const;
const TABLE = [
  [A, A, undefined, false], [A, A, A, false],
  [A, A, B, false], [A, A, U, false],
  [A, B, A, true], [A, B, B, true],
  [A, B, C, true], [A, B, undefined, true],
  [A, B, U, true], [U, A, A, true],
  [U, A, B, true], [U, A, U, true],
  [A, U, A, true], [A, U, B, true],
  [A, U, U, true], [U, U, undefined, false],
  [U, U, A, false], [U, U, U, false],
  [U, A, undefined, true], [A, U, undefined, true],
  [undefined, A, A, false], [A, undefined, A, false],
  [undefined, undefined, undefined, false],
] as const;
it("truth_table_6_8_disagreement_column", () => {
  for (const [p1, p2, , expected] of TABLE) { expect(isPrimaryDisagreement(p1, p2)).toBe(expected); }
});
it("v1_boolean_disagreement_unchanged", () => {
  const CASES = [[A, B, true], [U, A, true], [B, C, false], [B, U, false], [A, A, false], [undefined, A, false]] as const;
  for (const [a, b, expected] of CASES) { expect(isV1PrimaryDisagreement(a, b)).toBe(expected); }
});
it("same_boolean_different_action_splits", () => {
  expect(isBooleanDisagreement(B, C)).toBe(false);
  expect(isCategoryOnlyDisagreement(B, C)).toBe(true);
  expect(isPrimaryDisagreement(B, C)).toBe(true);
  expect(isV1PrimaryDisagreement(B, C)).toBe(false);
});
it("different_reason_same_action_no_split", () => {
  expect(CLASS_REASON_ROWS[1].reasonCode).not.toBe(A.reasonCode);
  expect([isBooleanDisagreement(A, CLASS_REASON_ROWS[1]), isCategoryOnlyDisagreement(A, CLASS_REASON_ROWS[1])]).toEqual([false, false]);
  expect(isPrimaryDisagreement(A, CLASS_REASON_ROWS[1])).toBe(false);
});
it("primary_incomplete_never_split", () => {
  for (const present of [A, B, C, U]) { expect(isPrimaryDisagreement(present, undefined)).toBe(false); }
  for (const present of [A, B, C, U]) { expect(classifyDisagreement(undefined, present)).toBe("none"); }
  for (const present of [A, B, C, U]) { expect(isCategoryOnlyDisagreement(present, undefined)).toBe(false); }
  expect(classifyDisagreement(undefined, undefined)).toBe("none");
});
it("disagreement_populations_disjoint", () => {
  for (const a of VOTES) { for (const b of VOTES) { expect(isBooleanDisagreement(a, b) && isCategoryOnlyDisagreement(a, b)).toBe(false); } }
  for (const a of VOTES) { for (const b of VOTES) {
    expect(isPrimaryDisagreement(a, b)).toBe(isBooleanDisagreement(a, b) || isCategoryOnlyDisagreement(a, b)); } }
  for (const [a, b] of TABLE) { expect(classifyDisagreement(a, b) === "none").toBe(!isPrimaryDisagreement(a, b)); }
});
