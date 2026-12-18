import { describe, expect, it } from "vitest";
import { replayReview, type ReviewedResult } from "../../src/studio-match/review.js";
import { chain, decide, pair } from "./e3-fixtures.js";

function view(result: ReviewedResult) {
  return Object.fromEntries(result.pairs.map(p => [p.pairId, [p.status, p.band, p.decision]]));
}

describe("E3 conflicting chains", () => {
  it("closes accept A~B, accept B~C, reject A~C as one conflict and applies none of it", () => {
    const pairs = chain();
    let log = decide([], pairs, "p-ab", "accept");
    log = decide(log, pairs, "p-bc", "accept");
    log = decide(log, pairs, "p-uv", "accept");
    log = decide(log, pairs, "p-ac", "reject");
    const result = replayReview(pairs, log);
    expect(result.conflicts).toEqual([{ code: "conflicting_chain", members: [["X", "A"], ["Y", "B"], ["Z", "C"]],
      accepts: ["p-ab", "p-bc"], rejects: ["p-ac"] }]);
    expect(view(result)).toEqual({ "p-ab": ["conflict", "Tentative", 1], "p-bc": ["conflict", "Tentative", 2],
      "p-ac": ["conflict", "Unknown", 4], "p-uv": ["accepted", "Supported", 3] });
    expect(result.aliases).toEqual([[["X", "U"], ["Y", "V"]]]);
    expect(result.stale).toEqual([]);
  });

  it("implies nothing inside a closed conflict", () => {
    const pairs = [...chain(), pair("p-cd", ["Z", "C"], ["W", "D"]), pair("p-ad", ["X", "A"], ["W", "D"])];
    let log = decide(decide([], pairs, "p-ab", "accept"), pairs, "p-bc", "accept");
    log = decide(decide(log, pairs, "p-cd", "accept"), pairs, "p-ac", "reject");
    const result = replayReview(pairs, log);
    expect(view(result)["p-ad"]).toEqual(["unreviewed", "Tentative", null]);
    expect(result.conflicts).toEqual([{ code: "conflicting_chain", accepts: ["p-ab", "p-bc", "p-cd"], rejects: ["p-ac"],
      members: [["W", "D"], ["X", "A"], ["Y", "B"], ["Z", "C"]] }]);
  });

  it("treats a distinction as a cannot-link and keeps a withheld band withheld", () => {
    const pairs = chain({ band: null, reason: "insufficient_data" });
    let log = decide([], pairs, "p-ac", "distinguish");
    log = decide(log, pairs, "p-ab", "accept");
    log = decide(log, pairs, "p-bc", "accept");
    const result = replayReview(pairs, log);
    expect(result.conflicts).toEqual([{ code: "conflicting_chain", members: [["X", "A"], ["Y", "B"], ["Z", "C"]],
      accepts: ["p-ab", "p-bc"], rejects: ["p-ac"] }]);
    expect(view(result)["p-ab"]).toEqual(["conflict", null, 2]);
    expect(view(result)["p-ac"]).toEqual(["conflict", "Unknown", 1]);
  });

  it("closes accepted equivalences transitively and implies the closing pair up to Supported", () => {
    const pairs = chain();
    const result = replayReview(pairs, decide(decide([], pairs, "p-ab", "accept"), pairs, "p-bc", "accept"));
    expect(view(result)).toEqual({ "p-ab": ["accepted", "Supported", 1], "p-bc": ["accepted", "Supported", 2],
      "p-ac": ["implied", "Supported", null], "p-uv": ["unreviewed", "Supported", null] });
    expect(result.aliases).toEqual([[["X", "A"], ["Y", "B"], ["Z", "C"]]]);
    expect(result.conflicts).toEqual([]);
  });

  it("never propagates a rejection and never closes accepted links", () => {
    const pairs = chain();
    const result = replayReview(pairs, decide(decide([], pairs, "p-ab", "accept"), pairs, "p-bc", "reject"));
    expect(view(result)["p-ac"]).toEqual(["unreviewed", "Tentative", null]);
    expect(view(result)["p-bc"]).toEqual(["rejected", "Unknown", 2]);
    expect(result.aliases).toEqual([[["X", "A"], ["Y", "B"]]]);

    const links = [pair("l-1", ["X", "r1"], ["Y", "g1"], { kind: "link" }),
      pair("l-2", ["Y", "g1"], ["Z", "h1"], { kind: "link" }), pair("l-3", ["X", "r1"], ["Z", "h1"], { kind: "link" })];
    const accepted = decide(decide([], links, "l-1", "accept"), links, "l-2", "accept");
    expect(view(replayReview(links, accepted))["l-3"]).toEqual(["unreviewed", "Tentative", null]);
    const withReject = replayReview(links, decide(accepted, links, "l-3", "reject"));
    expect(withReject.conflicts).toEqual([]);
    expect(withReject.aliases).toEqual([]);
    expect(view(withReject)).toEqual({ "l-1": ["accepted", "Supported", 1], "l-2": ["accepted", "Supported", 2],
      "l-3": ["rejected", "Unknown", 3] });
  });

  it("keeps an accept on blocked evidence at its band and out of any chain", () => {
    for (const reason of ["missing_proof", "incompatible"] as const) {
      const pairs = chain({ band: "Unknown", reason });
      let log = decide([], pairs, "p-ab", "accept");
      log = decide(log, pairs, "p-bc", "accept");
      log = decide(log, pairs, "p-ac", "reject");
      const result = replayReview(pairs, log);
      expect(result.conflicts).toEqual([]);
      expect(view(result)).toEqual({ "p-ab": ["accepted", "Unknown", 1], "p-bc": ["accepted", "Supported", 2],
        "p-ac": ["rejected", "Unknown", 3], "p-uv": ["unreviewed", "Supported", null] });
      expect(result.aliases).toEqual([[["Y", "B"], ["Z", "C"]]]);
    }
  });

  it("keeps a closing pair with blocked evidence at its band and independent proof above Supported", () => {
    const pairs = chain();
    pairs[2] = pair("p-ac", ["X", "A"], ["Z", "C"], { band: "Unknown", reason: "incompatible" });
    pairs[3] = pair("p-uv", ["X", "U"], ["Y", "V"], { band: "Verified", reason: "independent_proof" });
    pairs.push(pair("p-vw", ["Y", "V"], ["Z", "W"]), pair("p-uw", ["X", "U"], ["Z", "W"], { band: "Verified" }));
    let log = decide(decide([], pairs, "p-ab", "accept"), pairs, "p-bc", "accept");
    log = decide(decide(log, pairs, "p-uv", "accept"), pairs, "p-vw", "accept");
    const result = view(replayReview(pairs, log));
    expect(result["p-ac"]).toEqual(["implied", "Unknown", null]);
    expect(result["p-uw"]).toEqual(["implied", "Verified", null]);
  });
});

describe("E3 long chains", () => {
  it("closes a long accepted chain unioned against its order with one rejection", () => {
    const n = 400, id = (i: number) => `m${String(i).padStart(4, "0")}`;
    const links = Array.from({ length: n - 1 }, (_, i) => pair(`c-${id(i)}`, [`S${i}`, id(i)], [`S${i + 1}`, id(i + 1)]));
    const pairs = [...links, pair("c-close", ["S0", id(0)], [`S${n - 1}`, id(n - 1)])];
    let log = [...links].reverse().reduce((acc, p) => decide(acc, pairs, p.candidate.pairId, "accept"), [] as never[]);
    expect(replayReview(pairs, log).aliases).toHaveLength(1);
    log = decide(log, pairs, "c-close", "reject");
    const result = replayReview(pairs, log);
    expect(result.conflicts).toHaveLength(1);
    expect(result.conflicts[0]!.members).toHaveLength(n);
    expect(result.conflicts[0]!.accepts).toHaveLength(n - 1);
    expect(result.aliases).toEqual([]);
  });
});
