// EM-M1a1 metrics types (SPEC §2, §8; AMEND R53-2 §8.1-8.2): pre-registered gate estimator,
// denominators, floors/ceilings, the SR-1 accessory policy (AMEND §4.5 budget) and the
// co-published series. One member per line, so the contract reads as written in the spec.
import type { FieldSufficiencyRule } from "./field-support.js";

export type GateEstimatorValue = "majority_2of3" | "unanimous_2of2" | "both";
export interface GateEstimatorMap {
  readonly dev: GateEstimatorValue;
  readonly "eval-open": GateEstimatorValue;
  readonly "eval-sealed": GateEstimatorValue;
  readonly test: GateEstimatorValue;
  readonly openVsSealed: GateEstimatorValue;
}
export interface DiagnosticFieldBudget {
  readonly maxUnits: number;
  readonly maxRate?: number;
}
export interface AccessoryFieldPolicy {
  readonly fieldSufficiencyRule: FieldSufficiencyRule;
}
export interface CardMetrics {
  readonly primary: string;
  readonly gateEstimator: GateEstimatorMap;
  readonly denominators: readonly ("full" | "strict")[];
  readonly supportFloors: {
    readonly recallResolvedPositives: number;
    readonly precisionEligiblePredictions: number;
  };
  readonly qualityCeilings: {
    readonly maxPrimaryDisagreementRate: number;
    readonly maxArticleFailureOrUnreadRate: number;
  };
  readonly accessoryFieldPolicy?: AccessoryFieldPolicy;
  readonly diagnosticFieldBudget?: DiagnosticFieldBudget;
  readonly coPublished: readonly string[];
}
