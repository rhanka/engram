// L13ae (SPEC §1.4, §13.1): registered-seat projection, closed identity validation and the
// extension comparator. promptId is registration-only: validated here, never projected.
import { describe, expect, it } from "vitest";
import { compareExtJudgeIdentity, parseExtJudgeIdentity, projectRegisteredSeat } from "../src/eval/judge-ext-identity.js";
import type { ExtIdentityResult, RegisteredSeat } from "../src/eval/judge-ext-identity.js";
import type { ExtJudgeIdentity } from "../src/eval/judge-ext-types.js";
import type { JudgeIdentity } from "../src/eval/judge-types.js";
import { judgeOrder } from "../src/eval/judge-key.js";

const D = (c: string): string => c.repeat(64);
const SEAT: RegisteredSeat = { model: "model-a", modelVersion: "1", promptId: "prompt-1", promptDigest: D("a"), rubricVersion: "r1" };
const ident = (model: string, rubric = "r1", promptDigest = D("a"), modelVersion?: string): ExtJudgeIdentity =>
  modelVersion === undefined ? { model, promptDigest, rubricVersion: rubric } : { model, modelVersion, promptDigest, rubricVersion: rubric };
const identOf = (seat: unknown): ExtJudgeIdentity => (projectRegisteredSeat(seat) as { identity: ExtJudgeIdentity }).identity;
const reason = (result: ExtIdentityResult): string => (result as { reason: string }).reason;

describe("eval judge extension identity (L13ae, SPEC §1.4)", () => {
  it("identity_registered_projection", () => {
    expect(identOf(SEAT)).toEqual({ model: "model-a", modelVersion: "1", promptDigest: D("a"), rubricVersion: "r1" });
    expect(identOf({ ...SEAT, modelVersion: null })).toStrictEqual({ model: "model-a", promptDigest: D("a"), rubricVersion: "r1" });
    expect(identOf({ ...SEAT, rubricVersion: "r9" }).rubricVersion).toBe("r9");
    expect(identOf({ ...SEAT, promptDigest: D("b") }).promptDigest).toBe(D("b"));
  });

  it("identity_projection_refuses_missing_rubric", () => {
    const { rubricVersion: _omitted, ...noRubric } = SEAT;
    const asOverride = projectRegisteredSeat as unknown as (seat: unknown, rubric: string) => ExtIdentityResult;
    expect(asOverride(noRubric, "caller")).toMatchObject({ ok: false, reason: expect.stringMatching(/rubricVersion/) });
    for (const rubric of [null, "", " r1", "r1 ", 7, {}, ["r1"]]) {
      expect(reason(projectRegisteredSeat({ ...SEAT, rubricVersion: rubric }))).toMatch(/rubricVersion/);
    }
  });

  it("identity_ordering", () => {
    const base = ident("m", "r1", D("a"), "1"), later = ident("m", "r2", D("a"), "1");
    expect(compareExtJudgeIdentity(base, base)).toBe(0);
    expect(compareExtJudgeIdentity(ident("Z"), ident("a"))).toBe(-1);
    expect(compareExtJudgeIdentity(ident("\u{1F600}"), ident("\uFFFF"))).toBe(-1);
    expect(compareExtJudgeIdentity(ident("a", "r9", D("f"), "9"), ident("b", "r1", D("a"), "1"))).toBe(-1);
    expect(compareExtJudgeIdentity(base, later)).toBe(-1);
    expect(compareExtJudgeIdentity(ident("m", "r1", D("c")), ident("m", "r9", D("b")))).toBe(1);
    expect(compareExtJudgeIdentity(ident("m", "r1", D("a"), "9"), ident("m", "r9", D("a"), "1"))).toBe(1);
    expect(compareExtJudgeIdentity(ident("m", "r9", D("a")), ident("m", "r1", D("a"), "0"))).toBe(-1);
    const asV1 = (i: ExtJudgeIdentity): JudgeIdentity => ({ model: i.model, modelVersion: i.modelVersion ?? null, promptDigest: i.promptDigest });
    expect(judgeOrder(asV1(base), asV1(later))).toBe(0);
  });

  it("identity_closed_validation", () => {
    expect(parseExtJudgeIdentity(ident("m", "r1", D("a"), "1"))).toEqual({ ok: true, identity: ident("m", "r1", D("a"), "1") });
    const bad = [null, [], { ...ident("m"), promptId: "prompt-1" }, { ...ident("m"), modelVersion: null }, ident("m", "r1", D("a"), ""),
      { ...ident("m"), model: " m" }, { ...ident("m"), promptDigest: "a".repeat(63) }, { ...ident("m"), rubricVersion: " " }, { model: "m" }];
    for (const value of bad) {
      expect(parseExtJudgeIdentity(value).ok).toBe(false);
    }
    expect(reason(projectRegisteredSeat({ model: "m", promptId: "p", promptDigest: D("a"), rubricVersion: "r1" }))).toMatch(/modelVersion/);
  });
});
