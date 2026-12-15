// L13ae (SPEC §1.4, §13.1): registered-seat projection, closed identity validation and the
// extension comparator. promptId is registration-only: validated here, never projected.
import { expect, expectTypeOf, it } from "vitest";
import { compareExtJudgeIdentity, parseExtJudgeIdentity, projectRegisteredSeat } from "../src/eval/judge-ext-identity.js";
import type { ExtIdentityResult, RegisteredSeat } from "../src/eval/judge-ext-identity.js";
import type { ExtJudgeIdentity } from "../src/eval/judge-ext-types.js";
import { judgeOrder } from "../src/eval/judge-key.js";

const D = (c: string): string => c.repeat(64);
const SEAT: RegisteredSeat = { model: "m", modelVersion: "1", promptId: "p", promptDigest: D("a"), rubricVersion: "r1" };
const ident = (model: string, rubric = "r1", promptDigest = D("a"), modelVersion?: string): ExtJudgeIdentity =>
  modelVersion === undefined ? { model, promptDigest, rubricVersion: rubric } : { model, modelVersion, promptDigest, rubricVersion: rubric };
const id = (digest: string, version?: string, rubric = "r1", model = "m"): ExtJudgeIdentity => ident(model, rubric, D(digest), version);
const identOf = (seat: unknown): ExtJudgeIdentity => (projectRegisteredSeat(seat) as { identity: ExtJudgeIdentity }).identity;
const seatReason = (seat: unknown): string => (projectRegisteredSeat(seat) as { reason: string }).reason;
const identReason = (value: unknown): string => (parseExtJudgeIdentity(value) as { reason: string }).reason;
const asV1 = (i: ExtJudgeIdentity) => ({ model: i.model, modelVersion: i.modelVersion ?? null, promptDigest: i.promptDigest });

it("identity_registered_projection", () => {
  expect(identOf(SEAT)).toStrictEqual({ model: "m", modelVersion: "1", promptDigest: D("a"), rubricVersion: "r1" });
  expect(identOf({ ...SEAT, modelVersion: null })).toStrictEqual({ model: "m", promptDigest: D("a"), rubricVersion: "r1" });
  const padded = { ...SEAT, promptId: "p9", promptDigest: D("b"), model: " m", modelVersion: " 1 ", rubricVersion: " r1" };
  expect(identOf(padded)).toStrictEqual({ model: " m", modelVersion: " 1 ", promptDigest: D("b"), rubricVersion: " r1" });
  expectTypeOf<RegisteredSeat["modelVersion"]>().toEqualTypeOf<string | null>(); expectTypeOf<ExtIdentityResult>().toEqualTypeOf<Readonly<{ ok: true; identity: ExtJudgeIdentity } | { ok: false; reason: string }>>();
});

it("identity_projection_refuses_missing_rubric", () => {
  const { rubricVersion: _o, ...noRubric } = SEAT; const over = projectRegisteredSeat as unknown as (seat: unknown, rest: string) => ExtIdentityResult;
  expect(over(noRubric, "caller")).toMatchObject({ ok: false, reason: expect.stringMatching(/rubricVersion/) });
  for (const rubric of [null, "", 7, {}, ["r1"]]) { expect(seatReason({ ...SEAT, rubricVersion: rubric })).toMatch(/rubricVersion/); }
});

it("identity_seat_closed_members", () => {
  const { promptId: _p, ...noPrompt } = SEAT; expect(seatReason(noPrompt)).toMatch(/promptId/);
  for (const promptId of ["", 7, null, undefined, {}, ["p"]]) { expect(seatReason({ ...SEAT, promptId })).toMatch(/promptId/); }
  expect(seatReason({ ...SEAT, seatRole: "primary" })).toMatch(/closed/); expect(seatReason({ ...SEAT, [Symbol("x")]: 1 })).toMatch(/closed/);
  expect(seatReason({ model: "m", promptId: "p", promptDigest: D("a"), rubricVersion: "r1" })).toMatch(/modelVersion/);
});

it.each([
  null, [], { ...ident("m"), promptId: "p" }, { ...ident("m"), modelVersion: null }, ident("m", "r1", D("a"), ""),
  { ...ident("m"), model: 7 }, { ...ident("m"), modelVersion: 1 }, { ...ident("m"), model: "" }, { ...ident("m"), rubricVersion: "" },
  { ...ident("m"), promptDigest: "a".repeat(63) }, { model: "m" },
])("identity_closed_validation refuses %#", (value: unknown) => expect(parseExtJudgeIdentity(value).ok).toBe(false));

it("identity_extension_closed_own_keys", () => {
  const hidden = Object.defineProperty({ ...ident("m") }, "seatRole", { value: "primary", enumerable: false }); expect(identReason(hidden)).toMatch(/closed/);
  expect(identReason({ ...ident("m"), [Symbol("seatRole")]: "primary" })).toMatch(/closed/); Reflect.set(Object.prototype, "model", "m");
  const noModel = { promptDigest: D("a"), rubricVersion: "r1" }, noSeat = { modelVersion: "1", promptId: "p", promptDigest: D("a"), rubricVersion: "r1" };
  try { [identReason(noModel), seatReason(noSeat)].forEach((why) => expect(why).toMatch(/closed/)); } finally { Reflect.deleteProperty(Object.prototype, "model"); }
});

it.each<[ExtJudgeIdentity, ExtJudgeIdentity, number]>([
  [id("a"), id("a"), 0], [id("a", undefined, "r1", "Z"), id("a"), -1], [id("a"), id("a", undefined, "r2"), -1],
  [id("a", undefined, "r1", "\u{1F600}"), id("a", undefined, "r1", "\uFFFF"), -1], [id("f", "9", "r9", "a"), id("a", "1"), -1],
  [id("c"), id("b", undefined, "r9"), 1], [id("a", "9"), id("a", "1", "r9"), 1], [id("a", undefined, "r9"), id("a", "0"), -1],
  [id("b", "0"), id("a", "9"), 1], [id("a", "9"), id("b", "0"), -1], [id("a"), id("a", "0"), -1],
])("identity_ordering %#", (left, right, expected) => expect(compareExtJudgeIdentity(left, right)).toBe(expected));
it("identity_ordering excludes the v1 comparator", () => expect(judgeOrder(asV1(ident("m")), asV1(ident("m", "r2")))).toBe(0));
