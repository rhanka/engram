// EM-M1a1 catalogue types: classes with per-field entries (AMEND R53-2 §8.1), task, sources,
// custody, obligation enumerator and the tolerance seed (SPEC §2). Split from
// ./task-card-types.js by responsibility so no file packs interface members to fit a ceiling.
import type { Sha256Hex } from "./judge-types.js";
import type { CardPartition, FieldEquivalence } from "./task-card-types.js";

export interface ClassFieldEntry {
  readonly field: string;
  readonly requiredWhenCited: boolean;
  readonly fieldEquivalence?: FieldEquivalence;
}
export interface BoundaryRuleRow {
  readonly ruleId: string;
  readonly ruleText: string;
}
export interface ClassEntry {
  readonly id: string;
  readonly definition: string;
  readonly inclusionRule: string;
  readonly exclusionRule: string;
  readonly nearestNeighbour: string;
  readonly positiveExample: string;
  readonly negativeExample: string;
  readonly boundaryCases: readonly string[];
  readonly boundaryRules: readonly BoundaryRuleRow[];
  readonly allowedValues: readonly string[];
  readonly absenceRule: string;
  readonly fields?: readonly ClassFieldEntry[];
}
export interface TaskCardTask {
  readonly taskId: string;
  readonly purpose: string;
  readonly taskKind: string;
  readonly unitOfScoring: string;
  readonly ownerRepo: string;
  readonly domainEligibility: string;
}
export interface TaskCardSources {
  readonly allowed: readonly string[];
  readonly citationRequirement: string;
  readonly forbidden: readonly string[];
}
export interface CardCustody {
  readonly prohibitedPartitions: readonly CardPartition[];
  readonly testPolicy: string;
  readonly evalOpenSize: number;
}
export interface ObligationEnumerator {
  readonly id: string;
  readonly version: string;
  readonly codeDigest: Sha256Hex;
}
export interface ToleranceSeed {
  readonly whatMatters_MustReject: readonly string[];
  readonly tolerableFuzziness_MustAccept: readonly string[];
  readonly boundaryRuleIds: readonly string[];
}
