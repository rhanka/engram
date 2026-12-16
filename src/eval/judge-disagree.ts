// L14aa (SPEC §6.1, §6.3, §6.8, §13.3): the shared primary disagreement predicates. v1 keeps exactly
// "both completed AND acceptable differs"; v1.1 adds the action-category test and splits the two
// populations so arbitration budgeting and telemetry can count them apart (§9.4). The populations are
// disjoint and their union is extension primary disagreement. Operationally incomplete or malformed
// votes fail closed to false/"none" without throwing; a completed semantic abstention is an ordinary
// false vote, and reason-code inequality alone is never disagreement. Pure: no clock, I/O or cache.
import { REASON_ROWS_BY_KIND, type ExtActionCategory } from "./judge-ext-reasons.js";

export type BooleanVote = Readonly<{ acceptable: boolean }>;
export type CompletedVote = BooleanVote & Readonly<{ actionCategory: ExtActionCategory }>;
export type DisagreementKind = "none" | "boolean" | "category-only";

const CATEGORIES = new Map<string, boolean>(Object.values(REASON_ROWS_BY_KIND).flat().map((r) => [r.actionCategory, r.acceptable]));

function own(value: unknown, key: string): unknown {
  try {
    if (typeof value !== "object" || value === null || Array.isArray(value)) { return undefined; }
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null ? Object.getOwnPropertyDescriptor(value, key)?.value : undefined;
  } catch { return undefined; }
}

function asCompleted(vote: unknown): CompletedVote | undefined {
  const acceptable = own(vote, "acceptable");
  const actionCategory = own(vote, "actionCategory");
  if (typeof acceptable !== "boolean" || typeof actionCategory !== "string" || CATEGORIES.get(actionCategory) !== acceptable) { return undefined; }
  return { acceptable, actionCategory: actionCategory as ExtActionCategory };
}

export function isV1PrimaryDisagreement(a: BooleanVote | undefined, b: BooleanVote | undefined): boolean {
  const va = own(a, "acceptable");
  const vb = own(b, "acceptable");
  return typeof va === "boolean" && typeof vb === "boolean" && va !== vb;
}

export function classifyDisagreement(a: CompletedVote | undefined, b: CompletedVote | undefined): DisagreementKind {
  const va = asCompleted(a);
  const vb = asCompleted(b);
  if (va === undefined || vb === undefined) { return "none"; }
  if (va.acceptable !== vb.acceptable) { return "boolean"; }
  return va.actionCategory === vb.actionCategory ? "none" : "category-only";
}

export const isPrimaryDisagreement = (a: CompletedVote | undefined, b: CompletedVote | undefined): boolean => classifyDisagreement(a, b) !== "none";

export const isBooleanDisagreement = (a: CompletedVote | undefined, b: CompletedVote | undefined): boolean => classifyDisagreement(a, b) === "boolean";

export const isCategoryOnlyDisagreement = (a: CompletedVote | undefined, b: CompletedVote | undefined): boolean =>
  classifyDisagreement(a, b) === "category-only";
