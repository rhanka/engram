// L14ab RED->GREEN (SPEC §6.3-§6.10, §10.1, §13.3): pure action-category resolver, closed quorum
// handling and the independent boolean/action result contract. Every §6.8 row runs under both
// quorums and both primary orders; `U` is a completed abstention, `-` an absent verdict.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import * as action from "../src/eval/judge-action.js";
import { resolveActionCategory, resolveExtUnit, type ActionVote } from "../src/eval/judge-action.js";
import type { ExtActionCategory } from "../src/eval/judge-ext-reasons.js";
import type { Quorum } from "../src/eval/judge-ext-types.js";

const U = "ACTION_ABSTAIN_UNRESOLVED" as const;
const NAME: Readonly<Record<string, ExtActionCategory>> = {
  A: "ACTION_CLASS_CONFIRM", B: "ACTION_CLASS_RETYPE", C: "ACTION_CLASS_REROLE", U };
const VOTE: Readonly<Record<string, ActionVote | undefined>> = {
  A: { acceptable: true, actionCategory: NAME.A! }, B: { acceptable: false, actionCategory: NAME.B! }, C: { acceptable: false, actionCategory: NAME.C! },
  U: { acceptable: false, actionCategory: U }, "-": undefined };
const TRUTH: readonly string[] = [
  "AA-AA", "AAAAA", "AABAA", "AAUAA", "ABAUA", "ABBUB", "ABCUU", "AB-UU", "ABUUU", "UAAUU", "UABUU", "UAUUU",
  "AUAUU", "AUBUU", "AUUUU", "UU-UU", "UUAUU", "UUUUU", "UA-UU", "AU-UU", "-AAUU", "A-AUU", "---UU"];
const votes = (row: string): readonly [ActionVote | undefined, ActionVote | undefined, ActionVote | undefined] =>
  [VOTE[row[0]!], VOTE[row[1]!], VOTE[row[2]!]];

it("truth_table_section_6_8", () => {
  for (const row of TRUTH) {
    const [a, b, t] = votes(row);
    const strict = [row, resolveActionCategory("unanimous_2of2", a, b, t), resolveActionCategory("unanimous_2of2", b, a, t)];
    expect(strict).toEqual([row, NAME[row[3]!], NAME[row[3]!]]);
    const majority = [row, resolveActionCategory("majority_2of3", a, b, t), resolveActionCategory("majority_2of3", b, a, t)];
    expect(majority).toEqual([row, NAME[row[4]!], NAME[row[4]!]]);
  }
});

it("strict_action_unanimity", () => {
  expect(resolveActionCategory("unanimous_2of2", VOTE.A, VOTE.A)).toBe(NAME.A);
  expect(resolveActionCategory("unanimous_2of2", VOTE.C, VOTE.C, VOTE.A)).toBe(NAME.C);
});

it("strict_ignores_third", () => {
  expect(resolveActionCategory("unanimous_2of2", VOTE.A, VOTE.B, VOTE.A)).toBe(U);
  expect(resolveActionCategory("unanimous_2of2", VOTE.A, VOTE.B, VOTE.B)).toBe(U);
});

it("majority_action_a", () => {
  expect(resolveActionCategory("majority_2of3", VOTE.A, VOTE.B, VOTE.A)).toBe(NAME.A);
});

it("majority_action_b", () => {
  expect(resolveActionCategory("majority_2of3", VOTE.A, VOTE.B, VOTE.B)).toBe(NAME.B);
});

it("three_categories_unresolved", () => {
  expect(resolveActionCategory("majority_2of3", VOTE.A, VOTE.B, VOTE.C)).toBe(U);
});

it("missing_third_unresolved", () => {
  expect(resolveActionCategory("majority_2of3", VOTE.A, VOTE.B)).toBe(U);
});

it("semantic_abstention_precedence", () => {
  expect(resolveActionCategory("majority_2of3", VOTE.U, VOTE.A, VOTE.A)).toBe(U);
  expect(resolveActionCategory("majority_2of3", VOTE.A, VOTE.B, VOTE.U)).toBe(U);
  expect(resolveActionCategory("unanimous_2of2", VOTE.U, VOTE.U)).toBe(U);
});

it("unknown_quorum_refused", () => {
  const bad = "unanimous_3of3" as Quorum;
  const code = expect.objectContaining({ code: "INVALID_JUDGE_EXT_QUORUM" });
  expect(() => resolveActionCategory(bad, VOTE.A, VOTE.A)).toThrow(code);
  expect(() => resolveActionCategory(bad, undefined, undefined)).toThrow(code);
  expect(() => resolveExtUnit(bad, VOTE.A, VOTE.B)).toThrow(code);
});

it("boolean_majority_not_action_authority", () => {
  const excluded: ActionVote = { acceptable: false, actionCategory: "ACTION_CLASS_EXCLUDE" };
  expect(resolveExtUnit("majority_2of3", VOTE.B, VOTE.C, excluded)).toEqual({ booleanAccepted: false, actionCategory: U });
});

it("field_positive_boolean_without_action", () => {
  const same: ActionVote = { acceptable: true, actionCategory: "ACTION_FIELD_SAME_VALUE" };
  expect(resolveExtUnit("majority_2of3", same, { acceptable: false, actionCategory: U }, same))
    .toEqual({ booleanAccepted: true, actionCategory: U });
});

it("resolver_pure", () => {
  const source = readFileSync(new URL("../src/eval/judge-action.ts", import.meta.url), "utf8");
  expect(source).not.toMatch(/\bfetch\s*\(|\bnode:|\bDate\b|Math\.random|\bprocess\.|\brequire\s*\(|readFile|writeFile/);
  expect(Object.keys(action).sort()).toEqual(["resolveActionCategory", "resolveExtUnit"]);
  const a = Object.freeze({ acceptable: true, actionCategory: "ACTION_CLASS_CONFIRM" as const });
  const b = Object.freeze({ acceptable: false, actionCategory: "ACTION_CLASS_RETYPE" as const });
  expect(resolveExtUnit("majority_2of3", a, b, a)).toEqual({ booleanAccepted: true, actionCategory: "ACTION_CLASS_CONFIRM" });
});
