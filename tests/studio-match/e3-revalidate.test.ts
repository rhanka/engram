import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkReviewed, replayReview, type ReviewedResult } from "../../src/studio-match/review.js";
import { chain, decide, pair, refused } from "./e3-fixtures.js";

function reviewed() {
  const pairs = chain();
  let log = decide(decide([], pairs, "p-ab", "accept"), pairs, "p-bc", "accept");
  log = decide(decide(log, pairs, "p-uv", "reject"), pairs, "p-uv", "undo", 3);
  return { pairs, result: replayReview(pairs, log) };
}

describe("E3 revalidation", () => {
  it("passes the same validators for an unreviewed and a reviewed result", () => {
    const { pairs, result } = reviewed();
    expect(() => checkReviewed(replayReview(pairs, []), pairs)).not.toThrow();
    expect(() => checkReviewed(result, pairs)).not.toThrow();
    expect(() => checkReviewed(structuredClone(result), pairs)).not.toThrow();
    const conflicted = replayReview(pairs, decide(decide(decide([], pairs, "p-ab", "accept"), pairs, "p-bc", "accept"),
      pairs, "p-ac", "reject"));
    expect(() => checkReviewed(conflicted, pairs)).not.toThrow();
  });

  it("refuses a tampered result", () => {
    const { pairs, result } = reviewed();
    const tamper: ((r: any) => void)[] = [
      r => { r.schema = "studio.match-review/0"; }, r => { r.decisionDigest = "x"; }, r => { r.decisionDigest = ["a".repeat(64)]; },
      r => { r.pairs = r.pairs.slice(1); }, r => { r.pairs = {}; }, r => { r.pairs = Object.assign([...r.pairs], { extra: 1 }); }, r => { r.pairs.reverse(); },
      r => { r.pairs[0] = null; }, r => { r.pairs[0].pairId = "p-zz"; },
      r => { r.pairs[0].evidenceDigest = "c".repeat(64); }, r => { r.pairs[0].kind = "link"; },
      r => { r.pairs[0].evidence.band = "Verified"; }, r => { r.pairs[0].evidence.extra = 1; },
      r => { r.pairs[0].status = "merged"; },
      r => { r.pairs[0].status = "merged"; r.pairs[0].band = "Supported"; }, r => { r.pairs[0].decision = null; }, r => { r.pairs[1].decision = 2; },
      r => { r.pairs[0].band = "Certain"; }, r => { r.pairs[1].band = "Verified"; },
      r => { r.pairs[3].band = "Tentative"; }, r => { r.pairs[3].band = null; },
      r => { r.aliases = null; }, r => { r.conflicts = {}; }, r => { r.conflicts = [null]; },
      r => { r.conflicts = [{ members: "X" }]; }, r => { r.aliases.push("X"); },
      r => { r.aliases.push([["X", "A"]]); }, r => { r.aliases[0].push(["X", "A"]); },
      r => { r.conflicts = [{ code: "conflicting_chain", members: [["Y", "B"]], accepts: [], rejects: [] }]; },
    ];
    for (const patch of tamper) {
      const copy = structuredClone(result) as any;
      patch(copy);
      refused(() => checkReviewed(copy as ReviewedResult, pairs), "invalid_result");
    }
    refused(() => checkReviewed(null as never, pairs), "invalid_result");
    refused(() => checkReviewed(result, [null] as never), "invalid_pairs");
  });

  it("lets a reviewed band sit below its ceiling but never above it", () => {
    const { pairs, result } = reviewed();
    const lower = structuredClone(result);
    lower.pairs[0]!.band = "Supported";
    expect(lower.pairs[0]!.status).toBe("accepted");
    expect(() => checkReviewed(lower, pairs)).not.toThrow();
  });
});

const togafManifest = "profiles/togaf/0.1.0/manifest.json";
const togafReason = "TOGAF profile 0.1.0 is not on this base (src/togaf and profiles/togaf/0.1.0 absent); "
  + "cases run once the proposed profile PR is merged";
const togaf = existsSync("src/togaf") && existsSync(togafManifest);
describe.skipIf(!togaf)(`E3 review replay gated on TOGAF profile 0.1.0${togaf ? "" : ` (skipped: ${togafReason})`}`, () => {
  it("binds decisions to the pinned profile so a new profile pin makes them stale", () => {
    const manifest = JSON.parse(readFileSync(togafManifest, "utf8"));
    expect(manifest.profile).toBe("togaf@0.1.0");
    // The comparison sources carry the profile pin, so the evidence digest covers it.
    const pinned = (digest: string) => [pair("t-1", [`baseline|togaf@0.1.0|${digest}`, "app-1"],
      [`target|togaf@0.1.0|${digest}`, "app-9"])];
    const now = pinned(manifest.bundleDigest), before = pinned("0".repeat(64));
    const log = decide([], before, "t-1", "accept");
    expect(replayReview(now, log).pairs[0]).toMatchObject({ status: "stale", band: "Tentative", decision: 1 });
    expect(replayReview(before, log).pairs[0]).toMatchObject({ status: "accepted", band: "Verified" });
  });
});
