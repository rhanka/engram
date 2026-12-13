import { describe, expect, it } from "vitest";
import * as entry from "../src/diagram-pivot/codecs.js";
import {
  CODEC_DIAGNOSTICS,
  CODEC_STATE_FORMAT,
  DIGEST_PATTERN,
  LOSS_CODES,
  OCCURRENCE_KEY_PATTERN,
  OP_STEPS,
  PULL_PAGE_BOUND,
  READ_BOUNDS,
  READ_FORBIDDEN,
  READ_LIMITS,
  RUN_PATTERN,
  checkArchiveRatio,
  checkKeyTuples,
  checkLedger,
  checkLimit,
  checkResultKey,
  checkRunNotReused,
  clampPivot,
  codecKindOf,
  createBoundCounter,
  forbiddenRefusal,
  idempotencyKeyOf,
  missingReport,
  occurrenceKey,
  opIdOf,
  openState,
  plannedReport,
  rankFacts,
  rankTable,
  rankedOccurrence,
  readLedger,
  sealState,
  sealedKeyFor,
  verifiedReport,
  verifyOccurrenceKey,
} from "../src/diagram-pivot/codecs.js";

// The E2 surface of engram.codec-port/0.1: every name the lot publishes is
// reachable from the single entry, and the frozen tables arrive with it. A
// split by responsibility (state/state-body, report/report-keys/report-loss,
// bounds/bounds-forbidden, keys/keys-base32) never leaks an internal.

const FUNCTIONS = [
  occurrenceKey,
  verifyOccurrenceKey,
  checkKeyTuples,
  opIdOf,
  idempotencyKeyOf,
  rankTable,
  rankFacts,
  rankedOccurrence,
  readLedger,
  checkLedger,
  sealState,
  openState,
  sealedKeyFor,
  checkResultKey,
  checkRunNotReused,
  clampPivot,
  verifiedReport,
  plannedReport,
  missingReport,
  checkLimit,
  createBoundCounter,
  checkArchiveRatio,
  forbiddenRefusal,
] as const;

describe("codec-port entry: the E2 surface", () => {
  it("publishes every E2 check as a function", () => {
    for (const check of FUNCTIONS) expect(typeof check).toBe("function");
    for (const name of ["occurrenceKey", "sealState", "openState", "checkLedger", "missingReport", "checkLimit"]) {
      expect(typeof (entry as Record<string, unknown>)[name]).toBe("function");
    }
  });

  it("publishes the frozen tables whole", () => {
    expect(entry.PULL_PAGE_BOUND).toBe(500);
    expect(PULL_PAGE_BOUND).toBe(READ_BOUNDS.pulled.pages);
    expect(READ_LIMITS).toHaveLength(17);
    expect(READ_FORBIDDEN).toHaveLength(9);
    expect([...OP_STEPS]).toEqual(["create", "update", "delete", "adopt", "verify", "pull"]);
    expect(OCCURRENCE_KEY_PATTERN.source).toBe("^k1[a-z2-7]{26}$");
    expect(RUN_PATTERN.source).toBe("^[A-Za-z0-9_-]{22,64}$");
    expect(DIGEST_PATTERN.source).toBe("^[0-9a-f]{64}$");
    for (const table of [READ_BOUNDS, READ_LIMITS, READ_FORBIDDEN, OP_STEPS, LOSS_CODES]) {
      expect(Object.isFrozen(table), "a published table stays writable").toBe(true);
    }
  });

  it("keeps the state contract 0.x and its codes closed", () => {
    expect(CODEC_STATE_FORMAT).toBe("engram.codec-state/0.1");
    expect(CODEC_STATE_FORMAT).toMatch(/^engram\.[a-z][a-z-]*\/0\.\d+$/);
    const codes = CODEC_DIAGNOSTICS.map((diagnostic) => diagnostic.code);
    expect(new Set(codes).size).toBe(codes.length);
    // E2's three loss codes are ratified, not proposed: the inventory holds
    // them, and every code a loss is refused under is one of them.
    const loss = Object.values(LOSS_CODES);
    expect(loss).toEqual(["codec-loss-missing", "codec-loss-repeated", "codec-loss-stray"]);
    for (const code of loss) expect(codes).toContain(code);
    for (const code of loss) expect(codecKindOf(code)).toBe("refused");
    expect(codecKindOf("codec-remote-drift")).toBe("blocked");
  });
});
