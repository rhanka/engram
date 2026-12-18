import { describe, expect, it } from "vitest";
import { checkReviewed, replayReview, type ReviewedResult, type ReviewPair } from "../../src/studio-match/review.js";
import { chain, decide, pair, record, refused } from "./e3-fixtures.js";

function conflicted() {
  const pairs = chain();
  const log = decide(decide(decide([], pairs, "p-ab", "accept"), pairs, "p-bc", "accept"), pairs, "p-ac", "reject");
  return { pairs, log, result: replayReview(pairs, log) };
}

function refusedEach(result: ReviewedResult, pairs: ReviewPair[], patches: ((r: any) => void)[]) {
  for (const patch of patches) {
    const copy = structuredClone(result) as any;
    patch(copy);
    refused(() => checkReviewed(copy, pairs), "invalid_result");
  }
}

const forgeImplied = (id: string) => (r: any) => {
  const row = r.pairs.find((p: any) => p.pairId === id);
  Object.assign(row, { status: "implied", band: "Supported", decision: null, reviewReason: null });
};

describe("E3 r2 · checkReviewed recomputes instead of trusting", () => {
  it("refuses a forged implied status on entities, links and pairs outside a shared cluster", () => {
    const pairs = [...chain(), pair("l-1", ["X", "A"], ["Y", "B"], { kind: "link" })];
    refusedEach(replayReview(pairs, []), pairs, [forgeImplied("p-ab"), forgeImplied("l-1"),
      r => { forgeImplied("p-uv")(r); r.pairs.find((p: any) => p.pairId === "p-uv").band = "Tentative"; }]);
    const log = decide([], pairs, "p-ab", "accept");
    refusedEach(replayReview(pairs, log), pairs, [forgeImplied("p-ac"), forgeImplied("l-1"), forgeImplied("p-uv")]);
    for (const band of [null, "Unknown"] as const) {
      const low = [pair("p-1", ["X", "a"], ["Y", "b"], { band }), pair("l-2", ["X", "a"], ["Y", "b"], { kind: "link", band })];
      refusedEach(replayReview(low, []), low, [forgeImplied("p-1"), forgeImplied("l-2")]);
    }
  });

  it("refuses dropped conflicts or rejects that would lift a conflict reject above Unknown", () => {
    const { pairs, result } = conflicted();
    expect(result.pairs.find(p => p.pairId === "p-ac")).toMatchObject({ status: "conflict", band: "Unknown" });
    const ac = (r: any) => r.pairs.find((p: any) => p.pairId === "p-ac");
    refusedEach(result, pairs, [
      r => { r.conflicts = []; ac(r).band = "Tentative"; },
      r => { r.conflicts[0].rejects = []; ac(r).band = "Tentative"; },
      r => { r.conflicts = []; }, r => { r.conflicts[0].rejects = []; },
      r => { r.conflicts[0].accepts = ["p-ab"]; }, r => { r.conflicts[0].code = "other"; },
      r => { r.conflicts[0].members.pop(); }, r => { r.conflicts.push(structuredClone(r.conflicts[0])); },
      r => { r.conflicts[0].rejects = "p-ac"; }, r => { r.conflicts[0].accepts = null; },
    ]);
  });

  it("refuses malformed decision, stale and orphan entries", () => {
    const { pairs, result } = conflicted();
    refusedEach(result, pairs, [
      r => { r.stale = null; }, r => { delete r.stale; }, r => { r.pairs[0].decision = "bad"; },
      r => { r.pairs[0].decision = 0; }, r => { r.pairs[0].decision = 1.5; }, r => { r.pairs[0].decision = r.pairs[1].decision; },
      r => { r.orphaned = [{ status: "orphaned", seq: "bad", pairId: "p-nope", decided: "not-hex" }]; },
      r => { r.orphaned = [{ status: "orphaned", seq: 9, pairId: "p-nope", decided: "not-hex" }]; },
      r => { r.orphaned = [{ status: "orphaned", seq: 1, pairId: "p-nope", decided: "a".repeat(64) }]; },
      r => { r.stale = [{ seq: 9, pairId: "p-uv", decided: "a".repeat(64), current: r.pairs[3].evidenceDigest }]; },
      r => { r.extra = 1; },
    ]);
    const now = chain({ band: "Verified" }), stale = replayReview(now, decide([], chain(), "p-ab", "accept"));
    expect(stale.stale).toHaveLength(1);
    expect(() => checkReviewed(stale, now)).not.toThrow();
    refusedEach(stale, now, [
      r => { r.stale = []; }, r => { r.stale[0].seq = 2; }, r => { r.stale[0].decided = r.stale[0].current; },
      r => { r.stale[0].current = "b".repeat(64); }, r => { r.stale[0].extra = 1; }, r => { r.stale[0].decided = "x"; },
      r => { r.pairs[0].status = "accepted"; r.pairs[0].reviewReason = "reviewed_with_proof"; r.stale = []; },
    ]);
  });

  it("accepts orphans with a well-formed seq and digest", () => {
    const pairs = chain(), d = "a".repeat(64);
    const result = replayReview(pairs, [record(1, "p-z", "accept", d), record(2, "p-y", "reject", d)]);
    expect(() => checkReviewed(result, pairs)).not.toThrow();
    refusedEach(result, pairs, [r => { r.orphaned[0].seq = 2; }, r => { r.orphaned.pop(); r.orphaned[0].seq = 1.5; },
      r => { r.orphaned[1].pairId = "p-z"; }, r => { r.orphaned[0].extra = 1; }]);
  });

  it("replays and compares canonical bytes when the log is supplied", () => {
    const { pairs, log, result } = conflicted();
    expect(() => checkReviewed(result, pairs, log)).not.toThrow();
    expect(() => checkReviewed(structuredClone(result), pairs, log)).not.toThrow();
    expect(() => checkReviewed(replayReview(pairs, log.slice(0, 2)), pairs)).not.toThrow();
    refused(() => checkReviewed(replayReview(pairs, log.slice(0, 2)), pairs, log), "invalid_result");
    const accepted = replayReview(pairs, log.slice(0, 1)), dropped = structuredClone(accepted) as any;
    Object.assign(dropped.pairs[0], { status: "unreviewed", decision: null, band: "Supported", reviewReason: null });
    dropped.aliases = [];
    expect(() => checkReviewed(dropped, pairs)).not.toThrow();
    refused(() => checkReviewed(dropped, pairs, log.slice(0, 1)), "invalid_result");
    const low = structuredClone(accepted);
    low.pairs[0]!.band = "Tentative";
    refused(() => checkReviewed(low, pairs, log.slice(0, 1)), "invalid_result");
    refused(() => checkReviewed(result, pairs, [null] as never), "invalid_decision");
  });
});
