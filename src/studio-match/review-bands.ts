import { grades, type AlignmentEvidence, type EvidenceBand } from "./evidence.js";
import type { ReviewReason, ReviewStatus } from "./review-types.js";

/** Withheld bands (null) rank below Unknown. */
export function rank(band: EvidenceBand | null): number {
  return band === null ? -1 : grades.indexOf(band);
}

/** Missing mandatory proof or incompatible roles keep the E2 band whatever the review says. */
export function blocked(evidence: AlignmentEvidence): boolean {
  return evidence.reason === "missing_proof" || evidence.reason === "incompatible";
}

/**
 * E2 proof for this pair: `independent_proof` set by direct verified proof (Verified) or by an
 * approved rule without competitor (Supported). A reasoned inference (Tentative) is not proof.
 */
export function proven(evidence: AlignmentEvidence): boolean {
  return evidence.reason === "independent_proof" && rank(evidence.band) >= rank("Supported");
}

/** Why an applied accept got its band; null for any other status and for blocked evidence. */
export function reviewReason(status: ReviewStatus, evidence: AlignmentEvidence): ReviewReason | null {
  if (status !== "accepted" || blocked(evidence)) return null;
  return proven(evidence) ? "reviewed_with_proof" : "reviewed_without_proof";
}

/**
 * The highest band review may assign. An acceptance is a reviewed correspondence: Verified
 * only with E2 proof, otherwise Supported (probability alone never verifies identity).
 * Closure over accepted equivalences is a reproducible approved rule (at least Supported, never
 * lowering independent proof). A conflict caps at Tentative, except that the explicit rejection
 * or distinction of a pair in the closed cluster gives that pair Unknown. A rejection or
 * distinction is Unknown.
 */
export function ceiling(status: ReviewStatus, evidence: AlignmentEvidence, rejected = false): EvidenceBand | null {
  const own = evidence.band;
  if (status === "rejected" || status === "distinguished") return "Unknown";
  if (status === "conflict") return rejected ? "Unknown" : rank(own) < rank("Tentative") ? own : "Tentative";
  if (blocked(evidence) || status === "unreviewed" || status === "stale") return own;
  if (status === "accepted") return proven(evidence) ? "Verified" : "Supported";
  return rank(own) > rank("Supported") ? own : "Supported";
}
