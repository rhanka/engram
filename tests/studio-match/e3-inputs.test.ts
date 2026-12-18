import { describe, expect, it } from "vitest";
import { appendDecision, evidenceDigest, replayReview, type DecisionRecord, type ReviewPair } from "../../src/studio-match/review.js";
import { at, chain, decide, hostile, pair, record, refused } from "./e3-fixtures.js";

const good = pair("p-1", ["X", "a"], ["Y", "b"]);
const d = evidenceDigest(good);
const lone = "\ud800";

function withPair(patch: (p: any) => void): ReviewPair[] {
  const copy = structuredClone(good) as any;
  patch(copy);
  return [copy];
}

describe("E3 hostile inputs", () => {
  it("refuses hostile pairs with no partial result", () => {
    const bad: ((p: any) => void)[] = [
      p => { p.candidate = null; }, p => { p.sources = "XY"; }, p => { p.candidate.kind = "schema"; },
      p => { p.candidate.pairId = ""; }, p => { p.candidate.left = lone; }, p => { p.candidate.right = 3; },
      p => { p.candidate.reasons = "term"; }, p => { p.candidate.reasons = [" "]; },
      p => { p.sources = ["X"]; }, p => { p.sources = ["X", ""]; }, p => { p.sources = ["X", "X"]; },
      p => { p.score = Object.assign([], { rawScore: 1, contributions: null, fallbackRank: null }); }, p => { p.score.rawScore = NaN; }, p => { p.score.rawScore = "1"; },
      p => { p.score.fallbackRank = 1.5; }, p => { p.score.contributions = [1]; },
      p => { p.score.contributions.label = Infinity; }, p => { p.evidence = null; },
      p => { p.evidence.band = "Certain"; }, p => { p.evidence.probability = "0.6"; },
      p => { p.evidence.reason = ""; },
    ];
    for (const patch of bad) refused(() => replayReview(withPair(patch), []), "invalid_pairs");
    refused(() => replayReview(null as never, []), "invalid_pairs");
    refused(() => replayReview([null] as never, []), "invalid_pairs");
    refused(() => replayReview([{ ...good, ...hostile("__proto__") }], []), "invalid_pairs");
    refused(() => evidenceDigest({ ...good, sources: new Set(["X", "Y"]) } as never), "invalid_pairs");
    refused(() => replayReview([good, structuredClone(good)], []), "duplicate_pair");
    expect(replayReview(withPair(p => { p.score = { rawScore: null, contributions: null, fallbackRank: 2 }; }), [])
      .pairs[0]).toMatchObject({ status: "unreviewed", band: "Tentative" });
  });

  it("refuses malformed or out-of-order decision records", () => {
    const ok = record(1, "p-1", "accept", d);
    const decisions: [unknown, string][] = [
      [null, "invalid_decision"], [{ ...ok, extra: 1 }, "invalid_decision"], [{ ...ok, schema: "x/2" }, "invalid_decision"],
      [{ ...ok, verdict: "merge" }, "invalid_decision"], [{ ...ok, pairId: lone }, "invalid_decision"],
      [{ ...ok, evidenceDigest: d.toUpperCase() }, "invalid_decision"], [{ ...ok, reviewer: " " }, "invalid_decision"],
      [{ ...ok, reason: 7 }, "invalid_decision"], [{ ...ok, seq: 2 }, "invalid_sequence"],
      [{ ...ok, time: [at(1)] }, "invalid_decision"], [{ ...ok, time: "2026-12-18 10:00:01" }, "invalid_decision"],
      [{ ...ok, time: "2026-13-45T10:00:01Z" }, "invalid_decision"], [{ ...ok, undoes: 1 }, "invalid_decision"],
      [{ ...hostile("constructor"), ...ok }, "invalid_decision"],
    ];
    for (const [row, reason] of decisions) refused(() => replayReview([good], [row as never]), reason);
    refused(() => replayReview([good], "log" as never), "invalid_decision");
    const later = record(2, "p-1", "reject", d);
    refused(() => replayReview([good], [{ ...ok, time: at(3) }, later]), "invalid_sequence");
    expect(replayReview([good], [{ ...ok, time: "2026-12-18T10:00:01.5Z" }, { ...later, time: "2026-12-18T10:00:02Z" }])
      .pairs[0]).toMatchObject({ status: "rejected", decision: 2 });
    refused(() => replayReview([good], [ok, { ...later, undoes: null, verdict: "undo" }]), "invalid_decision");
  });

  it("refuses undo records that name no retractable decision", () => {
    const ok = record(1, "p-1", "accept", d), other = pair("p-2", ["X", "c"], ["Y", "e"]);
    const undo = (undoes: unknown, extra: object = {}) =>
      ({ ...record(2, "p-1", "undo", d, 1), undoes, ...extra }) as DecisionRecord;
    for (const undoes of [0, -1, 2, 3, 1.5, "1"]) refused(() => replayReview([good], [ok, undo(undoes)] as never), "invalid_undo");
    refused(() => replayReview([good, other], [ok, undo(1, { pairId: "p-2" })]), "invalid_undo");
    refused(() => replayReview([good], [ok, undo(1, { evidenceDigest: "b".repeat(64) })]), "invalid_undo");
    const twice = [ok, undo(1), { ...undo(1), seq: 3, time: at(3) }];
    refused(() => replayReview([good], twice), "invalid_undo");
    refused(() => replayReview([good], [ok, undo(1), { ...undo(2), seq: 3, time: at(3) }]), "invalid_undo");
    refused(() => replayReview([good], [ok, undo(5)]), "invalid_undo");
    refused(() => replayReview([good], [ok, undo(3), record(3, "p-1", "accept", d)]), "invalid_undo");
  });

  it("refuses a hostile log on the append path", () => {
    const pairs = chain(), log = decide([], pairs, "p-ab", "accept");
    const next = decide(log, pairs, "p-bc", "accept")[1]!;
    refused(() => appendDecision(new Set(log) as never, next, pairs), "invalid_decision");
    refused(() => appendDecision(log, { ...next, seq: 3 }, pairs), "invalid_sequence");
    refused(() => appendDecision(log, next, [null] as never), "invalid_pairs");
  });
});
