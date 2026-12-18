import { describe, expect, it } from "vitest";
import { checkReviewed, replayReview, type ReviewedResult, type ReviewPair } from "../../src/studio-match/review.js";
import type { EvidenceBand } from "../../src/studio-match/evidence.js";
import { chain, decide, pair, refused } from "./e3-fixtures.js";

type Reason = ReviewPair["evidence"]["reason"];
const row = (result: ReviewedResult, id: string) => result.pairs.find(p => p.pairId === id)!;
const view = (result: ReviewedResult, id: string) => {
  const r = row(result, id);
  return [r.status, r.band, r.reviewReason];
};

function acceptOne(band: EvidenceBand | null, reason: Reason) {
  const pairs = [pair("p-1", ["X", "a"], ["Y", "b"], { band, reason })];
  return { pairs, result: replayReview(pairs, decide([], pairs, "p-1", "accept")) };
}

describe("E3 r1 · an accept verifies only with E2 proof", () => {
  it("caps an accept without proof at Supported, with reviewed_without_proof, for every starting state", () => {
    const starts: [EvidenceBand | null, Reason][] = [
      [null, "missing_score"], [null, "insufficient_data"], [null, "reliability"], [null, "drift"],
      ["Unknown", "below_floor"], ["Tentative", "competitor"], ["Tentative", "uncorroborated"],
      ["Tentative", "model"], ["Supported", "model"],
      // A reasoned inference is not direct or approved-rule proof: a Tentative pair never becomes Verified by review alone.
      ["Tentative", "independent_proof"],
    ];
    for (const [band, reason] of starts) {
      const { pairs, result } = acceptOne(band, reason);
      expect(view(result, "p-1")).toEqual(["accepted", "Supported", "reviewed_without_proof"]);
      expect(() => checkReviewed(result, pairs)).not.toThrow();
      const forged = structuredClone(result);
      forged.pairs[0]!.band = "Verified";
      refused(() => checkReviewed(forged, pairs), "invalid_result");
    }
  });

  it("verifies an accept on direct or approved-rule proof, with reviewed_with_proof", () => {
    for (const band of ["Supported", "Verified"] as const) {
      const { pairs, result } = acceptOne(band, "independent_proof");
      expect(view(result, "p-1")).toEqual(["accepted", "Verified", "reviewed_with_proof"]);
      expect(() => checkReviewed(result, pairs)).not.toThrow();
    }
  });

  it("keeps blocked evidence at its band with no review reason", () => {
    for (const reason of ["missing_proof", "incompatible"] as const) {
      expect(view(acceptOne("Unknown", reason).result, "p-1")).toEqual(["accepted", "Unknown", null]);
    }
  });

  it("sets no review reason on pairs that are not accepted, and revalidates the reason", () => {
    const pairs = chain();
    const result = replayReview(pairs, decide(decide([], pairs, "p-ab", "accept"), pairs, "p-uv", "reject"));
    expect(result.pairs.map(p => [p.pairId, p.reviewReason])).toEqual([
      ["p-ab", "reviewed_without_proof"], ["p-ac", null], ["p-bc", null], ["p-uv", null]]);
    const tamper: ((r: any) => void)[] = [
      r => { r.pairs[0].reviewReason = "reviewed_with_proof"; }, r => { r.pairs[0].reviewReason = null; },
      r => { r.pairs[3].reviewReason = "reviewed_without_proof"; }, r => { r.pairs[1].reviewReason = "proof"; },
    ];
    for (const patch of tamper) {
      const copy = structuredClone(result) as any;
      patch(copy);
      refused(() => checkReviewed(copy, pairs), "invalid_result");
    }
  });
});

describe("E3 r1 · an explicit rejection wins for its own pair inside a conflict", () => {
  it("gives a rejected or distinguished pair of a closed cluster band Unknown and still reports the conflict", () => {
    for (const verdict of ["reject", "distinguish"] as const) {
      const pairs = chain({ band: null, reason: "drift" });
      pairs[2] = pair("p-ac", ["X", "A"], ["Z", "C"], { band: "Verified", reason: "independent_proof" });
      let log = decide(decide([], pairs, "p-ab", "accept"), pairs, "p-bc", "accept");
      log = decide(log, pairs, "p-ac", verdict);
      const result = replayReview(pairs, log);
      expect(result.conflicts).toEqual([{ code: "conflicting_chain", members: [["X", "A"], ["Y", "B"], ["Z", "C"]],
        accepts: ["p-ab", "p-bc"], rejects: ["p-ac"] }]);
      expect(view(result, "p-ac")).toEqual(["conflict", "Unknown", null]);
      expect(view(result, "p-ab")).toEqual(["conflict", null, null]);
      expect(view(result, "p-bc")).toEqual(["conflict", "Tentative", null]);
      expect(() => checkReviewed(result, pairs)).not.toThrow();
      for (const band of ["Tentative", "Verified"] as const) {
        const copy = structuredClone(result);
        row(copy, "p-ac").band = band;
        refused(() => checkReviewed(copy, pairs), "invalid_result");
      }
      const unlisted = structuredClone(result) as any;
      unlisted.conflicts[0].rejects = "p-ac";
      refused(() => checkReviewed(unlisted, pairs), "invalid_result");
    }
  });
});
