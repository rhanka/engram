import { grades, type AlignmentEvidence, type EvidenceBand } from "./evidence.js";
import type { ReviewStatus } from "./review-types.js";

/** Withheld bands (null) rank below Unknown. */
export function rank(band: EvidenceBand | null): number {
  return band === null ? -1 : grades.indexOf(band);
}

/** Missing mandatory proof or incompatible roles keep the E2 band whatever the review says. */
export function blocked(evidence: AlignmentEvidence): boolean {
  return evidence.reason === "missing_proof" || evidence.reason === "incompatible";
}

/**
 * The highest band review may assign. An acceptance is a reviewed correspondence (Verified).
 * Closure over accepted equivalences is a reproducible approved rule (at least Supported, never
 * lowering independent proof). A conflict caps at Tentative. A rejection or distinction is Unknown.
 */
export function ceiling(status: ReviewStatus, evidence: AlignmentEvidence): EvidenceBand | null {
  const own = evidence.band;
  if (status === "rejected" || status === "distinguished") return "Unknown";
  if (status === "conflict") return rank(own) < rank("Tentative") ? own : "Tentative";
  if (blocked(evidence) || status === "unreviewed" || status === "stale") return own;
  if (status === "accepted") return "Verified";
  return rank(own) > rank("Supported") ? own : "Supported";
}
