import { describe, expect, it } from "vitest";
import type { BenchInterval, BenchResultRecord } from "../src/bench-dossier/results-types.js";
import type { BenchResultsFile } from "../src/bench-dossier/results-types.js";
import { BenchResultsValidationError } from "../src/bench-dossier/results-guards.js";
import { SvgPrimitiveError } from "../src/bench-dossier/svg-primitives.js";
import {
  COST_DECADE_PAD, COST_DEFAULT_LAYOUT, COST_EMPTY_LOG_MAX, COST_EMPTY_LOG_MIN, COST_LANGUAGES,
  COST_LABEL_FONT_SIZE, COST_MARKER_SIZE, COST_TICK_MULTIPLIERS, COST_Y_AUTO_PADDING, COST_Y_MAX, COST_Y_MIN,
  F1CostChartError, failCost,
} from "../src/bench-dossier/chart-cost-types.js";
import { computeF1CostBounds, extractCostFieldRecords } from "../src/bench-dossier/chart-cost-bounds.js";
import { parseF1CostInput } from "../src/bench-dossier/chart-cost-input.js";
import {
  buildLogCostTicks, createCostCoordinateMappers, renderCostAxes,
} from "../src/bench-dossier/chart-cost-axes.js";
import { renderCostEffortSeries, renderSeatApiLinks } from "../src/bench-dossier/chart-cost-series.js";
import { collectCostShapeAndStateSwatches } from "../src/bench-dossier/chart-cost-swatches.js";
import { renderCostLegend } from "../src/bench-dossier/chart-cost-legend.js";
import { buildCostCopy, costLayerRank } from "../src/bench-dossier/chart-cost-copy.js";
import { buildCostPlotScene, costMarkerClearanceRadius } from "../src/bench-dossier/chart-cost-scene.js";
import { renderF1CostChart } from "../src/bench-dossier/chart-cost.js";
import type { PlottedCostArm } from "../src/bench-dossier/chart-cost-types.js";
import { SVG_THEME_CSS } from "../src/bench-dossier/svg-primitives.js";
import type { CostLogTick, F1CostChartInput } from "../src/bench-dossier/chart-cost-types.js";
import type { EffortLevel } from "../src/bench-dossier/results-types.js";
import type { GlyphShape, GlyphState } from "../src/bench-dossier/svg-primitives.js";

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

function makeCostResults(
  records: BenchResultRecord[] = [makeCostRecord()], over: Partial<BenchResultsFile["corpus"]> = {},
): BenchResultsFile {
  return {
    schemaId: "urn:engram:bench-results:1.0.0", schemaVersion: 1, generatedAt: "2026-11-29T12:00:00Z",
    campaignId: "lotb-eval", corpus: {
      partition: "eval", primaryEstimator: "unweighted", costBasisLabel: "extracted_packet", currency: "CAD",
      goldenMissionSha256: "b".repeat(64), candidateMissionSha256: "c".repeat(64), fieldShapeVerified: true,
      goldenSha256: "d".repeat(64), goldenIds: 20, fields: ["office.city"], annotatorCount: 3,
      krippendorffAlphaByField: { "office.city": 0.8 }, ...over,
    },
    supportFloors: { recallMinPositives: 30, precisionMinPredictions: 30, failureCeiling: 0.05 }, records,
  };
}

const WEIGHTED_IV: BenchInterval = {
  estimator: "weighted", method: "design_bootstrap_95", clustering: "group_resampled",
  valid: true, low: 0.32, high: 0.72,
};

function makeEstCostRec(
  over: Partial<BenchResultRecord> = {},
  costOver: Partial<BenchResultRecord["cost"]> = {},
  weighted = false,
): BenchResultRecord {
  const rec = makeCostRecord(over, costOver);
  if (!weighted) return rec;
  const p = rec.precision, r = rec.recall, f1 = rec.f1;
  return {
    ...rec, unweighted: {
      precision: 0.11, recall: 0.12, f1: 0.115, precisionInterval: UNWEIGHTED_IV, recallInterval: UNWEIGHTED_IV,
    },
    weighted: {
      scheme: "ht_v1", deff: 1.14, nEff: 18, precision: p, recall: r, f1,
      precisionInterval: WEIGHTED_IV, recallInterval: WEIGHTED_IV,
    },
    precisionInterval: WEIGHTED_IV, recallInterval: WEIGHTED_IV,
  };
}

describe("BD-9 tree-03: partitioning, C_+ seat bounds and index-1 invariants", () => {
  it("partitions seat-only, 0-cash, missing-source and null-F1 arms with 4-edge bounds", () => {
    const apiSeat = makeCostRecord({ armId: "as", f1: 0.995 }, {
      apiEquivalentPerItem: 0.015, seatStatus: "measured", seatMethod: "weekly_burn_delta",
      seatUnknownReason: null, seatCostPerItem: 0.002, seatSharePerItem: 0.0001,
    });
    const seatOnlyUnk = makeCostRecord({ armId: "su", f1: 0.005 }, {
      apiEquivalentTotal: "unknown", apiEquivalentPerItem: "unknown", costUnknownReason: "unpriced-mission",
      seatStatus: "estimated", seatMethod: "api_cost_proportional", seatUnknownReason: null, seatCostPerItem: 0.25,
    });
    const seatOnlyZero = makeCostRecord({ armId: "sz", f1: 0.55 }, {
      apiEquivalentTotal: 0, apiEquivalentPerItem: 0, seatStatus: "measured", seatMethod: "weekly_burn_delta",
      seatUnknownReason: null, seatCostPerItem: 0.005, seatSharePerItem: 0.0002,
    });
    const zeroUnk = makeCostRecord({ armId: "zu", f1: 0.5 }, { apiEquivalentTotal: 0, apiEquivalentPerItem: 0 });
    const zeroBoth = makeCostRecord({ armId: "zb", f1: 0.5 }, {
      apiEquivalentTotal: 0, apiEquivalentPerItem: 0, seatStatus: "measured",
      seatMethod: "weekly_burn_delta", seatUnknownReason: null, seatCostPerItem: 0, seatSharePerItem: 0,
    });
    const missUnk = makeCostRecord({ armId: "mu", f1: 0.4 }, {
      apiEquivalentTotal: "unknown", apiEquivalentPerItem: "unknown", costUnknownReason: "missing-usage",
    });
    const zeroSeat = makeCostRecord({ armId: "mz", f1: 0.4 }, {
      apiEquivalentTotal: "unknown", apiEquivalentPerItem: "unknown", costUnknownReason: "unpriced-mission",
      seatStatus: "measured", seatMethod: "weekly_burn_delta", seatUnknownReason: null,
      seatCostPerItem: 0, seatSharePerItem: 0,
    });
    const nilF1 = makeCostRecord({ armId: "nf", f1: null }, { apiEquivalentPerItem: 0.05 });
    const sec = makeCostRecord({ armId: "as", comparator: "alt", isPrimaryComparator: false, f1: 0.1 }, {
      currency: "USD",
    });
    const other = makeCostRecord({ armId: "of", field: "office.province", f1: 0.1 }, { apiEquivalentPerItem: 50 });
    const res = extractCostFieldRecords(makeCostResults([
      apiSeat, seatOnlyUnk, seatOnlyZero, zeroUnk, zeroBoth, missUnk, zeroSeat, nilF1, sec, other,
    ], { fields: ["office.city", "office.province"] }), "office.city");
    expect([extractCostFieldRecords(makeCostResults(), "office.city").plottableArms.length,
      res.primaryRecords.length, res.plottableArms, res.nullMetricArms, res.zeroCashArms,
      res.missingSourceArms]).toEqual([
      1, 8, [apiSeat, seatOnlyUnk, seatOnlyZero], [nilF1], [zeroUnk, zeroBoth, zeroSeat], [missUnk],
    ]);
    expect(computeF1CostBounds(res.plottableArms)).toEqual({
      logXMin: -3.15, logXMax: 0.15, yMin: -0.02, yMax: 1.02, hasPositiveCosts: true,
    });
    expect(computeF1CostBounds([nilF1, zeroUnk])).toEqual({
      logXMin: -4, logXMax: 0, yMin: -0.02, yMax: 1.02, hasPositiveCosts: false,
    });
  });

  it("refuses unknown field, index-1 comparator, currency, cost/seat and N3 mismatches", () => {
    const msg = (fn: () => unknown): string => {
      try { fn(); } catch (err) { return (err as Error).message; }
      throw new Error("expected error");
    };
    expect([
      catchCode(() => extractCostFieldRecords(makeCostResults(), "unknown")),
      msg(() => extractCostFieldRecords(makeCostResults(), "bad.field")),
      catchCode(() => extractCostFieldRecords(makeCostResults([
        makeCostRecord({ armId: "a" }),
        makeCostRecord({ armId: "b", isPrimaryComparator: false }),
        makeCostRecord({ armId: "b", comparator: "alt", isPrimaryComparator: false }),
      ]), "office.city")),
      catchCode(() => extractCostFieldRecords(makeCostResults([
        makeCostRecord({ armId: "a" }),
        makeCostRecord({ armId: "a", comparator: "alt", isPrimaryComparator: true }),
      ]), "office.city")),
      catchCode(() => extractCostFieldRecords(makeCostResults([
        makeCostRecord({ armId: "a" }),
        makeCostRecord({ armId: "b" }, { currency: "USD" }),
      ]), "office.city")),
      msg(() => extractCostFieldRecords(makeCostResults([
        makeCostRecord({ armId: "a" }),
        makeCostRecord({ armId: "b" }, { currency: "USD" }),
      ]), "office.city")),
      catchCode(() => extractCostFieldRecords(makeCostResults([
        makeCostRecord({ armId: "a" }),
        makeCostRecord({ armId: "b" }, { costUnknownReason: "missing-usage", apiEquivalentPerItem: 0.01 }),
      ]), "office.city")),
      catchCode(() => extractCostFieldRecords(makeCostResults([
        makeCostRecord({ armId: "a" }),
        makeCostRecord({ armId: "b" }, { costUnknownReason: null, apiEquivalentPerItem: "unknown" }),
      ]), "office.city")),
      catchCode(() => extractCostFieldRecords(makeCostResults([
        makeCostRecord({ armId: "a" }),
        makeCostRecord({ armId: "b" }, { seatStatus: "measured", seatCostPerItem: "unknown" }),
      ]), "office.city")),
      catchCode(() => extractCostFieldRecords(makeCostResults([
        makeCostRecord({ armId: "a" }),
        makeCostRecord({ armId: "b" }, { seatStatus: "unknown", seatCostPerItem: 0.01 }),
      ]), "office.city")),
    ]).toEqual([
      ["F1CostChartError", "UNKNOWN_FIELD", "$.field"],
      "UNKNOWN_FIELD at $.field: bad.field",
      ["F1CostChartError", "PRIMARY_COMPARATOR", "$.records[1].isPrimaryComparator"],
      ["F1CostChartError", "PRIMARY_COMPARATOR", "$.records[1].isPrimaryComparator"],
      ["F1CostChartError", "CURRENCY_MISMATCH", "$.records[1].cost.currency"],
      "CURRENCY_MISMATCH at $.records[1].cost.currency: expected CAD",
      ["F1CostChartError", "COST_CONSISTENCY", "$.records[1].cost.apiEquivalentPerItem"],
      ["F1CostChartError", "COST_CONSISTENCY", "$.records[1].cost.apiEquivalentPerItem"],
      ["F1CostChartError", "SEAT_CONSISTENCY", "$.records[1].cost.seatCostPerItem"],
      ["F1CostChartError", "SEAT_CONSISTENCY", "$.records[1].cost.seatCostPerItem"],
    ]);
  });
});

describe("BD-9 tree-04: N3 estimator pairing at records[1] and seat-driven decade bounds", () => {
  it("enforces N3 weighted/unweighted pairing at records[1], 1e-12 tolerance, null-vs-0 and seat C_+ bounds", () => {
    const okW = makeEstCostRec({ armId: "ok" }, {}, true);
    const badW = makeEstCostRec({ armId: "bad" }, {}, true);
    expect(extractCostFieldRecords(makeCostResults([
      okW, { ...badW, f1: badW.f1! + 5e-13 },
    ], { primaryEstimator: "weighted" }), "office.city").plottableArms[1]?.f1).toBe(badW.f1! + 5e-13);
    for (const [patch, path] of [
      [{ weighted: null }, "$.records[1].weighted"],
      [{ precision: 0.1 }, "$.records[1].precision"],
      [{ recall: 0.1 }, "$.records[1].recall"],
      [{ f1: 0.1 }, "$.records[1].f1"],
      [{ weighted: { ...badW.weighted!, f1: 0 }, f1: null }, "$.records[1].f1"],
      [{ weighted: { ...badW.weighted!, f1: null }, f1: 0 }, "$.records[1].f1"],
      [{ precisionInterval: UNWEIGHTED_IV }, "$.records[1].precisionInterval.estimator"],
      [{ recallInterval: UNWEIGHTED_IV }, "$.records[1].recallInterval.estimator"],
      [{ precisionInterval: { ...WEIGHTED_IV, method: "wilson_95_unweighted" } }, "$.records[1].precisionInterval"],
      [{ precisionInterval: { ...WEIGHTED_IV, clustering: "independent_site" } }, "$.records[1].precisionInterval"],
      [{ precisionInterval: { ...WEIGHTED_IV, valid: false } }, "$.records[1].precisionInterval"],
      [{ precisionInterval: { ...WEIGHTED_IV, low: 0.1 } }, "$.records[1].precisionInterval"],
      [{ recallInterval: { ...WEIGHTED_IV, high: 0.9 } }, "$.records[1].recallInterval"],
    ] as [Partial<BenchResultRecord>, string][]) {
      expect(catchCode(() => extractCostFieldRecords(
        makeCostResults([okW, { ...badW, ...patch }], { primaryEstimator: "weighted" }), "office.city",
      ))).toEqual(["F1CostChartError", "ESTIMATOR_MISMATCH", path]);
    }
    const okU = makeEstCostRec({ armId: "ok" }, {}, false);
    const badU = makeEstCostRec({ armId: "bad" }, {}, false);
    for (const [patch, path] of [
      [{ precision: 0.1 }, "$.records[1].precision"],
      [{ recall: 0.1 }, "$.records[1].recall"],
      [{ f1: 0.1 }, "$.records[1].f1"],
      [{ unweighted: { ...badU.unweighted, f1: 0 }, f1: null }, "$.records[1].f1"],
      [{ unweighted: { ...badU.unweighted, f1: null }, f1: 0 }, "$.records[1].f1"],
      [{ precisionInterval: WEIGHTED_IV }, "$.records[1].precisionInterval.estimator"],
      [{ recallInterval: WEIGHTED_IV }, "$.records[1].recallInterval.estimator"],
      [{ precisionInterval: { ...UNWEIGHTED_IV, method: "design_bootstrap_95" } }, "$.records[1].precisionInterval"],
      [{ precisionInterval: { ...UNWEIGHTED_IV, low: 0.1 } }, "$.records[1].precisionInterval"],
      [{ recallInterval: { ...UNWEIGHTED_IV, high: 0.9 } }, "$.records[1].recallInterval"],
    ] as [Partial<BenchResultRecord>, string][]) {
      expect(catchCode(() => extractCostFieldRecords(
        makeCostResults([okU, { ...badU, ...patch }]), "office.city",
      ))).toEqual(["F1CostChartError", "ESTIMATOR_MISMATCH", path]);
    }
    const seatMin = makeCostRecord({ armId: "sm", f1: 0.4 }, {
      apiEquivalentTotal: 0, apiEquivalentPerItem: 0, seatStatus: "measured",
      seatMethod: "weekly_burn_delta", seatUnknownReason: null, seatCostPerItem: 0.0002, seatSharePerItem: 0.0001,
    });
    const seatMax = makeCostRecord({ armId: "sx", f1: 0.7 }, {
      apiEquivalentPerItem: 0.02, seatStatus: "estimated", seatMethod: "api_cost_proportional",
      seatUnknownReason: null, seatCostPerItem: 2.5,
    });
    expect(computeF1CostBounds([seatMin, seatMax])).toEqual({
      logXMin: -4.15, logXMax: 1.15, yMin: 0.37, yMax: 0.73, hasPositiveCosts: true,
    });
  });
});

describe("BD-9 tree-05: parseF1CostInput defaults and Check 4/8/9 negatives", () => {
  it("resolves absent, undefined and explicit non-default inputs and refuses malformed slots", () => {
    const base = { results: makeCostResults([makeCostRecord({ f1: 0.6 })]), field: "office.city" };
    const def = parseF1CostInput(base);
    const undef = parseF1CostInput({ ...base, fontSize: undefined, language: undefined, title: undefined });
    const custom = parseF1CostInput({ ...base, fontSize: 13, language: "fr", title: "  Titre Coût  " });
    expect([def.fontSize, def.language, def.title, def.bounds.hasPositiveCosts, def.plottableArms.length]).toEqual([
      11.5, "en", null, true, 1,
    ]);
    expect([undef.fontSize, undef.language, undef.title, undef.field]).toEqual([11.5, "en", null, "office.city"]);
    expect([custom.fontSize, custom.language, custom.title, custom.bounds]).toEqual([
      13, "fr", "Titre Coût", { logXMin: -2.15, logXMax: -1.85, yMin: 0.57, yMax: 0.63, hasPositiveCosts: true },
    ]);
    for (const [bad, exp] of [
      [null, ["BenchResultsValidationError", "NOT_OBJECT", "$"]],
      [{ field: "office.city" }, ["BenchResultsValidationError", "MISSING_KEY", "$.results"]],
      [{ results: makeCostResults() }, ["BenchResultsValidationError", "MISSING_KEY", "$.field"]],
      [{ ...base, extra: 1 }, ["BenchResultsValidationError", "UNKNOWN_KEY", "$.extra"]],
      [{ ...base, results: {} }, ["BenchResultsValidationError", "MISSING_KEY", "$.schemaId"]],
      [{ ...base, results: makeCostResults([], { costBasisLabel: "unknown" as never }) },
        ["BenchResultsValidationError", "BAD_ENUM", "$.corpus.costBasisLabel"]],
      [{ ...base, results: makeCostResults([makeCostRecord(), { ...makeCostRecord(), f1: "unknown" as never }]) },
        ["BenchResultsValidationError", "WRONG_TYPE", "$.records[1].f1"]],
      [{ ...base, results: makeCostResults([makeCostRecord(), makeCostRecord({}, { apiEquivalentPerItem: -1 })]) },
        ["BenchResultsValidationError", "NEGATIVE", "$.records[1].cost.apiEquivalentPerItem"]],
      [{ ...base, results: makeCostResults([
        makeCostRecord(), makeCostRecord({}, { seatCostPerItem: null as never }),
      ]) }, ["BenchResultsValidationError", "WRONG_TYPE", "$.records[1].cost.seatCostPerItem"]],
      [{ ...base, field: undefined }, ["SvgPrimitiveError", "EMPTY_STRING", "$.field"]],
      [{ ...base, field: "" }, ["SvgPrimitiveError", "EMPTY_STRING", "$.field"]],
      [{ ...base, field: "   " }, ["SvgPrimitiveError", "EMPTY_STRING", "$.field"]],
      [{ ...base, field: null }, ["SvgPrimitiveError", "EMPTY_STRING", "$.field"]],
      [{ ...base, field: "unknown" }, ["F1CostChartError", "UNKNOWN_FIELD", "$.field"]],
      [{ ...base, fontSize: null }, ["SvgPrimitiveError", "BAD_NUMBER", "$.fontSize"]],
      [{ ...base, fontSize: "unknown" }, ["SvgPrimitiveError", "BAD_NUMBER", "$.fontSize"]],
      [{ ...base, fontSize: Number.NaN }, ["SvgPrimitiveError", "BAD_NUMBER", "$.fontSize"]],
      [{ ...base, fontSize: Number.POSITIVE_INFINITY }, ["SvgPrimitiveError", "BAD_NUMBER", "$.fontSize"]],
      [{ ...base, fontSize: 0 }, ["SvgPrimitiveError", "NON_POSITIVE", "$.fontSize"]],
      [{ ...base, fontSize: -2 }, ["SvgPrimitiveError", "NON_POSITIVE", "$.fontSize"]],
      [{ ...base, language: null }, ["SvgPrimitiveError", "BAD_ENUM", "$.language"]],
      [{ ...base, language: "unknown" }, ["SvgPrimitiveError", "BAD_ENUM", "$.language"]],
      [{ ...base, language: "de" }, ["SvgPrimitiveError", "BAD_ENUM", "$.language"]],
      [{ ...base, title: null }, ["SvgPrimitiveError", "EMPTY_STRING", "$.title"]],
      [{ ...base, title: "" }, ["SvgPrimitiveError", "EMPTY_STRING", "$.title"]],
      [{ ...base, title: "   " }, ["SvgPrimitiveError", "EMPTY_STRING", "$.title"]],
      [{ ...base, title: 123 }, ["SvgPrimitiveError", "EMPTY_STRING", "$.title"]],
    ] as const) {
      expect(catchCode(() => parseF1CostInput(bad as never))).toEqual(exp);
    }
  });
});

describe("BD-9 tree-06: log10 mappers and 1-2-5 decade ticks", () => {
  it("maps log10 costs, fallback [-4, 0] ticks, negative/positive decades and sub-1e-6 ticks", () => {
    const { mapX, mapY } = createCostCoordinateMappers(
      { logXMin: -3, logXMax: 0, yMin: 0.2, yMax: 0.8, hasPositiveCosts: true },
      { ml: 100, mt: 50, baseIw: 900, baseIh: 600, baseMr: 20 },
    );
    expect([mapX(0.001), mapX(0.01), mapX(0.1), mapX(1), mapY(0.2), mapY(0.5), mapY(0.8)]).toEqual([
      100, 400, 700, 1000, 650, 350.00000000000006, 50,
    ]);
    expect(buildLogCostTicks(-4, 0)).toEqual([
      { value: 0.0001, logValue: -4, label: "0.0001" },
      { value: 0.0002, logValue: Math.log10(0.0002), label: "0.0002" },
      { value: 0.0005, logValue: Math.log10(0.0005), label: "0.0005" },
      { value: 0.001, logValue: -3, label: "0.001" },
      { value: 0.002, logValue: Math.log10(0.002), label: "0.002" },
      { value: 0.005, logValue: Math.log10(0.005), label: "0.005" },
      { value: 0.01, logValue: -2, label: "0.01" },
      { value: 0.02, logValue: Math.log10(0.02), label: "0.02" },
      { value: 0.05, logValue: Math.log10(0.05), label: "0.05" },
      { value: 0.1, logValue: -1, label: "0.1" },
      { value: 0.2, logValue: Math.log10(0.2), label: "0.2" },
      { value: 0.5, logValue: Math.log10(0.5), label: "0.5" },
      { value: 1, logValue: 0, label: "1" },
    ]);
    expect(buildLogCostTicks(-7.15, -5.85).map((t) => [t.value, t.label])).toEqual([
      [1e-7, "1e-7"], [2e-7, "2e-7"], [5e-7, "5e-7"], [1e-6, "0.000001"],
    ]);
    expect(buildLogCostTicks(-0.15, 1.15).map((t) => [t.value, t.label])).toEqual([
      [1, "1"], [2, "2"], [5, "5"], [10, "10"],
    ]);
  });
});

describe("BD-9 tree-07: renderCostAxes, horizontal seat->API links and effort series", () => {
  it("renders widened/escaped axes, horizontal seat->API links and separate API/seat effort paths", () => {
    const axesSvg = renderCostAxes({
      bounds: { logXMin: -2, logXMax: -1, yMin: 0.2, yMax: 0.8, hasPositiveCosts: true },
      layout: { ml: 78, mt: 58, baseIw: 1000, baseIh: 500, baseMr: 30 },
      plotHeight: 600, totalWidth: 1600, xTicks: buildLogCostTicks(-2, -1),
      title: "T <1>", subtitle: "S & 2", xTitle: "Cost <CAD>", yTitle: "F1 <A&B>",
    });
    expect(axesSvg).toBe(
      '<text x="800" y="24" font-size="16" font-weight="700" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">T &lt;1&gt;</text>'
      + '<text x="800" y="44" font-size="12" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">S &amp; 2</text>'
      + '<line x1="78" y1="58" x2="78" y2="658" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ' stroke-width="1"/><text x="78" y="676" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0.01</text>'
      + '<line x1="379.03" y1="58" x2="379.03" y2="658" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ' stroke-width="1"/><text x="379.03" y="676" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0.02</text>'
      + '<line x1="776.97" y1="58" x2="776.97" y2="658" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ' stroke-width="1"/><text x="776.97" y="676" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0.05</text>'
      + '<line x1="1078" y1="58" x2="1078" y2="658" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ' stroke-width="1"/><text x="1078" y="676" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0.1</text>'
      + '<line x1="78" y1="658" x2="1078" y2="658" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ' stroke-width="1"/><text x="70" y="662" font-size="11" font-weight="400" text-anchor="end"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0.2</text>'
      + '<line x1="78" y1="558" x2="1078" y2="558" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ' stroke-width="1"/><text x="70" y="562" font-size="11" font-weight="400" text-anchor="end"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0.3</text>'
      + '<line x1="78" y1="458" x2="1078" y2="458" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ' stroke-width="1"/><text x="70" y="462" font-size="11" font-weight="400" text-anchor="end"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0.4</text>'
      + '<line x1="78" y1="358" x2="1078" y2="358" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ' stroke-width="1"/><text x="70" y="362" font-size="11" font-weight="400" text-anchor="end"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0.5</text>'
      + '<line x1="78" y1="258" x2="1078" y2="258" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ' stroke-width="1"/><text x="70" y="262" font-size="11" font-weight="400" text-anchor="end"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0.6</text>'
      + '<line x1="78" y1="158" x2="1078" y2="158" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ' stroke-width="1"/><text x="70" y="162" font-size="11" font-weight="400" text-anchor="end"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0.7</text>'
      + '<line x1="78" y1="58" x2="1078" y2="58" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ' stroke-width="1"/><text x="70" y="62" font-size="11" font-weight="400" text-anchor="end"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0.8</text>'
      + '<rect x="78" y="58" width="1000" height="600" fill="none"'
      + ' stroke="var(--st-semantic-border-strong, #94a3b8)" stroke-width="1"/>'
      + '<text x="578" y="702" font-size="13" font-weight="700" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">Cost &lt;CAD&gt;</text>'
      + '<text x="20" y="358" font-size="13" font-weight="700" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)" transform="rotate(-90 20 358)">F1 &lt;A&amp;B&gt;</text>',
    );
    const mkArm = (
      id: string, provider: string, model: string, effort: PlottedCostArm["effort"],
      apiX: number | null, seatX: number | null, y: number, color: string,
      over: Partial<BenchResultRecord> = {},
    ): PlottedCostArm => ({
      record: makeCostRecord({ armId: id, provider, model, effort, ...over }),
      f1: 0.5, apiCost: apiX ? 0.01 : null, seatCost: seatX ? 0.005 : null,
      anchor: apiX !== null ? "api" : "seat", apiX, seatX, x: apiX ?? seatX!, y,
      color, shape: "circle", apiState: apiX ? "api_filled" : null, seatState: seatX ? "seat_measured_hollow" : null,
      effort,
    });
    const arms: PlottedCostArm[] = [
      mkArm("z1", "zai", "zai-glm-5-3-high", "high", 500, 300, 200, "c&1"),
      mkArm("z2", "Zhipu", "zai-glm-5-3-low", "low", 400, 200, 300, "c&1"),
      mkArm("eq", "OpenAI", "gpt-6-astra", "medium", 600, 600, 250, "c2"),
      mkArm("inc", "zai", "zai-glm-5-3-max", "max", 550, 350, 150, "c&1", { incomplete: true }),
      mkArm("cas", "Cascades", "cp", "cascade", 700, null, 180, "c3", { isCascade: true }),
    ];
    expect(renderSeatApiLinks(arms)).toEqual({
      linkPathsXml:
        '<path d="M300 200 L500 200" fill="none" stroke="c&amp;1" stroke-width="1.5" opacity="0.75"/>'
        + '<path d="M200 300 L400 300" fill="none" stroke="c&amp;1" stroke-width="1.5" opacity="0.75"/>'
        + '<path d="M350 150 L550 150" fill="none" stroke="c&amp;1" stroke-width="1.5" opacity="0.75"/>',
      linkSegments: [
        { x1: 300, y1: 200, x2: 500, y2: 200 },
        { x1: 200, y1: 300, x2: 400, y2: 300 },
        { x1: 350, y1: 150, x2: 550, y2: 150 },
      ],
    });
    expect(renderCostEffortSeries(arms)).toEqual({
      effortPathsXml:
        '<path d="M400 300 L500 200" fill="none" stroke="c&amp;1" stroke-width="1.3" stroke-dasharray="4 2"'
        + ' opacity="0.8"/>'
        + '<path d="M200 300 L300 200" fill="none" stroke="c&amp;1" stroke-width="1.3" stroke-dasharray="4 2"'
        + ' opacity="0.8"/>',
      effortSegments: [
        { x1: 400, y1: 300, x2: 500, y2: 200 },
        { x1: 200, y1: 300, x2: 300, y2: 200 },
      ],
    });
  });
});

describe("BD-9 tree-08: cost shape and state swatches in EN and FR", () => {
  it("collects sorted model shapes, cost/seat/link/effort states and exact draw SVGs in EN and FR", () => {
    const mk = (
      model: string, shape: PlottedCostArm["shape"], apiState: PlottedCostArm["apiState"],
      seatState: PlottedCostArm["seatState"], apiX: number | null, seatX: number | null,
      over: Partial<BenchResultRecord> = {},
    ): PlottedCostArm => ({
      record: makeCostRecord({ model, ...over }), f1: 0.5, apiCost: apiX ? 0.01 : null,
      seatCost: seatX ? 0.005 : null, anchor: apiX ? "api" : "seat", apiX, seatX, x: apiX ?? seatX!, y: 100,
      color: "var(--st-semantic-data-category1, #4E79A7)", shape, apiState, seatState, effort: "low",
    });
    const arms: PlottedCostArm[] = [
      mk("gpt-6-astra-low", "circle", "api_filled", "seat_measured_hollow", 300, 200),
      mk("claude-opus-5", "circle", "highlighted", "seat_estimated_hollow_dotted", 400, 250, { isHighlighted: true }),
      mk("cp", "star", "incomplete_hollow_dashed", null, 500, null, { incomplete: true, isCascade: true }),
    ];
    const sec = "var(--st-semantic-text-secondary, #475569)";
    const pri = "var(--st-semantic-text-primary, #0f172a)";
    const def = "var(--st-semantic-surface-default, #ffffff)";
    expect(collectCostShapeAndStateSwatches(arms, true, "en").map((s) => [s.label, s.draw(80, 900)])).toEqual([
      ["circle: claude-opus-5, gpt-6-astra",
        `<circle cx="85" cy="896" r="4.5" fill="${sec}" stroke="${pri}" stroke-width="1"/>`],
      ["star: Cascade",
        '<polygon points="85,889.25 86.79,893.54 91.42,893.91 87.89,896.94 88.97,901.46'
        + ` 85,899.04 81.03,901.46 82.11,896.94 78.58,893.91 83.21,893.54" fill="${sec}" stroke="${pri}"`
        + ' stroke-width="1"/>'],
      ["API cost (filled)", `<circle cx="85" cy="896" r="4.5" fill="${sec}" stroke="${pri}" stroke-width="1"/>`],
      ["Seat measured (solid hollow)",
        `<circle cx="85" cy="896" r="4.5" fill="${def}" stroke="${sec}" stroke-width="1.9"/>`],
      ["Seat estimated (dotted hollow)",
        `<circle cx="85" cy="896" r="4.5" fill="${def}" stroke="${sec}" stroke-width="1.9"`
        + ' stroke-dasharray="2 2"/>'],
      ["Seat → API link",
        `<path d="M80 896 L92 896" fill="none" stroke="${sec}" stroke-width="1.5" opacity="0.75"/>`],
      ["Incomplete",
        `<circle cx="85" cy="896" r="4.5" fill="${def}" stroke="${sec}" stroke-width="1.9" stroke-dasharray="3.5 2"/>`],
      ["Highlighted", `<circle cx="85" cy="896" r="4.5" fill="${sec}" stroke="${pri}" stroke-width="2.4"/>`],
      ["Effort progression", `<path d="M80 896 L92 896" fill="none" stroke="${sec}"`
        + ' stroke-width="1.3" stroke-dasharray="4 2"/>'],
    ]);
    expect(collectCostShapeAndStateSwatches([arms[0]!], false, "fr").map((s) => s.label)).toEqual([
      "circle: gpt-6-astra", "Coût API (plein)", "Siège mesuré (creux plein)", "Lien siège → API",
    ]);
    expect(collectCostShapeAndStateSwatches([arms[1]!, arms[2]!], false, "fr").map((s) => s.label)).toEqual([
      "circle: claude-opus-5", "star: Cascade", "Coût API (plein)", "Siège estimé (creux pointillé)",
      "Lien siège → API", "Incomplet", "Mis en avant",
    ]);
    expect(collectCostShapeAndStateSwatches([
      mk("gpt-6-astra", "circle", null, "seat_measured_hollow", null, 200),
    ], true, "fr").map((s) => s.label)).toEqual([
      "circle: gpt-6-astra", "Siège mesuré (creux plein)", "Progression d'effort",
    ]);
  });
});

describe("BD-9 tree-09: renderCostLegend bilingual notes, wrap and empty height", () => {
  it("renders separate 0-cash, missing-source and null-F1 notes, empty state and narrow wraps", () => {
    const emptyEn = renderCostLegend({
      ml: 78, totalWidth: 1440, legendTop: 890, primaryRecords: [], plottedArms: [],
      nullMetricArms: [], zeroCashArms: [], missingSourceArms: [], tieFootnotes: [],
      estimatorLabel: "Unweighted sample", partitionTag: "eval", currency: "CAD",
      hasEffortPaths: false, language: "en",
    });
    expect([emptyEn.legendHeight, emptyEn.legendNotes, emptyEn.legendXml]).toEqual([
      44,
      ["Estimator: Unweighted sample · Partition: eval · Currency: CAD",
        "No primary records with positive cost and numeric F1."],
      '<text x="78" y="890" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">'
      + 'Estimator: Unweighted sample · Partition: eval · Currency: CAD</text>'
      + '<text x="78" y="908" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">'
      + 'No primary records with positive cost and numeric F1.</text>',
    ]);
    const emptyFr = renderCostLegend({
      ml: 78, totalWidth: 120, legendTop: 890,
      primaryRecords: [makeCostRecord({ armId: "p1", provider: "OpenAI", modelLabel: "P1" })],
      plottedArms: [], nullMetricArms: [makeCostRecord({ modelLabel: "N1" })],
      zeroCashArms: [makeCostRecord({ modelLabel: "Z1" })],
      missingSourceArms: [makeCostRecord({ modelLabel: "M1" })],
      tieFootnotes: [{ id: 1, tag: "#1", names: ["A", "B"], items: [], text: "#1: A / B" }],
      estimatorLabel: "Pondéré Horvitz–Thompson", partitionTag: "sealed [p2]", currency: "USD",
      hasEffortPaths: false, language: "fr",
    });
    expect([emptyFr.legendHeight, emptyFr.legendNotes]).toEqual([
      192,
      [
        "Estimateur : Pondéré Horvitz–Thompson · Partition : sealed [p2] · Devise : USD",
        "#1: A / B",
        "Omis (F1 nul) : N1",
        "Omis (coût nul) : Z1",
        "Omis (source manquante) : M1",
        "Aucun bras à coût positif et F1 numérique.",
      ],
    ]);
    const pArm: PlottedCostArm = {
      record: makeCostRecord({ armId: "a", modelLabel: "A" }), f1: 0.5, apiCost: 0.01, seatCost: null,
      anchor: "api", apiX: 300, seatX: null, x: 300, y: 200, color: "var(--st-semantic-data-category1, #4E79A7)",
      shape: "circle", apiState: "api_filled", seatState: null, effort: "low",
    };
    const fullEn = renderCostLegend({
      ml: 78, totalWidth: 260, legendTop: 890,
      primaryRecords: [pArm.record, makeCostRecord({ armId: "g", provider: "Google" })],
      plottedArms: [pArm], nullMetricArms: [makeCostRecord({ modelLabel: "NilF1" })],
      zeroCashArms: [makeCostRecord({ modelLabel: "ZeroC" })],
      missingSourceArms: [makeCostRecord({ modelLabel: "MissC" })],
      tieFootnotes: [], estimatorLabel: "Unweighted sample", partitionTag: "eval", currency: "CAD",
      hasEffortPaths: false, language: "en",
    });
    expect([fullEn.legendHeight, fullEn.legendNotes]).toEqual([
      164,
      [
        "Estimator: Unweighted sample · Partition: eval · Currency: CAD",
        "Omitted (null F1): NilF1",
        "Omitted (0-cash): ZeroC",
        "Omitted (missing source): MissC",
      ],
    ]);
  });
});

describe("BD-9 tree-10: buildCostCopy 2x2 estimator x language, 3 costBasisLabels and costLayerRank", () => {
  it("covers full estimator x language matrix, all costBasisLabels, currencies and z-order ranks", () => {
    expect(buildCostCopy({
      fieldDisplay: "municipalité", estimator: "weighted", partition: "eval", goldenLabel: "pass1",
      campaignId: "lotb", currency: "CAD", costBasisLabel: "extracted_packet", customTitle: null,
      language: "fr", plottedCount: 5, nullCount: 1, zeroCashCount: 2, missingSourceCount: 3,
    })).toEqual({
      estimatorLabel: "Pondéré Horvitz–Thompson", partitionTag: "eval [pass1]",
      title: "municipalité — F1 et coût",
      subtitle: "Pondéré Horvitz–Thompson · eval [pass1] · lotb · CAD",
      xTitle: "Coût par dossier extrait, CAD (échelle log)",
      yTitle: "F1 (Pondéré Horvitz–Thompson · eval [pass1])",
      description: "municipalité — F1 et coût (Pondéré Horvitz–Thompson, eval [pass1], CAD) :"
        + " 5 tracés, 1 F1 nul, 2 à coût nul, 3 source manquante.",
    });
    expect(buildCostCopy({
      fieldDisplay: "office city", estimator: "unweighted", partition: "sealed",
      campaignId: "c1", currency: "USD", costBasisLabel: "attempted_id", customTitle: "Custom EN",
      language: "en", plottedCount: 4, nullCount: 0, zeroCashCount: 1, missingSourceCount: 2,
    })).toEqual({
      estimatorLabel: "Unweighted sample", partitionTag: "sealed", title: "Custom EN",
      subtitle: "Unweighted sample · sealed · c1 · USD",
      xTitle: "Cost per attempted ID, USD (log scale)",
      yTitle: "F1 (Unweighted sample · sealed)",
      description: "Custom EN (Unweighted sample, sealed, USD): 4 plotted, 0 null F1, 1 0-cash, 2 missing source.",
    });
    expect([
      buildCostCopy({
        fieldDisplay: "postal code", estimator: "weighted", partition: "pilot", campaignId: "c2",
        currency: "CAD", costBasisLabel: "supplied_id", customTitle: null, language: "en",
        plottedCount: 2, nullCount: 1, zeroCashCount: 0, missingSourceCount: 1,
      }).xTitle,
      buildCostCopy({
        fieldDisplay: "code postal", estimator: "unweighted", partition: "eval", campaignId: "c2",
        currency: "USD", costBasisLabel: "attempted_id", customTitle: null, language: "fr",
        plottedCount: 1, nullCount: 0, zeroCashCount: 0, missingSourceCount: 0,
      }).xTitle,
      buildCostCopy({
        fieldDisplay: "code postal", estimator: "unweighted", partition: "eval", campaignId: "c2",
        currency: "CAD", costBasisLabel: "supplied_id", customTitle: null, language: "fr",
        plottedCount: 1, nullCount: 0, zeroCashCount: 0, missingSourceCount: 0,
      }).xTitle,
      buildCostCopy({
        fieldDisplay: "city", estimator: "weighted", partition: "eval", campaignId: "c2",
        currency: "USD", costBasisLabel: "extracted_packet", customTitle: null, language: "en",
        plottedCount: 1, nullCount: 0, zeroCashCount: 0, missingSourceCount: 0,
      }).xTitle,
    ]).toEqual([
      "Cost per supplied ID, CAD (log scale)",
      "Coût par identifiant tenté, USD (échelle log)",
      "Coût par identifiant fourni, CAD (échelle log)",
      "Cost per extracted startup packet, USD (log scale)",
    ]);
    expect([
      costLayerRank(makeCostRecord({ incomplete: true, isHighlighted: true })),
      costLayerRank(makeCostRecord()),
      costLayerRank(makeCostRecord({ isCascade: true })),
      costLayerRank(makeCostRecord({ isHighlighted: true })),
    ]).toEqual([0, 1, 2, 3]);
  });
});

describe("BD-9 tree-11: buildCostPlotScene seat-only anchor, clearance radii and marker layering", () => {
  it("anchors seat-only arms on seat, computes outerRing/star radii and sorts marker z-order", () => {
    expect([
      costMarkerClearanceRadius("circle", true), costMarkerClearanceRadius("star", false),
      costMarkerClearanceRadius("star", true), costMarkerClearanceRadius("square", false),
    ]).toEqual([9, 7.5, 9, 6]);
    const seatOnlyHi = makeCostRecord({
      armId: "sh", provider: "Google", model: "gemini-4-argon", modelLabel: "SeatHi", isHighlighted: true, f1: 0.65,
    }, {
      apiEquivalentTotal: "unknown", apiEquivalentPerItem: "unknown", costUnknownReason: "unpriced-mission",
      seatStatus: "measured", seatMethod: "weekly_burn_delta", seatUnknownReason: null,
      seatCostPerItem: 0.005, seatSharePerItem: 0.0002,
    });
    const dualEq = makeCostRecord({ armId: "de", modelLabel: "DualEq", f1: 0.55 }, {
      apiEquivalentPerItem: 0.01, seatStatus: "estimated", seatMethod: "api_cost_proportional",
      seatUnknownReason: null, seatCostPerItem: 0.01,
    });
    const cas = makeCostRecord({
      armId: "cp", provider: "Cascades", model: "cp", modelLabel: "CP", isCascade: true, effort: "cascade", f1: 0.72,
    }, { apiEquivalentPerItem: 0.03 });
    const inc = makeCostRecord({
      armId: "inc", provider: "Anthropic", model: "claude-opus-5", modelLabel: "Inc", incomplete: true, f1: 0.5,
    }, { apiEquivalentPerItem: 0.02 });
    const prim = [seatOnlyHi, dualEq, cas, inc];
    const scene = buildCostPlotScene(prim, prim, computeF1CostBounds(prim), 13);
    expect(scene.plottedArms.map((a) => [a.record.armId, a.anchor, a.apiState, a.seatState, a.x, a.y])).toEqual([
      ["sh", "seat", null, "seat_measured_hollow", 569.6643677285117, 329.42857142857133],
      ["de", "api", "api_filled", "seat_estimated_hollow_dotted", 744, 600.8571428571427],
      ["cp", "api", "api_filled", null, 1020.3154396898219, 139.42857142857144],
      ["inc", "api", "incomplete_hollow_dashed", null, 918.3356322714883, 736.5714285714284],
    ]);
    expect(scene.markersXml).toBe(
      '<circle cx="918.34" cy="736.57" r="5" fill="var(--st-semantic-surface-default, #ffffff)"'
      + ' stroke="var(--st-semantic-data-category2, #F28E2B)" stroke-width="1.9" stroke-dasharray="3.5 2"/>'
      + '<circle cx="744" cy="600.86" r="5" fill="var(--st-semantic-surface-default, #ffffff)"'
      + ' stroke="var(--st-semantic-data-category1, #4E79A7)" stroke-width="1.9" stroke-dasharray="2 2"/>'
      + '<circle cx="744" cy="600.86" r="5" fill="var(--st-semantic-data-category1, #4E79A7)"'
      + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/>'
      + '<polygon points="1020.32,131.93 1022.3,136.7 1027.45,137.11 1023.53,140.47 1024.72,145.5 1020.32,142.8'
      + ' 1015.91,145.5 1017.11,140.47 1013.18,137.11 1018.33,136.7" fill="var(--st-semantic-feedback-error,'
      + ' #dc2626)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/>'
      + '<g><rect x="565.16" y="324.93" width="9" height="9" fill="var(--st-semantic-surface-default, #ffffff)"'
      + ' stroke="var(--st-semantic-data-category5, #59A14F)" stroke-width="1.9"/><circle cx="569.66" cy="329.43"'
      + ' r="9" fill="none" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="2.4"/></g>',
    );
  });
});

describe("BD-9 tree-12: chart-cost barrel surface and leaf identity", () => {
  it("exports complete chart-cost barrel keys and exact leaf identities", async () => {
    const chartCost = await import("../src/bench-dossier/chart-cost.js");
    expect(Object.keys(chartCost).sort()).toEqual([
      "COST_DECADE_PAD", "COST_DEFAULT_LAYOUT", "COST_EMPTY_LOG_MAX", "COST_EMPTY_LOG_MIN",
      "COST_LABEL_FONT_SIZE", "COST_LANGUAGES", "COST_MARKER_SIZE", "COST_TICK_MULTIPLIERS",
      "COST_Y_AUTO_PADDING", "COST_Y_MAX", "COST_Y_MIN", "F1CostChartError",
      "buildCostCopy", "buildCostPlotScene", "buildLogCostTicks", "collectCostShapeAndStateSwatches",
      "computeF1CostBounds", "costLayerRank", "costMarkerClearanceRadius", "createCostCoordinateMappers",
      "extractCostFieldRecords", "failCost", "parseF1CostInput", "renderCostAxes",
      "renderCostEffortSeries", "renderCostLegend", "renderF1CostChart", "renderSeatApiLinks",
    ]);
    expect([
      chartCost.COST_DEFAULT_LAYOUT, chartCost.F1CostChartError, chartCost.extractCostFieldRecords,
      chartCost.computeF1CostBounds, chartCost.parseF1CostInput, chartCost.buildLogCostTicks,
      chartCost.renderCostAxes, chartCost.renderSeatApiLinks, chartCost.renderCostEffortSeries,
      chartCost.collectCostShapeAndStateSwatches, chartCost.renderCostLegend,
      chartCost.buildCostCopy, chartCost.buildCostPlotScene, chartCost.renderF1CostChart,
    ]).toEqual([
      COST_DEFAULT_LAYOUT, F1CostChartError, extractCostFieldRecords,
      computeF1CostBounds, parseF1CostInput, buildLogCostTicks,
      renderCostAxes, renderSeatApiLinks, renderCostEffortSeries,
      collectCostShapeAndStateSwatches, renderCostLegend,
      buildCostCopy, buildCostPlotScene, renderF1CostChart,
    ]);
  });
});

describe("BD-9 tree-13: orchestrator Case A empty positive costs [-4, 0]", () => {
  it("renders empty-C_+ Chart 2 SVG byte-for-byte with fallback bounds and complete result", () => {
    const EXP_A_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1440 1010" width="1440" height="1010" rol'
      + 'e="img" aria-labelledby="fig-office-postal-code-cost-title" aria-describedby="fig-office-postal-code-cost-de'
      + "sc\" font-family=\"var(--st-font-sans, Inter, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Dej"
      + "aVu Sans', sans-serif)\"><title id=\"fig-office-postal-code-cost-title\">postal code — F1 vs Cost</title><"
      + 'desc id="fig-office-postal-code-cost-desc">postal code — F1 vs Cost (Unweighted sample, sealed, USD): 0 pl'
      + 'otted, 3 null F1, 1 0-cash, 2 missing source.</desc>'
      + `<style>${SVG_THEME_CSS}</style>`
      + '<rect width="1440" height="1010" fill="var(--st-semantic-surface-default, #ffffff)"/><text x="720" y="24" fo'
      + 'nt-size="16" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary, #0f172a)">postal c'
      + 'ode — F1 vs Cost</text><text x="720" y="44" font-size="12" font-weight="400" text-anchor="middle" fill="va'
      + 'r(--st-semantic-text-secondary, #475569)">Unweighted sample · sealed · c-empty · USD</text><line x1="78" '
      + 'y1="58" x2="78" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="78" y'
      + '="836" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569'
      + ')">0.0001</text><line x1="178.24" y1="58" x2="178.24" y2="818" stroke="var(--st-semantic-border-subtle, #e2e'
      + '8f0)" stroke-width="1"/><text x="178.24" y="836" font-size="11" font-weight="400" text-anchor="middle" fill='
      + '"var(--st-semantic-text-secondary, #475569)">0.0002</text><line x1="310.76" y1="58" x2="310.76" y2="818" str'
      + 'oke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="310.76" y="836" font-size="11" fo'
      + 'nt-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.0005</text><line x1'
      + '="411" y1="58" x2="411" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text '
      + 'x="411" y="836" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary'
      + ', #475569)">0.001</text><line x1="511.24" y1="58" x2="511.24" y2="818" stroke="var(--st-semantic-border-subt'
      + 'le, #e2e8f0)" stroke-width="1"/><text x="511.24" y="836" font-size="11" font-weight="400" text-anchor="middl'
      + 'e" fill="var(--st-semantic-text-secondary, #475569)">0.002</text><line x1="643.76" y1="58" x2="643.76" y2="8'
      + '18" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="643.76" y="836" font-size='
      + '"11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.005</text><l'
      + 'ine x1="744" y1="58" x2="744" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/>'
      + '<text x="744" y="836" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-sec'
      + 'ondary, #475569)">0.01</text><line x1="844.24" y1="58" x2="844.24" y2="818" stroke="var(--st-semantic-border'
      + '-subtle, #e2e8f0)" stroke-width="1"/><text x="844.24" y="836" font-size="11" font-weight="400" text-anchor="'
      + 'middle" fill="var(--st-semantic-text-secondary, #475569)">0.02</text><line x1="976.76" y1="58" x2="976.76" y'
      + '2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="976.76" y="836" font-s'
      + 'ize="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.05</text'
      + '><line x1="1077" y1="58" x2="1077" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width='
      + '"1"/><text x="1077" y="836" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-te'
      + 'xt-secondary, #475569)">0.1</text><line x1="1177.24" y1="58" x2="1177.24" y2="818" stroke="var(--st-semantic'
      + '-border-subtle, #e2e8f0)" stroke-width="1"/><text x="1177.24" y="836" font-size="11" font-weight="400" text-'
      + 'anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.2</text><line x1="1309.76" y1="58" x2="1'
      + '309.76" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="1309.76" y="8'
      + '36" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">'
      + '0.5</text><line x1="1410" y1="58" x2="1410" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stro'
      + 'ke-width="1"/><text x="1410" y="836" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-se'
      + 'mantic-text-secondary, #475569)">1</text><line x1="78" y1="803.38" x2="1410" y2="803.38" stroke="var(--st-se'
      + 'mantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="807.38" font-size="11" font-weight="400" t'
      + 'ext-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.0</text><line x1="78" y1="730.31" x2="1'
      + '410" y2="730.31" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="734.31'
      + '" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.1</'
      + 'text><line x1="78" y1="657.23" x2="1410" y2="657.23" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stro'
      + 'ke-width="1"/><text x="70" y="661.23" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-sema'
      + 'ntic-text-secondary, #475569)">0.2</text><line x1="78" y1="584.15" x2="1410" y2="584.15" stroke="var(--st-se'
      + 'mantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="588.15" font-size="11" font-weight="400" t'
      + 'ext-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.3</text><line x1="78" y1="511.08" x2="1'
      + '410" y2="511.08" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="515.08'
      + '" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.4</'
      + 'text><line x1="78" y1="438" x2="1410" y2="438" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-wid'
      + 'th="1"/><text x="70" y="442" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text'
      + '-secondary, #475569)">0.5</text><line x1="78" y1="364.92" x2="1410" y2="364.92" stroke="var(--st-semantic-bo'
      + 'rder-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="368.92" font-size="11" font-weight="400" text-ancho'
      + 'r="end" fill="var(--st-semantic-text-secondary, #475569)">0.6</text><line x1="78" y1="291.85" x2="1410" y2="'
      + '291.85" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="295.85" font-si'
      + 'ze="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.7</text><lin'
      + 'e x1="78" y1="218.77" x2="1410" y2="218.77" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width='
      + '"1"/><text x="70" y="222.77" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text'
      + '-secondary, #475569)">0.8</text><line x1="78" y1="145.69" x2="1410" y2="145.69" stroke="var(--st-semantic-bo'
      + 'rder-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="149.69" font-size="11" font-weight="400" text-ancho'
      + 'r="end" fill="var(--st-semantic-text-secondary, #475569)">0.9</text><line x1="78" y1="72.62" x2="1410" y2="7'
      + '2.62" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="76.62" font-size='
      + '"11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">1.0</text><rect x'
      + '="78" y="58" width="1332" height="760" fill="none" stroke="var(--st-semantic-border-strong, #94a3b8)" stroke'
      + '-width="1"/><text x="744" y="862" font-size="13" font-weight="700" text-anchor="middle" fill="var(--st-seman'
      + 'tic-text-primary, #0f172a)">Cost per supplied ID, USD (log scale)</text><text x="20" y="438" font-size="13" '
      + 'font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary, #0f172a)" transform="rotate(-90'
      + ' 20 438)">F1 (Unweighted sample · sealed)</text><circle cx="83" cy="886" r="5" fill="var(--st-semantic-data'
      + '-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="93" y="89'
      + '0" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Op'
      + 'enAI</text><text x="78" y="912" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semant'
      + 'ic-text-secondary, #475569)">Estimator: Unweighted sample · Partition: sealed · Currency: USD</text><text '
      + 'x="78" y="930" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary'
      + ', #475569)">Omitted (null F1): N1, N2, N3</text><text x="78" y="948" font-size="11.5" font-weight="400" text'
      + '-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">Omitted (0-cash): Z1</text><text x="78" y='
      + '"966" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary, #475569'
      + ')">Omitted (missing source): M1, M2</text><text x="78" y="984" font-size="11.5" font-weight="400" text-ancho'
      + 'r="start" fill="var(--st-semantic-text-secondary, #475569)">No primary records with positive cost and numeri'
      + 'c F1.</text></svg>';
    const aRecs = [
      makeCostRecord({ armId: "z1", field: "office.postal_code", modelLabel: "Z1", f1: 0.5 },
        { currency: "USD", apiEquivalentTotal: 0, apiEquivalentPerItem: 0 }),
      makeCostRecord({ armId: "m1", field: "office.postal_code", modelLabel: "M1", f1: 0.4 },
        { currency: "USD", apiEquivalentTotal: "unknown", apiEquivalentPerItem: "unknown",
          costUnknownReason: "missing-usage" }),
      makeCostRecord({ armId: "m2", field: "office.postal_code", modelLabel: "M2", f1: 0.3 },
        { currency: "USD", apiEquivalentTotal: "unknown", apiEquivalentPerItem: "unknown",
          costUnknownReason: "unpriced-mission" }),
      makeCostRecord({ armId: "n1", field: "office.postal_code", modelLabel: "N1", f1: null }, { currency: "USD" }),
      makeCostRecord({ armId: "n2", field: "office.postal_code", modelLabel: "N2", f1: null }, { currency: "USD" }),
      makeCostRecord({ armId: "n3", field: "office.postal_code", modelLabel: "N3", f1: null }, { currency: "USD" }),
    ];
    const aIn = {
      results: {
        ...makeCostResults(aRecs, {
          partition: "sealed", primaryEstimator: "unweighted", costBasisLabel: "supplied_id", currency: "USD",
          fields: ["office.postal_code"], fieldLabels: { "office.postal_code": { en: "postal code", fr: "code" } },
          krippendorffAlphaByField: { "office.postal_code": 0.9 },
        }),
        campaignId: "c-empty",
      },
      field: "office.postal_code",
    };
    const outA = renderF1CostChart(aIn);
    expect(outA.svg).toBe(EXP_A_SVG);
    expect(renderF1CostChart(aIn).svg).toBe(EXP_A_SVG);
    expect(outA).toEqual({
      svg: EXP_A_SVG, slug: "office-postal-code", field: "office.postal_code", estimator: "unweighted",
      currency: "USD", costBasisLabel: "supplied_id", width: 1440, height: 1010, plotHeight: 760,
      bounds: { logXMin: -4, logXMax: 0, yMin: -0.02, yMax: 1.02, hasPositiveCosts: false },
      xTicks: [
        { value: 0.0001, logValue: -4, label: "0.0001" },
        { value: 0.0002, logValue: -3.6989700043360187, label: "0.0002" },
        { value: 0.0005, logValue: -3.3010299956639813, label: "0.0005" },
        { value: 0.001, logValue: -3, label: "0.001" },
        { value: 0.002, logValue: -2.6989700043360187, label: "0.002" },
        { value: 0.005, logValue: -2.3010299956639813, label: "0.005" },
        { value: 0.01, logValue: -2, label: "0.01" }, { value: 0.02, logValue: -1.6989700043360187, label: "0.02" },
        { value: 0.05, logValue: -1.3010299956639813, label: "0.05" }, { value: 0.1, logValue: -1, label: "0.1" },
        { value: 0.2, logValue: -0.6989700043360187, label: "0.2" },
        { value: 0.5, logValue: -0.3010299956639812, label: "0.5" }, { value: 1, logValue: 0, label: "1" },
      ],
      plottedArms: [], nullMetricArms: aRecs.slice(3, 6), zeroCashArms: [aRecs[0]!],
      missingSourceArms: [aRecs[1]!, aRecs[2]!],
      labelResult: {
        labels: [], tieFootnotes: [], plotHeight: 760, rightMargin: 30, columnX: 1428,
        totalWidth: 1440, fallbackCount: 0, labelOverlaps: 0, markerOverlaps: 0, svg: "",
      },
      legendFootnotes: [],
      legendNotes: [
        "Estimator: Unweighted sample · Partition: sealed · Currency: USD",
        "Omitted (null F1): N1, N2, N3", "Omitted (0-cash): Z1", "Omitted (missing source): M1, M2",
        "No primary records with positive cost and numeric F1.",
      ],
    });
  });
});

type CostArmRow = readonly [
  string, number, number | null, number | null, "api" | "seat", number | null, number | null,
  number, number, string, GlyphShape, GlyphState | null, GlyphState | null, EffortLevel,
];

function mapCostArms(
  recs: readonly BenchResultRecord[], field: string, rows: readonly CostArmRow[],
): PlottedCostArm[] {
  return rows.map(([
    id, f1, apiCost, seatCost, anchor, apiX, seatX, x, y, color, shape, apiState, seatState, effort,
  ]) => ({
    record: recs.find((r) => r.isPrimaryComparator && r.field === field && r.armId === id)!,
    f1, apiCost, seatCost, anchor, apiX, seatX, x, y, color, shape, apiState, seatState, effort,
  }));
}

function makeOrchBInput(): F1CostChartInput {
  const recs = [
    makeEstCostRec({ armId: "a1", provider: "OpenAI", model: "gpt-6-astra-low", modelLabel: "AstraL", effort: "low",
      f1: 0.62 }, { apiEquivalentPerItem: 0.01, seatStatus: "measured", seatMethod: "weekly_burn_delta",
      seatUnknownReason: null, seatCostPerItem: 0.002, seatSharePerItem: 0.0001 }, true),
    makeEstCostRec({ armId: "a2", provider: "OpenAI", model: "gpt-6-astra-high", modelLabel: "AstraH", effort: "high",
      isHighlighted: true, f1: 0.78 }, { apiEquivalentPerItem: 0.04 }, true),
    makeEstCostRec({ armId: "s1", provider: "Google", model: "gemini-4-argon-low", modelLabel: "ArgonL", effort: "low",
      isHighlighted: true, f1: 0.58 }, { apiEquivalentTotal: "unknown", apiEquivalentPerItem: "unknown",
      costUnknownReason: "unpriced-mission", seatStatus: "measured", seatMethod: "weekly_burn_delta",
      seatUnknownReason: null, seatCostPerItem: 0.004, seatSharePerItem: 0.0002 }, true),
    makeEstCostRec({ armId: "s2", provider: "Google", model: "gemini-4-argon-high", modelLabel: "ArgonH",
      effort: "high", f1: 0.71 }, { apiEquivalentTotal: 0, apiEquivalentPerItem: 0, seatStatus: "estimated",
      seatMethod: "api_cost_proportional", seatUnknownReason: null, seatCostPerItem: 0.012 }, true),
    makeEstCostRec({ armId: "cp", provider: "Cascades", model: "cp", modelLabel: "CP", effort: "cascade",
      isCascade: true, f1: 0.81 }, { apiEquivalentPerItem: 0.08 }, true),
    makeEstCostRec({ armId: "inc", provider: "Anthropic", model: "claude-opus-5", modelLabel: "OpusI", effort: "medium",
      incomplete: true, isHighlighted: true, f1: 0.5 }, { apiEquivalentPerItem: 0.02 }, true),
    makeEstCostRec({ armId: "nf1", modelLabel: "Nil1", f1: null }, {}, true),
    makeEstCostRec({ armId: "zc1", modelLabel: "Z1", f1: 0.45 },
      { apiEquivalentTotal: 0, apiEquivalentPerItem: 0 }, true),
    makeEstCostRec({ armId: "zc2", modelLabel: "Z2", f1: 0.44 },
      { apiEquivalentTotal: 0, apiEquivalentPerItem: 0 }, true),
    makeEstCostRec({ armId: "ms1", modelLabel: "M1", f1: 0.41 },
      { apiEquivalentTotal: "unknown", apiEquivalentPerItem: "unknown", costUnknownReason: "missing-usage" }, true),
    makeEstCostRec({ armId: "ms2", modelLabel: "M2", f1: 0.42 },
      { apiEquivalentTotal: "unknown", apiEquivalentPerItem: "unknown", costUnknownReason: "missing-usage" }, true),
    makeEstCostRec({ armId: "ms3", modelLabel: "M3", f1: 0.43 },
      { apiEquivalentTotal: "unknown", apiEquivalentPerItem: "unknown", costUnknownReason: "unpriced-mission" }, true),
    makeEstCostRec({ armId: "a1", comparator: "alt", isPrimaryComparator: false, f1: 0.1 }, {}, true),
    makeEstCostRec({ armId: "other", field: "office.province", f1: 0.9 }, {}, true),
  ];
  return {
    results: {
      ...makeCostResults(recs, {
        partition: "eval", goldenLabel: "pass2", primaryEstimator: "weighted", costBasisLabel: "extracted_packet",
        currency: "CAD", fields: ["office.city", "office.province"],
        fieldLabels: { "office.city": { en: "office city", fr: "ville" } },
        krippendorffAlphaByField: { "office.city": 0.8, "office.province": 0.8 },
      }),
      campaignId: "c-rich",
    },
    field: "office.city",
  };
}

const EXP_B_TICKS: readonly CostLogTick[] = [
  { value: 0.001, logValue: -3, label: "0.001" },
  { value: 0.002, logValue: -2.6989700043360187, label: "0.002" },
  { value: 0.005, logValue: -2.3010299956639813, label: "0.005" },
  { value: 0.01, logValue: -2, label: "0.01" },
  { value: 0.02, logValue: -1.6989700043360187, label: "0.02" },
  { value: 0.05, logValue: -1.3010299956639813, label: "0.05" },
  { value: 0.1, logValue: -1, label: "0.1" },
];

const EXP_B_ARM_ROWS: readonly CostArmRow[] = [
  ["a1", 0.62, 0.01, 0.002, "api", 744, 339.20519748887955,
    744, 509.8918918918918, "var(--st-semantic-data-category1, #4E79A7)",
    "circle", "api_filled", "seat_measured_hollow", "low"],
  ["a2", 0.78, 0.04, null, "api", 1092.6712645429766, null,
    1092.6712645429766, 181.2432432432431, "var(--st-semantic-data-category1, #4E79A7)",
    "circle", "highlighted", null, "high"],
  ["s1", 0.58, null, 0.004, "seat", null, 513.5408297603678,
    513.5408297603678, 592.0540540540541, "var(--st-semantic-data-category5, #59A14F)",
    "square", null, "seat_measured_hollow", "low"],
  ["s2", 0.71, null, 0.012, "seat", null, 789.8562694501896,
    789.8562694501896, 325.027027027027, "var(--st-semantic-data-category5, #59A14F)",
    "square", null, "seat_estimated_hollow_dotted", "high"],
  ["cp", 0.81, 0.08, null, "api", 1267.0068968144647, null,
    1267.0068968144647, 119.62162162162144, "var(--st-semantic-feedback-error, #dc2626)",
    "star", "api_filled", null, "cascade"],
  ["inc", 0.5, 0.02, null, "api", 918.3356322714883, null,
    918.3356322714883, 756.3783783783783, "var(--st-semantic-data-category2, #F28E2B)",
    "circle", "incomplete_hollow_dashed", null, "medium"],
];

describe("BD-9 tree-14: Case B bounds, ticks, scene arms and partitioning", () => {
  it("computes exact Case B bounds, 1-2-5 ticks, partitions and plotted arms", () => {
    const bIn = makeOrchBInput();
    const ext = extractCostFieldRecords(bIn.results, bIn.field);
    const bBounds = computeF1CostBounds(ext.plottableArms);
    const scene = buildCostPlotScene(ext.primaryRecords, ext.plottableArms, bBounds, COST_LABEL_FONT_SIZE);
    expect([
      ext.nullMetricArms, ext.zeroCashArms, ext.missingSourceArms,
      bBounds, buildLogCostTicks(bBounds.logXMin, bBounds.logXMax),
      scene.plottedArms, scene.hasEffortPaths,
    ]).toEqual([
      [bIn.results.records[6]!], bIn.results.records.slice(7, 9), bIn.results.records.slice(9, 12),
      { logXMin: -3.15, logXMax: -0.85, yMin: 0.47, yMax: 0.84, hasPositiveCosts: true }, EXP_B_TICKS,
      mapCostArms(bIn.results.records, "office.city", EXP_B_ARM_ROWS), true,
    ]);
  });
});

const EXP_B_LABELS = {
  labels: [
    {
      clusterIndex: 0, x: 744, y: 509.8918918918918, color: "var(--st-semantic-data-category1, #4E79A7)",
      highlighted: false, radius: 6, priority: 0, displayText: "AstraL",
      parts: [{ text: "AstraL", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
      tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
      box: { x1: 755, y1: 502.1418918918918, x2: 797.295, y2: 517.6418918918919 }, textX: 757,
      textY: 513.9168918918919, distance: 5, angleIndex: 0,
      leader: { sx: 751.5, sy: 509.8918918918918, tx: 755, ty: 509.8918918918918, length: 11 },
      columnPolyline: null,
      svg: '<path d="M751.5 509.89 L755 509.89" fill="none" stroke="var(--st-semantic-data-category1, #4E79A7)" str'
        + 'oke-width="1"/><text x="757" y="513.92" font-size="11.5" font-weight="400" text-anchor="start" fill="var'
        + '(--st-semantic-data-category1, #4E79A7)">AstraL</text>',
    },
    {
      clusterIndex: 1, x: 1092.6712645429766, y: 181.2432432432431,
      color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: true, radius: 6, priority: 2,
      displayText: "AstraH",
      parts: [{ text: "AstraH", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: true }],
      tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
      box: { x1: 1103.6712645429766, y1: 173.4932432432431, x2: 1148.2639645429765, y2: 188.9932432432431 },
      textX: 1105.6712645429766, textY: 185.26824324324312, distance: 5, angleIndex: 0,
      leader: {
        sx: 1100.1712645429766, sy: 181.2432432432431, tx: 1103.6712645429766, ty: 181.2432432432431, length: 11,
      },
      columnPolyline: null,
      svg: '<path d="M1100.17 181.24 L1103.67 181.24" fill="none" stroke="var(--st-semantic-data-category1, #4E79A7'
        + ')" stroke-width="1"/><text x="1105.67" y="185.27" font-size="11.5" font-weight="700" text-anchor="start"'
        + ' fill="var(--st-semantic-data-category1, #4E79A7)">AstraH</text>',
    },
    {
      clusterIndex: 2, x: 513.5408297603678, y: 592.0540540540541,
      color: "var(--st-semantic-data-category5, #59A14F)", highlighted: true, radius: 9, priority: 2,
      displayText: "ArgonL",
      parts: [{ text: "ArgonL", color: "var(--st-semantic-data-category5, #59A14F)", highlighted: true }],
      tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
      box: { x1: 527.5408297603678, y1: 584.3040540540541, x2: 575.4248297603679, y2: 599.8040540540541 },
      textX: 529.5408297603678, textY: 596.079054054054, distance: 5, angleIndex: 0,
      leader: {
        sx: 524.0408297603678, sy: 592.0540540540541, tx: 527.5408297603678, ty: 592.0540540540541, length: 14,
      },
      columnPolyline: null,
      svg: '<path d="M524.04 592.05 L527.54 592.05" fill="none" stroke="var(--st-semantic-data-category5, #59A14F)"'
        + ' stroke-width="1"/><text x="529.54" y="596.08" font-size="11.5" font-weight="700" text-anchor="start" fi'
        + 'll="var(--st-semantic-data-category5, #59A14F)">ArgonL</text>',
    },
    {
      clusterIndex: 3, x: 789.8562694501896, y: 325.027027027027,
      color: "var(--st-semantic-data-category5, #59A14F)", highlighted: false, radius: 6, priority: 0,
      displayText: "ArgonH",
      parts: [{ text: "ArgonH", color: "var(--st-semantic-data-category5, #59A14F)", highlighted: false }],
      tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
      box: { x1: 800.8562694501896, y1: 317.277027027027, x2: 846.2562694501896, y2: 332.777027027027 },
      textX: 802.8562694501896, textY: 329.05202702702695, distance: 5, angleIndex: 0,
      leader: {
        sx: 797.3562694501896, sy: 325.027027027027, tx: 800.8562694501896, ty: 325.027027027027, length: 11,
      },
      columnPolyline: null,
      svg: '<path d="M797.36 325.03 L800.86 325.03" fill="none" stroke="var(--st-semantic-data-category5, #59A14F)"'
        + ' stroke-width="1"/><text x="802.86" y="329.05" font-size="11.5" font-weight="400" text-anchor="start" fi'
        + 'll="var(--st-semantic-data-category5, #59A14F)">ArgonH</text>',
    },
    {
      clusterIndex: 4, x: 1267.0068968144647, y: 119.62162162162144,
      color: "var(--st-semantic-feedback-error, #dc2626)", highlighted: false, radius: 7.5, priority: 1,
      displayText: "CP",
      parts: [{ text: "CP", color: "var(--st-semantic-feedback-error, #dc2626)", highlighted: false }],
      tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
      box: { x1: 1279.5068968144647, y1: 111.87162162162144, x2: 1298.6868968144647, y2: 127.37162162162144 },
      textX: 1281.5068968144647, textY: 123.64662162162145, distance: 5, angleIndex: 0,
      leader: {
        sx: 1276.0068968144647, sy: 119.62162162162144, tx: 1279.5068968144647, ty: 119.62162162162144,
        length: 12.5,
      },
      columnPolyline: null,
      svg: '<path d="M1276.01 119.62 L1279.51 119.62" fill="none" stroke="var(--st-semantic-feedback-error, #dc2626'
        + ')" stroke-width="1"/><text x="1281.51" y="123.65" font-size="11.5" font-weight="400" text-anchor="start"'
        + ' fill="var(--st-semantic-feedback-error, #dc2626)">CP</text>',
    },
    {
      clusterIndex: 5, x: 918.3356322714883, y: 756.3783783783783,
      color: "var(--st-semantic-data-category2, #F28E2B)", highlighted: true, radius: 9, priority: 2,
      displayText: "OpusI",
      parts: [{ text: "OpusI", color: "var(--st-semantic-data-category2, #F28E2B)", highlighted: true }],
      tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
      box: { x1: 932.3356322714883, y1: 748.6283783783783, x2: 968.8829322714882, y2: 764.1283783783783 },
      textX: 934.3356322714883, textY: 760.4033783783783, distance: 5, angleIndex: 0,
      leader: {
        sx: 928.8356322714883, sy: 756.3783783783783, tx: 932.3356322714883, ty: 756.3783783783783, length: 14,
      },
      columnPolyline: null,
      svg: '<path d="M928.84 756.38 L932.34 756.38" fill="none" stroke="var(--st-semantic-data-category2, #F28E2B)"'
        + ' stroke-width="1"/><text x="934.34" y="760.4" font-size="11.5" font-weight="700" text-anchor="start" fil'
        + 'l="var(--st-semantic-data-category2, #F28E2B)">OpusI</text>',
    },
  ] as const,
  tieFootnotes: [],
  plotHeight: 760, rightMargin: 30, columnX: 1428, totalWidth: 1440,
  fallbackCount: 0, labelOverlaps: 0, markerOverlaps: 0,
  svg: '<path d="M751.5 509.89 L755 509.89" fill="none" stroke="var(--st-semantic-data-category1, #4E79A7)" stroke-'
    + 'width="1"/><text x="757" y="513.92" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-se'
    + 'mantic-data-category1, #4E79A7)">AstraL</text><path d="M1100.17 181.24 L1103.67 181.24" fill="none" stroke="'
    + 'var(--st-semantic-data-category1, #4E79A7)" stroke-width="1"/><text x="1105.67" y="185.27" font-size="11.5" '
    + 'font-weight="700" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">AstraH</text><path d'
    + '="M524.04 592.05 L527.54 592.05" fill="none" stroke="var(--st-semantic-data-category5, #59A14F)" stroke-widt'
    + 'h="1"/><text x="529.54" y="596.08" font-size="11.5" font-weight="700" text-anchor="start" fill="var(--st-sem'
    + 'antic-data-category5, #59A14F)">ArgonL</text><path d="M797.36 325.03 L800.86 325.03" fill="none" stroke="var'
    + '(--st-semantic-data-category5, #59A14F)" stroke-width="1"/><text x="802.86" y="329.05" font-size="11.5" font'
    + '-weight="400" text-anchor="start" fill="var(--st-semantic-data-category5, #59A14F)">ArgonH</text><path d="M1'
    + '276.01 119.62 L1279.51 119.62" fill="none" stroke="var(--st-semantic-feedback-error, #dc2626)" stroke-width='
    + '"1"/><text x="1281.51" y="123.65" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-sema'
    + 'ntic-feedback-error, #dc2626)">CP</text><path d="M928.84 756.38 L932.34 756.38" fill="none" stroke="var(--st'
    + '-semantic-data-category2, #F28E2B)" stroke-width="1"/><text x="934.34" y="760.4" font-size="11.5" font-weigh'
    + 't="700" text-anchor="start" fill="var(--st-semantic-data-category2, #F28E2B)">OpusI</text>',
};

describe("BD-9 tree-15: Case B label placement geometry and non-overlap", () => {
  it("places all Case B labels greedily with zero fallback or overlaps", () => {
    const bIn = makeOrchBInput();
    const ext = extractCostFieldRecords(bIn.results, bIn.field);
    const scene = buildCostPlotScene(
      ext.primaryRecords, ext.plottableArms, computeF1CostBounds(ext.plottableArms), COST_LABEL_FONT_SIZE,
    );
    expect(scene.labelResult).toEqual(EXP_B_LABELS);
  });
});

const EXP_B_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1440 1036" width="1440" height="1036" rol'
  + 'e="img" aria-labelledby="fig-office-city-cost-title" aria-describedby="fig-office-city-cost-desc" font-famil'
  + "y=\"var(--st-font-sans, Inter, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'DejaVu Sans', sans"
  + '-serif)"><title id="fig-office-city-cost-title">office city — F1 vs Cost</title><desc id="fig-office-city-'
  + 'cost-desc">office city — F1 vs Cost (Horvitz–Thompson weighted, eval [pass2], CAD): 6 plotted, 1 null F1'
  + ', 2 0-cash, 3 missing source.</desc>'
  + `<style>${SVG_THEME_CSS}</style>`
  + '<rect width="1440" height="1036" fill="var(--st-semantic-surface-default, #ffffff)"/><text x="720" y="24" fo'
  + 'nt-size="16" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary, #0f172a)">office c'
  + 'ity — F1 vs Cost</text><text x="720" y="44" font-size="12" font-weight="400" text-anchor="middle" fill="va'
  + 'r(--st-semantic-text-secondary, #475569)">Horvitz–Thompson weighted · eval [pass2] · c-rich · CAD</text'
  + '><line x1="164.87" y1="58" x2="164.87" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-wi'
  + 'dth="1"/><text x="164.87" y="836" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-seman'
  + 'tic-text-secondary, #475569)">0.001</text><line x1="339.21" y1="58" x2="339.21" y2="818" stroke="var(--st-se'
  + 'mantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="339.21" y="836" font-size="11" font-weight="400" '
  + 'text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.002</text><line x1="569.66" y1="58"'
  + ' x2="569.66" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="569.66" '
  + 'y="836" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #47556'
  + '9)">0.005</text><line x1="744" y1="58" x2="744" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" '
  + 'stroke-width="1"/><text x="744" y="836" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st'
  + '-semantic-text-secondary, #475569)">0.01</text><line x1="918.34" y1="58" x2="918.34" y2="818" stroke="var(--'
  + 'st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="918.34" y="836" font-size="11" font-weight="'
  + '400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.02</text><line x1="1148.79" y1'
  + '="58" x2="1148.79" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="11'
  + '48.79" y="836" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">0.05</text><line x1="1323.13" y1="58" x2="1323.13" y2="818" stroke="var(--st-semantic-border-subt'
  + 'le, #e2e8f0)" stroke-width="1"/><text x="1323.13" y="836" font-size="11" font-weight="400" text-anchor="midd'
  + 'le" fill="var(--st-semantic-text-secondary, #475569)">0.1</text><line x1="78" y1="756.38" x2="1410" y2="756.'
  + '38" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="760.38" font-size="'
  + '11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.50</text><line x'
  + '1="78" y1="653.68" x2="1410" y2="653.68" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"'
  + '/><text x="70" y="657.68" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-se'
  + 'condary, #475569)">0.55</text><line x1="78" y1="550.97" x2="1410" y2="550.97" stroke="var(--st-semantic-bord'
  + 'er-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="554.97" font-size="11" font-weight="400" text-anchor='
  + '"end" fill="var(--st-semantic-text-secondary, #475569)">0.60</text><line x1="78" y1="448.27" x2="1410" y2="4'
  + '48.27" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="452.27" font-siz'
  + 'e="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.65</text><lin'
  + 'e x1="78" y1="345.57" x2="1410" y2="345.57" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width='
  + '"1"/><text x="70" y="349.57" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text'
  + '-secondary, #475569)">0.70</text><line x1="78" y1="242.86" x2="1410" y2="242.86" stroke="var(--st-semantic-b'
  + 'order-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="246.86" font-size="11" font-weight="400" text-anch'
  + 'or="end" fill="var(--st-semantic-text-secondary, #475569)">0.75</text><line x1="78" y1="140.16" x2="1410" y2'
  + '="140.16" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="144.16" font-'
  + 'size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.80</text><'
  + 'rect x="78" y="58" width="1332" height="760" fill="none" stroke="var(--st-semantic-border-strong, #94a3b8)" '
  + 'stroke-width="1"/><text x="744" y="862" font-size="13" font-weight="700" text-anchor="middle" fill="var(--st'
  + '-semantic-text-primary, #0f172a)">Cost per extracted startup packet, CAD (log scale)</text><text x="20" y="4'
  + '38" font-size="13" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary, #0f172a)" tr'
  + 'ansform="rotate(-90 20 438)">F1 (Horvitz–Thompson weighted · eval [pass2])</text><path d="M339.21 509.89 '
  + 'L744 509.89" fill="none" stroke="var(--st-semantic-data-category1, #4E79A7)" stroke-width="1.5" opacity="0.7'
  + '5"/><path d="M744 509.89 L1092.67 181.24" fill="none" stroke="var(--st-semantic-data-category1, #4E79A7)" st'
  + 'roke-width="1.3" stroke-dasharray="4 2" opacity="0.8"/><path d="M513.54 592.05 L789.86 325.03" fill="none" s'
  + 'troke="var(--st-semantic-data-category5, #59A14F)" stroke-width="1.3" stroke-dasharray="4 2" opacity="0.8"/>'
  + '<g><circle cx="918.34" cy="756.38" r="5" fill="var(--st-semantic-surface-default, #ffffff)" stroke="var(--st'
  + '-semantic-data-category2, #F28E2B)" stroke-width="1.9" stroke-dasharray="3.5 2"/><circle cx="918.34" cy="756'
  + '.38" r="9" fill="none" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="2.4"/></g><circle cx='
  + '"339.21" cy="509.89" r="5" fill="var(--st-semantic-surface-default, #ffffff)" stroke="var(--st-semantic-data'
  + '-category1, #4E79A7)" stroke-width="1.9"/><rect x="785.36" y="320.53" width="9" height="9" fill="var(--st-se'
  + 'mantic-surface-default, #ffffff)" stroke="var(--st-semantic-data-category5, #59A14F)" stroke-width="1.9" str'
  + 'oke-dasharray="2 2"/><circle cx="744" cy="509.89" r="5" fill="var(--st-semantic-data-category1, #4E79A7)" st'
  + 'roke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><polygon points="1267.01,112.12 1268.99,11'
  + '6.89 1274.14,117.3 1270.22,120.66 1271.42,125.69 1267.01,123 1262.6,125.69 1263.8,120.66 1259.87,117.3 1265.'
  + '02,116.89" fill="var(--st-semantic-feedback-error, #dc2626)" stroke="var(--st-semantic-text-primary, #0f172a'
  + ')" stroke-width="1"/><g><rect x="509.04" y="587.55" width="9" height="9" fill="var(--st-semantic-surface-def'
  + 'ault, #ffffff)" stroke="var(--st-semantic-data-category5, #59A14F)" stroke-width="1.9"/><circle cx="513.54" '
  + 'cy="592.05" r="9" fill="none" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="2.4"/></g><cir'
  + 'cle cx="1092.67" cy="181.24" r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semant'
  + 'ic-text-primary, #0f172a)" stroke-width="2.4"/><path d="M751.5 509.89 L755 509.89" fill="none" stroke="var(-'
  + '-st-semantic-data-category1, #4E79A7)" stroke-width="1"/><text x="757" y="513.92" font-size="11.5" font-weig'
  + 'ht="400" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">AstraL</text><path d="M1100.1'
  + '7 181.24 L1103.67 181.24" fill="none" stroke="var(--st-semantic-data-category1, #4E79A7)" stroke-width="1"/>'
  + '<text x="1105.67" y="185.27" font-size="11.5" font-weight="700" text-anchor="start" fill="var(--st-semantic-'
  + 'data-category1, #4E79A7)">AstraH</text><path d="M524.04 592.05 L527.54 592.05" fill="none" stroke="var(--st-'
  + 'semantic-data-category5, #59A14F)" stroke-width="1"/><text x="529.54" y="596.08" font-size="11.5" font-weigh'
  + 't="700" text-anchor="start" fill="var(--st-semantic-data-category5, #59A14F)">ArgonL</text><path d="M797.36 '
  + '325.03 L800.86 325.03" fill="none" stroke="var(--st-semantic-data-category5, #59A14F)" stroke-width="1"/><te'
  + 'xt x="802.86" y="329.05" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-data'
  + '-category5, #59A14F)">ArgonH</text><path d="M1276.01 119.62 L1279.51 119.62" fill="none" stroke="var(--st-se'
  + 'mantic-feedback-error, #dc2626)" stroke-width="1"/><text x="1281.51" y="123.65" font-size="11.5" font-weight'
  + '="400" text-anchor="start" fill="var(--st-semantic-feedback-error, #dc2626)">CP</text><path d="M928.84 756.3'
  + '8 L932.34 756.38" fill="none" stroke="var(--st-semantic-data-category2, #F28E2B)" stroke-width="1"/><text x='
  + '"934.34" y="760.4" font-size="11.5" font-weight="700" text-anchor="start" fill="var(--st-semantic-data-categ'
  + 'ory2, #F28E2B)">OpusI</text><circle cx="83" cy="886" r="5" fill="var(--st-semantic-data-category2, #F28E2B)"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="93" y="890" font-size="11.5" f'
  + 'ont-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Anthropic</text><circle'
  + ' cx="174.82" cy="886" r="5" fill="var(--st-semantic-data-category5, #59A14F)" stroke="var(--st-semantic-text'
  + '-primary, #0f172a)" stroke-width="1"/><text x="184.82" y="890" font-size="11.5" font-weight="400" text-ancho'
  + 'r="start" fill="var(--st-semantic-text-primary, #0f172a)">Google</text><circle cx="250.08" cy="886" r="5" fi'
  + 'll="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-wid'
  + 'th="1"/><text x="260.08" y="890" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-seman'
  + 'tic-text-primary, #0f172a)">OpenAI</text><circle cx="326.38" cy="886" r="5" fill="var(--st-semantic-feedback'
  + '-error, #dc2626)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="336.38" y="89'
  + '0" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Ca'
  + 'scades</text><circle cx="83" cy="908" r="4.5" fill="var(--st-semantic-text-secondary, #475569)" stroke="var('
  + '--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="93" y="912" font-size="11.5" font-weight="4'
  + '00" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">circle: claude-opus-5, gpt-6-astra</'
  + 'text><rect x="311.88" y="903.95" width="8.1" height="8.1" fill="var(--st-semantic-text-secondary, #475569)" '
  + 'stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="325.93" y="912" font-size="11.5'
  + '" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">square: gemini-4-arg'
  + 'on</text><polygon points="489.05,901.25 490.84,905.54 495.47,905.91 491.94,908.94 493.02,913.46 489.05,911.0'
  + '4 485.08,913.46 486.16,908.94 482.63,905.91 487.26,905.54" fill="var(--st-semantic-text-secondary, #475569)"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="499.05" y="912" font-size="11.'
  + '5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">star: Cascade</text'
  + '><circle cx="603.99" cy="908" r="4.5" fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-sem'
  + 'antic-text-primary, #0f172a)" stroke-width="1"/><text x="613.99" y="912" font-size="11.5" font-weight="400" '
  + 'text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">API cost (filled)</text><circle cx="733.'
  + '76" cy="908" r="4.5" fill="var(--st-semantic-surface-default, #ffffff)" stroke="var(--st-semantic-text-secon'
  + 'dary, #475569)" stroke-width="1.9"/><text x="743.76" y="912" font-size="11.5" font-weight="400" text-anchor='
  + '"start" fill="var(--st-semantic-text-primary, #0f172a)">Seat measured (solid hollow)</text><circle cx="938.1'
  + '6" cy="908" r="4.5" fill="var(--st-semantic-surface-default, #ffffff)" stroke="var(--st-semantic-text-second'
  + 'ary, #475569)" stroke-width="1.9" stroke-dasharray="2 2"/><text x="948.16" y="912" font-size="11.5" font-wei'
  + 'ght="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Seat estimated (dotted hollow)'
  + '</text><path d="M1141.36 908 L1153.36 908" fill="none" stroke="var(--st-semantic-text-secondary, #475569)" s'
  + 'troke-width="1.5" opacity="0.75"/><text x="1156.36" y="912" font-size="11.5" font-weight="400" text-anchor="'
  + 'start" fill="var(--st-semantic-text-primary, #0f172a)">Seat → API link</text><circle cx="1264.06" cy="908"'
  + ' r="4.5" fill="var(--st-semantic-surface-default, #ffffff)" stroke="var(--st-semantic-text-secondary, #47556'
  + '9)" stroke-width="1.9" stroke-dasharray="3.5 2"/><text x="1274.06" y="912" font-size="11.5" font-weight="400'
  + '" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Incomplete</text><circle cx="83" cy="9'
  + '30" r="4.5" fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172'
  + 'a)" stroke-width="2.4"/><text x="93" y="934" font-size="11.5" font-weight="400" text-anchor="start" fill="va'
  + 'r(--st-semantic-text-primary, #0f172a)">Highlighted</text><path d="M176.72 930 L188.72 930" fill="none" stro'
  + 'ke="var(--st-semantic-text-secondary, #475569)" stroke-width="1.3" stroke-dasharray="4 2"/><text x="191.72" '
  + 'y="934" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a'
  + ')">Effort progression</text><text x="78" y="956" font-size="11.5" font-weight="400" text-anchor="start" fill'
  + '="var(--st-semantic-text-secondary, #475569)">Estimator: Horvitz–Thompson weighted · Partition: eval [pas'
  + 's2] · Currency: CAD</text><text x="78" y="974" font-size="11.5" font-weight="400" text-anchor="start" fill='
  + '"var(--st-semantic-text-secondary, #475569)">Omitted (null F1): Nil1</text><text x="78" y="992" font-size="1'
  + '1.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">Omitted (0-cash'
  + '): Z1, Z2</text><text x="78" y="1010" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-'
  + 'semantic-text-secondary, #475569)">Omitted (missing source): M1, M2, M3</text></svg>';

describe("BD-9 tree-16: orchestrator Case B weighted CAD extracted_packet [pass2]", () => {
  it("renders rich Case B Chart 2 SVG byte-for-byte with effort paths, seat links and full result", () => {
    const bIn = makeOrchBInput(), outB = renderF1CostChart(bIn);
    expect([outB.svg, renderF1CostChart(bIn).svg]).toEqual([EXP_B_SVG, EXP_B_SVG]);
    expect(outB).toEqual({
      svg: EXP_B_SVG, slug: "office-city", field: "office.city", estimator: "weighted", currency: "CAD",
      costBasisLabel: "extracted_packet", width: 1440, height: 1036, plotHeight: 760,
      bounds: { logXMin: -3.15, logXMax: -0.85, yMin: 0.47, yMax: 0.84, hasPositiveCosts: true },
      xTicks: EXP_B_TICKS, plottedArms: mapCostArms(bIn.results.records, "office.city", EXP_B_ARM_ROWS),
      nullMetricArms: [bIn.results.records[6]!], zeroCashArms: bIn.results.records.slice(7, 9),
      missingSourceArms: bIn.results.records.slice(9, 12), labelResult: EXP_B_LABELS, legendFootnotes: [],
      legendNotes: [
        "Estimator: Horvitz–Thompson weighted · Partition: eval [pass2] · Currency: CAD",
        "Omitted (null F1): Nil1", "Omitted (0-cash): Z1, Z2", "Omitted (missing source): M1, M2, M3",
      ],
    });
  });
});

function makeOrchCInput(): F1CostChartInput {
  const recs = [
    makeCostRecord({ armId: "u1", field: "office.full_address", provider: "Meta", model: "muse-spark-1-3-low",
      modelLabel: "MuseL", effort: "low", f1: 0.52 }, { currency: "USD", apiEquivalentPerItem: 0.008,
      seatStatus: "estimated", seatMethod: "api_cost_proportional", seatUnknownReason: null, seatCostPerItem: 0.02 }),
    makeCostRecord({ armId: "u2", field: "office.full_address", provider: "Mistral", model: "mistral-small-2603",
      modelLabel: "MistralS", effort: "medium", incomplete: true, f1: 0.44 }, { currency: "USD",
      apiEquivalentTotal: "unknown", apiEquivalentPerItem: "unknown", costUnknownReason: "unpriced-mission",
      seatStatus: "estimated", seatMethod: "api_cost_proportional", seatUnknownReason: null, seatCostPerItem: 0.005 }),
    makeCostRecord({ armId: "n1", field: "office.full_address", modelLabel: "N1", f1: null }, { currency: "USD" }),
    makeCostRecord({ armId: "n2", field: "office.full_address", modelLabel: "N2", f1: null }, { currency: "USD" }),
    makeCostRecord({ armId: "z1", field: "office.full_address", modelLabel: "Z1", f1: 0.3 },
      { currency: "USD", apiEquivalentTotal: 0, apiEquivalentPerItem: 0 }),
  ];
  return {
    results: {
      ...makeCostResults(recs, {
        partition: "pilot", goldenLabel: "pass1", primaryEstimator: "unweighted", costBasisLabel: "attempted_id",
        currency: "USD", fields: ["office.full_address"], krippendorffAlphaByField: { "office.full_address": 0.7 },
      }),
      campaignId: "c-fr",
    },
    field: "office.full_address", fontSize: 13, language: "fr", title: "F1 & Coût <USD>",
  };
}

const EXP_C_ARM_ROWS: readonly CostArmRow[] = [
  ["u1", 0.52, 0.008, 0.02, "api", 687.8764620318561, 918.3356322714883,
    687.8764620318561, 220.857142857143, "var(--st-semantic-data-category3, #E15759)",
    "circle", "api_filled", "seat_estimated_hollow_dotted", "low"],
  ["u2", 0.44, null, 0.005, "seat", null, 569.6643677285117,
    569.6643677285117, 655.1428571428571, "var(--st-semantic-data-category7, #B07AA1)",
    "circle", null, "incomplete_hollow_dashed", "medium"],
];

const EXP_C_LABELS = {
  labels: [
    {
      clusterIndex: 0, x: 687.8764620318561, y: 220.857142857143,
      color: "var(--st-semantic-data-category3, #E15759)", highlighted: false, radius: 6, priority: 0,
      displayText: "MuseL",
      parts: [{ text: "MuseL", color: "var(--st-semantic-data-category3, #E15759)", highlighted: false }],
      tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
      box: { x1: 697.402741473485, y1: 226.357142857143, x2: 743.392741473485, y2: 243.357142857143 },
      textX: 699.402741473485, textY: 239.40714285714301, distance: 5, angleIndex: 2,
      leader: {
        sx: 693.7693191747132, sy: 225.49656466313107, tx: 697.402741473485, ty: 228.357142857143,
        length: 12.124355652982157,
      },
      columnPolyline: null,
      svg: '<path d="M693.77 225.5 L697.4 228.36" fill="none" stroke="var(--st-semantic-data-category3, #E15759)" s'
        + 'troke-width="1"/><text x="699.4" y="239.41" font-size="13" font-weight="400" text-anchor="start" fill="v'
        + 'ar(--st-semantic-data-category3, #E15759)">MuseL</text>',
    },
    {
      clusterIndex: 1, x: 569.6643677285117, y: 655.1428571428571,
      color: "var(--st-semantic-data-category7, #B07AA1)", highlighted: false, radius: 6, priority: 0,
      displayText: "MistralS",
      parts: [{ text: "MistralS", color: "var(--st-semantic-data-category7, #B07AA1)", highlighted: false }],
      tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
      box: { x1: 580.6643677285117, y1: 646.6428571428571, x2: 638.3543677285116, y2: 663.6428571428571 },
      textX: 582.6643677285117, textY: 659.6928571428571, distance: 5, angleIndex: 0,
      leader: {
        sx: 577.1643677285117, sy: 655.1428571428571, tx: 580.6643677285117, ty: 655.1428571428571, length: 11,
      },
      columnPolyline: null,
      svg: '<path d="M577.16 655.14 L580.66 655.14" fill="none" stroke="var(--st-semantic-data-category7, #B07AA1)"'
        + ' stroke-width="1"/><text x="582.66" y="659.69" font-size="13" font-weight="400" text-anchor="start" fill'
        + '="var(--st-semantic-data-category7, #B07AA1)">MistralS</text>',
    },
  ] as const,
  tieFootnotes: [],
  plotHeight: 760, rightMargin: 30, columnX: 1428, totalWidth: 1440,
  fallbackCount: 0, labelOverlaps: 0, markerOverlaps: 0,
  svg: '<path d="M693.77 225.5 L697.4 228.36" fill="none" stroke="var(--st-semantic-data-category3, #E15759)" strok'
    + 'e-width="1"/><text x="699.4" y="239.41" font-size="13" font-weight="400" text-anchor="start" fill="var(--st-'
    + 'semantic-data-category3, #E15759)">MuseL</text><path d="M577.16 655.14 L580.66 655.14" fill="none" stroke="v'
    + 'ar(--st-semantic-data-category7, #B07AA1)" stroke-width="1"/><text x="582.66" y="659.69" font-size="13" font'
    + '-weight="400" text-anchor="start" fill="var(--st-semantic-data-category7, #B07AA1)">MistralS</text>',
};

describe("BD-9 tree-17: Case C seat-estimated arms, link direction and FR labels", () => {
  it("computes Case C scene arms with reversed seat->API link and label placement", () => {
    const cIn = makeOrchCInput();
    const ext = extractCostFieldRecords(cIn.results, cIn.field);
    const scene = buildCostPlotScene(
      ext.primaryRecords, ext.plottableArms, computeF1CostBounds(ext.plottableArms), cIn.fontSize!,
    );
    expect([
      scene.plottedArms, scene.labelResult, scene.linkPathsXml,
    ]).toEqual([
      mapCostArms(cIn.results.records, "office.full_address", EXP_C_ARM_ROWS), EXP_C_LABELS,
      '<path d="M918.34 220.86 L687.88 220.86" fill="none" stroke="var(--st-semantic-data-category3, #E15759)"'
        + ' stroke-width="1.5" opacity="0.75"/>',
    ]);
  });
});

describe("BD-9 tree-18: orchestrator Case C FR custom title and Check 6 default equivalence", () => {
  it("renders Case C Chart 2 SVG byte-for-byte with absent fieldLabels and exact Check 6 defaults", () => {
    const EXP_C_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1440 996" width="1440" height="996" role='
      + '"img" aria-labelledby="fig-office-full-address-cost-title" aria-describedby="fig-office-full-address-cost-de'
      + "sc\" font-family=\"var(--st-font-sans, Inter, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Dej"
      + "aVu Sans', sans-serif)\"><title id=\"fig-office-full-address-cost-title\">F1 &amp; Coût &lt;USD&gt;</title>"
      + '<desc id="fig-office-full-address-cost-desc">F1 &amp; Coût &lt;USD&gt; (Échantillon non pondéré, pilot ['
      + 'pass1], USD) : 2 tracés, 2 F1 nul, 1 à coût nul, 0 source manquante.</desc>'
      + `<style>${SVG_THEME_CSS}</style>`
      + '<rect width="1440" height="996" fill="var(--st-semantic-surface-default, #ffffff)"/><text x="720" y="24" fon'
      + 't-size="16" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary, #0f172a)">F1 &amp; '
      + 'Coût &lt;USD&gt;</text><text x="720" y="44" font-size="12" font-weight="400" text-anchor="middle" fill="var'
      + '(--st-semantic-text-secondary, #475569)">Échantillon non pondéré · pilot [pass1] · c-fr · USD</text><l'
      + 'ine x1="164.87" y1="58" x2="164.87" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width'
      + '="1"/><text x="164.87" y="836" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic'
      + '-text-secondary, #475569)">0.001</text><line x1="339.21" y1="58" x2="339.21" y2="818" stroke="var(--st-seman'
      + 'tic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="339.21" y="836" font-size="11" font-weight="400" tex'
      + 't-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.002</text><line x1="569.66" y1="58" x2'
      + '="569.66" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="569.66" y="'
      + '836" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)"'
      + '>0.005</text><line x1="744" y1="58" x2="744" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" str'
      + 'oke-width="1"/><text x="744" y="836" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-se'
      + 'mantic-text-secondary, #475569)">0.01</text><line x1="918.34" y1="58" x2="918.34" y2="818" stroke="var(--st-'
      + 'semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="918.34" y="836" font-size="11" font-weight="400'
      + '" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.02</text><line x1="1148.79" y1="5'
      + '8" x2="1148.79" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="1148.'
      + '79" y="836" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #4'
      + '75569)">0.05</text><line x1="1323.13" y1="58" x2="1323.13" y2="818" stroke="var(--st-semantic-border-subtle,'
      + ' #e2e8f0)" stroke-width="1"/><text x="1323.13" y="836" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0.1</text><line x1="78" y1="763.71" x2="1410" y2="763.71"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="767.71" font-size="11"'
      + ' font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.42</text><line x1="'
      + '78" y1="655.14" x2="1410" y2="655.14" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><'
      + 'text x="70" y="659.14" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secon'
      + 'dary, #475569)">0.44</text><line x1="78" y1="546.57" x2="1410" y2="546.57" stroke="var(--st-semantic-border-'
      + 'subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="550.57" font-size="11" font-weight="400" text-anchor="en'
      + 'd" fill="var(--st-semantic-text-secondary, #475569)">0.46</text><line x1="78" y1="438" x2="1410" y2="438" st'
      + 'roke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="442" font-size="11" font-'
      + 'weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.48</text><line x1="78" y1'
      + '="329.43" x2="1410" y2="329.43" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x'
      + '="70" y="333.43" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, '
      + '#475569)">0.50</text><line x1="78" y1="220.86" x2="1410" y2="220.86" stroke="var(--st-semantic-border-subtle'
      + ', #e2e8f0)" stroke-width="1"/><text x="70" y="224.86" font-size="11" font-weight="400" text-anchor="end" fil'
      + 'l="var(--st-semantic-text-secondary, #475569)">0.52</text><line x1="78" y1="112.29" x2="1410" y2="112.29" st'
      + 'roke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="116.29" font-size="11" fo'
      + 'nt-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.54</text><rect x="78" '
      + 'y="58" width="1332" height="760" fill="none" stroke="var(--st-semantic-border-strong, #94a3b8)" stroke-width'
      + '="1"/><text x="744" y="862" font-size="13" font-weight="700" text-anchor="middle" fill="var(--st-semantic-te'
      + 'xt-primary, #0f172a)">Coût par identifiant tenté, USD (échelle log)</text><text x="20" y="438" font-size='
      + '"13" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary, #0f172a)" transform="rotat'
      + 'e(-90 20 438)">F1 (Échantillon non pondéré · pilot [pass1])</text><path d="M918.34 220.86 L687.88 220.86'
      + '" fill="none" stroke="var(--st-semantic-data-category3, #E15759)" stroke-width="1.5" opacity="0.75"/><circle'
      + ' cx="569.66" cy="655.14" r="5" fill="var(--st-semantic-surface-default, #ffffff)" stroke="var(--st-semantic-'
      + 'data-category7, #B07AA1)" stroke-width="1.9" stroke-dasharray="3.5 2"/><circle cx="918.34" cy="220.86" r="5"'
      + ' fill="var(--st-semantic-surface-default, #ffffff)" stroke="var(--st-semantic-data-category3, #E15759)" stro'
      + 'ke-width="1.9" stroke-dasharray="2 2"/><circle cx="687.88" cy="220.86" r="5" fill="var(--st-semantic-data-ca'
      + 'tegory3, #E15759)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><path d="M693.77 225.'
      + '5 L697.4 228.36" fill="none" stroke="var(--st-semantic-data-category3, #E15759)" stroke-width="1"/><text x="'
      + '699.4" y="239.41" font-size="13" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category'
      + '3, #E15759)">MuseL</text><path d="M577.16 655.14 L580.66 655.14" fill="none" stroke="var(--st-semantic-data-'
      + 'category7, #B07AA1)" stroke-width="1"/><text x="582.66" y="659.69" font-size="13" font-weight="400" text-anc'
      + 'hor="start" fill="var(--st-semantic-data-category7, #B07AA1)">MistralS</text><circle cx="83" cy="886" r="5" '
      + 'fill="var(--st-semantic-data-category3, #E15759)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-w'
      + 'idth="1"/><text x="93" y="890" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semanti'
      + 'c-text-primary, #0f172a)">Meta</text><circle cx="147.45" cy="886" r="5" fill="var(--st-semantic-data-categor'
      + 'y7, #B07AA1)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="157.45" y="890" f'
      + 'ont-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Mistra'
      + 'l</text><circle cx="225.35" cy="886" r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--s'
      + 't-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="235.35" y="890" font-size="11.5" font-weight="'
      + '400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">OpenAI</text><circle cx="83" cy="90'
      + '8" r="4.5" fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a'
      + ')" stroke-width="1"/><text x="93" y="912" font-size="11.5" font-weight="400" text-anchor="start" fill="var(-'
      + '-st-semantic-text-primary, #0f172a)">circle: mistral-small-4, muse-spark-1.3</text><circle cx="346.29" cy="9'
      + '08" r="4.5" fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172'
      + 'a)" stroke-width="1"/><text x="356.29" y="912" font-size="11.5" font-weight="400" text-anchor="start" fill="'
      + 'var(--st-semantic-text-primary, #0f172a)">Coût API (plein)</text><circle cx="473.64" cy="908" r="4.5" fill='
      + '"var(--st-semantic-surface-default, #ffffff)" stroke="var(--st-semantic-text-secondary, #475569)" stroke-wid'
      + 'th="1.9" stroke-dasharray="2 2"/><text x="483.64" y="912" font-size="11.5" font-weight="400" text-anchor="st'
      + 'art" fill="var(--st-semantic-text-primary, #0f172a)">Siège estimé (creux pointillé)</text><path d="M673.5'
      + '1 908 L685.51 908" fill="none" stroke="var(--st-semantic-text-secondary, #475569)" stroke-width="1.5" opacit'
      + 'y="0.75"/><text x="688.51" y="912" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-sem'
      + 'antic-text-primary, #0f172a)">Lien siège → API</text><circle cx="805.86" cy="908" r="4.5" fill="var(--st-'
      + 'semantic-surface-default, #ffffff)" stroke="var(--st-semantic-text-secondary, #475569)" stroke-width="1.9" s'
      + 'troke-dasharray="3.5 2"/><text x="815.86" y="912" font-size="11.5" font-weight="400" text-anchor="start" fil'
      + 'l="var(--st-semantic-text-primary, #0f172a)">Incomplet</text><text x="78" y="934" font-size="11.5" font-weig'
      + 'ht="400" text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">Estimateur : Échantillon non'
      + ' pondéré · Partition : pilot [pass1] · Devise : USD</text><text x="78" y="952" font-size="11.5" font-wei'
      + 'ght="400" text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">Omis (F1 nul) : N1, N2</text'
      + '><text x="78" y="970" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-se'
      + 'condary, #475569)">Omis (coût nul) : Z1</text></svg>';
    const cIn = makeOrchCInput(), outC = renderF1CostChart(cIn);
    expect([outC.svg, renderF1CostChart(cIn).svg]).toEqual([EXP_C_SVG, EXP_C_SVG]);
    expect(outC).toEqual({
      svg: EXP_C_SVG, slug: "office-full-address", field: "office.full_address", estimator: "unweighted",
      currency: "USD", costBasisLabel: "attempted_id", width: 1440, height: 996, plotHeight: 760,
      bounds: { logXMin: -3.15, logXMax: -0.85, yMin: 0.41, yMax: 0.55, hasPositiveCosts: true },
      xTicks: EXP_B_TICKS, plottedArms: mapCostArms(cIn.results.records, "office.full_address", EXP_C_ARM_ROWS),
      nullMetricArms: cIn.results.records.slice(2, 4), zeroCashArms: [cIn.results.records[4]!],
      missingSourceArms: [], labelResult: EXP_C_LABELS, legendFootnotes: [],
      legendNotes: [
        "Estimateur : Échantillon non pondéré · Partition : pilot [pass1] · Devise : USD",
        "Omis (F1 nul) : N1, N2", "Omis (coût nul) : Z1",
      ],
    });
    const bDefIn = makeOrchBInput();
    const expB = {
      svg: EXP_B_SVG, slug: "office-city", field: "office.city", estimator: "weighted", currency: "CAD",
      costBasisLabel: "extracted_packet", width: 1440, height: 1036, plotHeight: 760,
      bounds: { logXMin: -3.15, logXMax: -0.85, yMin: 0.47, yMax: 0.84, hasPositiveCosts: true },
      xTicks: EXP_B_TICKS, plottedArms: mapCostArms(bDefIn.results.records, "office.city", EXP_B_ARM_ROWS),
      nullMetricArms: [bDefIn.results.records[6]!], zeroCashArms: bDefIn.results.records.slice(7, 9),
      missingSourceArms: bDefIn.results.records.slice(9, 12), labelResult: EXP_B_LABELS, legendFootnotes: [],
      legendNotes: [
        "Estimator: Horvitz–Thompson weighted · Partition: eval [pass2] · Currency: CAD",
        "Omitted (null F1): Nil1", "Omitted (0-cash): Z1, Z2", "Omitted (missing source): M1, M2, M3",
      ],
    };
    expect(renderF1CostChart({
      ...bDefIn, fontSize: undefined, language: undefined, title: undefined,
    })).toEqual(expB);
    expect(renderF1CostChart({ ...bDefIn, fontSize: 11.5, language: "en" })).toEqual(expB);
  });
});

function makeOrchDInput(): F1CostChartInput {
  const recs = [
    ...["T0", "T1", "T2", "T3"].map((lbl, i) => makeEstCostRec({
      armId: `t${i}`, provider: "OpenAI", model: "gpt-6-astra", modelLabel: lbl, f1: 0.6,
    }, { apiEquivalentPerItem: 0.01 }, true)),
    ...Array.from({ length: 12 }, (_, i) => makeEstCostRec({
      armId: `d${i}`, provider: i === 0 ? "Google" : "OpenAI",
      model: i === 0 ? "gemini-4-argon" : "gpt-6-astra",
      effort: i === 1 ? "low" : i === 2 ? "high" : "medium",
      isHighlighted: i === 0, modelLabel: `D${i}`, f1: 0.605 + (i % 2) * 0.001,
    }, { apiEquivalentPerItem: 0.011 + i * 0.0001 }, true)),
  ];
  return {
    results: {
      ...makeCostResults(recs, {
        partition: "eval", goldenLabel: "p3", primaryEstimator: "weighted", costBasisLabel: "supplied_id",
        currency: "CAD", fields: ["office.city"],
        fieldLabels: { "office.city": { en: "office city", fr: "municipalité du bureau" } },
      }),
      campaignId: "c-ovf",
    },
    field: "office.city", fontSize: 105, language: "fr",
  };
}

const EXP_D_TICKS: readonly CostLogTick[] = [
  { value: 0.01, logValue: -2, label: "0.01" }, { value: 0.02, logValue: -1.6989700043360187, label: "0.02" },
  { value: 0.05, logValue: -1.3010299956639813, label: "0.05" }, { value: 0.1, logValue: -1, label: "0.1" },
];

const EXP_D_ARM_ROWS: readonly CostArmRow[] = [
  ["t0", 0.6, 0.01, null, "api", 231.69230769230762, null,
    231.69230769230762, 563.6363636363636, "var(--st-semantic-data-category1, #4E79A7)",
    "circle", "api_filled", null, "low"],
  ["t1", 0.6, 0.01, null, "api", 231.69230769230762, null,
    231.69230769230762, 563.6363636363636, "var(--st-semantic-data-category1, #4E79A7)",
    "circle", "api_filled", null, "low"],
  ["t2", 0.6, 0.01, null, "api", 231.69230769230762, null,
    231.69230769230762, 563.6363636363636, "var(--st-semantic-data-category1, #4E79A7)",
    "circle", "api_filled", null, "low"],
  ["t3", 0.6, 0.01, null, "api", 231.69230769230762, null,
    231.69230769230762, 563.6363636363636, "var(--st-semantic-data-category1, #4E79A7)",
    "circle", "api_filled", null, "low"],
  ["d0", 0.605, 0.011, null, "api", 274.1038897159658, null,
    274.1038897159658, 493.40909090909093, "var(--st-semantic-data-category5, #59A14F)",
    "square", "highlighted", null, "medium"],
  ["d1", 0.606, 0.011099999999999999, null, "api", 278.1309290337135, null,
    278.1309290337135, 479.3636363636364, "var(--st-semantic-data-category1, #4E79A7)",
    "circle", "api_filled", null, "low"],
  ["d2", 0.605, 0.0112, null, "api", 282.1218509205246, null,
    282.1218509205246, 493.40909090909093, "var(--st-semantic-data-category1, #4E79A7)",
    "circle", "api_filled", null, "high"],
  ["d3", 0.606, 0.0113, null, "api", 286.07729747685767, null,
    286.07729747685767, 479.3636363636364, "var(--st-semantic-data-category1, #4E79A7)",
    "circle", "api_filled", null, "medium"],
  ["d4", 0.605, 0.011399999999999999, null, "api", 289.99789383090865, null,
    289.99789383090865, 493.40909090909093, "var(--st-semantic-data-category1, #4E79A7)",
    "circle", "api_filled", null, "medium"],
  ["d5", 0.606, 0.0115, null, "api", 293.8842487315468, null,
    293.8842487315468, 479.3636363636364, "var(--st-semantic-data-category1, #4E79A7)",
    "circle", "api_filled", null, "medium"],
  ["d6", 0.605, 0.0116, null, "api", 297.73695511558117, null,
    297.73695511558117, 493.40909090909093, "var(--st-semantic-data-category1, #4E79A7)",
    "circle", "api_filled", null, "medium"],
  ["d7", 0.606, 0.011699999999999999, null, "api", 301.55659065068255, null,
    301.55659065068255, 479.3636363636364, "var(--st-semantic-data-category1, #4E79A7)",
    "circle", "api_filled", null, "medium"],
  ["d8", 0.605, 0.0118, null, "api", 305.3437182551993, null,
    305.3437182551993, 493.40909090909093, "var(--st-semantic-data-category1, #4E79A7)",
    "circle", "api_filled", null, "medium"],
  ["d9", 0.606, 0.011899999999999999, null, "api", 309.09888659603916, null,
    309.09888659603916, 479.3636363636364, "var(--st-semantic-data-category1, #4E79A7)",
    "circle", "api_filled", null, "medium"],
  ["d10", 0.605, 0.012, null, "api", 312.8226305657202, null,
    312.8226305657202, 493.40909090909093, "var(--st-semantic-data-category1, #4E79A7)",
    "circle", "api_filled", null, "medium"],
  ["d11", 0.606, 0.0121, null, "api", 316.51547173962416, null,
    316.51547173962416, 479.3636363636364, "var(--st-semantic-data-category1, #4E79A7)",
    "circle", "api_filled", null, "medium"],
];

describe("BD-9 tree-19: Case D expanded plot height bounds, ticks and 16 plotted arms", () => {
  it("computes Case D bounds, 1-2-5 ticks and expanded-height plotted arms", () => {
    const dIn = makeOrchDInput();
    const ext = extractCostFieldRecords(dIn.results, dIn.field);
    const bounds = computeF1CostBounds(ext.plottableArms);
    const scene = buildCostPlotScene(ext.primaryRecords, ext.plottableArms, bounds, dIn.fontSize!);
    expect([bounds, buildLogCostTicks(bounds.logXMin, bounds.logXMax), scene.plottedArms]).toEqual([
      { logXMin: -2.15, logXMax: -0.85, yMin: 0.57, yMax: 0.636, hasPositiveCosts: true }, EXP_D_TICKS,
      mapCostArms(dIn.results.records, "office.city", EXP_D_ARM_ROWS),
    ]);
  });
});

const EXP_D_LABELS_P1 = [
  {
    clusterIndex: 0, x: 231.69230769230762, y: 563.6363636363636,
    color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
    displayText: "T0 / T1 (+2 tied, see #1)",
    parts: [
      { text: "T0", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false },
      { text: "T1", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false },
      { text: "T2", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false },
      { text: "T3", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false },
    ],
    tieCount: 4, tieFootnoteId: 1, tieNoteSuffix: " (+2 tied, see #1)", mode: "column",
    box: { x1: 1426, y1: 821.5, x2: 2633.3, y2: 930.5 }, textX: 1428, textY: 912.75, distance: null,
    angleIndex: null, leader: null,
    columnPolyline: [[231.69230769230762, 563.6363636363636], [1414, 876], [1424, 876]],
    svg: '<polyline points="231.69,563.64 1414,876 1424,876" fill="none" stroke="var(--st-semantic-text-muted, #6'
      + '4748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="912.75" font-size="105" font-weight="400" te'
      + 'xt-anchor="start"><tspan fill="var(--st-semantic-data-category1, #4E79A7)">T0</tspan><tspan fill="var(--'
      + 'st-semantic-text-secondary, #475569)"> / </tspan><tspan fill="var(--st-semantic-data-category1, #4E79A7)'
      + '">T1</tspan><tspan fill="var(--st-semantic-text-secondary, #475569)"> (+2 tied, see #1)</tspan></text>',
  },
  {
    clusterIndex: 1, x: 274.1038897159658, y: 493.40909090909093,
    color: "var(--st-semantic-data-category5, #59A14F)", highlighted: true, radius: 6, priority: 2,
    displayText: "D0",
    parts: [{ text: "D0", color: "var(--st-semantic-data-category5, #59A14F)", highlighted: true }],
    tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
    box: { x1: 123.67861027433696, y1: 378.90909090909093, x2: 264.57761027433696, y2: 487.90909090909093 },
    textX: 125.67861027433696, textY: 470.15909090909093, distance: 5, angleIndex: 14,
    leader: {
      sx: 268.21103257310864, sy: 488.7696691031029, tx: 264.57761027433696, ty: 485.90909090909093,
      length: 12.124355652982157,
    },
    columnPolyline: null,
    svg: '<path d="M268.21 488.77 L264.58 485.91" fill="none" stroke="var(--st-semantic-data-category5, #59A14F)"'
      + ' stroke-width="1"/><text x="125.68" y="470.16" font-size="105" font-weight="700" text-anchor="start" fil'
      + 'l="var(--st-semantic-data-category5, #59A14F)">D0</text>',
  },
  {
    clusterIndex: 2, x: 278.1309290337135, y: 479.3636363636364,
    color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
    displayText: "D1",
    parts: [{ text: "D1", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
    tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
    box: { x1: 286.6309290337135, y1: 355.6412044993009, x2: 391.43092903371354, y2: 464.6412044993009 },
    textX: 288.6309290337135, textY: 446.8912044993009, distance: 11, angleIndex: 20,
    leader: {
      sx: 281.529347810907, sy: 472.6777744285663, tx: 286.6309290337135, ty: 462.6412044993009,
      length: 18.75872403596104,
    },
    columnPolyline: null,
    svg: '<path d="M281.53 472.68 L286.63 462.64" fill="none" stroke="var(--st-semantic-data-category1, #4E79A7)"'
      + ' stroke-width="1"/><text x="288.63" y="446.89" font-size="105" font-weight="400" text-anchor="start" fil'
      + 'l="var(--st-semantic-data-category1, #4E79A7)">D1</text>',
  },
  {
    clusterIndex: 3, x: 282.1218509205246, y: 493.40909090909093,
    color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
    displayText: "D2",
    parts: [{ text: "D2", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
    tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
    box: { x1: 290.6218509205246, y1: 508.1315227734264, x2: 423.77185092052457, y2: 617.1315227734265 },
    textX: 292.6218509205246, textY: 599.3815227734265, distance: 11, angleIndex: 4,
    leader: {
      sx: 285.52026969771805, sy: 500.094952844161, tx: 290.6218509205246, ty: 510.1315227734264,
      length: 18.75872403596104,
    },
    columnPolyline: null,
    svg: '<path d="M285.52 500.09 L290.62 510.13" fill="none" stroke="var(--st-semantic-data-category1, #4E79A7)"'
      + ' stroke-width="1"/><text x="292.62" y="599.38" font-size="105" font-weight="400" text-anchor="start" fil'
      + 'l="var(--st-semantic-data-category1, #4E79A7)">D2</text>',
  },
  {
    clusterIndex: 4, x: 286.07729747685767, y: 479.3636363636364,
    color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
    displayText: "D3",
    parts: [{ text: "D3", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
    tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
    box: { x1: 80.18116355896481, y1: 521.3636363636364, x2: 213.33116355896482, y2: 630.3636363636364 },
    textX: 82.18116355896481, textY: 612.6136363636364, distance: 78, angleIndex: 10,
    leader: {
      sx: 279.65985315779517, sy: 483.24518353090514, tx: 213.33116355896482, ty: 523.3636363636364,
      length: 85.01764522732913,
    },
    columnPolyline: null,
    svg: '<path d="M279.66 483.25 L213.33 523.36" fill="none" stroke="var(--st-semantic-data-category1, #4E79A7)"'
      + ' stroke-width="1"/><text x="82.18" y="612.61" font-size="105" font-weight="400" text-anchor="start" fill'
      + '="var(--st-semantic-data-category1, #4E79A7)">D3</text>',
  },
  {
    clusterIndex: 5, x: 289.99789383090865, y: 493.40909090909093,
    color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
    displayText: "D4",
    parts: [{ text: "D4", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
    tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "column",
    box: { x1: 1426, y1: 385.5, x2: 1559.15, y2: 494.5 }, textX: 1428, textY: 476.75, distance: null,
    angleIndex: null, leader: null,
    columnPolyline: [[289.99789383090865, 493.40909090909093], [1414, 440], [1424, 440]],
    svg: '<polyline points="290,493.41 1414,440 1424,440" fill="none" stroke="var(--st-semantic-text-muted, #6474'
      + '8b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="476.75" font-size="105" font-weight="400" text-'
      + 'anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">D4</text>',
  },
  {
    clusterIndex: 6, x: 293.8842487315468, y: 479.3636363636364,
    color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
    displayText: "D5",
    parts: [{ text: "D5", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
    tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
    box: { x1: 392.40868301303175, y1: 398.46409376317916, x2: 525.5586830130318, y2: 507.46409376317916 },
    textX: 394.40868301303175, textY: 489.71409376317916, distance: 96, angleIndex: 23,
    leader: {
      sx: 301.3842487315468, sy: 479.3636363636364, tx: 392.40868301303175, ty: 479.3636363636364,
      length: 98.52443428148496,
    },
    columnPolyline: null,
    svg: '<path d="M301.38 479.36 L392.41 479.36" fill="none" stroke="var(--st-semantic-data-category1, #4E79A7)"'
      + ' stroke-width="1"/><text x="394.41" y="489.71" font-size="105" font-weight="400" text-anchor="start" fil'
      + 'l="var(--st-semantic-data-category1, #4E79A7)">D5</text>',
  },
];

describe("BD-9 tree-20: Case D 4-way tie and greedy vs column labels 0..6", () => {
  it("merges 4-way tie #1 and places first 7 clusters identically", () => {
    const dIn = makeOrchDInput();
    const ext = extractCostFieldRecords(dIn.results, dIn.field);
    const scene = buildCostPlotScene(
      ext.primaryRecords, ext.plottableArms, computeF1CostBounds(ext.plottableArms), dIn.fontSize!,
    );
    expect(scene.labelResult.labels.slice(0, 7)).toEqual(EXP_D_LABELS_P1);
  });
});

const EXP_D_LABELS = {
  labels: [
    ...EXP_D_LABELS_P1,
    {
      clusterIndex: 7, x: 297.73695511558117, y: 493.40909090909093,
      color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
      displayText: "D6",
      parts: [{ text: "D6", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
      tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "column",
      box: { x1: 1426, y1: 494.5, x2: 1559.15, y2: 603.5 }, textX: 1428, textY: 585.75, distance: null,
      angleIndex: null, leader: null,
      columnPolyline: [[297.73695511558117, 493.40909090909093], [1414, 549], [1424, 549]],
      svg: '<polyline points="297.74,493.41 1414,549 1424,549" fill="none" stroke="var(--st-semantic-text-muted, #6'
        + '4748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="585.75" font-size="105" font-weight="400" te'
        + 'xt-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">D6</text>',
    },
    {
      clusterIndex: 8, x: 301.55659065068255, y: 479.3636363636364,
      color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
      displayText: "D7",
      parts: [{ text: "D7", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
      tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "column",
      box: { x1: 1426, y1: 58.5, x2: 1559.15, y2: 167.5 }, textX: 1428, textY: 149.75, distance: null,
      angleIndex: null, leader: null,
      columnPolyline: [[301.55659065068255, 479.3636363636364], [1414, 113], [1424, 113]],
      svg: '<polyline points="301.56,479.36 1414,113 1424,113" fill="none" stroke="var(--st-semantic-text-muted, #6'
        + '4748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="149.75" font-size="105" font-weight="400" te'
        + 'xt-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">D7</text>',
    },
    {
      clusterIndex: 9, x: 305.3437182551993, y: 493.40909090909093,
      color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
      displayText: "D8",
      parts: [{ text: "D8", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
      tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "column",
      box: { x1: 1426, y1: 603.5, x2: 1559.15, y2: 712.5 }, textX: 1428, textY: 694.75, distance: null,
      angleIndex: null, leader: null,
      columnPolyline: [[305.3437182551993, 493.40909090909093], [1414, 658], [1424, 658]],
      svg: '<polyline points="305.34,493.41 1414,658 1424,658" fill="none" stroke="var(--st-semantic-text-muted, #6'
        + '4748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="694.75" font-size="105" font-weight="400" te'
        + 'xt-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">D8</text>',
    },
    {
      clusterIndex: 10, x: 309.09888659603916, y: 479.3636363636364,
      color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
      displayText: "D9",
      parts: [{ text: "D9", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
      tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "column",
      box: { x1: 1426, y1: 167.5, x2: 1559.15, y2: 276.5 }, textX: 1428, textY: 258.75, distance: null,
      angleIndex: null, leader: null,
      columnPolyline: [[309.09888659603916, 479.3636363636364], [1414, 222], [1424, 222]],
      svg: '<polyline points="309.1,479.36 1414,222 1424,222" fill="none" stroke="var(--st-semantic-text-muted, #64'
        + '748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="258.75" font-size="105" font-weight="400" tex'
        + 't-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">D9</text>',
    },
    {
      clusterIndex: 11, x: 312.8226305657202, y: 493.40909090909093,
      color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
      displayText: "D10",
      parts: [{ text: "D10", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
      tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "column",
      box: { x1: 1426, y1: 712.5, x2: 1590.65, y2: 821.5 }, textX: 1428, textY: 803.75, distance: null,
      angleIndex: null, leader: null,
      columnPolyline: [[312.8226305657202, 493.40909090909093], [1414, 767], [1424, 767]],
      svg: '<polyline points="312.82,493.41 1414,767 1424,767" fill="none" stroke="var(--st-semantic-text-muted, #6'
        + '4748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="803.75" font-size="105" font-weight="400" te'
        + 'xt-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">D10</text>',
    },
    {
      clusterIndex: 12, x: 316.51547173962416, y: 479.3636363636364,
      color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
      displayText: "D11",
      parts: [{ text: "D11", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
      tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "column",
      box: { x1: 1426, y1: 276.5, x2: 1562.3, y2: 385.5 }, textX: 1428, textY: 367.75, distance: null,
      angleIndex: null, leader: null,
      columnPolyline: [[316.51547173962416, 479.3636363636364], [1414, 331], [1424, 331]],
      svg: '<polyline points="316.52,479.36 1414,331 1424,331" fill="none" stroke="var(--st-semantic-text-muted, #6'
        + '4748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="367.75" font-size="105" font-weight="400" te'
        + 'xt-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">D11</text>',
    },
  ],
  tieFootnotes: [
    {
      id: 1, tag: "#1", names: ["T0", "T1", "T2", "T3"],
      items: [
        { text: "T0", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false },
        { text: "T1", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false },
        { text: "T2", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false },
        { text: "T3", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false },
      ],
      text: "#1: T0 / T1 / T2 / T3",
    },
  ],
  plotHeight: 927, rightMargin: 1235.3000000000002, columnX: 1428, totalWidth: 2645.3,
  fallbackCount: 8, labelOverlaps: 0, markerOverlaps: 0,
  svg: '<polyline points="231.69,563.64 1414,876 1424,876" fill="none" stroke="var(--st-semantic-text-muted, #64748'
    + 'b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="912.75" font-size="105" font-weight="400" text-ancho'
    + 'r="start"><tspan fill="var(--st-semantic-data-category1, #4E79A7)">T0</tspan><tspan fill="var(--st-semantic-'
    + 'text-secondary, #475569)"> / </tspan><tspan fill="var(--st-semantic-data-category1, #4E79A7)">T1</tspan><tsp'
    + 'an fill="var(--st-semantic-text-secondary, #475569)"> (+2 tied, see #1)</tspan></text><path d="M268.21 488.7'
    + '7 L264.58 485.91" fill="none" stroke="var(--st-semantic-data-category5, #59A14F)" stroke-width="1"/><text x='
    + '"125.68" y="470.16" font-size="105" font-weight="700" text-anchor="start" fill="var(--st-semantic-data-categ'
    + 'ory5, #59A14F)">D0</text><path d="M281.53 472.68 L286.63 462.64" fill="none" stroke="var(--st-semantic-data-'
    + 'category1, #4E79A7)" stroke-width="1"/><text x="288.63" y="446.89" font-size="105" font-weight="400" text-an'
    + 'chor="start" fill="var(--st-semantic-data-category1, #4E79A7)">D1</text><path d="M285.52 500.09 L290.62 510.'
    + '13" fill="none" stroke="var(--st-semantic-data-category1, #4E79A7)" stroke-width="1"/><text x="292.62" y="59'
    + '9.38" font-size="105" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)'
    + '">D2</text><path d="M279.66 483.25 L213.33 523.36" fill="none" stroke="var(--st-semantic-data-category1, #4E'
    + '79A7)" stroke-width="1"/><text x="82.18" y="612.61" font-size="105" font-weight="400" text-anchor="start" fi'
    + 'll="var(--st-semantic-data-category1, #4E79A7)">D3</text><polyline points="290,493.41 1414,440 1424,440" fil'
    + 'l="none" stroke="var(--st-semantic-text-muted, #64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y='
    + '"476.75" font-size="105" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79'
    + 'A7)">D4</text><path d="M301.38 479.36 L392.41 479.36" fill="none" stroke="var(--st-semantic-data-category1, '
    + '#4E79A7)" stroke-width="1"/><text x="394.41" y="489.71" font-size="105" font-weight="400" text-anchor="start'
    + '" fill="var(--st-semantic-data-category1, #4E79A7)">D5</text><polyline points="297.74,493.41 1414,549 1424,5'
    + '49" fill="none" stroke="var(--st-semantic-text-muted, #64748b)" stroke-width="0.8" opacity="0.7"/><text x="1'
    + '428" y="585.75" font-size="105" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category1'
    + ', #4E79A7)">D6</text><polyline points="301.56,479.36 1414,113 1424,113" fill="none" stroke="var(--st-semanti'
    + 'c-text-muted, #64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="149.75" font-size="105" font-wei'
    + 'ght="400" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">D7</text><polyline points="3'
    + '05.34,493.41 1414,658 1424,658" fill="none" stroke="var(--st-semantic-text-muted, #64748b)" stroke-width="0.'
    + '8" opacity="0.7"/><text x="1428" y="694.75" font-size="105" font-weight="400" text-anchor="start" fill="var('
    + '--st-semantic-data-category1, #4E79A7)">D8</text><polyline points="309.1,479.36 1414,222 1424,222" fill="non'
    + 'e" stroke="var(--st-semantic-text-muted, #64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="258.7'
    + '5" font-size="105" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">D'
    + '9</text><polyline points="312.82,493.41 1414,767 1424,767" fill="none" stroke="var(--st-semantic-text-muted,'
    + ' #64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="803.75" font-size="105" font-weight="400" tex'
    + 't-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">D10</text><polyline points="316.52,479.36'
    + ' 1414,331 1424,331" fill="none" stroke="var(--st-semantic-text-muted, #64748b)" stroke-width="0.8" opacity="'
    + '0.7"/><text x="1428" y="367.75" font-size="105" font-weight="400" text-anchor="start" fill="var(--st-semanti'
    + 'c-data-category1, #4E79A7)">D11</text>',
};

describe("BD-9 tree-21: Case D complete overflow label result and tie footnotes", () => {
  it("scales plot height to 927, places all 8 column fallbacks and builds tie #1 footnote", () => {
    const dIn = makeOrchDInput();
    const ext = extractCostFieldRecords(dIn.results, dIn.field);
    const scene = buildCostPlotScene(
      ext.primaryRecords, ext.plottableArms, computeF1CostBounds(ext.plottableArms), dIn.fontSize!,
    );
    expect(scene.labelResult).toEqual(EXP_D_LABELS);
  });
});

describe("BD-9 tree-22: orchestrator Case D overflow FR weighted and 4-way tie #1", () => {
  it("renders expanded Case D Chart 2 SVG byte-for-byte with overflow Y and 4-way tie", () => {
    const EXP_D_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2645.3 1145" width="2645.3" height="1145"'
      + ' role="img" aria-labelledby="fig-office-city-cost-title" aria-describedby="fig-office-city-cost-desc" font-f'
      + "amily=\"var(--st-font-sans, Inter, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'DejaVu Sans', "
      + 'sans-serif)"><title id="fig-office-city-cost-title">municipalité du bureau — F1 et coût</title><desc id='
      + '"fig-office-city-cost-desc">municipalité du bureau — F1 et coût (Pondéré Horvitz–Thompson, eval [p3]'
      + ', CAD) : 16 tracés, 0 F1 nul, 0 à coût nul, 0 source manquante.</desc>'
      + `<style>${SVG_THEME_CSS}</style>`
      + '<rect width="2645.3" height="1145" fill="var(--st-semantic-surface-default, #ffffff)"/><text x="1322.65" y="'
      + '24" font-size="16" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary, #0f172a)">mu'
      + 'nicipalité du bureau — F1 et coût</text><text x="1322.65" y="44" font-size="12" font-weight="400" text-a'
      + 'nchor="middle" fill="var(--st-semantic-text-secondary, #475569)">Pondéré Horvitz–Thompson · eval [p3] '
      + '· c-ovf · CAD</text><line x1="231.69" y1="58" x2="231.69" y2="985" stroke="var(--st-semantic-border-subtle'
      + ', #e2e8f0)" stroke-width="1"/><text x="231.69" y="1003" font-size="11" font-weight="400" text-anchor="middle'
      + '" fill="var(--st-semantic-text-secondary, #475569)">0.01</text><line x1="540.13" y1="58" x2="540.13" y2="985'
      + '" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="540.13" y="1003" font-size="'
      + '11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.02</text><lin'
      + 'e x1="947.87" y1="58" x2="947.87" y2="985" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="'
      + '1"/><text x="947.87" y="1003" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-'
      + 'text-secondary, #475569)">0.05</text><line x1="1256.31" y1="58" x2="1256.31" y2="985" stroke="var(--st-seman'
      + 'tic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="1256.31" y="1003" font-size="11" font-weight="400" t'
      + 'ext-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.1</text><line x1="78" y1="985" x2="1'
      + '410" y2="985" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="989" font'
      + '-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.57</text>'
      + '<line x1="78" y1="844.55" x2="1410" y2="844.55" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-wi'
      + 'dth="1"/><text x="70" y="848.55" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-'
      + 'text-secondary, #475569)">0.58</text><line x1="78" y1="704.09" x2="1410" y2="704.09" stroke="var(--st-semant'
      + 'ic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="708.09" font-size="11" font-weight="400" text-'
      + 'anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.59</text><line x1="78" y1="563.64" x2="1410'
      + '" y2="563.64" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="567.64" f'
      + 'ont-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.60</te'
      + 'xt><line x1="78" y1="423.18" x2="1410" y2="423.18" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke'
      + '-width="1"/><text x="70" y="427.18" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semant'
      + 'ic-text-secondary, #475569)">0.61</text><line x1="78" y1="282.73" x2="1410" y2="282.73" stroke="var(--st-sem'
      + 'antic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="286.73" font-size="11" font-weight="400" te'
      + 'xt-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.62</text><line x1="78" y1="142.27" x2="1'
      + '410" y2="142.27" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="146.27'
      + '" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.63<'
      + '/text><rect x="78" y="58" width="1332" height="927" fill="none" stroke="var(--st-semantic-border-strong, #94'
      + 'a3b8)" stroke-width="1"/><text x="744" y="1029" font-size="13" font-weight="700" text-anchor="middle" fill="'
      + 'var(--st-semantic-text-primary, #0f172a)">Coût par identifiant fourni, CAD (échelle log)</text><text x="20'
      + '" y="521.5" font-size="13" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary, #0f1'
      + '72a)" transform="rotate(-90 20 521.5)">F1 (Pondéré Horvitz–Thompson · eval [p3])</text><path d="M231.69'
      + ' 563.64 L231.69 563.64 L231.69 563.64 L231.69 563.64 L278.13 479.36 L286.08 479.36 L290 493.41 L293.88 479.3'
      + '6 L297.74 493.41 L301.56 479.36 L305.34 493.41 L309.1 479.36 L312.82 493.41 L316.52 479.36 L282.12 493.41" f'
      + 'ill="none" stroke="var(--st-semantic-data-category1, #4E79A7)" stroke-width="1.3" stroke-dasharray="4 2" opa'
      + 'city="0.8"/><circle cx="231.69" cy="563.64" r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stroke="'
      + 'var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><circle cx="231.69" cy="563.64" r="5" fill="var('
      + '--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/>'
      + '<circle cx="231.69" cy="563.64" r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-sem'
      + 'antic-text-primary, #0f172a)" stroke-width="1"/><circle cx="231.69" cy="563.64" r="5" fill="var(--st-semanti'
      + 'c-data-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><circle cx="'
      + '278.13" cy="479.36" r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-p'
      + 'rimary, #0f172a)" stroke-width="1"/><circle cx="282.12" cy="493.41" r="5" fill="var(--st-semantic-data-categ'
      + 'ory1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><circle cx="286.08" cy="'
      + '479.36" r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f1'
      + '72a)" stroke-width="1"/><circle cx="290" cy="493.41" r="5" fill="var(--st-semantic-data-category1, #4E79A7)"'
      + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><circle cx="293.88" cy="479.36" r="5" f'
      + 'ill="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-wi'
      + 'dth="1"/><circle cx="297.74" cy="493.41" r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stroke="var'
      + '(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><circle cx="301.56" cy="479.36" r="5" fill="var(--s'
      + 't-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><ci'
      + 'rcle cx="305.34" cy="493.41" r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semant'
      + 'ic-text-primary, #0f172a)" stroke-width="1"/><circle cx="309.1" cy="479.36" r="5" fill="var(--st-semantic-da'
      + 'ta-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><circle cx="312.'
      + '82" cy="493.41" r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-prima'
      + 'ry, #0f172a)" stroke-width="1"/><circle cx="316.52" cy="479.36" r="5" fill="var(--st-semantic-data-category1'
      + ', #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><rect x="269.6" y="488.91" w'
      + 'idth="9" height="9" fill="var(--st-semantic-data-category5, #59A14F)" stroke="var(--st-semantic-text-primary'
      + ', #0f172a)" stroke-width="2.4"/><polyline points="231.69,563.64 1414,876 1424,876" fill="none" stroke="var(-'
      + '-st-semantic-text-muted, #64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="912.75" font-size="10'
      + '5" font-weight="400" text-anchor="start"><tspan fill="var(--st-semantic-data-category1, #4E79A7)">T0</tspan>'
      + '<tspan fill="var(--st-semantic-text-secondary, #475569)"> / </tspan><tspan fill="var(--st-semantic-data-cate'
      + 'gory1, #4E79A7)">T1</tspan><tspan fill="var(--st-semantic-text-secondary, #475569)"> (+2 tied, see #1)</tspa'
      + 'n></text><path d="M268.21 488.77 L264.58 485.91" fill="none" stroke="var(--st-semantic-data-category5, #59A1'
      + '4F)" stroke-width="1"/><text x="125.68" y="470.16" font-size="105" font-weight="700" text-anchor="start" fil'
      + 'l="var(--st-semantic-data-category5, #59A14F)">D0</text><path d="M281.53 472.68 L286.63 462.64" fill="none" '
      + 'stroke="var(--st-semantic-data-category1, #4E79A7)" stroke-width="1"/><text x="288.63" y="446.89" font-size='
      + '"105" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">D1</text><path'
      + ' d="M285.52 500.09 L290.62 510.13" fill="none" stroke="var(--st-semantic-data-category1, #4E79A7)" stroke-wi'
      + 'dth="1"/><text x="292.62" y="599.38" font-size="105" font-weight="400" text-anchor="start" fill="var(--st-se'
      + 'mantic-data-category1, #4E79A7)">D2</text><path d="M279.66 483.25 L213.33 523.36" fill="none" stroke="var(--'
      + 'st-semantic-data-category1, #4E79A7)" stroke-width="1"/><text x="82.18" y="612.61" font-size="105" font-weig'
      + 'ht="400" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">D3</text><polyline points="29'
      + '0,493.41 1414,440 1424,440" fill="none" stroke="var(--st-semantic-text-muted, #64748b)" stroke-width="0.8" o'
      + 'pacity="0.7"/><text x="1428" y="476.75" font-size="105" font-weight="400" text-anchor="start" fill="var(--st'
      + '-semantic-data-category1, #4E79A7)">D4</text><path d="M301.38 479.36 L392.41 479.36" fill="none" stroke="var'
      + '(--st-semantic-data-category1, #4E79A7)" stroke-width="1"/><text x="394.41" y="489.71" font-size="105" font-'
      + 'weight="400" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">D5</text><polyline points'
      + '="297.74,493.41 1414,549 1424,549" fill="none" stroke="var(--st-semantic-text-muted, #64748b)" stroke-width='
      + '"0.8" opacity="0.7"/><text x="1428" y="585.75" font-size="105" font-weight="400" text-anchor="start" fill="v'
      + 'ar(--st-semantic-data-category1, #4E79A7)">D6</text><polyline points="301.56,479.36 1414,113 1424,113" fill='
      + '"none" stroke="var(--st-semantic-text-muted, #64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="1'
      + '49.75" font-size="105" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7'
      + ')">D7</text><polyline points="305.34,493.41 1414,658 1424,658" fill="none" stroke="var(--st-semantic-text-mu'
      + 'ted, #64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="694.75" font-size="105" font-weight="400"'
      + ' text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">D8</text><polyline points="309.1,479.'
      + '36 1414,222 1424,222" fill="none" stroke="var(--st-semantic-text-muted, #64748b)" stroke-width="0.8" opacity'
      + '="0.7"/><text x="1428" y="258.75" font-size="105" font-weight="400" text-anchor="start" fill="var(--st-seman'
      + 'tic-data-category1, #4E79A7)">D9</text><polyline points="312.82,493.41 1414,767 1424,767" fill="none" stroke'
      + '="var(--st-semantic-text-muted, #64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="803.75" font-s'
      + 'ize="105" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">D10</text>'
      + '<polyline points="316.52,479.36 1414,331 1424,331" fill="none" stroke="var(--st-semantic-text-muted, #64748b'
      + ')" stroke-width="0.8" opacity="0.7"/><text x="1428" y="367.75" font-size="105" font-weight="400" text-anchor'
      + '="start" fill="var(--st-semantic-data-category1, #4E79A7)">D11</text><circle cx="83" cy="1053" r="5" fill="v'
      + 'ar(--st-semantic-data-category5, #59A14F)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1'
      + '"/><text x="93" y="1057" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text'
      + '-primary, #0f172a)">Google</text><circle cx="158.26" cy="1053" r="5" fill="var(--st-semantic-data-category1,'
      + ' #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="168.26" y="1057" fon'
      + 't-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">OpenAI</'
      + 'text><circle cx="83" cy="1075" r="4.5" fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-se'
      + 'mantic-text-primary, #0f172a)" stroke-width="1"/><text x="93" y="1079" font-size="11.5" font-weight="400" te'
      + 'xt-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">circle: gpt-6-astra</text><rect x="222.87"'
      + ' y="1070.95" width="8.1" height="8.1" fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-sem'
      + 'antic-text-primary, #0f172a)" stroke-width="1"/><text x="236.92" y="1079" font-size="11.5" font-weight="400"'
      + ' text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">square: gemini-4-argon</text><circle cx'
      + '="400.04" cy="1075" r="4.5" fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text'
      + '-primary, #0f172a)" stroke-width="1"/><text x="410.04" y="1079" font-size="11.5" font-weight="400" text-anch'
      + 'or="start" fill="var(--st-semantic-text-primary, #0f172a)">Coût API (plein)</text><circle cx="527.4" cy="10'
      + '75" r="4.5" fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172'
      + 'a)" stroke-width="2.4"/><text x="537.4" y="1079" font-size="11.5" font-weight="400" text-anchor="start" fill'
      + '="var(--st-semantic-text-primary, #0f172a)">Mis en avant</text><path d="M629.97 1075 L641.97 1075" fill="non'
      + 'e" stroke="var(--st-semantic-text-secondary, #475569)" stroke-width="1.3" stroke-dasharray="4 2"/><text x="6'
      + '44.97" y="1079" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary,'
      + ' #0f172a)">Progression d&#39;effort</text><text x="78" y="1101" font-size="11.5" font-weight="400" text-anch'
      + 'or="start" fill="var(--st-semantic-text-secondary, #475569)">Estimateur : Pondéré Horvitz–Thompson · Pa'
      + 'rtition : eval [p3] · Devise : CAD</text><text x="78" y="1119" font-size="11.5" font-weight="400" text-anch'
      + 'or="start" fill="var(--st-semantic-text-secondary, #475569)">#1: T0 / T1 / T2 / T3</text></svg>';
    const dIn = makeOrchDInput(), outD = renderF1CostChart(dIn);
    expect([outD.svg, renderF1CostChart(dIn).svg]).toEqual([EXP_D_SVG, EXP_D_SVG]);
    expect(outD).toEqual({
      svg: EXP_D_SVG, slug: "office-city", field: "office.city", estimator: "weighted", currency: "CAD",
      costBasisLabel: "supplied_id", width: 2645.3, height: 1145, plotHeight: 927,
      bounds: { logXMin: -2.15, logXMax: -0.85, yMin: 0.57, yMax: 0.636, hasPositiveCosts: true },
      xTicks: EXP_D_TICKS, plottedArms: mapCostArms(dIn.results.records, "office.city", EXP_D_ARM_ROWS),
      nullMetricArms: [], zeroCashArms: [], missingSourceArms: [], labelResult: EXP_D_LABELS,
      legendFootnotes: EXP_D_LABELS.tieFootnotes,
      legendNotes: ["Estimateur : Pondéré Horvitz–Thompson · Partition : eval [p3] · Devise : CAD",
        "#1: T0 / T1 / T2 / T3"],
    });
  });
});

describe("BD-9 tree-23: bounds cost/null filter, series cascade/provider, swatch & obstacle invariants", () => {
  it("filters unplottable bounds inputs, cascade/cross-provider series, and equal-X/incomplete swatches", () => {
    expect([
      computeF1CostBounds([
        makeCostRecord({ f1: 0.95 }, { apiEquivalentPerItem: 0 }),
        makeCostRecord({ f1: null }, { apiEquivalentPerItem: 0.05 }),
        makeCostRecord({ f1: 0.55 }, { apiEquivalentPerItem: 0.01 }),
      ]),
      computeF1CostBounds([makeCostRecord({ f1: null }, { apiEquivalentPerItem: 0.05 })]),
    ]).toEqual([
      { logXMin: -2.15, logXMax: -1.85, yMin: 0.52, yMax: 0.58, hasPositiveCosts: true },
      { logXMin: -4, logXMax: 0, yMin: -0.02, yMax: 1.02, hasPositiveCosts: false },
    ]);
    const mkPlotArm = (over: Partial<BenchResultRecord>, extra: Partial<PlottedCostArm> = {}): PlottedCostArm => ({
      record: makeCostRecord(over), f1: 0.6, apiCost: 0.01, seatCost: null, anchor: "api", apiX: 744, seatX: null,
      x: 744, y: 438, color: "var(--st-semantic-data-category1, #4E79A7)", shape: "circle",
      apiState: "api_filled", seatState: null, effort: over.effort ?? "low", ...extra,
    });
    expect(renderCostEffortSeries([
      mkPlotArm({ armId: "c1", model: "cas", isCascade: true, effort: "low" }, { apiX: 500, x: 500 }),
      mkPlotArm({ armId: "c2", model: "cas", isCascade: true, effort: "high" }, { apiX: 800, x: 800 }),
      mkPlotArm({ armId: "e1", model: "ecas", effort: "cascade" }, { apiX: 520, x: 520 }),
      mkPlotArm({ armId: "e2", model: "ecas", effort: "cascade" }, { apiX: 820, x: 820 }),
      mkPlotArm({ armId: "p1", provider: "OpenAI", model: "gpt-6-astra-low", effort: "low" },
        { apiX: 600, x: 600 }),
      mkPlotArm({ armId: "p2", provider: "Anthropic", model: "gpt-6-astra-high", effort: "high" },
        { apiX: 900, x: 900 }),
    ])).toEqual({ effortPathsXml: "", effortSegments: [] });
    const eqDual = mkPlotArm({ armId: "eq", modelLabel: "EQ" },
      { seatCost: 0.01, seatX: 744, seatState: "seat_measured_hollow" });
    const incApi = mkPlotArm({ armId: "ia", modelLabel: "IA", incomplete: true },
      { apiState: "incomplete_hollow_dashed" });
    expect([
      collectCostShapeAndStateSwatches([eqDual], false, "en").map((s) => s.label),
      collectCostShapeAndStateSwatches([incApi], false, "en").map((s) => s.label),
      costLayerRank(makeCostRecord({ isCascade: true, isHighlighted: true })),
      costLayerRank(makeCostRecord({ isCascade: true })),
    ]).toEqual([
      ["circle: gpt-6-astra", "API cost (filled)", "Seat measured (solid hollow)"],
      ["circle: gpt-6-astra", "Incomplete"], 3, 2,
    ]);
  });

  it("applies outerRing obstacle radius 9 on highlighted seat and excludes seat-anchor obstacles from density", () => {
    const hiDual = makeCostRecord({ armId: "hd", modelLabel: "H", isHighlighted: true, f1: 0.6 }, {
      apiEquivalentPerItem: 0.1, seatStatus: "measured", seatMethod: "weekly_burn_delta",
      seatUnknownReason: null, seatCostPerItem: 0.01, seatSharePerItem: 0.001,
    });
    const nb = makeCostRecord({ armId: "nb", provider: "Google", model: "gemini-4-argon", modelLabel: "MM", f1: 0.6 },
      { apiEquivalentPerItem: 0.0085 });
    const sc1 = buildCostPlotScene([hiDual, nb], [hiDual, nb], computeF1CostBounds([hiDual, nb]), 11.5);
    expect(sc1.labelResult.labels.map((l) => [l.displayText, l.angleIndex, l.distance, l.box])).toEqual([
      ["H", 0, 5, { x1: 1334.1304347826087, y1: 430.25, x2: 1346.1758347826087, y2: 445.75 }],
      ["MM", 3, 5, {
        x1: 710.9025263545468, y1: 445.77817459305203, x2: 734.6825263545468, y2: 461.27817459305203,
      }],
    ]);
    const a0 = makeCostRecord({ armId: "a0", modelLabel: "P0", f1: 0.6 }, { apiEquivalentPerItem: 0.01 });
    const s1 = makeCostRecord({
      armId: "s1", provider: "Google", model: "gemini-4-argon", modelLabel: "S1", f1: 0.601,
    }, {
      apiEquivalentTotal: "unknown", apiEquivalentPerItem: "unknown", costUnknownReason: "unpriced-mission",
      seatStatus: "measured", seatMethod: "weekly_burn_delta", seatUnknownReason: null,
      seatCostPerItem: 0.01, seatSharePerItem: 0.001,
    });
    const far = makeCostRecord({ armId: "far", modelLabel: "F", f1: 0.6 }, { apiEquivalentPerItem: 0.1 });
    const sc2 = buildCostPlotScene([a0, s1, far], [a0, s1, far], computeF1CostBounds([a0, s1, far]), 11.5);
    expect(sc2.labelResult.labels.map((l) => [l.displayText, l.angleIndex, l.distance, l.box])).toEqual([
      ["P0", 2, 5, { x1: 241.21858713393644, y1: 449.7295081967213, x2: 259.36358713393645, y2: 465.2295081967213 }],
      ["S1", 14, 5, { x1: 207.12602825067881, y1: 410.7704918032787, x2: 222.1660282506788, y2: 426.2704918032787 }],
      ["F", 0, 5, { x1: 1267.3076923076924, y1: 436.4795081967213, x2: 1278.8976923076923, y2: 451.9795081967213 }],
    ]);
  });
});

describe("BD-9 tree-24: orchestrator Case E fractional totalWidth fmtSvgNum rounding", () => {
  it("rounds fractional rightMargin width to 1905.32 while preserving exact SVG and result", () => {
    const EXP_E_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1905.32 960" width="1905.32" height="960"'
      + ' role="img" aria-labelledby="fig-office-city-cost-title" aria-describedby="fig-office-city-cost-desc" font-f'
      + "amily=\"var(--st-font-sans, Inter, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'DejaVu Sans', "
      + 'sans-serif)"><title id="fig-office-city-cost-title">office.city — F1 vs Cost</title><desc id="fig-office-c'
      + 'ity-cost-desc">office.city — F1 vs Cost (Unweighted sample, eval, CAD): 2 plotted, 0 null F1, 0 0-cash, 0 '
      + 'missing source.</desc>'
      + `<style>${SVG_THEME_CSS}</style>`
      + '<rect width="1905.32" height="960" fill="var(--st-semantic-surface-default, #ffffff)"/><text x="952.66" y="2'
      + '4" font-size="16" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary, #0f172a)">off'
      + 'ice.city — F1 vs Cost</text><text x="952.66" y="44" font-size="12" font-weight="400" text-anchor="middle" '
      + 'fill="var(--st-semantic-text-secondary, #475569)">Unweighted sample · eval · w · CAD</text><line x1="231.'
      + '69" y1="58" x2="231.69" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text '
      + 'x="231.69" y="836" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-second'
      + 'ary, #475569)">0.01</text><line x1="540.13" y1="58" x2="540.13" y2="818" stroke="var(--st-semantic-border-su'
      + 'btle, #e2e8f0)" stroke-width="1"/><text x="540.13" y="836" font-size="11" font-weight="400" text-anchor="mid'
      + 'dle" fill="var(--st-semantic-text-secondary, #475569)">0.02</text><line x1="947.87" y1="58" x2="947.87" y2="'
      + '818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="947.87" y="836" font-size'
      + '="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.05</text><l'
      + 'ine x1="1256.31" y1="58" x2="1256.31" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-wid'
      + 'th="1"/><text x="1256.31" y="836" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-seman'
      + 'tic-text-secondary, #475569)">0.1</text><line x1="78" y1="770.5" x2="1410" y2="770.5" stroke="var(--st-seman'
      + 'tic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="774.5" font-size="11" font-weight="400" text-'
      + 'anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.48</text><line x1="78" y1="675.5" x2="1410"'
      + ' y2="675.5" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="679.5" font'
      + '-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.50</text>'
      + '<line x1="78" y1="580.5" x2="1410" y2="580.5" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-widt'
      + 'h="1"/><text x="70" y="584.5" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-tex'
      + 't-secondary, #475569)">0.52</text><line x1="78" y1="485.5" x2="1410" y2="485.5" stroke="var(--st-semantic-bo'
      + 'rder-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="489.5" font-size="11" font-weight="400" text-anchor'
      + '="end" fill="var(--st-semantic-text-secondary, #475569)">0.54</text><line x1="78" y1="390.5" x2="1410" y2="3'
      + '90.5" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="394.5" font-size='
      + '"11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.56</text><line '
      + 'x1="78" y1="295.5" x2="1410" y2="295.5" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/'
      + '><text x="70" y="299.5" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-seco'
      + 'ndary, #475569)">0.58</text><line x1="78" y1="200.5" x2="1410" y2="200.5" stroke="var(--st-semantic-border-s'
      + 'ubtle, #e2e8f0)" stroke-width="1"/><text x="70" y="204.5" font-size="11" font-weight="400" text-anchor="end"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0.60</text><line x1="78" y1="105.5" x2="1410" y2="105.5" '
      + 'stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="109.5" font-size="11" f'
      + 'ont-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.62</text><rect x="78"'
      + ' y="58" width="1332" height="760" fill="none" stroke="var(--st-semantic-border-strong, #94a3b8)" stroke-widt'
      + 'h="1"/><text x="744" y="862" font-size="13" font-weight="700" text-anchor="middle" fill="var(--st-semantic-t'
      + 'ext-primary, #0f172a)">Cost per supplied ID, CAD (log scale)</text><text x="20" y="438" font-size="13" font-'
      + 'weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary, #0f172a)" transform="rotate(-90 20 4'
      + '38)">F1 (Unweighted sample · eval)</text><path d="M231.69 675.5 L540.13 200.5" fill="none" stroke="var(--st'
      + '-semantic-data-category1, #4E79A7)" stroke-width="1.3" stroke-dasharray="4 2" opacity="0.8"/><circle cx="231'
      + '.69" cy="675.5" r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-prima'
      + 'ry, #0f172a)" stroke-width="1"/><circle cx="540.13" cy="200.5" r="5" fill="var(--st-semantic-data-category1,'
      + ' #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><path d="M238.12 671.64 L320.'
      + '03 622.5" fill="none" stroke="var(--st-semantic-data-category1, #4E79A7)" stroke-width="1"/><text x="322.03"'
      + ' y="569.85" font-size="351" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category1, #4'
      + 'E79A7)">WW</text><polyline points="540.13,200.5 1414,236 1424,236" fill="none" stroke="var(--st-semantic-tex'
      + 't-muted, #64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="358.85" font-size="351" font-weight="'
      + '400" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">XX</text><circle cx="83" cy="886"'
      + ' r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" s'
      + 'troke-width="1"/><text x="93" y="890" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-'
      + 'semantic-text-primary, #0f172a)">OpenAI</text><circle cx="83" cy="908" r="4.5" fill="var(--st-semantic-text-'
      + 'secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="93" y="912'
      + '" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">cir'
      + 'cle: gpt-6-astra</text><circle cx="226.92" cy="908" r="4.5" fill="var(--st-semantic-text-secondary, #475569)'
      + '" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="236.92" y="912" font-size="11'
      + '.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">API cost (filled)<'
      + '/text><path d="M351.69 908 L363.69 908" fill="none" stroke="var(--st-semantic-text-secondary, #475569)" stro'
      + 'ke-width="1.3" stroke-dasharray="4 2"/><text x="366.69" y="912" font-size="11.5" font-weight="400" text-anch'
      + 'or="start" fill="var(--st-semantic-text-primary, #0f172a)">Effort progression</text><text x="78" y="934" fon'
      + 't-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">Estima'
      + 'tor: Unweighted sample · Partition: eval · Currency: CAD</text></svg>';
    const eRecs = [
      makeCostRecord({ armId: "a", modelLabel: "WW", f1: 0.5 }, { apiEquivalentPerItem: 0.01 }),
      makeCostRecord({ armId: "b", modelLabel: "XX", f1: 0.6 }, { apiEquivalentPerItem: 0.02 }),
    ];
    const eRows: readonly CostArmRow[] = [
      ["a", 0.5, 0.01, null, "api", 231.69230769230762, null, 231.69230769230762, 675.4999999999999,
        "var(--st-semantic-data-category1, #4E79A7)", "circle", "api_filled", null, "low"],
      ["b", 0.6, 0.02, null, "api", 540.1322724803254, null, 540.1322724803254, 200.5000000000001,
        "var(--st-semantic-data-category1, #4E79A7)", "circle", "api_filled", null, "low"],
    ];
    const eIn: F1CostChartInput = {
      results: { ...makeCostResults(eRecs, { costBasisLabel: "supplied_id" }), campaignId: "w" },
      field: "office.city", fontSize: 351,
    };
    const outE = renderF1CostChart(eIn), s0 = '<path d="M238.12 671.64 L320.03 622.5" fill="none" stroke="var(--st-'
      + 'semantic-data-category1, #4E79A7)" stroke-width="1"/><text x="322.03" y="569.85" font-size="351" '
      + 'font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">WW</text>';
    const s1 = '<polyline points="540.13,200.5 1414,236 1424,236" fill="none" stroke="var(--st-semantic-text-muted,'
      + ' #64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="358.85" font-size="351" font-weight="400" '
      + 'text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">XX</text>';
    expect(outE.svg).toBe(EXP_E_SVG);
    expect(outE).toEqual({
      svg: EXP_E_SVG, slug: "office-city", field: "office.city", estimator: "unweighted", currency: "CAD",
      costBasisLabel: "supplied_id", width: 1905.32, height: 960, plotHeight: 760,
      bounds: { logXMin: -2.15, logXMax: -0.85, yMin: 0.47, yMax: 0.63, hasPositiveCosts: true },
      xTicks: EXP_D_TICKS, plottedArms: mapCostArms(eRecs, "office.city", eRows),
      nullMetricArms: [], zeroCashArms: [], missingSourceArms: [], legendFootnotes: [],
      legendNotes: ["Estimator: Unweighted sample · Partition: eval · Currency: CAD"],
      labelResult: {
        labels: [
          {
            clusterIndex: 0, x: 231.69230769230762, y: 675.4999999999999,
            color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
            displayText: "WW",
            parts: [{ text: "WW", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
            tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
            box: { x1: 320.02689887832037, y1: 269.4999999999999, x2: 927.7468988783204, y2: 624.4999999999999 },
            textX: 322.02689887832037, textY: 569.8499999999999, distance: 96, angleIndex: 22,
            leader: {
              sx: 238.12352887633082, sy: 671.6413222365463, tx: 320.02689887832037, ty: 622.4999999999999,
              length: 103.01456207740729,
            },
            columnPolyline: null, svg: s0,
          },
          {
            clusterIndex: 1, x: 540.1322724803254, y: 200.5000000000001,
            color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
            displayText: "XX",
            parts: [{ text: "XX", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
            tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "column",
            box: { x1: 1426, y1: 58.5, x2: 1893.3200000000002, y2: 413.5 },
            textX: 1428, textY: 358.85, distance: null, angleIndex: null, leader: null,
            columnPolyline: [[540.1322724803254, 200.5000000000001], [1414, 236], [1424, 236]], svg: s1,
          },
        ],
        tieFootnotes: [], plotHeight: 760, rightMargin: 495.32000000000005, columnX: 1428,
        totalWidth: 1905.3200000000002, fallbackCount: 1, labelOverlaps: 0, markerOverlaps: 0, svg: s0 + s1,
      },
    });
  });
});

describe("BD-9 tree-25: barrel domain ticks, EQ-3 copy, C-B30, MINOR 3 and C-I02", () => {
  it("pins barrel buildLogCostTicks boundaries and barrel buildCostCopy EQ-3 domain", async () => {
    const barrel = await import("../src/bench-dossier/chart-cost.js");
    expect(barrel.buildLogCostTicks(-3.5, -2)).toEqual([
      { value: 0.0005, logValue: -3.3010299956639813, label: "0.0005" },
      { value: 0.001, logValue: -3, label: "0.001" },
      { value: 0.002, logValue: -2.6989700043360187, label: "0.002" },
      { value: 0.005, logValue: -2.3010299956639813, label: "0.005" },
      { value: 0.01, logValue: -2, label: "0.01" },
    ]);
    expect(barrel.buildLogCostTicks(-1.5, -5e-13)).toEqual([
      { value: 0.05, logValue: -1.3010299956639813, label: "0.05" },
      { value: 0.1, logValue: -1, label: "0.1" },
      { value: 0.2, logValue: -0.6989700043360187, label: "0.2" },
      { value: 0.5, logValue: -0.3010299956639812, label: "0.5" },
      { value: 1, logValue: 0, label: "1" },
    ]);
    expect(barrel.buildLogCostTicks(Math.log10(0.02) + 5e-13, -1)).toEqual([
      { value: 0.02, logValue: -1.6989700043360187, label: "0.02" },
      { value: 0.05, logValue: -1.3010299956639813, label: "0.05" },
      { value: 0.1, logValue: -1, label: "0.1" },
    ]);
    expect(barrel.buildLogCostTicks(-1.5, 0.5)).toEqual([
      { value: 0.05, logValue: -1.3010299956639813, label: "0.05" },
      { value: 0.1, logValue: -1, label: "0.1" },
      { value: 0.2, logValue: -0.6989700043360187, label: "0.2" },
      { value: 0.5, logValue: -0.3010299956639812, label: "0.5" },
      { value: 1, logValue: 0, label: "1" },
      { value: 2, logValue: 0.3010299956639812, label: "2" },
    ]);
    expect([
      barrel.buildLogCostTicks(Math.log10(0.02) + 2e-12, -1),
      barrel.buildLogCostTicks(-1.5, -2e-12),
      barrel.buildLogCostTicks(0, 0),
      barrel.buildLogCostTicks(1, -1),
    ]).toEqual([
      [{ value: 0.05, logValue: -1.3010299956639813, label: "0.05" }, { value: 0.1, logValue: -1, label: "0.1" }],
      [
        { value: 0.05, logValue: -1.3010299956639813, label: "0.05" },
        { value: 0.1, logValue: -1, label: "0.1" },
        { value: 0.2, logValue: -0.6989700043360187, label: "0.2" },
        { value: 0.5, logValue: -0.3010299956639812, label: "0.5" },
      ],
      [{ value: 1, logValue: 0, label: "1" }],
      [],
    ]);
    expect(barrel.buildCostCopy({
      fieldDisplay: "office city", estimator: "unweighted", partition: "eval", campaignId: "c1", currency: "CAD",
      costBasisLabel: "extracted_packet", customTitle: "", language: "en",
      plottedCount: 1, nullCount: 2, zeroCashCount: 3, missingSourceCount: 4,
    })).toEqual({
      estimatorLabel: "Unweighted sample", partitionTag: "eval", title: "",
      subtitle: "Unweighted sample · eval · c1 · CAD",
      xTitle: "Cost per extracted startup packet, CAD (log scale)", yTitle: "F1 (Unweighted sample · eval)",
      description: " (Unweighted sample, eval, CAD): 1 plotted, 2 null F1, 3 0-cash, 4 missing source.",
    });
    expect(barrel.buildCostCopy({
      fieldDisplay: "ville", estimator: "weighted", partition: "sealed", goldenLabel: "", campaignId: "c2",
      currency: "USD", costBasisLabel: "supplied_id", customTitle: "   ", language: "fr",
      plottedCount: 0, nullCount: 0, zeroCashCount: 1, missingSourceCount: 0,
    })).toEqual({
      estimatorLabel: "Pondéré Horvitz–Thompson", partitionTag: "sealed", title: "   ",
      subtitle: "Pondéré Horvitz–Thompson · sealed · c2 · USD",
      xTitle: "Coût par identifiant fourni, USD (échelle log)", yTitle: "F1 (Pondéré Horvitz–Thompson · sealed)",
      description:
        "    (Pondéré Horvitz–Thompson, sealed, USD) : 0 tracés, 0 F1 nul, 1 à coût nul, 0 source manquante.",
    });
  });

  it("excludes null-F1 0-cash/unknown arms (C-B30), classifies measured 0-seat as 0-cash and trims field", () => {
    const nilPos = makeCostRecord({
      armId: "np", provider: "Anthropic", model: "claude-opus-5", modelLabel: "NP", effort: "high", f1: null,
    }, { apiEquivalentPerItem: 0.05 });
    const nilZeroApi = makeCostRecord({
      armId: "nz", provider: "Google", model: "gemini-4-argon", modelLabel: "NZ", effort: "medium", f1: null,
    }, { apiEquivalentTotal: 0, apiEquivalentPerItem: 0 });
    const nilZeroSeat = makeCostRecord({
      armId: "ns", provider: "Meta", model: "muse-spark-1.3", modelLabel: "NS", effort: "xhigh", f1: null,
    }, {
      apiEquivalentTotal: "unknown", apiEquivalentPerItem: "unknown", costUnknownReason: "unpriced-mission",
      seatStatus: "measured", seatMethod: "weekly_burn_delta", seatUnknownReason: null,
      seatCostPerItem: 0, seatSharePerItem: 0,
    });
    const nilMiss = makeCostRecord({
      armId: "nm", provider: "Mistral", model: "mistral-small-2603", modelLabel: "NM", effort: "max", f1: null,
    }, { apiEquivalentTotal: "unknown", apiEquivalentPerItem: "unknown", costUnknownReason: "missing-usage" });
    const measuredZeroSeat = makeCostRecord({
      armId: "zs", provider: "Cohere", model: "command-a", modelLabel: "ZS", effort: "minimal", f1: 0.42,
    }, {
      apiEquivalentTotal: "unknown", apiEquivalentPerItem: "unknown", costUnknownReason: "unpriced-mission",
      seatStatus: "measured", seatMethod: "weekly_burn_delta", seatUnknownReason: null,
      seatCostPerItem: 0, seatSharePerItem: 0,
    });
    const missUnk = makeCostRecord({
      armId: "mu", provider: "Zhipu", model: "zai-glm-5-3", modelLabel: "MU", effort: "off", f1: 0.38,
    }, { apiEquivalentTotal: "unknown", apiEquivalentPerItem: "unknown", costUnknownReason: "missing-usage" });
    const recs = [nilPos, nilZeroApi, nilZeroSeat, nilMiss, measuredZeroSeat, missUnk];
    expect(extractCostFieldRecords(makeCostResults(recs), "office.city")).toEqual({
      primaryRecords: recs, plottableArms: [], nullMetricArms: [nilPos, nilZeroApi, nilZeroSeat, nilMiss],
      zeroCashArms: [measuredZeroSeat], missingSourceArms: [missUnk],
    });
    const trimmed = parseF1CostInput({
      results: makeCostResults([makeCostRecord({ f1: 0.65 }, { apiEquivalentPerItem: 0.02 })]),
      field: "  office.city  ",
    });
    expect([trimmed.field, trimmed.plottableArms.length, trimmed.bounds]).toEqual([
      "office.city", 1, { logXMin: -2.15, logXMax: -0.85, yMin: 0.62, yMax: 0.68, hasPositiveCosts: true },
    ]);
  });
});

describe("BD-9 tree-26: scene C-SC02, C-SC14, DualHi outerRing and C2-SC08 coincident obstacle", () => {
  it("guards seat=0, primaryRecords shapes, DualHi outerRing and coincident seat obstacle", () => {
    const apiPosZeroSeat = makeCostRecord({
      armId: "az", provider: "Anthropic", model: "claude-sonnet-5", modelLabel: "AZ", effort: "high", f1: 0.62,
    }, {
      apiEquivalentPerItem: 0.01, seatStatus: "measured", seatMethod: "weekly_burn_delta",
      seatUnknownReason: null, seatCostPerItem: 0, seatSharePerItem: 0,
    });
    const unpinnedZero = makeCostRecord({
      armId: "uz", provider: "OpenAI", model: "gpt-5.0-alpha", modelLabel: "UZ", effort: "low", f1: 0.4,
    }, { apiEquivalentTotal: 0, apiEquivalentPerItem: 0 });
    const unpinnedPlot = makeCostRecord({
      armId: "up", provider: "OpenAI", model: "gpt-6.2-sol", modelLabel: "UP", effort: "medium", f1: 0.58,
    }, { apiEquivalentPerItem: 0.03 });
    const sc1 = buildCostPlotScene(
      [apiPosZeroSeat, unpinnedZero, unpinnedPlot], [apiPosZeroSeat, unpinnedPlot],
      computeF1CostBounds([apiPosZeroSeat, unpinnedPlot]), 11.5,
    );
    expect([sc1.plottedArms, sc1.markersXml]).toEqual([
      mapCostArms([apiPosZeroSeat, unpinnedPlot], "office.city", [
        ["az", 0.62, 0.01, null, "api", 231.69230769230762, null, 231.69230769230762, 286.00000000000034,
          "var(--st-semantic-data-category2, #F28E2B)", "square", "api_filled", null, "high"],
        ["up", 0.58, 0.03, null, "api", 720.5580856050694, null, 720.5580856050694, 590.0000000000006,
          "var(--st-semantic-data-category1, #4E79A7)", "square", "api_filled", null, "medium"],
      ]),
      '<rect x="227.19" y="281.5" width="9" height="9" fill="var(--st-semantic-data-category2, #F28E2B)"'
        + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/>'
        + '<rect x="716.06" y="585.5" width="9" height="9" fill="var(--st-semantic-data-category1, #4E79A7)"'
        + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/>',
    ]);
    const de = makeCostRecord({ armId: "de", modelLabel: "DE12345", f1: 0.55 }, {
      apiEquivalentPerItem: 0.01, seatStatus: "measured", seatMethod: "weekly_burn_delta",
      seatUnknownReason: null, seatCostPerItem: 0.01, seatSharePerItem: 0.001,
    });
    const n1 = makeCostRecord({
      armId: "n1", provider: "Google", model: "gemini-4-argon", modelLabel: "N1", f1: 0.55,
    }, { apiEquivalentPerItem: 0.0118 });
    const n3 = makeCostRecord({
      armId: "n3", provider: "Mistral", model: "mistral-small-2603", modelLabel: "N3", f1: 0.547,
    }, { apiEquivalentPerItem: 0.0118 });
    const dh = makeCostRecord({
      armId: "dh", provider: "Anthropic", model: "claude-sonnet-5", modelLabel: "DH", isHighlighted: true, f1: 0.72,
    }, {
      apiEquivalentPerItem: 0.01, seatStatus: "measured", seatMethod: "weekly_burn_delta",
      seatUnknownReason: null, seatCostPerItem: 0.01, seatSharePerItem: 0.001,
    });
    const fr = makeCostRecord({
      armId: "fr", provider: "Zhipu", model: "zai-glm-5-3", modelLabel: "Far", f1: 0.62,
    }, { apiEquivalentPerItem: 0.08 });
    const sc2 = buildCostPlotScene([de, n1, n3, dh, fr], [de, n1, n3, dh, fr],
      computeF1CostBounds([de, n1, n3, dh, fr]), 11.5);
    const l0 = '<path d="M239.19 710.36 L242.32 710.36" fill="none" stroke="var(--st-semantic-data-category1,'
      + ' #4E79A7)" stroke-width="1"/><text x="244.32" y="717.23" font-size="11.5" font-weight="400"'
      + ' text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">DE12345</text>';
    const l1 = '<path d="M299.45 705.72 L295.82 702.86" fill="none" stroke="var(--st-semantic-data-category5,'
      + ' #59A14F)" stroke-width="1"/><text x="282.78" y="701.14" font-size="11.5" font-weight="400"'
      + ' text-anchor="start" fill="var(--st-semantic-data-category5, #59A14F)">N1</text>';
    const l2 = '<path d="M311.24 724.79 L314.87 727.65" fill="none" stroke="var(--st-semantic-data-category7,'
      + ' #B07AA1)" stroke-width="1"/><text x="316.87" y="737.42" font-size="11.5" font-weight="400"'
      + ' text-anchor="start" fill="var(--st-semantic-data-category7, #B07AA1)">N3</text>';
    const l3 = '<path d="M242.19 155.85 L245.69 155.85" fill="none" stroke="var(--st-semantic-data-category2,'
      + ' #F28E2B)" stroke-width="1"/><text x="247.69" y="159.88" font-size="11.5" font-weight="700"'
      + ' text-anchor="start" fill="var(--st-semantic-data-category2, #F28E2B)">DH</text>';
    const l4 = '<path d="M1164.51 482.03 L1168.01 482.03" fill="none" stroke="var(--st-semantic-data-category8,'
      + ' #FF9DA7)" stroke-width="1"/><text x="1170.01" y="486.06" font-size="11.5" font-weight="400"'
      + ' text-anchor="start" fill="var(--st-semantic-data-category8, #FF9DA7)">Far</text>';
    expect(sc2.labelResult).toEqual({
      labels: [
        {
          clusterIndex: 0, x: 231.69230769230762, y: 710.3605150214592,
          color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
          displayText: "DE12345",
          parts: [{ text: "DE12345", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
          tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
          box: { x1: 242.31749178148738, y1: 705.4575245175869, x2: 291.16749178148734, y2: 720.9575245175869 },
          textX: 244.31749178148738, textY: 717.2325245175869, distance: 5, angleIndex: 1,
          leader: {
            sx: 239.19230769230762, sy: 710.3605150214592, tx: 242.31749178148738, ty: 710.3605150214592,
            length: 10.625184089179754,
          },
          columnPolyline: null, svg: l0,
        },
        {
          clusterIndex: 1, x: 305.3437182551993, y: 710.3605150214592,
          color: "var(--st-semantic-data-category5, #59A14F)", highlighted: false, radius: 6, priority: 0,
          displayText: "N1",
          parts: [{ text: "N1", color: "var(--st-semantic-data-category5, #59A14F)", highlighted: false }],
          tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
          box: { x1: 280.7774388135704, y1: 689.3605150214592, x2: 295.81743881357045, y2: 704.8605150214592 },
          textX: 282.7774388135704, textY: 701.1355150214591, distance: 5, angleIndex: 14,
          leader: {
            sx: 299.4508611123421, sy: 705.7210932154711, tx: 295.81743881357045, ty: 702.8605150214592,
            length: 12.124355652982157,
          },
          columnPolyline: null, svg: l1,
        },
        {
          clusterIndex: 2, x: 305.3437182551993, y: 720.145922746781,
          color: "var(--st-semantic-data-category7, #B07AA1)", highlighted: false, radius: 6, priority: 0,
          displayText: "N3",
          parts: [{ text: "N3", color: "var(--st-semantic-data-category7, #B07AA1)", highlighted: false }],
          tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
          box: { x1: 314.86999769682814, y1: 725.645922746781, x2: 333.0149976968281, y2: 741.145922746781 },
          textX: 316.86999769682814, textY: 737.420922746781, distance: 5, angleIndex: 2,
          leader: {
            sx: 311.23657539805646, sy: 724.7853445527691, tx: 314.86999769682814, ty: 727.645922746781,
            length: 12.124355652982157,
          },
          columnPolyline: null, svg: l2,
        },
        {
          clusterIndex: 3, x: 231.69230769230762, y: 155.85407725321897,
          color: "var(--st-semantic-data-category2, #F28E2B)", highlighted: true, radius: 9, priority: 2,
          displayText: "DH",
          parts: [{ text: "DH", color: "var(--st-semantic-data-category2, #F28E2B)", highlighted: true }],
          tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
          box: { x1: 245.69230769230762, y1: 148.10407725321897, x2: 265.7831076923076, y2: 163.60407725321897 },
          textX: 247.69230769230762, textY: 159.87907725321898, distance: 5, angleIndex: 0,
          leader: {
            sx: 242.19230769230762, sy: 155.85407725321897, tx: 245.69230769230762, ty: 155.85407725321897,
            length: 14,
          },
          columnPolyline: null, svg: l3,
        },
        {
          clusterIndex: 4, x: 1157.0122020563606, y: 482.03433476394855,
          color: "var(--st-semantic-data-category8, #FF9DA7)", highlighted: false, radius: 6, priority: 0,
          displayText: "Far",
          parts: [{ text: "Far", color: "var(--st-semantic-data-category8, #FF9DA7)", highlighted: false }],
          tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
          box: { x1: 1168.0122020563606, y1: 474.28433476394855, x2: 1192.7122020563606, y2: 489.78433476394855 },
          textX: 1170.0122020563606, textY: 486.0593347639485, distance: 5, angleIndex: 0,
          leader: {
            sx: 1164.5122020563606, sy: 482.03433476394855, tx: 1168.0122020563606, ty: 482.03433476394855,
            length: 11,
          },
          columnPolyline: null, svg: l4,
        },
      ],
      tieFootnotes: [], plotHeight: 760, rightMargin: 30, columnX: 1428, totalWidth: 1440,
      fallbackCount: 0, labelOverlaps: 0, markerOverlaps: 0, svg: l0 + l1 + l2 + l3 + l4,
    });
  });
});

describe("BD-9 tree-27: renderCostLegend right-margin and exact-boundary row wrap (C-L01, C2-L02)", () => {
  it("wraps legend rows at exact totalWidth - 30 boundary", () => {
    const legBase = {
      ml: 78, legendTop: 890,
      primaryRecords: [
        makeCostRecord({ armId: "o", provider: "OpenAI" }),
        makeCostRecord({ armId: "z", provider: "Zhipu" }),
      ],
      plottedArms: [], nullMetricArms: [], zeroCashArms: [], missingSourceArms: [], tieFootnotes: [],
      estimatorLabel: "Unweighted sample", partitionTag: "eval", currency: "CAD" as const,
      hasEffortPaths: false, language: "en" as const,
    };
    const legNotes = [
      "Estimator: Unweighted sample · Partition: eval · Currency: CAD",
      "No primary records with positive cost and numeric F1.",
    ];
    const legTail = '<text x="78" y="912" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">Estimator: Unweighted sample ·</text>'
      + '<text x="78" y="930" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">Partition: eval · Currency: CAD</text>'
      + '<text x="78" y="948" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">No primary records with positive</text>'
      + '<text x="78" y="966" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">cost and numeric F1.</text>';
    const legWrapTail = '<text x="78" y="934" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">Estimator: Unweighted sample ·</text>'
      + '<text x="78" y="952" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">Partition: eval · Currency: CAD</text>'
      + '<text x="78" y="970" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">No primary records with positive</text>'
      + '<text x="78" y="988" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">cost and numeric F1.</text>';
    expect([renderCostLegend({ ...legBase, totalWidth: 253 }), renderCostLegend({ ...legBase, totalWidth: 252 })])
      .toEqual([
        {
          legendHeight: 102, legendNotes: legNotes,
          legendXml: '<circle cx="83" cy="886" r="5" fill="var(--st-semantic-data-category1, #4E79A7)"'
            + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="93" y="890"'
            + ' font-size="11.5" font-weight="400" text-anchor="start"'
            + ' fill="var(--st-semantic-text-primary, #0f172a)">OpenAI</text><circle cx="159.29" cy="886" r="5"'
            + ' fill="var(--st-semantic-data-category8, #FF9DA7)" stroke="var(--st-semantic-text-primary, #0f172a)"'
            + ' stroke-width="1"/><text x="169.29" y="890" font-size="11.5" font-weight="400" text-anchor="start"'
            + ` fill="var(--st-semantic-text-primary, #0f172a)">Zhipu</text>${legTail}`,
        },
        {
          legendHeight: 124, legendNotes: legNotes,
          legendXml: '<circle cx="83" cy="886" r="5" fill="var(--st-semantic-data-category1, #4E79A7)"'
            + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="93" y="890"'
            + ' font-size="11.5" font-weight="400" text-anchor="start"'
            + ' fill="var(--st-semantic-text-primary, #0f172a)">OpenAI</text><circle cx="83" cy="908" r="5"'
            + ' fill="var(--st-semantic-data-category8, #FF9DA7)" stroke="var(--st-semantic-text-primary, #0f172a)"'
            + ' stroke-width="1"/><text x="93" y="912" font-size="11.5" font-weight="400" text-anchor="start"'
            + ` fill="var(--st-semantic-text-primary, #0f172a)">Zhipu</text>${legWrapTail}`,
        },
      ]);
  });
});

function makeOrchFInput(): F1CostChartInput {
  const recs = [
    makeCostRecord({
      armId: "dh", provider: "Anthropic", model: "claude-sonnet-5", modelLabel: "DH",
      effort: "high", isHighlighted: true, f1: 0.72,
    }, {
      apiEquivalentPerItem: 0.01, seatStatus: "measured", seatMethod: "weekly_burn_delta",
      seatUnknownReason: null, seatCostPerItem: 0.01, seatSharePerItem: 0.001,
    }),
    makeCostRecord({
      armId: "az", provider: "Google", model: "gemini-4-argon", modelLabel: "AZ", effort: "medium", f1: 0.62,
    }, {
      apiEquivalentPerItem: 0.02, seatStatus: "measured", seatMethod: "weekly_burn_delta",
      seatUnknownReason: null, seatCostPerItem: 0, seatSharePerItem: 0,
    }),
    makeCostRecord({
      armId: "up", provider: "OpenAI", model: "gpt-6.2-sol", modelLabel: "UP", effort: "xhigh", f1: 0.58,
    }, { apiEquivalentPerItem: 0.05 }),
    makeCostRecord({
      armId: "uz", provider: "OpenAI", model: "gpt-5.0-alpha", modelLabel: "UZ", effort: "low", f1: 0.4,
    }, { apiEquivalentTotal: 0, apiEquivalentPerItem: 0 }),
    makeCostRecord({
      armId: "zs", provider: "Meta", model: "muse-spark-1.3", modelLabel: "ZS", effort: "minimal", f1: 0.44,
    }, {
      apiEquivalentTotal: "unknown", apiEquivalentPerItem: "unknown", costUnknownReason: "unpriced-mission",
      seatStatus: "measured", seatMethod: "weekly_burn_delta", seatUnknownReason: null,
      seatCostPerItem: 0, seatSharePerItem: 0,
    }),
    makeCostRecord({
      armId: "mu", provider: "Mistral", model: "mistral-small-2603", modelLabel: "MU", effort: "off", f1: 0.39,
    }, { apiEquivalentTotal: "unknown", apiEquivalentPerItem: "unknown", costUnknownReason: "missing-usage" }),
    makeCostRecord({
      armId: "nfz", provider: "Cohere", model: "command-a", modelLabel: "NFZ", effort: "max", f1: null,
    }, { apiEquivalentTotal: 0, apiEquivalentPerItem: 0 }),
    makeCostRecord({
      armId: "nfm", provider: "Zhipu", model: "zai-glm-5-3", modelLabel: "NFM", effort: "high", f1: null,
    }, { apiEquivalentTotal: "unknown", apiEquivalentPerItem: "unknown", costUnknownReason: "missing-usage" }),
  ];
  return {
    results: {
      ...makeCostResults(recs, {
        partition: "blind", goldenLabel: "p4", primaryEstimator: "unweighted",
        costBasisLabel: "supplied_id", currency: "CAD", fields: ["office.city"],
        fieldLabels: { "office.city": { en: "office municipality", fr: "municipalité" } },
      }),
      campaignId: "c-fold",
    },
    field: "  office.city  ",
  };
}

const EXP_F_ARM_ROWS: readonly CostArmRow[] = [
  ["dh", 0.72, 0.01, 0.01, "api", 231.69230769230762, 231.69230769230762, 231.69230769230762,
    172.0000000000001, "var(--st-semantic-data-category2, #F28E2B)",
    "square", "highlighted", "seat_measured_hollow", "high"],
  ["az", 0.62, 0.02, null, "api", 540.1322724803254, null, 540.1322724803254,
    552.0000000000002, "var(--st-semantic-data-category5, #59A14F)",
    "square", "api_filled", null, "medium"],
  ["up", 0.58, 0.05, null, "api", 947.8677275196745, null, 947.8677275196745,
    704.0000000000003, "var(--st-semantic-data-category1, #4E79A7)",
    "square", "api_filled", null, "xhigh"],
];

const EXP_F_LABELS = {
  labels: [
    {
      clusterIndex: 0, x: 231.69230769230762, y: 172.0000000000001,
      color: "var(--st-semantic-data-category2, #F28E2B)", highlighted: true, radius: 9, priority: 2,
      displayText: "DH",
      parts: [{ text: "DH", color: "var(--st-semantic-data-category2, #F28E2B)", highlighted: true }],
      tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
      box: { x1: 245.69230769230762, y1: 164.2500000000001, x2: 265.7831076923076, y2: 179.7500000000001 },
      textX: 247.69230769230762, textY: 176.02500000000012, distance: 5, angleIndex: 0,
      leader: {
        sx: 242.19230769230762, sy: 172.0000000000001, tx: 245.69230769230762, ty: 172.0000000000001, length: 14,
      },
      columnPolyline: null,
      svg: '<path d="M242.19 172 L245.69 172" fill="none" stroke="var(--st-semantic-data-category2, #F28E2B)"'
        + ' stroke-width="1"/><text x="247.69" y="176.03" font-size="11.5" font-weight="700" text-anchor="start"'
        + ' fill="var(--st-semantic-data-category2, #F28E2B)">DH</text>',
    },
    {
      clusterIndex: 1, x: 540.1322724803254, y: 552.0000000000002,
      color: "var(--st-semantic-data-category5, #59A14F)", highlighted: false, radius: 6, priority: 0,
      displayText: "AZ",
      parts: [{ text: "AZ", color: "var(--st-semantic-data-category5, #59A14F)", highlighted: false }],
      tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
      box: { x1: 551.1322724803254, y1: 544.2500000000002, x2: 570.3122724803253, y2: 559.7500000000002 },
      textX: 553.1322724803254, textY: 556.0250000000002, distance: 5, angleIndex: 0,
      leader: {
        sx: 547.6322724803254, sy: 552.0000000000002, tx: 551.1322724803254, ty: 552.0000000000002, length: 11,
      },
      columnPolyline: null,
      svg: '<path d="M547.63 552 L551.13 552" fill="none" stroke="var(--st-semantic-data-category5, #59A14F)"'
        + ' stroke-width="1"/><text x="553.13" y="556.03" font-size="11.5" font-weight="400" text-anchor="start"'
        + ' fill="var(--st-semantic-data-category5, #59A14F)">AZ</text>',
    },
    {
      clusterIndex: 2, x: 947.8677275196745, y: 704.0000000000003,
      color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
      displayText: "UP",
      parts: [{ text: "UP", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
      tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
      box: { x1: 958.8677275196745, y1: 696.2500000000003, x2: 978.0477275196745, y2: 711.7500000000003 },
      textX: 960.8677275196745, textY: 708.0250000000003, distance: 5, angleIndex: 0,
      leader: {
        sx: 955.3677275196745, sy: 704.0000000000003, tx: 958.8677275196745, ty: 704.0000000000003, length: 11,
      },
      columnPolyline: null,
      svg: '<path d="M955.37 704 L958.87 704" fill="none" stroke="var(--st-semantic-data-category1, #4E79A7)"'
        + ' stroke-width="1"/><text x="960.87" y="708.03" font-size="11.5" font-weight="400" text-anchor="start"'
        + ' fill="var(--st-semantic-data-category1, #4E79A7)">UP</text>',
    },
  ] as const,
  tieFootnotes: [], plotHeight: 760, rightMargin: 30, columnX: 1428, totalWidth: 1440,
  fallbackCount: 0, labelOverlaps: 0, markerOverlaps: 0,
  svg: '<path d="M242.19 172 L245.69 172" fill="none" stroke="var(--st-semantic-data-category2, #F28E2B)"'
    + ' stroke-width="1"/><text x="247.69" y="176.03" font-size="11.5" font-weight="700" text-anchor="start"'
    + ' fill="var(--st-semantic-data-category2, #F28E2B)">DH</text><path d="M547.63 552 L551.13 552" fill="none"'
    + ' stroke="var(--st-semantic-data-category5, #59A14F)" stroke-width="1"/><text x="553.13" y="556.03"'
    + ' font-size="11.5" font-weight="400" text-anchor="start"'
    + ' fill="var(--st-semantic-data-category5, #59A14F)">AZ</text><path d="M955.37 704 L958.87 704" fill="none"'
    + ' stroke="var(--st-semantic-data-category1, #4E79A7)" stroke-width="1"/><text x="960.87" y="708.03"'
    + ' font-size="11.5" font-weight="400" text-anchor="start"'
    + ' fill="var(--st-semantic-data-category1, #4E79A7)">UP</text>',
};

describe("BD-9 tree-28: Case F parsed trim, 0-cash seat, C-SC02/SC14 and DualHi scene", () => {
  it("parses trimmed field, partitions 0-cash measured seat and builds Case F scene", () => {
    const fIn = makeOrchFInput(), parsed = parseF1CostInput(fIn);
    const scene = buildCostPlotScene(
      parsed.primaryRecords, parsed.plottableArms, parsed.bounds, parsed.fontSize,
    );
    expect([
      parsed.field, parsed.nullMetricArms, parsed.zeroCashArms, parsed.missingSourceArms,
      parsed.bounds, scene.plottedArms, scene.labelResult,
    ]).toEqual([
      "office.city", fIn.results.records.slice(6, 8), fIn.results.records.slice(3, 5), [fIn.results.records[5]!],
      { logXMin: -2.15, logXMax: -0.85, yMin: 0.55, yMax: 0.75, hasPositiveCosts: true },
      mapCostArms(fIn.results.records, "office.city", EXP_F_ARM_ROWS), EXP_F_LABELS,
    ]);
  });
});

describe("BD-9 tree-29: orchestrator Case F byte-for-byte SVG and complete result", () => {
  it("renders end-to-end Case F Chart 2 SVG byte-for-byte with all fold invariants", () => {
    const EXP_F_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1440 1014" width="1440" height="1014" role='
      + '"img" aria-labelledby="fig-office-city-cost-title" aria-describedby="fig-office-city-cost-desc" font-family="v'
      + "ar(--st-font-sans, Inter, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'DejaVu Sans', sans-serif)"
      + '"><title id="fig-office-city-cost-title">office municipality — F1 vs Cost</title><desc id="fig-office-city-'
      + 'cost-desc">office municipality — F1 vs Cost (Unweighted sample, blind [p4], CAD): 3 plotted, 2 null F1, 2 '
      + '0-cash, 1 missing source.</desc>'
      + `<style>${SVG_THEME_CSS}</style>`
      + '<rect width="1440" height="1014" fill="var(--st-semantic-surface-default, #ffffff)"/><text x="720" y="24" font'
      + '-size="16" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary, #0f172a)">office munic'
      + 'ipality — F1 vs Cost</text><text x="720" y="44" font-size="12" font-weight="400" text-anchor="middle" '
      + 'fill="var(--st-semantic-text-secondary, #475569)">Unweighted sample · blind [p4] · c-fold · CAD</text>'
      + '<line x1="231.69" y1="58" x2="231.69" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" '
      + 'stroke-width="1"/><text x="231.69" y="836" font-size="11" font-weight="400" text-anchor="middle" fill="var('
      + '--st-semantic-text-secondary, #475569)">0.01</text><line x1="540.13" y1="58" x2="540.13" y2="818" stroke="'
      + 'var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="540.13" y="836" font-size="11" '
      + 'font-weight="400" text-anchor="middle" fill='
      + '"var(--st-semantic-text-secondary, #475569)">0.02</text><line x1="947.87" y1="58" x2="947.87" y2="818" stroke='
      + '"var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="947.87" y="836" font-size="11" font-wei'
      + 'ght="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.05</text><line x1="1256.31"'
      + ' y1="58" x2="1256.31" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="1'
      + '256.31" y="836" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, '
      + '#475569)">0.1</text><line x1="78" y1="780" x2="1410" y2="780" stroke="var(--st-semantic-border-subtle, #e2e8f0'
      + ')" stroke-width="1"/><text x="70" y="784" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-se'
      + 'mantic-text-secondary, #475569)">0.56</text><line x1="78" y1="704" x2="1410" y2="704" stroke="var(--st-semanti'
      + 'c-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="708" font-size="11" font-weight="400" text-anchor'
      + '="end" fill="var(--st-semantic-text-secondary, #475569)">0.58</text><line x1="78" y1="628" x2="1410" y2="628" '
      + 'stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="632" font-size="11" font-'
      + 'weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.60</text><line x1="78" y1="'
      + '552" x2="1410" y2="552" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="5'
      + '56" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.62<'
      + '/text><line x1="78" y1="476" x2="1410" y2="476" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-widt'
      + 'h="1"/><text x="70" y="480" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-se'
      + 'condary, #475569)">0.64</text><line x1="78" y1="400" x2="1410" y2="400" stroke="var(--st-semantic-border-subtl'
      + 'e, #e2e8f0)" stroke-width="1"/><text x="70" y="404" font-size="11" font-weight="400" text-anchor="end" fill="v'
      + 'ar(--st-semantic-text-secondary, #475569)">0.66</text><line x1="78" y1="324" x2="1410" y2="324" stroke="var(--'
      + 'st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="328" font-size="11" font-weight="400" t'
      + 'ext-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.68</text><line x1="78" y1="248" x2="1410"'
      + ' y2="248" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="252" font-size='
      + '"11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.70</text><line x1'
      + '="78" y1="172" x2="1410" y2="172" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x'
      + '="70" y="176" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #4755'
      + '69)">0.72</text><line x1="78" y1="96" x2="1410" y2="96" stroke="var(--st-semantic-border-subtle, #e2e8f0)" str'
      + 'oke-width="1"/><text x="70" y="100" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic'
      + '-text-secondary, #475569)">0.74</text><rect x="78" y="58" width="1332" height="760" fill="none" stroke="var(--'
      + 'st-semantic-border-strong, #94a3b8)" stroke-width="1"/><text x="744" y="862" font-size="13" font-weight="700" '
      + 'text-anchor="middle" fill="var(--st-semantic-text-primary, #0f172a)">Cost per supplied ID, CAD (log scale)</te'
      + 'xt><text x="20" y="438" font-size="13" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-pri'
      + 'mary, #0f172a)" transform="rotate(-90 20 438)">F1 (Unweighted sample · blind [p4])</text><rect x="535.63"'
      + ' y="547.5" width="9" height="9" fill="var(--st-semantic-data-category5, #59A14F)" stroke="var(--st-semantic-te'
      + 'xt-primary, #0f172a)" stroke-width="1"/><rect x="943.37" y="699.5" width="9" height="9" fill="var(--st-semant'
      + 'ic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><g><rect x="'
      + '227.19" y="167.5" width="9" height="9" fill="var(--st-semantic-surface-default, #ffffff)" stroke="var(--st-se'
      + 'mantic-data-category2, #F28E2B)" stroke-width="1.9"/><circle cx="231.69" cy="172" r="9" fill="none" stroke="'
      + 'var(--st-semantic-text-primary, #0f172a)" stroke-width="2.4"/></g><rect x="227.19" y="167.5" width="9" heig'
      + 'ht="9" fill="var(--st-semantic-data-category2, #F28E2B)" stroke="var(--st-semantic-text-primary, #0f172a)" st'
      + 'roke-width="2.4"/><path d="M242.19 172 L245.69 172" fill="none" stroke="var(--st-semantic-data-category2, '
      + '#F28E2B)" stroke-width="1"/><text x="247.69" y="176.03" font-size="11.5" font-weight="700" text-anchor="start"'
      + ' fill="var(--st-semantic-data-category2, #F28E2B)">DH</text><path d="M547.63 552 L551.13 552" fill="none" '
      + 'stroke="var(--st-semantic-data-category5, #59A14F)" stroke-width="1"/><text x="553.13" y="556.03" '
      + 'font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category5, #59A14F)">AZ'
      + '</text><path d="M955.37 704 L958.87 704" fill="none" stroke="var(--st-semantic-data-category1, #4E79A7)" '
      + 'stroke-width="1"/><text x="960.87" y="708.03" font-size="11.5" font-weight="400" text-anchor="start" '
      + 'fill="var(--st-semantic-data-category1, #4E79A7)">UP</text><circle cx="83" cy="886" r="5" '
      + 'fill="var(--st-semantic-data-category2, #F28E2B)" stroke="var(--st-semantic-text-primary, #0f172a)" '
      + 'stroke-width="1"/><text x="93" y="890" font-size="11.5" font-weight="400" text-an'
      + 'chor="start" fill="var(--st-semantic-text-primary, #0f172a)">Anthropic</text><circle cx="174.82" cy="886" r="5'
      + '" fill="var(--st-semantic-data-category4, #76B7B2)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-w'
      + 'idth="1"/><text x="184.82" y="890" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-seman'
      + 'tic-text-primary, #0f172a)">Cohere</text><circle cx="253.19" cy="886" r="5" fill="var(--st-semantic-data-categ'
      + 'ory5, #59A14F)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="263.19" y="890" f'
      + 'ont-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Google</'
      + 'text><circle cx="328.44" cy="886" r="5" fill="var(--st-semantic-data-category3, #E15759)" stroke="var(--st-sem'
      + 'antic-text-primary, #0f172a)" stroke-width="1"/><text x="338.44" y="890" font-size="11.5" font-weight="400" te'
      + 'xt-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Meta</text><circle cx="392.89" cy="886" r="5'
      + '" fill="var(--st-semantic-data-category7, #B07AA1)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-w'
      + 'idth="1"/><text x="402.89" y="890" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-seman'
      + 'tic-text-primary, #0f172a)">Mistral</text><circle cx="470.8" cy="886" r="5" fill="var(--st-semantic-data-categ'
      + 'ory1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="480.8" y="890" fo'
      + 'nt-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">OpenAI</t'
      + 'ext><circle cx="547.09" cy="886" r="5" fill="var(--st-semantic-data-category8, #FF9DA7)" stroke="var(--st-sema'
      + 'ntic-text-primary, #0f172a)" stroke-width="1"/><text x="557.09" y="890" font-size="11.5" font-weight="400" tex'
      + 't-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Zhipu</text><rect x="78.95" y="903.95" width='
      + '"8.1" height="8.1" fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #'
      + '0f172a)" stroke-width="1"/><text x="93" y="912" font-size="11.5" font-weight="400" text-anchor="start" fill="v'
      + 'ar(--st-semantic-text-primary, #0f172a)">square: claude-sonnet-5, gemini-4-argon, gpt-6.2-sol</text><circle cx'
      + '="424.83" cy="908" r="4.5" fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-pr'
      + 'imary, #0f172a)" stroke-width="1"/><text x="434.83" y="912" font-size="11.5" font-weight="400" text-anchor="st'
      + 'art" fill="var(--st-semantic-text-primary, #0f172a)">API cost (filled)</text><circle cx="554.6" cy="908" r="4.'
      + '5" fill="var(--st-semantic-surface-default, #ffffff)" stroke="var(--st-semantic-text-secondary, #475569)" stro'
      + 'ke-width="1.9"/><text x="564.6" y="912" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-'
      + 'semantic-text-primary, #0f172a)">Seat measured (solid hollow)</text><circle cx="759.01" cy="908" r="4.5" fill='
      + '"var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="2'
      + '.4"/><text x="769.01" y="912" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-t'
      + 'ext-primary, #0f172a)">Highlighted</text><text x="78" y="934" font-size="11.5" font-weight="400" text-anchor="'
      + 'start" fill="var(--st-semantic-text-secondary, #475569)">Estimator: Unweighted sample · Partition: blind '
      + '[p4] · Currency: CAD</text><text x="78" y="952" font-size="11.5" font-weight="400" text-anchor="start" '
      + 'fill="var(--st-semantic-text-secondary, #475569)">Omitted (null F1): NFZ, NFM</text><text x="78" y="970" '
      + 'font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">Omit'
      + 'ted (0-cash): UZ, ZS</text><text x="78" y="988" font-size="11.5" font-weight="400" text-anchor="start" fill="'
      + 'var(--st-semantic-text-secondary, #475569)">Omitted (missing source): MU</text></svg>';
    const fIn = makeOrchFInput(), outF = renderF1CostChart(fIn);
    expect(outF.svg).toBe(EXP_F_SVG);
    expect(outF).toEqual({
      svg: EXP_F_SVG, slug: "office-city", field: "office.city", estimator: "unweighted", currency: "CAD",
      costBasisLabel: "supplied_id", width: 1440, height: 1014, plotHeight: 760,
      bounds: { logXMin: -2.15, logXMax: -0.85, yMin: 0.55, yMax: 0.75, hasPositiveCosts: true },
      xTicks: EXP_D_TICKS, plottedArms: mapCostArms(fIn.results.records, "office.city", EXP_F_ARM_ROWS),
      nullMetricArms: fIn.results.records.slice(6, 8), zeroCashArms: fIn.results.records.slice(3, 5),
      missingSourceArms: [fIn.results.records[5]!], labelResult: EXP_F_LABELS, legendFootnotes: [],
      legendNotes: [
        "Estimator: Unweighted sample · Partition: blind [p4] · Currency: CAD",
        "Omitted (null F1): NFZ, NFM", "Omitted (0-cash): UZ, ZS", "Omitted (missing source): MU",
      ],
    });
  });
});
