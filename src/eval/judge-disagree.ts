// L14aa (SPEC §6.1, §6.3, §6.8, §13.3): the shared primary disagreement predicates. v1 keeps exactly
// "both completed AND acceptable differs"; v1.1 adds the action-category test and splits the two
// populations so arbitration budgeting and telemetry can count them apart (§9.4). The populations are
// disjoint and their union is extension primary disagreement. An operationally incomplete primary is
// never disagreement, a completed semantic abstention is an ordinary false vote, and reason-code
// inequality alone is never disagreement: reason codes never enter this contract. Pure: no clock, no
// I/O, no cache, no mutation, and no third vote — a third cannot move a classification.
import type { ExtActionCategory } from "./judge-ext-reasons.js";

export type BooleanVote = Readonly<{ acceptable: boolean }>;
export type CompletedVote = BooleanVote & Readonly<{ actionCategory: ExtActionCategory }>;
export type DisagreementKind = "none" | "boolean" | "category-only";

export function isV1PrimaryDisagreement(a: BooleanVote | undefined, b: BooleanVote | undefined): boolean {
  if (a === undefined || b === undefined) {
    return false;
  }
  return a.acceptable !== b.acceptable;
}

export function classifyDisagreement(a: CompletedVote | undefined, b: CompletedVote | undefined): DisagreementKind {
  if (a === undefined || b === undefined) {
    return "none";
  }
  if (a.acceptable !== b.acceptable) {
    return "boolean";
  }
  return a.actionCategory === b.actionCategory ? "none" : "category-only";
}

export function isPrimaryDisagreement(a: CompletedVote | undefined, b: CompletedVote | undefined): boolean {
  return classifyDisagreement(a, b) !== "none";
}

export function isBooleanDisagreement(a: CompletedVote | undefined, b: CompletedVote | undefined): boolean {
  return classifyDisagreement(a, b) === "boolean";
}

export function isCategoryOnlyDisagreement(a: CompletedVote | undefined, b: CompletedVote | undefined): boolean {
  return classifyDisagreement(a, b) === "category-only";
}
