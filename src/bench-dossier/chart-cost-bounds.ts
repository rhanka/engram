import type { BenchResultRecord, BenchResultsFile } from "./results-types.js";
import { sameInterval, sameNum } from "./invariants-checks.js";
import {
  COST_DECADE_PAD, COST_EMPTY_LOG_MAX, COST_EMPTY_LOG_MIN, COST_Y_AUTO_PADDING, COST_Y_MAX, COST_Y_MIN,
  failCost, type F1CostBounds,
} from "./chart-cost-types.js";

const roundBound = (value: number): number => Number(value.toFixed(12));
const isPosCost = (value: number | "unknown"): value is number => typeof value === "number" && value > 0;
const hasPosCost = (rec: BenchResultRecord) =>
  isPosCost(rec.cost.apiEquivalentPerItem) || isPosCost(rec.cost.seatCostPerItem);

function validatePrimaryCostRecord(record: BenchResultRecord, index: number, results: BenchResultsFile): void {
  const est = results.corpus.primaryEstimator;
  if (est === "weighted" && record.weighted === null) failCost("ESTIMATOR_MISMATCH", `$.records[${index}].weighted`);
  const source = est === "weighted" ? record.weighted! : record.unweighted;
  for (const metric of ["precision", "recall", "f1"] as const) {
    if (!sameNum(record[metric], source[metric])) failCost("ESTIMATOR_MISMATCH", `$.records[${index}].${metric}`);
  }
  for (const key of ["precisionInterval", "recallInterval"] as const) {
    if (record[key].estimator !== est) failCost("ESTIMATOR_MISMATCH", `$.records[${index}].${key}.estimator`);
    if (!sameInterval(record[key], source[key])) failCost("ESTIMATOR_MISMATCH", `$.records[${index}].${key}`);
  }
  if (record.cost.currency !== results.corpus.currency) {
    failCost("CURRENCY_MISMATCH", `$.records[${index}].cost.currency`, `expected ${results.corpus.currency}`);
  }
  if ((record.cost.costUnknownReason !== null) !== (record.cost.apiEquivalentPerItem === "unknown")) {
    failCost("COST_CONSISTENCY", `$.records[${index}].cost.apiEquivalentPerItem`);
  }
  if ((record.cost.seatStatus === "unknown") !== (record.cost.seatCostPerItem === "unknown")) {
    failCost("SEAT_CONSISTENCY", `$.records[${index}].cost.seatCostPerItem`);
  }
}

/** Extract primary records for field, enforce N3/currency/cost invariants, and partition plot/omitted arms. */
export function extractCostFieldRecords(results: BenchResultsFile, field: string) {
  if (!results.corpus.fields.includes(field)) failCost("UNKNOWN_FIELD", "$.field", field);
  const byArm = new Map<string, { firstIdx: number; primaryCount: number }>();
  const primaryRecords: BenchResultRecord[] = [];
  results.records.forEach((record, index) => {
    if (record.field !== field) return;
    const seen = byArm.get(record.armId) ?? { firstIdx: index, primaryCount: 0 };
    if (record.isPrimaryComparator) {
      if (++seen.primaryCount > 1) failCost("PRIMARY_COMPARATOR", `$.records[${index}].isPrimaryComparator`);
      validatePrimaryCostRecord(record, index, results);
      primaryRecords.push(record);
    }
    byArm.set(record.armId, seen);
  });
  for (const entry of byArm.values()) {
    if (entry.primaryCount !== 1) failCost("PRIMARY_COMPARATOR", `$.records[${entry.firstIdx}].isPrimaryComparator`);
  }
  const plottableArms = primaryRecords.filter((rec) => rec.f1 !== null && hasPosCost(rec));
  const nullMetricArms = primaryRecords.filter((rec) => rec.f1 === null);
  const unplotted = primaryRecords.filter((rec) => rec.f1 !== null && !hasPosCost(rec));
  const zeroCashArms = unplotted.filter((rec) =>
    rec.cost.apiEquivalentPerItem === 0 || rec.cost.seatCostPerItem === 0);
  const missingSourceArms = unplotted.filter((rec) =>
    rec.cost.apiEquivalentPerItem === "unknown" && rec.cost.seatCostPerItem === "unknown");
  return { primaryRecords, plottableArms, nullMetricArms, zeroCashArms, missingSourceArms } as const;
}

/** Compute log10 decade bounds with +-0.15 padding (or [-4, 0] fallback) and 4-edge auto-ranged F1 bounds. */
export function computeF1CostBounds(plottableArms: readonly BenchResultRecord[]): F1CostBounds {
  const positiveCosts: number[] = [];
  const f1Values: number[] = [];
  for (const rec of plottableArms) {
    if (rec.f1 === null || !hasPosCost(rec)) continue;
    if (isPosCost(rec.cost.apiEquivalentPerItem)) positiveCosts.push(rec.cost.apiEquivalentPerItem);
    if (isPosCost(rec.cost.seatCostPerItem)) positiveCosts.push(rec.cost.seatCostPerItem);
    f1Values.push(rec.f1);
  }
  if (positiveCosts.length === 0) {
    return {
      logXMin: COST_EMPTY_LOG_MIN, logXMax: COST_EMPTY_LOG_MAX,
      yMin: COST_Y_MIN, yMax: COST_Y_MAX, hasPositiveCosts: false,
    };
  }
  return {
    logXMin: roundBound(Math.floor(Math.log10(Math.min(...positiveCosts))) - COST_DECADE_PAD),
    logXMax: roundBound(Math.ceil(Math.log10(Math.max(...positiveCosts))) + COST_DECADE_PAD),
    yMin: roundBound(Math.max(COST_Y_MIN, Math.min(...f1Values) - COST_Y_AUTO_PADDING)),
    yMax: roundBound(Math.min(COST_Y_MAX, Math.max(...f1Values) + COST_Y_AUTO_PADDING)),
    hasPositiveCosts: true,
  };
}
