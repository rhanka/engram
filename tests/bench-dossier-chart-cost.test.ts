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
