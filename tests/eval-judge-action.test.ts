// L14ab RED->GREEN (SPEC §6.3-§6.10, §10.1, §13.3): pure action-category resolver, closed quorum
// handling and the independent boolean/action result contract. Every §6.8 row runs under both
// quorums and both primary orders; `U` is a completed abstention, `-` an absent verdict.
import { readFileSync } from "node:fs";
import { expect, expectTypeOf, it } from "vitest";
import * as J from "../src/eval/judge-action.js";
import type { ExtActionCategory } from "../src/eval/judge-ext-reasons.js";
import type { Quorum } from "../src/eval/judge-ext-types.js";

const [U, S, M] = ["ACTION_ABSTAIN_UNRESOLVED", "unanimous_2of2", "majority_2of3"] as const;
const NAME: Readonly<Record<string, ExtActionCategory>> = { A: "ACTION_CLASS_CONFIRM", B: "ACTION_CLASS_RETYPE", C: "ACTION_CLASS_REROLE", U };
const v = (acceptable: boolean, actionCategory: ExtActionCategory): J.ActionVote => Object.freeze({ acceptable, actionCategory });
const VOTE: Record<string, J.ActionVote | undefined> = { A: v(true, NAME.A!), B: v(false, NAME.B!), C: v(false, NAME.C!), U: v(false, U), "-": undefined };
const okA = (c: ExtActionCategory): J.ResolveActionResult => ({ ok: true, actionCategory: c });
const okU = (b: boolean, c: ExtActionCategory): J.ResolveExtUnitResult => ({ ok: true, unit: { booleanAccepted: b, actionCategory: c } });
const checkRefusal = (q: Quorum, a: unknown, b: unknown, t: unknown, code: J.ActionRefusalCode): void => {
  for (const r of [J.resolveActionCategory(q, a as J.ActionVote, b as J.ActionVote, t as J.ActionVote),
    J.resolveExtUnit(q, a as J.ActionVote, b as J.ActionVote, t as J.ActionVote)]) {
    expect([r, Object.keys(r), Object.isFrozen(r)]).toEqual([{ ok: false, code }, ["ok", "code"], true]);
  }
};
const TRUTH = ["AA-AA", "AAAAA", "AABAA", "AAUAA", "ABAUA", "ABBUB", "ABCUU", "AB-UU", "ABUUU", "UAAUU", "UABUU", "UAUUU",
  "AUAUU", "AUBUU", "AUUUU", "UU-UU", "UUAUU", "UUUUU", "UA-UU", "AU-UU", "-AAUU", "A-AUU", "---UU"];

it("truth_table_section_6_8", () => {
  for (const r of TRUTH) {
    const [a, b, t] = [VOTE[r[0]!], VOTE[r[1]!], VOTE[r[2]!]];
    expect([J.resolveActionCategory(S, a, b, t), J.resolveActionCategory(S, b, a, t)]).toEqual([okA(NAME[r[3]!]!), okA(NAME[r[3]!]!)]);
    expect([J.resolveActionCategory(M, a, b, t), J.resolveActionCategory(M, b, a, t)]).toEqual([okA(NAME[r[4]!]!), okA(NAME[r[4]!]!)]);
  }
});
it("strict_action_unanimity", () => expect([J.resolveActionCategory(S, VOTE.A, VOTE.A),
  J.resolveActionCategory(S, VOTE.C, VOTE.C, VOTE.A)]).toEqual([okA(NAME.A!), okA(NAME.C!)]));
it("strict_ignores_third", () => { for (const t of [VOTE.A, VOTE.B]) { expect(J.resolveActionCategory(S, VOTE.A, VOTE.B, t)).toEqual(okA(U)); } });
it("majority_action_a", () => { expect(J.resolveActionCategory(M, VOTE.A, VOTE.B, VOTE.A)).toEqual(okA(NAME.A!)); });
it("majority_action_b", () => { expect(J.resolveActionCategory(M, VOTE.A, VOTE.B, VOTE.B)).toEqual(okA(NAME.B!)); });
it("three_categories_unresolved", () => { expect(J.resolveActionCategory(M, VOTE.A, VOTE.B, VOTE.C)).toEqual(okA(U)); });
it("missing_third_unresolved", () => { expect(J.resolveActionCategory(M, VOTE.A, VOTE.B)).toEqual(okA(U)); });
it("semantic_abstention_precedence", () => expect([J.resolveActionCategory(M, VOTE.U, VOTE.A, VOTE.A),
  J.resolveActionCategory(M, VOTE.A, VOTE.B, VOTE.U), J.resolveActionCategory(S, VOTE.U, VOTE.U)]).toEqual([okA(U), okA(U), okA(U)]));
it("unknown_quorum_refused", () => {
  const np = Object.create(null) as Quorum;
  for (const [q, a, b] of [["unanimous_3of3" as Quorum, VOTE.A, VOTE.A], [np, undefined, undefined], [np, null, VOTE.B]] as const) {
    checkRefusal(q, a, b, undefined, "INVALID_JUDGE_EXT_QUORUM");
  }
});
it("invalid_vote_refused", () => {
  const bad = { acceptable: true, actionCategory: "ACTION_UNKNOWN" as ExtActionCategory };
  for (const [a, b, t] of [[{}, {}], [bad, bad], [null, VOTE.A], [Object.create(null), VOTE.A],
    [{ acceptable: "true", actionCategory: NAME.A }, VOTE.A], [{ ...VOTE.A!, extra: 1 }, VOTE.A], [VOTE.A, VOTE.A, {}]] as const) {
    checkRefusal(M, a, b, t, "INVALID_JUDGE_EXT_VERDICT");
  }
});
it("boolean_majority_not_action_authority", () => expect(J.resolveExtUnit(M, VOTE.B, VOTE.C, v(false, "ACTION_CLASS_EXCLUDE"))).toEqual(okU(false, U)));
it("field_positive_boolean_without_action", () => expect(J.resolveExtUnit(M, v(true, "ACTION_FIELD_SAME_VALUE"),
  VOTE.U, v(true, "ACTION_FIELD_SAME_VALUE"))).toEqual(okU(true, U)));
it("boolean_guard_matrix", () => {
  for (const [q, a, b, t, bool, cat] of [[M, undefined, VOTE.A, VOTE.A, false, U], [M, VOTE.A, undefined, VOTE.A, false, U],
    [S, VOTE.A, VOTE.B, VOTE.A, false, U], [M, VOTE.A, VOTE.B, undefined, false, U], [M, VOTE.A, VOTE.A, VOTE.B, true, NAME.A!],
    [S, VOTE.A, VOTE.A, VOTE.B, true, NAME.A!]] as const) { expect(J.resolveExtUnit(q, a, b, t)).toEqual(okU(bool, cat)); }
});
it("resolver_pure", () => {
  const source = readFileSync(new URL("../src/eval/judge-action.ts", import.meta.url), "utf8");
  expect(source).not.toMatch(/\bfetch\s*\(|\bnode:|\bDate\b|Math\.random|\bprocess\.|\brequire\s*\(|readFile|writeFile/);
  expect(source.match(/===\s*ABSTAIN_ACTION/g)).toHaveLength(2);
  expect(Object.keys(J).sort()).toEqual(["resolveActionCategory", "resolveExtUnit"]);
  const act = J.resolveActionCategory(M, VOTE.A, VOTE.B, VOTE.A);
  const res = J.resolveExtUnit(M, VOTE.A, VOTE.B, VOTE.A);
  expect(res).toEqual(okU(true, "ACTION_CLASS_CONFIRM"));
  expect(Object.isFrozen(act) && Object.isFrozen(res) && res.ok && Object.isFrozen(res.unit)).toBe(true);
  type Refused = { readonly ok: false; readonly code: J.ActionRefusalCode };
  type Resolver<R> = (q: Quorum, a: J.ActionVote | undefined, b: J.ActionVote | undefined, t?: J.ActionVote) => R;
  expectTypeOf<J.ActionVote>().toEqualTypeOf<{ readonly acceptable: boolean; readonly actionCategory: ExtActionCategory }>();
  expectTypeOf<J.ResolvedExtUnit>().toEqualTypeOf<{ readonly booleanAccepted: boolean; readonly actionCategory: ExtActionCategory }>();
  expectTypeOf<J.ActionRefusalCode>().toEqualTypeOf<"INVALID_JUDGE_EXT_QUORUM" | "INVALID_JUDGE_EXT_VERDICT">();
  expectTypeOf<J.ResolveActionResult>().toEqualTypeOf<{ readonly ok: true; readonly actionCategory: ExtActionCategory } | Refused>();
  expectTypeOf<J.ResolveExtUnitResult>().toEqualTypeOf<{ readonly ok: true; readonly unit: J.ResolvedExtUnit } | Refused>();
  expectTypeOf(J.resolveActionCategory).toEqualTypeOf<Resolver<J.ResolveActionResult>>();
  expectTypeOf(J.resolveExtUnit).toEqualTypeOf<Resolver<J.ResolveExtUnitResult>>();
});
const getterVote = (acceptable: () => unknown, actionCategory: () => unknown): Record<string, unknown> => {
  const vote: Record<string, unknown> = {};
  Object.defineProperty(vote, "acceptable", { enumerable: true, get: acceptable });
  Object.defineProperty(vote, "actionCategory", { enumerable: true, get: actionCategory });
  return vote;
};
it("r3_boolean_majority_negative_third", () => {
  const neg = v(false, "ACTION_CLASS_EXCLUDE");
  expect([J.resolveExtUnit(M, VOTE.A, VOTE.B, neg), J.resolveExtUnit(M, VOTE.B, VOTE.A, neg)]).toEqual([okU(false, U), okU(false, U)]);
});
it("r3_revoked_proxy_refused", () => {
  const { proxy, revoke } = Proxy.revocable<Record<string, unknown>>({ acceptable: true, actionCategory: NAME.A }, {});
  revoke();
  checkRefusal(M, proxy, VOTE.A, undefined, "INVALID_JUDGE_EXT_VERDICT");
  checkRefusal(M, VOTE.A, proxy, undefined, "INVALID_JUDGE_EXT_VERDICT");
  checkRefusal(M, VOTE.A, VOTE.B, proxy, "INVALID_JUDGE_EXT_VERDICT");
  checkRefusal(S, VOTE.A, VOTE.B, proxy, "INVALID_JUDGE_EXT_VERDICT");
  checkRefusal("unanimous_3of3" as Quorum, proxy, VOTE.A, undefined, "INVALID_JUDGE_EXT_QUORUM");
});
it("r3_throwing_accessor_refused", () => {
  const throwAcc = getterVote((): unknown => { throw new Error("acceptable boom"); }, () => NAME.A!);
  const throwCat = getterVote(() => true, (): unknown => { throw new Error("actionCategory boom"); });
  const ownKeysTrap = new Proxy<Record<string, unknown>>({}, { ownKeys(): Array<string | symbol> { throw new Error("ownKeys boom"); } });
  const protoTrap = new Proxy<Record<string, unknown>>({}, { getPrototypeOf(): object | null { throw new Error("proto boom"); } });
  for (const bad of [throwAcc, throwCat, ownKeysTrap, protoTrap]) { checkRefusal(M, bad, VOTE.A, undefined, "INVALID_JUDGE_EXT_VERDICT"); }
  checkRefusal(M, VOTE.A, VOTE.B, throwAcc, "INVALID_JUDGE_EXT_VERDICT");
});
it("r3_changing_getter_refused", () => {
  let accReads = 0;
  const changingAcc = getterVote(() => { accReads += 1; return accReads === 1 ? true : "yes"; }, () => NAME.A!);
  let catReads = 0;
  const changingCat = getterVote(() => true, () => { catReads += 1; return catReads === 1 ? NAME.A! : "ACTION_UNKNOWN"; });
  checkRefusal(M, VOTE.A, VOTE.B, changingAcc, "INVALID_JUDGE_EXT_VERDICT");
  checkRefusal(M, VOTE.A, VOTE.B, changingCat, "INVALID_JUDGE_EXT_VERDICT");
  checkRefusal(M, changingAcc, VOTE.A, undefined, "INVALID_JUDGE_EXT_VERDICT");
});
it("r3_extra_own_keys_refused", () => {
  const symExtra = { ...VOTE.A!, [Symbol("extra")]: 1 };
  const nonEnumExtra = { ...VOTE.A! };
  Object.defineProperty(nonEnumExtra, "extra", { value: 1, enumerable: false });
  checkRefusal(M, symExtra, VOTE.A, undefined, "INVALID_JUDGE_EXT_VERDICT");
  checkRefusal(M, VOTE.A, nonEnumExtra, undefined, "INVALID_JUDGE_EXT_VERDICT");
  checkRefusal(M, VOTE.A, VOTE.B, nonEnumExtra, "INVALID_JUDGE_EXT_VERDICT");
});
