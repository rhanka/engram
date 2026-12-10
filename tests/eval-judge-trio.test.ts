// EM-J1a2 (SPEC §5.1, §11 EM-J1a): 3-seat trio validation against the closed maker map.
// Production seat rows stay as-is ("none yet" ratified): the third maker below is a
// test-only fixture resolver defined here, never exported from production code.
import { describe, expect, it } from "vitest";
import { digestOfPreimage } from "../src/ontology-guardian/canonical.js";
import { judgeKeyOf } from "../src/eval/judge-key.js";
import { validateJudgeTrio, type JudgeTrio, type MakerOfSeat } from "../src/eval/judge-trio.js";
import { makerMapDigest, makerMapVersion, makerOfSeat, type MakerEntry } from "../src/eval/maker-map.js";
import type { JudgeCiteUnit, JudgeIdentity, JudgeSeat } from "../src/eval/judge-types.js";

const D1 = "a".repeat(64);
const D2 = "b".repeat(64);
const A: JudgeIdentity = { model: "model-a", modelVersion: null, promptDigest: D1, promptId: "rubric-1" };
const B: JudgeIdentity = { model: "model-b", modelVersion: "v1", promptDigest: D1, promptId: "rubric-1" };
const C: JudgeIdentity = { model: "model-c", modelVersion: null, promptDigest: D1, promptId: "rubric-1" };
const seat = (provider: string, seatId: string, identity: JudgeIdentity): JudgeSeat => ({ provider, seatId, identity });
const sA = (): JudgeSeat => seat("mesh", "atlas-seat-1", A);
const sB = (): JudgeSeat => seat("mesh", "boreal-seat-1", B);
const sC = (): JudgeSeat => seat("mesh", "cobalt-seat-1", C);
// Test-only fixture: production rows plus one fixture maker for cobalt-seat-1.
const fixtureMakerOf: MakerOfSeat = (s: JudgeSeat): MakerEntry | null => {
  const mapped = makerOfSeat(s);
  if (mapped) return mapped;
  return s.provider === "mesh" && s.seatId === "cobalt-seat-1" ? { maker: "cobalt", family: "cobalt" } : null;
};
const trio = (primaryA: JudgeSeat, primaryB: JudgeSeat, tieBreaker: JudgeSeat): JudgeTrio => ({ primaryA, primaryB, tieBreaker });
const unit = (): JudgeCiteUnit => ({ citationId: "cit-1", quote: "12 rue Exemple", sourceSha256: D2, value: "12 rue Exemple", fieldPath: "office.street" });

describe("eval judge trio (EM-J1a2, SPEC §5.1)", () => {
  it("trio_refuses_same_maker_within_primary_pair", () => {
    const sameMakerB = seat("mesh", "atlas-seat-2", { ...B, model: "model-b2" });
    const result = validateJudgeTrio(trio(sA(), sameMakerB, sC()), fixtureMakerOf);
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/maker/);
    expect(validateJudgeTrio(trio(sA(), sameMakerB, seat("mesh", "boreal-seat-1", C))).ok).toBe(false);
  });

  it("trio_refuses_tiebreaker_sharing_a_primary_maker", () => {
    const tbAtlas = seat("mesh", "atlas-seat-2", { ...C, model: "model-c2" });
    expect(validateJudgeTrio(trio(sA(), sB(), tbAtlas)).ok).toBe(false);
    expect(validateJudgeTrio(trio(sA(), sB(), tbAtlas)).reason).toMatch(/maker/);
    const tbBoreal = seat("mesh", "boreal-seat-1", { ...C, model: "model-c3" });
    expect(validateJudgeTrio(trio(sA(), sB(), tbBoreal), fixtureMakerOf).ok).toBe(false);
  });

  it("trio_refuses_duplicate_model_across_three_seats", () => {
    const tbDupA = seat("mesh", "cobalt-seat-1", { ...C, model: "model-a" });
    expect(validateJudgeTrio(trio(sA(), sB(), tbDupA), fixtureMakerOf).ok).toBe(false);
    const tbDupB = seat("mesh", "cobalt-seat-1", { ...C, model: "model-b" });
    expect(validateJudgeTrio(trio(sA(), sB(), tbDupB), fixtureMakerOf).ok).toBe(false);
  });

  it("trio_refuses_unmapped_and_relabelled_seat", () => {
    const unmappedTb = seat("mesh", "void-seat-9", C);
    expect(validateJudgeTrio(trio(sA(), sB(), unmappedTb), fixtureMakerOf).ok).toBe(false);
    expect(validateJudgeTrio(trio(sA(), sB(), unmappedTb), fixtureMakerOf).reason).toMatch(/unmapped/);
    expect(validateJudgeTrio(trio(sA(), seat("mesh", "void-seat-9", B), sC()), fixtureMakerOf).ok).toBe(false);
    const relabelledTb = seat("mesh", "atlas-seat-1", { ...C, model: "model-relabeled" });
    expect(validateJudgeTrio(trio(sA(), sB(), relabelledTb), fixtureMakerOf).ok).toBe(false);
    const badDigestTb = seat("mesh", "cobalt-seat-1", { ...C, promptDigest: "zzz" });
    expect(validateJudgeTrio(trio(sA(), sB(), badDigestTb), fixtureMakerOf).ok).toBe(false);
    const forgedTb = seat("mesh", "cobalt-seat-1", { ...C, maker: "cobalt" } as unknown as JudgeIdentity);
    expect(validateJudgeTrio(trio(sA(), sB(), forgedTb), fixtureMakerOf).ok).toBe(false);
  });

  it("trio_accepts_three_distinct_makers", () => {
    const accepted = validateJudgeTrio(trio(sA(), sB(), sC()), fixtureMakerOf);
    expect(accepted.ok).toBe(true);
    expect(accepted.reason).toBeUndefined();
    // Default = production closed map only: the fixture cobalt seat stays unmapped.
    const production = validateJudgeTrio(trio(sA(), sB(), sC()));
    expect(production.ok).toBe(false);
    expect(production.reason).toMatch(/unmapped/);
  });

  it("maker_map_version_bump_changes_map_digest_not_judge_keys", () => {
    expect(makerMapVersion).toBe("em-j1.2");
    expect(makerMapVersion).not.toBe("em-j1.1");
    expect(makerMapDigest()).not.toBe("2436ead93020fdffd7891f393bb4c7d1bf30bb30e78e7b515cca922641cb0128");
    const entries = {
      "mesh/atlas-seat-1": { maker: "atlas", family: "atlas" },
      "mesh/atlas-seat-2": { maker: "atlas", family: "atlas" },
      "mesh/boreal-seat-1": { maker: "boreal", family: "boreal" },
    };
    expect(makerMapDigest()).toBe(digestOfPreimage({ version: makerMapVersion, entries }));
    const preimage = {
      kind: "citation-validator-judge/v1", citationId: "cit-1", quote: "12 rue Exemple",
      sourceSha256: D2, value: "12 rue Exemple", fieldPath: "office.street",
      judge: { model: "model-a", modelVersion: null, promptDigest: D1 },
    };
    expect(judgeKeyOf(unit(), A)).toBe(digestOfPreimage(preimage));
    expect(judgeKeyOf(unit(), A)).toBe("c511213743a40936a4d6b91e92d86ad50763d751cfb0b8d743132e34eaa71812");
  });
});
