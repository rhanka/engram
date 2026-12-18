import { expect } from "vitest";
import { LinkedRefusal } from "../../src/retrieval/linked/refusal.js";
import {
  DECISION_SCHEMA, evidenceDigest, ReviewRefusal, type DecisionRecord, type ReviewPair, type Verdict,
} from "../../src/studio-match/review.js";
import type { EvidenceBand } from "../../src/studio-match/evidence.js";

type Evidence = ReviewPair["evidence"];
interface Options {
  kind?: "entity" | "link"; band?: EvidenceBand | null; reason?: Evidence["reason"]; pins?: ReviewPair["pins"];
}

/** A synthetic E2-scored candidate from `sources[0]` (left) to `sources[1]` (right). */
export function pair(pairId: string, [ls, left]: [string, string], [rs, right]: [string, string],
  { kind = "entity", band = "Tentative", reason = "model", pins }: Options = {}): ReviewPair {
  return {
    ...pins === undefined ? {} : { pins },
    candidate: { kind, left, right, pairId, reasons: kind === "entity" ? ["term"] : ["endpoints"] },
    sources: [ls, rs],
    score: { rawScore: 1.5, contributions: { label: 1.5, aliases: null, type: 0, nativeId: null, neighbours: null },
      fallbackRank: null },
    evidence: { band, probability: .6, reason },
  };
}

/** Three sources X, Y, Z with the chain A~B~C, its closing pair A–C and an unrelated pair U–V. */
export function chain(ab: Options = {}): ReviewPair[] {
  return [
    pair("p-ab", ["X", "A"], ["Y", "B"], { band: "Supported", ...ab }),
    pair("p-bc", ["Y", "B"], ["Z", "C"]),
    pair("p-ac", ["X", "A"], ["Z", "C"]),
    pair("p-uv", ["X", "U"], ["Y", "V"], { band: "Supported" }),
  ];
}

export function at(seq: number): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `2026-12-18T10:${pad(Math.floor(seq / 60))}:${pad(seq % 60)}Z`;
}

export function record(seq: number, pairId: string, verdict: Verdict, evidenceDigest: string,
  undoes: number | null = null): DecisionRecord {
  return { schema: DECISION_SCHEMA, seq, pairId, verdict, evidenceDigest, reviewer: "rev-1", time: at(seq),
    reason: "synthetic", undoes };
}

/** Appends a decision bound to the current evidence of `pairId` in `pairs`. */
export function decide(log: DecisionRecord[], pairs: ReviewPair[], pairId: string, verdict: Verdict,
  undoes: number | null = null): DecisionRecord[] {
  const target = pairs.find(p => p.candidate.pairId === pairId)!;
  return [...log, record(log.length + 1, pairId, verdict, evidenceDigest(target), undoes)];
}

export function refused(run: () => unknown, reason: string, fields: object = {}) {
  let caught: unknown;
  try {
    run();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(LinkedRefusal);
  expect(caught).toBeInstanceOf(ReviewRefusal);
  const code = reason === "stale_decision" ? "stale_snapshot" : "invalid_input";
  expect(caught).toMatchObject({ code, reason, stale: [], ...fields });
}

export function hostile(key: string) {
  return JSON.parse(`{"${key}":true}`);
}
