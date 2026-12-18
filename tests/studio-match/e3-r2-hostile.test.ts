import { describe, expect, it } from "vitest";
import {
  appendDecision, checkReviewed, evidenceDigest, replayReview, type DecisionRecord, type ReviewPair,
} from "../../src/studio-match/review.js";
import { ReviewRefusal, refuseOnly } from "../../src/studio-match/review-types.js";
import { chain, decide, pair, record, refused } from "./e3-fixtures.js";

const good = pair("p-1", ["X", "a"], ["Y", "b"]);
const d = evidenceDigest(good);
const ok = record(1, "p-1", "accept", d);
const sym = Symbol("x");

function withPair(patch: (p: any) => void): ReviewPair[] {
  const copy = structuredClone(good) as any;
  patch(copy);
  return [copy];
}

describe("E3 r2 · hostile inputs refuse with a closed ReviewRefusal", () => {
  it("refuses a sparse log on replay and append", () => {
    refused(() => replayReview([good], Object.assign([], { length: 1 })), "invalid_decision");
    refused(() => replayReview([good], Object.assign([ok], { length: 2 })), "invalid_decision");
    refused(() => appendDecision(Object.assign([], { length: 1 }), ok, [good]), "invalid_decision");
    refused(() => replayReview(Object.assign([], { length: 1 }), []), "invalid_pairs");
  });

  it("refuses sparse reasons or sources, ill-formed or Symbol keys in pairs", () => {
    const bad: ((p: any) => void)[] = [
      p => { p.candidate.reasons = new Array(1); }, p => { p.sources = ["X", ,]; },
      p => { p.score.contributions = { "\ud800": 1 }; }, p => { p.score.contributions[sym] = 1; },
      p => { p.pins = { model: "m", [sym]: 1 }; }, p => { p.evidence[sym] = 1; },
      p => { p.evidence.extra = undefined; }, p => { p.evidence.extra = () => 1; },
    ];
    for (const patch of bad) {
      refused(() => replayReview(withPair(patch), []), "invalid_pairs");
      refused(() => evidenceDigest(withPair(patch)[0]!), "invalid_pairs");
      refused(() => checkReviewed(replayReview([good], []), withPair(patch)), "invalid_pairs");
    }
  });

  it("refuses Symbol keys on a decision record", () => {
    refused(() => replayReview([good], [{ ...ok, [sym]: 1 } as DecisionRecord]), "invalid_decision");
    refused(() => appendDecision([], { ...ok, [sym]: 1 } as DecisionRecord, [good]), "invalid_decision");
  });

  it("refuses unserializable or trapped values in a result", () => {
    const pairs = chain(), log = decide(decide(decide([], pairs, "p-ab", "accept"), pairs, "p-bc", "accept"), pairs, "p-ac", "reject");
    const result = replayReview(pairs, log), ok2 = replayReview(pairs, log.slice(0, 1));
    const cyc: unknown[] = [];
    cyc.push(cyc);
    const patches: [typeof result, (r: any) => void][] = [
      [result, r => { r.conflicts[0].members = [1n]; }],
      [result, r => { r.conflicts[0].members = [["X", 1n]]; }],
      [ok2, r => { r.aliases = [[cyc]]; }], [ok2, r => { r.aliases[0][0] = ["X", "\udc00"]; }],
      [ok2, r => { r.pairs[0].evidence = new Proxy({}, { get() { throw new Error("boom"); } }); }],
      [ok2, r => { r.pairs[0].evidence = new Proxy({ ...r.pairs[0].evidence }, { get() { throw new Error("boom"); } }); }],
      [ok2, r => { Object.defineProperty(r.pairs[0], "band", { get() { throw new Error("boom"); }, enumerable: true }); }],
      [ok2, r => { r.pairs[0][sym] = 1; }], [ok2, r => { r.pairs = Object.assign([], { length: 4 }); }],
      [ok2, r => { r.pairs[0].decision = 1n; }],
    ];
    for (const [base, patch] of patches) {
      const copy = structuredClone(base) as any;
      patch(copy);
      refused(() => checkReviewed(copy, pairs), "invalid_result");
    }
    const trap = new Proxy({}, { get() { throw new Error("boom"); }, getPrototypeOf() { throw new Error("boom"); } });
    refused(() => checkReviewed(trap as never, pairs), "invalid_result");
  });

  it("maps an unexpected throw from any entry point to a closed internal code", () => {
    const trap = new Proxy([], { getPrototypeOf() { throw new Error("boom"); } });
    for (const run of [() => replayReview(trap as never, []), () => replayReview([good], trap as never),
      () => appendDecision(trap as never, ok, [good]), () => evidenceDigest(trap as never),
      () => checkReviewed(replayReview([good], []), [good], trap as never)]) {
      let caught: any;
      try { run(); } catch (error) { caught = error; }
      expect(caught?.constructor?.name).toBe("ReviewRefusal");
      expect(["internal_error", "invalid_pairs", "invalid_decision", "invalid_result"]).toContain(caught.reason);
    }
  });
});

describe("E3 r2 · ordering is by seq; timestamps are informative", () => {
  it("applies decisions by seq whatever their sub-millisecond digits say", () => {
    const later = { ...record(2, "p-1", "reject", d) };
    const log = [{ ...ok, time: "2026-12-18T10:00:01.0009Z" }, { ...later, time: "2026-12-18T10:00:01.0001Z" }];
    expect(replayReview([good], log).pairs[0]).toMatchObject({ status: "rejected", decision: 2 });
    const same = [{ ...ok, time: "2026-12-18T10:00:01Z" }, { ...later, time: "2026-12-18T10:00:01Z" }];
    expect(replayReview([good], same).pairs[0]).toMatchObject({ status: "rejected", decision: 2 });
    const swapped = [{ ...ok, pairId: "p-1", verdict: "reject" as const }, { ...later, verdict: "accept" as const }];
    expect(replayReview([good], swapped.map((row, i) => ({ ...row, time: same[i]!.time }))).pairs[0])
      .toMatchObject({ status: "accepted", decision: 2 });
    expect(replayReview([good], log).decisionDigest).not.toBe(replayReview([good], same).decisionDigest);
  });
});

describe("E3 r2 · entry point wrapper", () => {
  it("lets a ReviewRefusal through and turns any other throw into the closed fallback code", () => {
    refused(refuseOnly(() => { throw new TypeError("boom"); }), "internal_error");
    refused(refuseOnly(() => { throw new RangeError("deep"); }, "invalid_result"), "invalid_result");
    refused(refuseOnly(() => { throw new ReviewRefusal("invalid_undo"); }), "invalid_undo");
    expect(refuseOnly((x: number) => x + 1)(1)).toBe(2);
    const proxied = new Proxy(replayReview([good], [ok]), {});
    refused(() => checkReviewed(proxied, [good], [ok]), "invalid_result");
    expect(() => checkReviewed(replayReview([good], [ok]), [good], [ok])).not.toThrow();
  });
});
