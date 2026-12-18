import { list, record, requireInput } from "./e2-validation.js";

export const grades = Object.freeze(["Unknown", "Tentative", "Supported", "Verified"] as const);
export type EvidenceBand = typeof grades[number];
export type Withheld = "insufficient_data" | "reliability" | "drift";

const proofKinds = ["model", "verified", "rule", "inference", "missing"] as const;
export interface AlignmentProof {
  /**
   * Independent proof is supplied by the caller after checking its scope, validity and citations.
   * Direct verified proof establishes the claim without checking competitors.
   */
  proof: typeof proofKinds[number];
  /** Unresolved alternatives for either endpoint. Null denotes a plausible, unscored rival. */
  competitors: readonly (number | null)[];
  compatible: boolean;
  corroborated: boolean;
}

export interface AlignmentEvidence {
  band: EvidenceBand | null;
  probability: number | null;
  reason: Withheld | "missing_score" | "missing_proof" | "incompatible" | "independent_proof"
    | "below_floor" | "competitor" | "uncorroborated" | "model";
}

interface Thresholds { floor: number; support: number; margin: number }

export function assessWith(
  score: number | null, input: AlignmentProof,
  predict: ((score: number) => number) | null, withheld: Withheld | null, { floor, support, margin }: Thresholds,
): AlignmentEvidence {
  requireInput(score === null || Number.isFinite(score), "invalid_assessment");
  requireInput(record(input), "invalid_assessment");
  requireInput(proofKinds.includes(input.proof) && list(input.competitors), "invalid_assessment");
  for (const rival of input.competitors) requireInput(rival === null || Number.isFinite(rival), "invalid_assessment");
  requireInput(typeof input.compatible === "boolean" && typeof input.corroborated === "boolean", "invalid_assessment");

  const probability = score === null ? null : predict?.(score) ?? null;
  function hasUnresolvedCompetitor(): boolean {
    return input.competitors.some(rival => {
      if (rival === null || probability === null || predict === null) return true;
      const lead = probability - predict(rival);
      return lead <= 0 || lead < margin;
    });
  }
  if (!input.compatible) return { band: "Unknown", probability, reason: "incompatible" };
  if (input.proof === "missing") return { band: "Unknown", probability, reason: "missing_proof" };
  if (input.proof === "verified") return { band: "Verified", probability, reason: "independent_proof" };
  if (input.proof === "rule") {
    if (hasUnresolvedCompetitor()) return { band: "Tentative", probability, reason: "competitor" };
    return { band: "Supported", probability, reason: "independent_proof" };
  }
  if (input.proof === "inference") return { band: "Tentative", probability, reason: "independent_proof" };
  if (probability === null) return { band: null, probability, reason: withheld ?? "missing_score" };
  if (probability < floor) return { band: "Unknown", probability, reason: "below_floor" };
  if (hasUnresolvedCompetitor()) return { band: "Tentative", probability, reason: "competitor" };
  if (probability < support) return { band: "Tentative", probability, reason: "model" };
  if (!input.corroborated) return { band: "Tentative", probability, reason: "uncorroborated" };
  return { band: "Supported", probability, reason: "model" };
}
