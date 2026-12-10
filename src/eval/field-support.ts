// FS-1 (L24): SR-1 accessory-field sufficiency (AMEND R53-2 §3-§4), worst-case Wilson half-width.
import { WILSON_Z_95, metricsError } from "../bench-dossier/metrics-intervals.js";

export interface FieldSufficiencyRule {
  readonly method: "wilson95_worst_case_half_width";
  readonly z: number;
  readonly planningRate: number;
  readonly halfWidthTarget: number;
  readonly minCitedSupport: number;
  readonly supportCountedOn: "dev_reference_at_S1_extractor_blind";
  readonly statusFrozenAt: "S1";
}
export interface FieldCellCount { readonly eventType: string; readonly field: string; readonly nCited: number; }
export type FieldCellStatus = "scored" | "diagnostic_insufficient_support";
export interface ClassifiedFieldCell extends FieldCellCount { readonly status: FieldCellStatus; }

const fail = (msg: string): never => { throw metricsError("SUFFICIENCY_RULE_INCONSISTENT", msg, true); };
const assertZ = (z: number): void => { if (!Number.isFinite(z) || z <= 0) fail("z must be finite and > 0"); };
const assertH = (h: number): void => { if (!Number.isFinite(h) || h <= 0 || h >= 0.5) fail("halfWidthTarget must be in (0, 0.5)"); };

export function nMinFromHalfWidth(z: number, h: number): number {
  assertZ(z); assertH(h);
  return Math.ceil((z / (2 * h)) ** 2 - z * z);
}

export function wilsonHalfWidthWorstCase(n: number, z: number): number {
  if (!Number.isSafeInteger(n) || n < 0) fail("n must be a non-negative integer");
  assertZ(z);
  return z / (2 * Math.sqrt(n + z * z));
}

export const SR1_RULE: FieldSufficiencyRule = Object.freeze({
  method: "wilson95_worst_case_half_width", z: WILSON_Z_95, planningRate: 0.5, halfWidthTarget: 0.1,
  minCitedSupport: nMinFromHalfWidth(WILSON_Z_95, 0.1),
  supportCountedOn: "dev_reference_at_S1_extractor_blind", statusFrozenAt: "S1",
});

export function checkSufficiencyRule(rule: FieldSufficiencyRule): FieldSufficiencyRule {
  if (!rule || typeof rule !== "object") fail("rule must be an object");
  if (rule.method !== "wilson95_worst_case_half_width") fail("method must be wilson95_worst_case_half_width");
  assertZ(rule.z);
  if (rule.z !== WILSON_Z_95) fail("z must be WILSON_Z_95");
  assertH(rule.halfWidthTarget);
  if (rule.planningRate !== 0.5) fail("planningRate must be 0.5 (worst case)");
  if (rule.supportCountedOn !== "dev_reference_at_S1_extractor_blind") fail("supportCountedOn must be dev_reference_at_S1_extractor_blind");
  if (rule.statusFrozenAt !== "S1") fail("statusFrozenAt must be S1");
  if (!Number.isSafeInteger(rule.minCitedSupport) || rule.minCitedSupport < 0) fail("minCitedSupport must be a non-negative integer");
  if (rule.minCitedSupport !== nMinFromHalfWidth(rule.z, rule.halfWidthTarget)) fail("minCitedSupport inconsistent with z and halfWidthTarget");
  return rule;
}

export function classifyFieldCells(counts: readonly FieldCellCount[], rule: FieldSufficiencyRule): ClassifiedFieldCell[] {
  checkSufficiencyRule(rule);
  if (!Array.isArray(counts)) fail("counts must be an array");
  const seen = new Set<string>();
  const out = counts.map((c): ClassifiedFieldCell => {
    if (typeof c?.eventType !== "string" || c.eventType.trim() !== c.eventType || !c.eventType) fail("eventType must be trimmed non-empty");
    if (typeof c.field !== "string" || c.field.trim() !== c.field || !c.field) fail("field must be trimmed non-empty");
    if (!Number.isSafeInteger(c.nCited) || c.nCited < 0) fail("nCited must be a non-negative integer");
    const key = JSON.stringify([c.eventType, c.field]);
    if (seen.has(key)) fail(`duplicate (eventType, field) cell: ${c.eventType}/${c.field}`);
    seen.add(key);
    const status: FieldCellStatus = c.nCited >= rule.minCitedSupport ? "scored" : "diagnostic_insufficient_support";
    return { eventType: c.eventType, field: c.field, nCited: c.nCited, status };
  });
  return out.sort((a, b) => (a.eventType < b.eventType ? -1 : a.eventType > b.eventType ? 1
    : a.field < b.field ? -1 : a.field > b.field ? 1 : 0));
}
