import { describe, expect, it } from "vitest";
import { blockCandidates } from "../../src/studio-match/index.js";
import { scoreComparison } from "../../src/studio-match/scoring.js";
import { replayReview, verdicts, type ReviewPair } from "../../src/studio-match/review.js";
import { model } from "./e2-fixtures.js";
import { parallel, policy } from "./fixtures.js";
import { decide } from "./e3-fixtures.js";

/** E1 candidates of the four parallel alternatives R3/R8 × G7/G9, with E2 fallback scores. */
function parallelPairs(): ReviewPair[] {
  const { a, b } = parallel();
  return blockCandidates(a, b, policy).pairs.map(candidate => ({
    candidate, sources: ["A", "B"] as const,
    score: scoreComparison(candidate, null, { ...model, kind: candidate.kind }),
    evidence: candidate.kind === "link"
      ? { band: "Tentative" as const, probability: null, reason: "competitor" as const }
      : { band: "Supported" as const, probability: null, reason: "independent_proof" as const },
  }));
}

describe("E3 evidence isolation", () => {
  it("changes only the decided pair, whatever the verdict", () => {
    const pairs = parallelPairs();
    expect(pairs.map(p => [p.candidate.left, p.candidate.right]).sort()).toEqual([
      ["B1", "B2"], ["R3", "G7"], ["R3", "G9"], ["R8", "G7"], ["R8", "G9"], ["S1", "S2"]]);
    const base = replayReview(pairs, []);
    expect(base.pairs.map(p => [p.status, p.band, p.decision]).sort()).toEqual([
      ["unreviewed", "Supported", null], ["unreviewed", "Supported", null], ["unreviewed", "Tentative", null],
      ["unreviewed", "Tentative", null], ["unreviewed", "Tentative", null], ["unreviewed", "Tentative", null]]);
    // Entities carry approved-rule proof (Verified on accept); links have none (Supported on accept).
    const statuses = (kind: string) => ({ accept: ["accepted", kind === "entity" ? "Verified" : "Supported"],
      reject: ["rejected", "Unknown"], distinguish: ["distinguished", "Unknown"] }) as const;
    for (const target of pairs) {
      for (const verdict of verdicts.filter(v => v !== "undo")) {
        const result = replayReview(pairs, decide([], pairs, target.candidate.pairId, verdict));
        result.pairs.forEach((row, i) => {
          if (row.pairId === target.candidate.pairId) {
            expect([row.status, row.band, row.decision]).toEqual([...statuses(target.candidate.kind)[verdict], 1]);
          } else {
            expect(row).toEqual(base.pairs[i]);
          }
          expect(row.evidence).toEqual(pairs.find(p => p.candidate.pairId === row.pairId)!.evidence);
        });
      }
    }
  });

  it("resolves the four parallel alternatives only by documented decisions", () => {
    const pairs = parallelPairs();
    const id = (l: string, r: string) => pairs.find(p => p.candidate.left === l && p.candidate.right === r)!
      .candidate.pairId;
    let log = decide([], pairs, id("R3", "G9"), "distinguish");
    log = decide(log, pairs, id("R3", "G7"), "accept");
    const result = replayReview(pairs, log);
    const byIds = Object.fromEntries(pairs.map(p => {
      const row = result.pairs.find(r => r.pairId === p.candidate.pairId)!;
      return [`${p.candidate.left}~${p.candidate.right}`, [row.status, row.band]];
    }));
    expect(byIds).toEqual({
      "B1~B2": ["unreviewed", "Supported"], "S1~S2": ["unreviewed", "Supported"],
      "R3~G7": ["accepted", "Supported"], "R3~G9": ["distinguished", "Unknown"],
      "R8~G7": ["unreviewed", "Tentative"], "R8~G9": ["unreviewed", "Tentative"],
    });
    expect(result.aliases).toEqual([]);
  });

  it("does not let an input object mutate the reviewed evidence", () => {
    const pairs = parallelPairs(), result = replayReview(pairs, []);
    expect(result.pairs[0]!.evidence).not.toBe(pairs.find(p => p.candidate.pairId === result.pairs[0]!.pairId)!.evidence);
  });
});
