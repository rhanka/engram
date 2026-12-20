import { deepFreeze } from "../ontology-profile.js";
import type { ConfigurationRow, SelectRow } from "./configuration.js";
import { issue, sortDiagnostics, type MfgDiagnostic } from "./diagnostics.js";
import type { CostBasisRow, OfferRow } from "./offers.js";
import type { AssemblyPlanRow, ItemRow, OperationRow } from "./plan-types.js";
import { validateOperationEffort } from "./process.js";
import type { Range, RollupCoverage } from "./rollup-helpers.js";
import type { BomLineRow } from "./structure-rules.js";
import {
  addRational, cmpRational, formatDecimal, maxRational, minRational,
  mulRational, rational, RATIONAL_ZERO, type Rational,
} from "./units.js";

export interface CostRollupInput {
  readonly rootItemId: string; readonly items: readonly ItemRow[]; readonly lines: readonly BomLineRow[];
  readonly offers: readonly OfferRow[]; readonly costBasis: CostBasisRow;
  readonly configuration?: ConfigurationRow | null; readonly selects?: readonly SelectRow[];
  readonly plans?: readonly AssemblyPlanRow[]; readonly operations?: readonly OperationRow[];
  readonly activePlanIds?: readonly string[]; readonly roundingScale?: number;
}
export interface CostAmount {
  readonly value: string; readonly valueMax: string | null;
  readonly roundedValue: string; readonly roundedValueMax: string | null; readonly currency: string;
}
export interface PartsCostSummary {
  readonly value: string | null; readonly valueMax: string | null;
  readonly roundedValue: string | null; readonly roundedValueMax: string | null;
  readonly currency: string; readonly coverage: RollupCoverage; readonly isEnvelope: boolean;
  readonly knownCount: number; readonly unverifiedCount: number; readonly unknownCount: number; readonly totalCount: number;
}
export interface LabourCostSummary {
  readonly personMinutes: string; readonly personMinutesMax: string | null;
  readonly cost: string | null; readonly costMax: string | null;
  readonly roundedCost: string | null; readonly roundedCostMax: string | null;
  readonly currency: string; readonly coverage: RollupCoverage; readonly isEnvelope: boolean;
  readonly knownDurationCount: number; readonly unknownDurationCount: number; readonly totalOperationCount: number;
}
export interface CostRollupResult {
  readonly diagnostics: readonly MfgDiagnostic[]; readonly parts: PartsCostSummary | null;
  readonly labour: LabourCostSummary | null; readonly total: CostAmount | null;
  readonly coverage: RollupCoverage; readonly configurationId: string | null; readonly costBasisId: string;
}
export interface CostNode {
  readonly partsRange: Range | null; readonly labourMinutes: Range; readonly labourCost: Range | null;
  readonly partsCoverage: RollupCoverage; readonly status: "known" | "unverified" | "unknown";
  readonly knownCount: number; readonly unverifiedCount: number; readonly unknownCount: number; readonly totalCount: number;
  readonly isEnvelope: boolean; readonly knownDurCount: number; readonly unknownDurCount: number; readonly totalOpCount: number;
}

export const ZERO_RANGE: Range = [RATIONAL_ZERO, RATIONAL_ZERO];
export const SIXTY = rational(60n);
export const addRange = (a: Range, b: Range): Range => [addRational(a[0], b[0]), addRational(a[1], b[1])];
export const mergeRange = (a: Range | null, b: Range): Range => (a === null ? b : [minRational(a[0], b[0]), maxRational(a[1], b[1])]);
export const scaleRange = (r: Range, q: Rational): Range => [mulRational(r[0], q), mulRational(r[1], q)];
export const fmtRnd = (r: Range, scale: number) => ({
  lo: formatDecimal(r[0], scale), hi: cmpRational(r[0], r[1]) === 0 ? null : formatDecimal(r[1], scale),
});
export const hasFatal = (diags: readonly MfgDiagnostic[]) => diags.some(d => d.severity === "error" || d.severity === "refusal");
export const emptyCost = (basis: CostBasisRow, cfg: ConfigurationRow | null, diags: readonly MfgDiagnostic[]): CostRollupResult =>
  deepFreeze({ diagnostics: sortDiagnostics(diags), parts: null, labour: null, total: null, coverage: "unknown", configurationId: cfg?.id ?? null, costBasisId: basis.id });

/** Compute direct AssemblyPlan labour (person-minutes) for one assembly under the active Configuration (§6.4). */
export function computeOwnLabour(
  itemId: string, plans: readonly AssemblyPlanRow[], operations: readonly OperationRow[],
  configuration: ConfigurationRow | null, activeSet: ReadonlySet<string> | null, diags: MfgDiagnostic[],
): { readonly mins: Range; readonly known: number; readonly unknown: number; readonly total: number } {
  const mine = plans.filter(p => p.assemblyItemId === itemId);
  const matches = activeSet !== null
    ? mine.filter(p => activeSet.has(p.id) && (p.configurationId === null || p.configurationId === configuration?.id))
    : configuration !== null ? (mine.some(p => p.configurationId === configuration.id) ? mine.filter(p => p.configurationId === configuration.id) : mine.filter(p => p.configurationId === null))
    : mine.filter(p => p.configurationId === null);
  if (matches.length > 1) {
    diags.push(issue("error", "mfg-plan-invalid", "nodes", `Item:${itemId}`));
    return { mins: ZERO_RANGE, known: 0, unknown: 0, total: 0 };
  }
  if (matches.length === 0) return { mins: ZERO_RANGE, known: 0, unknown: 0, total: 0 };
  let totalMin = RATIONAL_ZERO, known = 0, unknown = 0;
  const ops = operations.filter(o => o.planId === matches[0]!.id);
  for (const o of ops) {
    const effort = validateOperationEffort(o);
    if (!effort.operatorsValid) { diags.push(issue("error", "mfg-range-invalid", "nodes", `Operation:${o.id}`)); continue; }
    if (effort.durationStatus === "missing") { unknown += 1; continue; }
    if (effort.durationStatus === "invalid-decimal") { diags.push(issue("refusal", "mfg-decimal-invalid", "nodes", `Operation:${o.id}`)); continue; }
    if (effort.durationStatus === "negative") { diags.push(issue("error", "mfg-range-invalid", "nodes", `Operation:${o.id}`)); continue; }
    totalMin = addRational(totalMin, mulRational(effort.duration!, rational(BigInt(o.operators))));
    known += 1;
  }
  return { mins: [totalMin, totalMin], known, unknown, total: ops.length };
}
