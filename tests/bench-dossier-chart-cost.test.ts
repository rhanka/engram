import { describe, expect, it } from "vitest";
import type { BenchInterval, BenchResultRecord } from "../src/bench-dossier/results-types.js";
import { BenchResultsValidationError } from "../src/bench-dossier/results-guards.js";
import { SvgPrimitiveError } from "../src/bench-dossier/svg-primitives.js";
import {
  COST_DECADE_PAD, COST_DEFAULT_LAYOUT, COST_EMPTY_LOG_MAX, COST_EMPTY_LOG_MIN, COST_LANGUAGES,
  COST_LABEL_FONT_SIZE, COST_MARKER_SIZE, COST_TICK_MULTIPLIERS, COST_Y_AUTO_PADDING, COST_Y_MAX, COST_Y_MIN,
  F1CostChartError, failCost,
} from "../src/bench-dossier/chart-cost-types.js";
import { computeF1CostBounds, extractCostFieldRecords } from "../src/bench-dossier/chart-cost-bounds.js";

function catchCode(fn: () => unknown): readonly [string, string, string] {
  try { fn(); } catch (err) {
    if (err instanceof F1CostChartError || err instanceof SvgPrimitiveError
      || err instanceof BenchResultsValidationError) return [err.name, err.code, err.path] as const;
    throw err;
  }
  throw new Error("expected error");
}

describe("BD-9 tree-01: chart-cost types, constants and error metadata", () => {
  it("exports exact spec geometry constants and closed error metadata", () => {
    expect([COST_DECADE_PAD, COST_EMPTY_LOG_MIN, COST_EMPTY_LOG_MAX, COST_TICK_MULTIPLIERS]).toEqual([
      0.15, -4, 0, [1, 2, 5],
    ]);
    expect([COST_Y_AUTO_PADDING, COST_Y_MIN, COST_Y_MAX, COST_LABEL_FONT_SIZE, COST_MARKER_SIZE, COST_LANGUAGES])
      .toEqual([0.03, -0.02, 1.02, 11.5, 10, ["en", "fr"]]);
    expect([Object.isFrozen(COST_DEFAULT_LAYOUT), COST_DEFAULT_LAYOUT,
      COST_DEFAULT_LAYOUT.ml + COST_DEFAULT_LAYOUT.baseIw + COST_DEFAULT_LAYOUT.baseMr]).toEqual([
      true, { ml: 78, mt: 58, baseIw: 1332, baseIh: 760, baseMr: 30 }, 1440,
    ]);
    const plainErr = new F1CostChartError("CURRENCY_MISMATCH", "$.records[0].cost.currency");
    const detailErr = new F1CostChartError("UNKNOWN_FIELD", "$.field", "office.bad");
    expect([plainErr instanceof Error, plainErr.name, plainErr.code, plainErr.path, plainErr.message]).toEqual([
      true, "F1CostChartError", "CURRENCY_MISMATCH", "$.records[0].cost.currency",
      "CURRENCY_MISMATCH at $.records[0].cost.currency",
    ]);
    expect([detailErr.code, detailErr.path, detailErr.message,
      catchCode(() => failCost("SEAT_CONSISTENCY", "$.records[1].cost.seatCostPerItem", "bad"))]).toEqual([
      "UNKNOWN_FIELD", "$.field", "UNKNOWN_FIELD at $.field: office.bad",
      ["F1CostChartError", "SEAT_CONSISTENCY", "$.records[1].cost.seatCostPerItem"],
    ]);
  });
});

const UNWEIGHTED_IV: BenchInterval = {
  estimator: "unweighted", method: "wilson_95_unweighted", clustering: "independent_site",
  valid: true, low: 0.3, high: 0.7,
};

function makeCostRecord(
  over: Partial<BenchResultRecord> = {},
  costOver: Partial<BenchResultRecord["cost"]> = {},
): BenchResultRecord {
  const precision = over.precision === undefined ? 0.6 : over.precision;
  const recall = over.recall === undefined ? 0.5 : over.recall;
  const f1 = over.f1 === undefined ? (precision !== null && recall !== null
    ? (2 * precision * recall) / (precision + recall) : null) : over.f1;
  return {
    armId: "arm-astra-low", armMissionSha256: "a".repeat(64), missingDigestAllowed: false, provider: "OpenAI",
    model: "gpt-6-astra", modelLabel: "Astra low", proseName: "OpenAI Astra low", effort: "low", isCascade: false,
    isHighlighted: false, incomplete: false, field: "office.city", comparator: "generic", isPrimaryComparator: true,
    attempted: 20, accepted: 20, failed: 0, failuresByCode: {}, unverifiedQuotesNulled: 0,
    unverifiedWholeRecordsDropped: null, goldPositive: 10, goldAbsent: 10, tp: 5, fp: 3, fpOnPresent: 3,
    fpOnAbsent: 0, fpElementsOnAbsent: 0, fn: 5, tn: 10, failedOnAbsent: 0, unresolved: 0, insufficient: 0,
    abstentionSpecificity: 1, sitePresence: {
      goldPresentSites: 10, goldAbsentSites: 10, unresolvedSites: 0, insufficientSites: 0, tpSites: 5, fnSites: 5,
      wrongValueOnPresentSites: 2, fpOnAbsentSites: 0, tnSites: 10, failedOnAbsentSites: 0, siteRecall: 0.5,
      siteRecallInterval: UNWEIGHTED_IV, siteAbstentionSpecificity: 1, siteAbstentionInterval: UNWEIGHTED_IV,
    },
    unweighted: { precision, recall, f1, precisionInterval: UNWEIGHTED_IV, recallInterval: UNWEIGHTED_IV },
    weighted: null, precision, recall, f1, precisionInterval: UNWEIGHTED_IV, recallInterval: UNWEIGHTED_IV,
    indeterminate: { precision: true, recall: true, f1: true }, calls: 20, callsPerItem: 1,
    tokens: { input: 100, output: 50, reasoning: 0, cached: "unknown", total: 150 }, cost: {
      currency: "CAD", costBasisItems: 20, costUnknownReason: null, apiEquivalentTotal: 0.2,
      apiEquivalentPerItem: 0.01, tariffStatus: "primary", tariffSource: "src", tariffAsOf: "2026-11-20",
      fxApplied: null, seatStatus: "unknown", seatMethod: "unknown", seatUnknownReason: "missing-observation",
      seatSharePerItem: "unknown", seatCostPerItem: "unknown", seatPlan: null, seatMonthlyPrice: null,
      seatLimitScale: null, seatPlanSource: null, seatPlanAsOf: null, ...costOver,
    }, ...over,
  };
}

describe("BD-9 tree-02: primary record extraction and fallback bounds", () => {
  it("computes single-record and empty fallback bounds", () => {
    expect([computeF1CostBounds([makeCostRecord()]), computeF1CostBounds([])]).toEqual([
      { logXMin: -2.15, logXMax: -1.85, yMin: 0.515454545455, yMax: 0.575454545455, hasPositiveCosts: true },
      { logXMin: -4, logXMax: 0, yMin: -0.02, yMax: 1.02, hasPositiveCosts: false },
    ]);
  });
});
