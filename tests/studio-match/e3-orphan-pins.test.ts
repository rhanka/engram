import { describe, expect, it } from "vitest";
import { appendDecision, checkReviewed, evidenceDigest, replayReview } from "../../src/studio-match/review.js";
import { at, chain, decide, pair, record, refused } from "./e3-fixtures.js";

describe("E3 r1 · orphaned decisions", () => {
  it("replays a log whose pair vanished after re-blocking and reports it as orphaned, not stale", () => {
    const before = [...chain(), pair("p-gone", ["X", "G"], ["Y", "H"])], now = chain();
    let log = decide(decide([], before, "p-gone", "accept"), before, "p-ab", "accept");
    log = decide(log, before, "p-bc", "reject");
    const result = replayReview(now, log);
    expect(result.orphaned).toEqual([
      { status: "orphaned", seq: 1, pairId: "p-gone", decided: evidenceDigest(before[4]!) }]);
    expect(result.stale).toEqual([]);
    expect(result.pairs.map(p => p.pairId)).toEqual(["p-ab", "p-ac", "p-bc", "p-uv"]);
    expect(result.pairs.map(p => p.status)).toEqual(["accepted", "unreviewed", "rejected", "unreviewed"]);
    expect(result.aliases).toEqual([[["X", "A"], ["Y", "B"]]]);
    expect(() => checkReviewed(result, now)).not.toThrow();
  });

  it("cannot tell a typo from a vanished pair at replay, while the append path refuses unknown pair ids", () => {
    const pairs = chain(), typo = record(1, "p-abx", "accept", evidenceDigest(pairs[0]!));
    expect(replayReview(pairs, [typo]).orphaned).toEqual([
      { status: "orphaned", seq: 1, pairId: "p-abx", decided: typo.evidenceDigest }]);
    refused(() => appendDecision([], typo, pairs), "stale_decision",
      { stale: [{ seq: 1, pairId: "p-abx", decided: typo.evidenceDigest, current: null }] });
  });

  it("drops an undone orphan, sorts orphans by seq and revalidates the orphan list", () => {
    const pairs = chain(), d = "a".repeat(64);
    const log = [record(1, "p-z", "accept", d), record(2, "p-y", "reject", d), record(3, "p-z", "undo", d, 1)];
    const result = replayReview(pairs, log);
    expect(result.orphaned).toEqual([{ status: "orphaned", seq: 2, pairId: "p-y", decided: d }]);
    const tamper: ((r: any) => void)[] = [
      r => { r.orphaned = null; }, r => { r.orphaned = [null]; }, r => { r.orphaned[0].status = "stale"; },
      r => { r.orphaned[0].pairId = "p-ab"; }, r => { delete r.orphaned; },
    ];
    for (const patch of tamper) {
      const copy = structuredClone(result) as any;
      patch(copy);
      refused(() => checkReviewed(copy, pairs), "invalid_result");
    }
  });
});

describe("E3 r1 · evidence pins", () => {
  it("leaves the digest unchanged without pins and binds it to every supplied pin", () => {
    const base = pair("p-1", ["X", "a"], ["Y", "b"]);
    expect(evidenceDigest({ ...base, pins: {} })).toBe(evidenceDigest(base));
    const pinned = { model: "m-1", profile: "prof-1", thresholds: "t-1" };
    const digest = evidenceDigest({ ...base, pins: pinned });
    expect(digest).not.toBe(evidenceDigest(base));
    for (const key of ["model", "profile", "thresholds"] as const) {
      expect(evidenceDigest({ ...base, pins: { ...pinned, [key]: "other" } })).not.toBe(digest);
    }
  });

  it("makes a decision stale after recalibration with the same band and probability but a new model pin", () => {
    const before = [pair("p-1", ["X", "a"], ["Y", "b"], { pins: { model: "model-v1" } })];
    const now = [pair("p-1", ["X", "a"], ["Y", "b"], { pins: { model: "model-v2" } })];
    expect(now[0]!.evidence).toEqual(before[0]!.evidence);
    const log = decide([], before, "p-1", "accept");
    const result = replayReview(now, log);
    expect(result.pairs[0]).toMatchObject({ status: "stale", band: "Tentative", decision: 1 });
    expect(result.stale).toEqual([{ seq: 1, pairId: "p-1", decided: evidenceDigest(before[0]!),
      current: evidenceDigest(now[0]!) }]);
    expect(replayReview(before, log).pairs[0]).toMatchObject({ status: "accepted", band: "Supported" });
  });

  it("refuses malformed pins", () => {
    const base = pair("p-1", ["X", "a"], ["Y", "b"]);
    for (const pins of [null, "m", [], { model: 1 }, { model: " " }, { model: "\ud800" }, { seed: "s" },
      JSON.parse('{"__proto__":"x"}')]) {
      refused(() => evidenceDigest({ ...base, pins } as never), "invalid_pairs");
    }
  });
});

describe("E3 r1 · impossible timestamps", () => {
  it("refuses calendar dates and hours that do not round-trip", () => {
    const good = pair("p-1", ["X", "a"], ["Y", "b"]), ok = record(1, "p-1", "accept", evidenceDigest(good));
    for (const time of ["2026-02-30T10:00:00Z", "2026-12-18T24:00:00Z", "2026-02-29T10:00:00Z",
      "2026-04-31T10:00:00.5Z", "2026-12-18T10:60:00Z", "2026-12-18T10:00:60Z", "2026-00-10T10:00:00Z"]) {
      refused(() => replayReview([good], [{ ...ok, time }]), "invalid_decision");
    }
    for (const time of ["2028-02-29T23:59:59Z", "2026-12-18T00:00:00.123456789Z", at(1)]) {
      expect(replayReview([good], [{ ...ok, time }]).pairs[0]).toMatchObject({ status: "accepted" });
    }
  });
});
