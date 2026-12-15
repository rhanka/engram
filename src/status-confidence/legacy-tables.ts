// Lot SC7: closed legacy tables — every OntologyStatus, Confidence and lifecycle value maps by table, with no default branch.
import type { ArchiLifecycle } from "../ontology-guardian/archi-cards-data.js";
import type { Lifecycle } from "../ontology-guardian/types.js";
import { deepFreeze } from "../ontology-profile.js";
import type { MetamodelLifecycle } from "../sheet-ontology/types.js";
import type { Confidence, OntologyStatus } from "../types.js";
import type { AxisValue } from "./vocabulary.js";

export const LEGACY_ONTOLOGY_STATUSES = [
  "inferred", "proposed", "guessed", "candidate", "validated",
  "reference", "attached", "needs_review", "rejected", "superseded",
] as const satisfies readonly OntologyStatus[];
export type LegacyOntologyStatus = (typeof LEGACY_ONTOLOGY_STATUSES)[number];
export type MethodHint = `hint:${LegacyOntologyStatus}`;
export interface LegacyStatusHint {
  readonly status: LegacyOntologyStatus;
  readonly hint: MethodHint;
  readonly review: true;
}
export const LEGACY_STATUS_HINTS: Readonly<Record<LegacyOntologyStatus, LegacyStatusHint>> = deepFreeze({
  inferred: { status: "inferred", hint: "hint:inferred", review: true },
  proposed: { status: "proposed", hint: "hint:proposed", review: true },
  guessed: { status: "guessed", hint: "hint:guessed", review: true },
  candidate: { status: "candidate", hint: "hint:candidate", review: true },
  validated: { status: "validated", hint: "hint:validated", review: true },
  reference: { status: "reference", hint: "hint:reference", review: true },
  attached: { status: "attached", hint: "hint:attached", review: true },
  needs_review: { status: "needs_review", hint: "hint:needs_review", review: true },
  rejected: { status: "rejected", hint: "hint:rejected", review: true },
  superseded: { status: "superseded", hint: "hint:superseded", review: true },
});
export function hintForLegacyStatus(value: unknown): LegacyStatusHint | undefined {
  if (typeof value !== "string" || !Object.hasOwn(LEGACY_STATUS_HINTS, value)) return undefined;
  return LEGACY_STATUS_HINTS[value as LegacyOntologyStatus];
}
export type LegacyConfidence = Confidence;
export type FidelityCeiling = "read" | "inferred" | "unknown";
export type FidelityCandidate = Extract<AxisValue, { axis: "fidelity" }>["value"];
export interface ConfidenceFidelity {
  readonly ceiling: FidelityCeiling;
  readonly candidate: FidelityCandidate;
}
export const LEGACY_CONFIDENCE_FIDELITY: Readonly<Record<LegacyConfidence, ConfidenceFidelity>> = deepFreeze({
  EXTRACTED: { ceiling: "read", candidate: "unknown" },
  INFERRED: { ceiling: "inferred", candidate: "unknown" },
  AMBIGUOUS: { ceiling: "unknown", candidate: "unknown" },
});
export function fidelityForLegacyConfidence(value: unknown): ConfidenceFidelity | undefined {
  if (typeof value !== "string" || !Object.hasOwn(LEGACY_CONFIDENCE_FIDELITY, value)) return undefined;
  return LEGACY_CONFIDENCE_FIDELITY[value as LegacyConfidence];
}
const FIDELITY_RANK: Readonly<Record<FidelityCandidate, number>> = Object.freeze({
  unknown: -1, read: 0, reconstructed: 1, inferred: 2, proposed: 3,
});
export function isFidelityCandidate(value: unknown): value is FidelityCandidate {
  return typeof value === "string" && Object.hasOwn(FIDELITY_RANK, value);
}
/** A candidate is above its ceiling when its canonical fidelity order exceeds the ceiling; `unknown` asserts nothing. */
export function candidateAboveCeiling(candidate: FidelityCandidate, ceiling: FidelityCeiling): boolean {
  return FIDELITY_RANK[candidate] > FIDELITY_RANK[ceiling];
}
export type LegacyLifecycle = Lifecycle | MetamodelLifecycle | ArchiLifecycle;
export const LEGACY_LIFECYCLE_VALUES = [
  "draft", "published", "deprecated", "superseded", "current", "proposed", "retired",
] as const satisfies readonly LegacyLifecycle[];
const LIFECYCLE_SET = new Set<string>(LEGACY_LIFECYCLE_VALUES);
export interface RealityQueueEntry {
  readonly field: string;
  readonly rawValue: string;
  readonly queued: "reality-evidence";
  readonly reality: { readonly value: "unknown"; readonly basis: "unknown" };
}
/** Every lifecycle value queues for reality evidence as unknown/unknown; import never asserts a reality from it. */
export function realityEntryForLegacyLifecycle(field: string, value: unknown): RealityQueueEntry | undefined {
  if (typeof field !== "string" || field === "" || typeof value !== "string" || !LIFECYCLE_SET.has(value)) {
    return undefined;
  }
  return deepFreeze({
    field, rawValue: value, queued: "reality-evidence" as const,
    reality: { value: "unknown" as const, basis: "unknown" as const },
  });
}
