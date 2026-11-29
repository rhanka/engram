import { describe, expect, it } from "vitest";
import type { BenchInterval, BenchResultRecord, BenchResultsFile } from "../src/bench-dossier/results-types.js";
import { BenchResultsValidationError } from "../src/bench-dossier/results-guards.js";
import { SvgPrimitiveError } from "../src/bench-dossier/svg-primitives.js";
import {
  ISO_F1_ASYMPTOTE_EPS, ISO_F1_LEVELS, ISO_F1_STEP, PR_AUTO_PADDING, PR_BOUNDS_MAX, PR_BOUNDS_MIN,
  PR_DEFAULT_LAYOUT, PR_LANGUAGES, PR_LABEL_FONT_SIZE, PR_MARKER_SIZE, PrecisionRecallChartError, failPr,
} from "../src/bench-dossier/chart-pr-types.js";
import { computePrecisionRecallBounds, extractFieldRecords } from "../src/bench-dossier/chart-pr-bounds.js";

function catchCode(fn: () => unknown): readonly [string, string, string] {
  try { fn(); } catch (err) {
    if (err instanceof PrecisionRecallChartError || err instanceof SvgPrimitiveError
      || err instanceof BenchResultsValidationError) {
      return [err.name, err.code, err.path] as const;
    }
    throw err;
  }
  throw new Error("expected error");
}

const UNWEIGHTED_IV: BenchInterval = {
  estimator: "unweighted", method: "wilson_95_unweighted", clustering: "independent_site",
  valid: true, low: 0.3, high: 0.7,
};
const WEIGHTED_IV: BenchInterval = {
  estimator: "weighted", method: "design_bootstrap_95", clustering: "group_resampled",
  valid: true, low: 0.32, high: 0.72,
};

describe("BD-8 tree-01: chart-pr types, constants and error metadata", () => {
  it("exports exact spec geometry constants and closed error metadata", () => {
    expect(ISO_F1_LEVELS).toEqual([0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]);
    expect([ISO_F1_STEP, ISO_F1_ASYMPTOTE_EPS, PR_AUTO_PADDING, PR_BOUNDS_MIN, PR_BOUNDS_MAX]).toEqual([
      0.001, 0.002, 0.03, -0.02, 1.02,
    ]);
    expect([PR_LABEL_FONT_SIZE, PR_MARKER_SIZE, PR_LANGUAGES]).toEqual([11.5, 10, ["en", "fr"]]);
    expect(Object.isFrozen(PR_DEFAULT_LAYOUT)).toBe(true);
    expect(PR_DEFAULT_LAYOUT).toEqual({ ml: 78, mt: 58, baseIw: 1332, baseIh: 760, baseMr: 30 });
    expect(PR_DEFAULT_LAYOUT.ml + PR_DEFAULT_LAYOUT.baseIw + PR_DEFAULT_LAYOUT.baseMr).toBe(1440);
    const plainErr = new PrecisionRecallChartError("BAD_VIEWPORT", "$.viewport");
    expect([plainErr instanceof Error, plainErr.name, plainErr.code, plainErr.path, plainErr.message]).toEqual([
      true, "PrecisionRecallChartError", "BAD_VIEWPORT", "$.viewport", "BAD_VIEWPORT at $.viewport",
    ]);
    const detailErr = new PrecisionRecallChartError("ESTIMATOR_MISMATCH", "$.records[0].weighted", "missing");
    expect([detailErr.code, detailErr.path, detailErr.message]).toEqual([
      "ESTIMATOR_MISMATCH", "$.records[0].weighted", "ESTIMATOR_MISMATCH at $.records[0].weighted: missing",
    ]);
    expect(catchCode(() => failPr("VIEWPORT_RANGE", "$.viewport.rMin", "out"))).toEqual([
      "PrecisionRecallChartError", "VIEWPORT_RANGE", "$.viewport.rMin",
    ]);
  });
});

function makePrRecord(over: Partial<BenchResultRecord> = {}): BenchResultRecord {
  const precision = over.precision === undefined ? 0.5 : over.precision;
  const recall = over.recall === undefined ? 0.4 : over.recall;
  const f1 = over.f1 === undefined ? (precision !== null && recall !== null ? (2 * precision * recall)
    / (precision + recall) : null) : over.f1;
  return {
    armId: "arm-astra-low", armMissionSha256: "a".repeat(64), missingDigestAllowed: false,
    provider: "OpenAI", model: "gpt-6-astra", modelLabel: "GPT-6 Astra low", proseName: "OpenAI Astra low",
    effort: "low", isCascade: false, isHighlighted: false, incomplete: false, field: "office.city",
    comparator: "generic", isPrimaryComparator: true, attempted: 20, accepted: 20, failed: 0, failuresByCode: {},
    unverifiedQuotesNulled: 0, unverifiedWholeRecordsDropped: null, goldPositive: 10, goldAbsent: 10, tp: 4, fp: 4,
    fpOnPresent: 4, fpOnAbsent: 0, fpElementsOnAbsent: 0, fn: 6, tn: 10, failedOnAbsent: 0, unresolved: 0,
    insufficient: 0, abstentionSpecificity: 1,
    sitePresence: {
      goldPresentSites: 10, goldAbsentSites: 10, unresolvedSites: 0, insufficientSites: 0, tpSites: 4, fnSites: 6,
      wrongValueOnPresentSites: 2, fpOnAbsentSites: 0, tnSites: 10, failedOnAbsentSites: 0, siteRecall: 0.4,
      siteRecallInterval: UNWEIGHTED_IV, siteAbstentionSpecificity: 1, siteAbstentionInterval: UNWEIGHTED_IV,
    },
    unweighted: { precision, recall, f1, precisionInterval: UNWEIGHTED_IV, recallInterval: UNWEIGHTED_IV },
    weighted: null, precision, recall, f1, precisionInterval: UNWEIGHTED_IV, recallInterval: UNWEIGHTED_IV,
    indeterminate: { precision: true, recall: true, f1: true }, calls: 20, callsPerItem: 1,
    tokens: { input: 100, output: 50, reasoning: 0, cached: "unknown", total: 150 },
    cost: {
      currency: "CAD", costBasisItems: 20, costUnknownReason: null, apiEquivalentTotal: 0.2,
      apiEquivalentPerItem: 0.01, tariffStatus: "primary", tariffSource: "src", tariffAsOf: "2026-11-20",
      fxApplied: null, seatStatus: "unknown", seatMethod: "unknown", seatUnknownReason: "missing-observation",
      seatSharePerItem: "unknown", seatCostPerItem: "unknown", seatPlan: null, seatMonthlyPrice: null,
      seatLimitScale: null, seatPlanSource: null, seatPlanAsOf: null,
    }, ...over,
  };
}

function makePrResults(records: BenchResultRecord[] = [makePrRecord()], over: Partial<BenchResultsFile["corpus"]> = {})
: BenchResultsFile {
  return {
    schemaId: "urn:engram:bench-results:1.0.0", schemaVersion: 1, generatedAt: "2026-11-28T10:00:00Z",
    campaignId: "lotb-eval", corpus: {
      partition: "eval", primaryEstimator: "unweighted", costBasisLabel: "extracted_packet", currency: "CAD",
      goldenMissionSha256: "b".repeat(64), candidateMissionSha256: "c".repeat(64), fieldShapeVerified: true,
      goldenSha256: "d".repeat(64), goldenIds: 20, fields: ["office.city"],
      annotatorCount: 3, krippendorffAlphaByField: { "office.city": 0.8 }, ...over,
    },
    supportFloors: { recallMinPositives: 30, precisionMinPredictions: 30, failureCeiling: 0.05 }, records,
  };
}

describe("BD-8 tree-02: field extraction, null-metric filtering and 4-edge auto-range", () => {
  it("extracts primary records, blocks null recall/precision and clamps all 4 auto-range edges", () => {
    const a1 = makePrRecord({ armId: "a1", precision: 0.995, recall: 0.005 });
    const a2 = makePrRecord({ armId: "a2", precision: 0.4, recall: 1 });
    const lowP = makePrRecord({ armId: "lowP", precision: 0.005, recall: 0.5 });
    const nullR = makePrRecord({ armId: "n2", precision: 0.6, recall: null, f1: null });
    const nullP = makePrRecord({ armId: "n3", precision: null, recall: 0.2, f1: null });
    expect(extractFieldRecords(makePrResults([nullR, nullP]), "office.city").numericArms).toEqual([]);
    const res = extractFieldRecords(makePrResults([a1, a2, nullP]), "office.city");
    expect([res.primaryRecords.length, res.numericArms.length, res.nullMetricArms]).toEqual([3, 2, [nullP]]);
    expect(computePrecisionRecallBounds(res.numericArms, null).bounds)
      .toEqual({ xMin: -0.02, xMax: 1.02, yMin: 0.37, yMax: 1.02, explicit: false });
    expect(computePrecisionRecallBounds([lowP], null).bounds)
      .toEqual({ xMin: 0.47, xMax: 0.53, yMin: -0.02, yMax: 0.035, explicit: false });
    expect(computePrecisionRecallBounds([], null).bounds)
      .toEqual({ xMin: -0.02, xMax: 1.02, yMin: -0.02, yMax: 1.02, explicit: false });
  });
});
