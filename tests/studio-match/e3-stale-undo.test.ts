import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { appendDecision, evidenceDigest, replayReview } from "../../src/studio-match/review.js";
import { chain, decide, pair, record, refused } from "./e3-fixtures.js";

const sha = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
const strip = ({ decisionDigest, ...rest }: { decisionDigest: string }) => rest;

describe("E3 stale decisions and undo", () => {
  it("reports a decision on changed evidence as stale, a vanished pair as orphaned, and applies neither", () => {
    const before = chain(), now = chain({ band: "Tentative" });
    const old = evidenceDigest(before[0]!), current = evidenceDigest(now[0]!);
    expect(old).not.toBe(current);
    let log = decide([], before, "p-ab", "accept");
    log = [...log, record(2, "p-gone", "reject", "a".repeat(64))];
    const result = replayReview(now, log);
    expect(result.stale).toEqual([{ seq: 1, pairId: "p-ab", decided: old, current }]);
    expect(result.orphaned).toEqual([{ status: "orphaned", seq: 2, pairId: "p-gone", decided: "a".repeat(64) }]);
    expect(result.pairs[0]).toMatchObject({ pairId: "p-ab", status: "stale", band: "Tentative", decision: 1 });
    expect(result.aliases).toEqual([]);
  });

  it("does not fall back to an earlier fresh decision superseded by a stale one", () => {
    const pairs = chain(), old = evidenceDigest(chain({ band: "Verified" })[0]!);
    const log = [...decide([], pairs, "p-ab", "accept"), record(2, "p-ab", "reject", old)];
    const result = replayReview(pairs, log);
    expect(result.pairs[0]).toMatchObject({ status: "stale", band: "Supported", decision: 2 });
    expect(result.stale).toEqual([{ seq: 2, pairId: "p-ab", decided: old, current: evidenceDigest(pairs[0]!) }]);
  });

  it("refuses a stale submission on the append path and never modifies the log", () => {
    const pairs = chain(), log = Object.freeze(decide([], pairs, "p-bc", "accept"));
    const old = evidenceDigest(chain({ band: "Verified" })[0]!), current = evidenceDigest(pairs[0]!);
    refused(() => appendDecision(log, record(2, "p-ab", "accept", old), pairs), "stale_decision",
      { stale: [{ seq: 2, pairId: "p-ab", decided: old, current }] });
    refused(() => appendDecision(log, record(2, "p-none", "accept", old), pairs), "stale_decision",
      { stale: [{ seq: 2, pairId: "p-none", decided: old, current: null }] });
    const next = appendDecision(log, record(2, "p-ab", "accept", current), pairs);
    expect(next).toEqual([log[0], record(2, "p-ab", "accept", current)]);
    expect(Object.isFrozen(next)).toBe(true);
    expect(log).toHaveLength(1);
    const staleLog = [record(1, "p-ab", "accept", old)];
    expect(appendDecision(staleLog, record(2, "p-ab", "undo", old, 1), pairs)).toHaveLength(2);
  });

  it("restores the prior state exactly on undo", () => {
    const pairs = chain();
    const accepted = decide([], pairs, "p-ab", "accept");
    let log = decide(accepted, pairs, "p-ab", "reject");
    expect(replayReview(pairs, log).pairs[0]).toMatchObject({ status: "rejected", band: "Unknown", decision: 2 });
    log = decide(log, pairs, "p-ab", "undo", 2);
    const restored = replayReview(pairs, log);
    expect(strip(restored)).toEqual(strip(replayReview(pairs, accepted)));
    expect(restored.pairs[0]).toMatchObject({ status: "accepted", band: "Supported", decision: 1 });
    expect(strip(replayReview(pairs, decide(accepted, pairs, "p-ab", "undo", 1))))
      .toEqual(strip(replayReview(pairs, [])));
  });

  it("reopens a closed chain when its rejection is undone and clears an undone stale decision", () => {
    const pairs = chain();
    let log = decide(decide([], pairs, "p-ab", "accept"), pairs, "p-bc", "accept");
    const open = replayReview(pairs, log);
    log = decide(log, pairs, "p-ac", "reject");
    expect(replayReview(pairs, log).conflicts).toHaveLength(1);
    const reopened = replayReview(pairs, decide(log, pairs, "p-ac", "undo", 3));
    expect(strip(reopened)).toEqual(strip(open));
    expect(reopened.pairs.find(p => p.pairId === "p-ac")).toMatchObject({ status: "implied", band: "Supported" });

    const old = evidenceDigest(chain({ band: "Verified" })[0]!);
    const undoneStale = replayReview(pairs, [record(1, "p-ab", "accept", old), record(2, "p-ab", "undo", old, 1)]);
    expect(undoneStale.stale).toEqual([]);
    expect(undoneStale.pairs[0]).toMatchObject({ status: "unreviewed", band: "Supported", decision: null });
  });

  it("digests the log and the evidence independently of the code under test", () => {
    const pairs = [pair("p-1", ["X", "a"], ["Y", "b"])];
    expect(replayReview(pairs, []).decisionDigest)
      .toBe("4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945");
    const evidence = '["studio.match-evidence/1","p-1","entity",["X","Y"],"a","b",["term"],1.5,null,'
      + '{"aliases":null,"label":1.5,"nativeId":null,"neighbours":null,"type":0},"Tentative",0.6,"model"]';
    expect(evidenceDigest(pairs[0]!)).toBe(sha(evidence));
    const digest = sha(evidence), log = decide([], pairs, "p-1", "accept");
    expect(replayReview(pairs, log).decisionDigest).toBe(sha(`[{"evidenceDigest":"${digest}","pairId":"p-1",`
      + '"reason":"synthetic","reviewer":"rev-1","schema":"studio.match-decision/1","seq":1,'
      + '"time":"2026-12-18T10:00:01Z","undoes":null,"verdict":"accept"}]'));
  });
});
