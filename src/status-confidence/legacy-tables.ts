// Lot SC7: closed legacy tables — every OntologyStatus, Confidence and lifecycle value maps by table, with no default branch.
import type { ArchiLifecycle } from "../ontology-guardian/archi-cards-data.js";
import type { Lifecycle } from "../ontology-guardian/types.js";
import { deepFreeze } from "../ontology-profile.js";
import type { MetamodelLifecycle } from "../sheet-ontology/types.js";
import type { Confidence, OntologyStatus } from "../types.js";
import { ok, refusal, type Result } from "./diagnostics.js";
import type { AxisValue } from "./vocabulary.js";

/** Membership-checked: the upstream union stays open (`| string`), so its coverage is not exhaustively type-checkable. */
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
/** §0: a field that is not a string is malformed, and an unmapped string is diagnosed — neither ever falls back. */
function notString(field: string): Result<never> {
  return refusal("SC_LEGACY_MALFORMED", field, `a legacy ${field} must be a string`);
}
function unmapped(field: string): Result<never> {
  return refusal("SC_LEGACY_UNMAPPED", field, "no closed legacy table maps this value");
}
/** §SC7 (a): ten statuses, no default branch; an unmapped status sets no hint and no axis. */
export function hintForLegacyStatus(value: unknown): Result<LegacyStatusHint> {
  if (typeof value !== "string") return notString("status");
  return Object.hasOwn(LEGACY_STATUS_HINTS, value) ? ok(LEGACY_STATUS_HINTS[value as LegacyOntologyStatus]) : unmapped("status");
}
export type LegacyConfidence = Confidence;
export type FidelityCeiling = "read" | "inferred" | "unknown";
export type FidelityCandidate = Extract<AxisValue, { axis: "fidelity" }>["value"];
/** `Record<Confidence, …>` is exhaustive by construction: a new upstream confidence breaks the build here. */
export interface ConfidenceFidelity {
  readonly ceiling: FidelityCeiling;
  readonly candidate: FidelityCandidate;
}
export const LEGACY_CONFIDENCE_FIDELITY: Readonly<Record<LegacyConfidence, ConfidenceFidelity>> = deepFreeze({
  EXTRACTED: { ceiling: "read", candidate: "unknown" },
  INFERRED: { ceiling: "inferred", candidate: "unknown" },
  AMBIGUOUS: { ceiling: "unknown", candidate: "unknown" },
});
/** §SC7 (b): the ceiling a legacy confidence allows, and the candidate it records without asserting it. */
export function fidelityForLegacyConfidence(value: unknown): Result<ConfidenceFidelity> {
  if (typeof value !== "string") return notString("confidence");
  return Object.hasOwn(LEGACY_CONFIDENCE_FIDELITY, value) ? ok(LEGACY_CONFIDENCE_FIDELITY[value as LegacyConfidence]) : unmapped("confidence");
}
const FIDELITY_RANK: Readonly<Record<FidelityCandidate, number>> = Object.freeze({
  unknown: -1, read: 0, reconstructed: 1, inferred: 2, proposed: 3,
});
const FIDELITY_CEILINGS: Readonly<Record<FidelityCeiling, number>> = Object.freeze({
  unknown: -1, read: 0, inferred: 2,
});
export function fidelityCandidateFor(value: unknown): Result<FidelityCandidate> {
  if (typeof value !== "string") return notString("fidelity");
  return Object.hasOwn(FIDELITY_RANK, value) ? ok(value as FidelityCandidate) : unmapped("fidelity");
}
/** A candidate is above its ceiling when its canonical fidelity order exceeds the ceiling; `unknown` asserts nothing. */
export function fidelityWithinCeiling(candidate: unknown, ceiling: unknown): Result<FidelityCandidate> {
  const checked = fidelityCandidateFor(candidate);
  if (!checked.ok) return checked;
  if (typeof ceiling !== "string") return notString("ceiling");
  if (!Object.hasOwn(FIDELITY_CEILINGS, ceiling)) return unmapped("ceiling");
  if (FIDELITY_RANK[checked.value] > FIDELITY_CEILINGS[ceiling as FidelityCeiling]) {
    return refusal("SC_LEGACY_MALFORMED", "fidelity", "a fidelity candidate above its ceiling is refused");
  }
  return ok(checked.value);
}
export type LegacyLifecycle = Lifecycle | MetamodelLifecycle | ArchiLifecycle;
export const LEGACY_LIFECYCLE_VALUES = [
  "draft", "published", "deprecated", "superseded", "current", "proposed", "retired",
] as const satisfies readonly LegacyLifecycle[];
/** Compile-time coverage: a lifecycle source that gains a value fails this build instead of silently defaulting. */
type Covering<T extends never> = T;
export type LegacyLifecycleCovered = Covering<Exclude<LegacyLifecycle, (typeof LEGACY_LIFECYCLE_VALUES)[number]>>;
const LIFECYCLE_SET = new Set<string>(LEGACY_LIFECYCLE_VALUES);
export interface RealityQueueEntry {
  readonly field: string;
  readonly rawValue: string;
  readonly queued: "reality-evidence";
  readonly reality: { readonly value: "unknown"; readonly basis: "unknown" };
}
/** §SC7 (c): every lifecycle value queues for reality evidence as unknown/unknown; import never asserts a reality from it. */
export function realityEntryForLegacyLifecycle(field: string, value: unknown): Result<RealityQueueEntry> {
  if (typeof field !== "string" || field === "") return refusal("SC_LEGACY_MALFORMED", "field", "a queued entry names its field");
  if (typeof value !== "string") return notString(field);
  if (!LIFECYCLE_SET.has(value)) return unmapped(field);
  return ok(deepFreeze({
    field, rawValue: value, queued: "reality-evidence" as const,
    reality: { value: "unknown" as const, basis: "unknown" as const },
  }));
}
