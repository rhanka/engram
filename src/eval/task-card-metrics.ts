// EM-M1a1 metrics block: pre-registered gate estimators, denominators, floors and ceilings,
// the SR-1 accessory policy through the shared L24 check, and the co-published series (m9).
import { checkSufficiencyRule, type FieldSufficiencyRule } from "./field-support.js";
import { intAtLeast, openClosed, rate01, stringArray } from "./task-card-helpers.js";
import { ARTICLE_FAILURE_OR_UNREAD_RATE } from "./task-card-types.js";
import { closed, trimmed } from "./task-card.js";
import type { CardMetrics, DiagnosticFieldBudget, GateEstimatorMap,
  GateEstimatorValue } from "./task-card-metrics-types.js";

const GATE_KEYS = ["dev", "eval-open", "eval-sealed", "test", "openVsSealed"] as const;
const GATE_VALUES: ReadonlySet<string> = new Set(["majority_2of3", "unanimous_2of2", "both"]);
function parseGateEstimator(value: unknown): GateEstimatorMap | string {
  if (!closed(value, [...GATE_KEYS])) return `gateEstimator must be a closed object {${GATE_KEYS.join(", ")}}`;
  for (const key of GATE_KEYS) {
    if (typeof value[key] !== "string" || !GATE_VALUES.has(value[key] as string))
      return `gateEstimator.${key} must be majority_2of3, unanimous_2of2, or both`;
  }
  if (value["eval-sealed"] !== "unanimous_2of2") return "gateEstimator.eval-sealed must be unanimous_2of2 on eval-sealed";
  if (value.openVsSealed !== "unanimous_2of2") return "gateEstimator.openVsSealed must be unanimous_2of2 on open-vs-sealed gates";
  return Object.freeze({
    dev: value.dev as GateEstimatorValue,
    "eval-open": value["eval-open"] as GateEstimatorValue,
    "eval-sealed": value["eval-sealed"] as GateEstimatorValue,
    test: value.test as GateEstimatorValue,
    openVsSealed: value.openVsSealed as GateEstimatorValue,
  });
}

const RULE_KEYS = ["method", "z", "planningRate", "halfWidthTarget",
  "minCitedSupport", "supportCountedOn", "statusFrozenAt"] as const;
function parseSufficiencyRule(value: unknown): FieldSufficiencyRule | string {
  const rec = openClosed(value, [...RULE_KEYS], [], "fieldSufficiencyRule");
  if (typeof rec === "string") return rec;
  try {
    return Object.freeze({ ...checkSufficiencyRule(rec as unknown as FieldSufficiencyRule) });
  } catch (error) {
    return `fieldSufficiencyRule refused: ${error instanceof Error ? error.message : String(error)}`;
  }
}
function parseDiagnosticBudget(value: unknown): DiagnosticFieldBudget | string {
  const rec = openClosed(value, ["maxUnits"], ["maxRate"], "diagnosticFieldBudget");
  if (typeof rec === "string") return rec;
  const maxUnits = intAtLeast(rec.maxUnits, 0, "diagnosticFieldBudget.maxUnits");
  if (typeof maxUnits === "string") return maxUnits;
  if (!Object.hasOwn(rec, "maxRate")) return Object.freeze({ maxUnits });
  const maxRate = rate01(rec.maxRate, "diagnosticFieldBudget.maxRate");
  if (typeof maxRate === "string") return maxRate;
  return Object.freeze({
    maxUnits,
    maxRate,
  });
}
function parseDenominators(value: unknown): CardMetrics["denominators"] | string {
  if (!Array.isArray(value) || value.length === 0) return "metrics.denominators must be a non-empty array";
  const out: Array<"full" | "strict"> = [];
  for (const entry of value as readonly unknown[]) {
    if (entry !== "full" && entry !== "strict") return "metrics.denominators entries must be full or strict";
    if (out.includes(entry)) return "metrics.denominators entries must be distinct";
    if (!out.every((previous) => previous < entry)) return "metrics.denominators must be sorted in lexicographic order";
    out.push(entry);
  }
  if (!out.includes("full")) return "metrics.denominators must include full";
  return Object.freeze(out);
}
const METRICS_REQUIRED = ["primary", "gateEstimator", "denominators",
  "supportFloors", "qualityCeilings", "coPublished"] as const;
export function parseMetrics(value: unknown, hasRequiredField: boolean): CardMetrics | string {
  const rec = openClosed(value, [...METRICS_REQUIRED], ["accessoryFieldPolicy", "diagnosticFieldBudget"], "metrics");
  if (typeof rec === "string") return rec;
  if (hasRequiredField && !Object.hasOwn(rec, "accessoryFieldPolicy"))
    return "metrics.accessoryFieldPolicy is required when a field is requiredWhenCited";
  if (!hasRequiredField && Object.hasOwn(rec, "accessoryFieldPolicy"))
    return "metrics.accessoryFieldPolicy present but no field is requiredWhenCited";
  if (hasRequiredField && !Object.hasOwn(rec, "diagnosticFieldBudget"))
    return "metrics.diagnosticFieldBudget is required when a field is requiredWhenCited";
  if (!hasRequiredField && Object.hasOwn(rec, "diagnosticFieldBudget"))
    return "metrics.diagnosticFieldBudget present but no field is requiredWhenCited";
  if (!trimmed(rec.primary)) return "metrics.primary must be a trimmed non-empty string";
  const gateEstimator = parseGateEstimator(rec.gateEstimator);
  if (typeof gateEstimator === "string") return gateEstimator;
  const denominators = parseDenominators(rec.denominators);
  if (typeof denominators === "string") return denominators;
  if (!closed(rec.supportFloors, ["recallResolvedPositives", "precisionEligiblePredictions"]))
    return "metrics.supportFloors must be a closed object {recallResolvedPositives, precisionEligiblePredictions}";
  const recallFloor = intAtLeast(rec.supportFloors.recallResolvedPositives, 1, "metrics.supportFloors.recallResolvedPositives");
  if (typeof recallFloor === "string") return recallFloor;
  const precisionFloor = intAtLeast(rec.supportFloors.precisionEligiblePredictions, 1, "metrics.supportFloors.precisionEligiblePredictions");
  if (typeof precisionFloor === "string") return precisionFloor;
  if (!closed(rec.qualityCeilings, ["maxPrimaryDisagreementRate", "maxArticleFailureOrUnreadRate"]))
    return "metrics.qualityCeilings must be a closed object {maxPrimaryDisagreementRate, maxArticleFailureOrUnreadRate}";
  const disagreement = rate01(rec.qualityCeilings.maxPrimaryDisagreementRate, "metrics.qualityCeilings.maxPrimaryDisagreementRate");
  if (typeof disagreement === "string") return disagreement;
  const articleFailure = rate01(rec.qualityCeilings.maxArticleFailureOrUnreadRate, "metrics.qualityCeilings.maxArticleFailureOrUnreadRate");
  if (typeof articleFailure === "string") return articleFailure;
  const coPublished = stringArray(rec.coPublished, "metrics.coPublished");
  if (typeof coPublished === "string") return coPublished;
  if (!coPublished.includes(ARTICLE_FAILURE_OR_UNREAD_RATE))
    return `metrics.coPublished must include ${ARTICLE_FAILURE_OR_UNREAD_RATE}`;
  const supportFloors = Object.freeze({
    recallResolvedPositives: recallFloor,
    precisionEligiblePredictions: precisionFloor,
  });
  const qualityCeilings = Object.freeze({
    maxPrimaryDisagreementRate: disagreement,
    maxArticleFailureOrUnreadRate: articleFailure,
  });
  const base = {
    primary: rec.primary,
    gateEstimator,
    denominators,
    supportFloors,
    qualityCeilings,
    coPublished,
  };
  if (!hasRequiredField) return Object.freeze(base);
  const policyRec = openClosed(rec.accessoryFieldPolicy, ["fieldSufficiencyRule"], [], "accessoryFieldPolicy");
  if (typeof policyRec === "string") return policyRec;
  const rule = parseSufficiencyRule(policyRec.fieldSufficiencyRule);
  if (typeof rule === "string") return rule;
  const budget = parseDiagnosticBudget(rec.diagnosticFieldBudget);
  if (typeof budget === "string") return budget;
  return Object.freeze({
    ...base,
    accessoryFieldPolicy: Object.freeze({ fieldSufficiencyRule: rule }),
    diagnosticFieldBudget: budget,
  });
}
