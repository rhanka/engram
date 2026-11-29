import { describe, expect, it } from "vitest";
import type { BenchInterval, BenchResultRecord, BenchResultsFile } from "../src/bench-dossier/results-types.js";
import { BenchResultsValidationError } from "../src/bench-dossier/results-guards.js";
import { SvgPrimitiveError } from "../src/bench-dossier/svg-primitives.js";
import {
  ISO_F1_ASYMPTOTE_EPS, ISO_F1_LEVELS, ISO_F1_STEP, PR_AUTO_PADDING, PR_BOUNDS_MAX, PR_BOUNDS_MIN,
  PR_DEFAULT_LAYOUT, PR_LANGUAGES, PR_LABEL_FONT_SIZE, PR_MARKER_SIZE, PrecisionRecallChartError, failPr,
} from "../src/bench-dossier/chart-pr-types.js";
import { computePrecisionRecallBounds, extractFieldRecords } from "../src/bench-dossier/chart-pr-bounds.js";
import { parsePrecisionRecallInput, parsePrecisionRecallViewport } from "../src/bench-dossier/chart-pr-input.js";
import { buildIsoF1Curves, clipCurveSamples, createPrCoordinateMappers } from "../src/bench-dossier/chart-pr-iso.js";
import { buildPrTicks, renderEffortSeries, renderPrAxesAndIso } from "../src/bench-dossier/chart-pr-axes.js";
import {
  collectProviderSwatches, collectShapeAndStateSwatches, wrapLegendLine,
} from "../src/bench-dossier/chart-pr-swatches.js";
import { renderPrLegend } from "../src/bench-dossier/chart-pr-legend.js";
import { armLayerRank, buildPrCopy } from "../src/bench-dossier/chart-pr-copy.js";
import { SVG_THEME_CSS } from "../src/bench-dossier/svg-primitives.js";
import { buildPrPlotScene, prArmClearanceRadius } from "../src/bench-dossier/chart-pr-scene.js";
import { renderPrecisionRecallChart } from "../src/bench-dossier/chart-pr.js";
import type { EffortLevel } from "../src/bench-dossier/results-types.js";
import type { GlyphShape, GlyphState } from "../src/bench-dossier/svg-primitives.js";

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

describe("BD-8 tree-03: viewport parser, input defaults and Check 8 / Check 9 negatives", () => {
  it("parses absent, undefined, object, string viewports and input defaults vs non-defaults", () => {
    expect(parsePrecisionRecallViewport(undefined)).toBeNull();
    expect(parsePrecisionRecallViewport(" -0.02 , 1.02 , 0.1 , 0.9 "))
      .toEqual({ rMin: -0.02, rMax: 1.02, pMin: 0.1, pMax: 0.9 });
    expect(parsePrecisionRecallViewport({ rMin: 0, rMax: 0.8, pMin: 0.2, pMax: 1 }))
      .toEqual({ rMin: 0, rMax: 0.8, pMin: 0.2, pMax: 1 });
    const base = { results: makePrResults([makePrRecord({ recall: 0.4, precision: 0.5 })]), field: "office.city" };
    const def = parsePrecisionRecallInput(base);
    expect([def.fontSize, def.language, def.title, def.bounds.explicit]).toEqual([11.5, "en", null, false]);
    const undef = parsePrecisionRecallInput({
      ...base, viewport: undefined, fontSize: undefined, language: undefined, title: undefined,
    });
    expect([undef.fontSize, undef.language, undef.title, undef.bounds.explicit]).toEqual([11.5, "en", null, false]);
    const custom = parsePrecisionRecallInput({
      ...base, viewport: "0.3,0.6,0.4,0.8", fontSize: 13, language: "fr", title: "Titre",
    });
    expect([custom.fontSize, custom.language, custom.title, custom.bounds, custom.inViewportArms.length]).toEqual([
      13, "fr", "Titre", { xMin: 0.3, xMax: 0.6, yMin: 0.4, yMax: 0.8, explicit: true }, 1,
    ]);
  });

  it("refuses malformed viewports, Check 8 undefined/null slots and symmetric range/order violations", () => {
    for (const [bad, exp] of [
      ["", ["PrecisionRecallChartError", "BAD_VIEWPORT", "$.viewport"]],
      ["   ", ["PrecisionRecallChartError", "BAD_VIEWPORT", "$.viewport"]],
      ["unknown", ["PrecisionRecallChartError", "BAD_VIEWPORT", "$.viewport"]],
      ["0,1,0", ["PrecisionRecallChartError", "BAD_VIEWPORT", "$.viewport"]],
      ["0,1,0,1,2", ["PrecisionRecallChartError", "BAD_VIEWPORT", "$.viewport"]],
      ["0,1,0,", ["PrecisionRecallChartError", "BAD_VIEWPORT", "$.viewport"]],
      ["0,1,   ,1", ["PrecisionRecallChartError", "BAD_VIEWPORT", "$.viewport"]],
      ["0,NaN,0,1", ["PrecisionRecallChartError", "BAD_VIEWPORT", "$.viewport"]],
      ["0,Infinity,0,1", ["PrecisionRecallChartError", "BAD_VIEWPORT", "$.viewport"]],
      ["-Infinity,1,0,1", ["PrecisionRecallChartError", "BAD_VIEWPORT", "$.viewport"]],
      [null, ["BenchResultsValidationError", "NOT_OBJECT", "$.viewport"]],
      [[0, 1, 0, 1], ["BenchResultsValidationError", "NOT_OBJECT", "$.viewport"]],
      [{ rMin: 0, rMax: 1, pMin: 0 }, ["BenchResultsValidationError", "MISSING_KEY", "$.viewport.pMax"]],
      [{ rMin: 0, rMax: 1, pMin: 0, pMax: 1, x: 1 }, ["BenchResultsValidationError", "UNKNOWN_KEY", "$.viewport.x"]],
      [{ rMin: undefined, rMax: 1, pMin: 0, pMax: 1 },
        ["BenchResultsValidationError", "WRONG_TYPE", "$.viewport.rMin"]],
      [{ rMin: null, rMax: 1, pMin: 0, pMax: 1 }, ["BenchResultsValidationError", "WRONG_TYPE", "$.viewport.rMin"]],
      [{ rMin: "unknown", rMax: 1, pMin: 0, pMax: 1 },
        ["BenchResultsValidationError", "WRONG_TYPE", "$.viewport.rMin"]],
      [{ rMin: 0, rMax: 1, pMin: 0, pMax: "unknown" },
        ["BenchResultsValidationError", "WRONG_TYPE", "$.viewport.pMax"]],
      [{ rMin: -0.021, rMax: 1, pMin: 0, pMax: 1 }, ["PrecisionRecallChartError", "VIEWPORT_RANGE", "$.viewport.rMin"]],
      [{ rMin: 0, rMax: 1.021, pMin: 0, pMax: 1 }, ["PrecisionRecallChartError", "VIEWPORT_RANGE", "$.viewport.rMax"]],
      [{ rMin: 0, rMax: 1, pMin: -0.021, pMax: 1 }, ["PrecisionRecallChartError", "VIEWPORT_RANGE", "$.viewport.pMin"]],
      [{ rMin: 0, rMax: 1, pMin: 0, pMax: 1.021 }, ["PrecisionRecallChartError", "VIEWPORT_RANGE", "$.viewport.pMax"]],
      [{ rMin: 0.5, rMax: 0.5, pMin: 0, pMax: 1 }, ["PrecisionRecallChartError", "VIEWPORT_ORDER", "$.viewport.rMin"]],
      [{ rMin: 0.6, rMax: 0.4, pMin: 0, pMax: 1 }, ["PrecisionRecallChartError", "VIEWPORT_ORDER", "$.viewport.rMin"]],
      [{ rMin: 0, rMax: 1, pMin: 0.5, pMax: 0.5 }, ["PrecisionRecallChartError", "VIEWPORT_ORDER", "$.viewport.pMin"]],
      [{ rMin: 0, rMax: 1, pMin: 0.7, pMax: 0.2 }, ["PrecisionRecallChartError", "VIEWPORT_ORDER", "$.viewport.pMin"]],
    ] as const) {
      expect(catchCode(() => parsePrecisionRecallViewport(bad))).toEqual(exp);
    }
    const base = { results: makePrResults(), field: "office.city" };
    for (const [bad, exp] of [
      [null, ["BenchResultsValidationError", "NOT_OBJECT", "$"]],
      [{ field: "office.city" }, ["BenchResultsValidationError", "MISSING_KEY", "$.results"]],
      [{ results: makePrResults() }, ["BenchResultsValidationError", "MISSING_KEY", "$.field"]],
      [{ ...base, extra: 1 }, ["BenchResultsValidationError", "UNKNOWN_KEY", "$.extra"]],
      [{ ...base, results: {} }, ["BenchResultsValidationError", "MISSING_KEY", "$.schemaId"]],
      [{ ...base, field: undefined }, ["SvgPrimitiveError", "EMPTY_STRING", "$.field"]],
      [{ ...base, field: "" }, ["SvgPrimitiveError", "EMPTY_STRING", "$.field"]],
      [{ ...base, field: "  " }, ["SvgPrimitiveError", "EMPTY_STRING", "$.field"]],
      [{ ...base, field: null }, ["SvgPrimitiveError", "EMPTY_STRING", "$.field"]],
      [{ ...base, field: "unknown" }, ["PrecisionRecallChartError", "UNKNOWN_FIELD", "$.field"]],
      [{ ...base, viewport: null }, ["BenchResultsValidationError", "NOT_OBJECT", "$.viewport"]],
      [{ ...base, fontSize: null }, ["SvgPrimitiveError", "BAD_NUMBER", "$.fontSize"]],
      [{ ...base, fontSize: "unknown" }, ["SvgPrimitiveError", "BAD_NUMBER", "$.fontSize"]],
      [{ ...base, fontSize: Number.NaN }, ["SvgPrimitiveError", "BAD_NUMBER", "$.fontSize"]],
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
      expect(catchCode(() => parsePrecisionRecallInput(bad as never))).toEqual(exp);
    }
  });
});

describe("BD-8 tree-04: N3 estimator pairing, intervals, comparator indices and 4-edge bounds", () => {
  it("enforces N3 weighted/unweighted pairing, tolerance, null-vs-0, intervals and comparator indices", () => {
    const weightedRec = makePrRecord({
      unweighted: {
        precision: 0.12, recall: 0.21, f1: 0.15, precisionInterval: UNWEIGHTED_IV, recallInterval: UNWEIGHTED_IV,
      },
      weighted: {
        scheme: "ht_v1", deff: 1.14, nEff: 18, precision: 0.82, recall: 0.64, f1: 0.72,
        precisionInterval: WEIGHTED_IV, recallInterval: WEIGHTED_IV,
      },
      precision: 0.82, recall: 0.64, f1: 0.72, precisionInterval: WEIGHTED_IV, recallInterval: WEIGHTED_IV,
    });
    const secRec = makePrRecord({ comparator: "alt", isPrimaryComparator: false, precision: 0.1, recall: 0.1 });
    const otherField = makePrRecord({ field: "office.province", isPrimaryComparator: true, precision: 0.9 });
    const wFile = makePrResults([weightedRec, secRec, otherField], {
      primaryEstimator: "weighted", fields: ["office.city", "office.province"],
    });
    const wOut = extractFieldRecords(wFile, "office.city");
    expect([wOut.primaryRecords.length, wOut.numericArms[0]?.precision, wOut.numericArms[0]?.recall])
      .toEqual([1, 0.82, 0.64]);
    const tolOut = extractFieldRecords(makePrResults([{ ...weightedRec, precision: 0.82 + 5e-13 }], {
      primaryEstimator: "weighted",
    }), "office.city");
    expect(tolOut.numericArms[0]?.precision).toBe(0.82 + 5e-13);
    const unwWithWeighted = makePrRecord({
      weighted: {
        scheme: "ht_v1", deff: 1.1, nEff: 18, precision: 0.91, recall: 0.91, f1: 0.91,
        precisionInterval: WEIGHTED_IV, recallInterval: WEIGHTED_IV,
      },
    });
    expect(extractFieldRecords(makePrResults([unwWithWeighted]), "office.city").numericArms[0]?.precision).toBe(0.5);
    const nullBoth = makePrRecord({ armId: "nb", precision: null, recall: null, f1: null });
    const nullPOnly = makePrRecord({ armId: "np", precision: null, recall: 0.3, f1: null });
    const nullRes = extractFieldRecords(makePrResults([nullBoth, nullPOnly]), "office.city");
    expect([nullRes.numericArms, nullRes.nullMetricArms]).toEqual([[], [nullBoth, nullPOnly]]);
    expect(catchCode(() => extractFieldRecords(
      makePrResults([makePrRecord({ isPrimaryComparator: false })]), "office.city",
    ))).toEqual(["PrecisionRecallChartError", "PRIMARY_COMPARATOR", "$.records[0].isPrimaryComparator"]);
    expect(catchCode(() => extractFieldRecords(
      makePrResults([makePrRecord({ armId: "a" }), makePrRecord({ armId: "b", isPrimaryComparator: false })]),
      "office.city",
    ))).toEqual(["PrecisionRecallChartError", "PRIMARY_COMPARATOR", "$.records[1].isPrimaryComparator"]);
    expect(catchCode(() => extractFieldRecords(
      makePrResults([makePrRecord(), makePrRecord({ comparator: "alt", isPrimaryComparator: true })]), "office.city",
    ))).toEqual(["PrecisionRecallChartError", "PRIMARY_COMPARATOR", "$.records[1].isPrimaryComparator"]);
    const wMismatchCases: [Partial<BenchResultRecord>, string][] = [
      [{ weighted: null }, "$.records[0].weighted"],
      [{ precision: 0.5 }, "$.records[0].precision"],
      [{ recall: 0.4 }, "$.records[0].recall"],
      [{ f1: null }, "$.records[0].f1"],
      [{ weighted: { ...weightedRec.weighted!, f1: 0 }, f1: null }, "$.records[0].f1"],
      [{ precision: 0.82 + 1e-10 }, "$.records[0].precision"],
      [{ precisionInterval: UNWEIGHTED_IV }, "$.records[0].precisionInterval.estimator"],
      [{ recallInterval: UNWEIGHTED_IV }, "$.records[0].recallInterval.estimator"],
      [{ precisionInterval: { ...WEIGHTED_IV, low: 0.1 } }, "$.records[0].precisionInterval"],
      [{ recallInterval: { ...WEIGHTED_IV, high: 0.9 } }, "$.records[0].recallInterval"],
    ];
    for (const [patch, path] of wMismatchCases) {
      const bad = makePrResults([{ ...weightedRec, ...patch }], { primaryEstimator: "weighted" });
      expect(catchCode(() => extractFieldRecords(bad, "office.city")))
        .toEqual(["PrecisionRecallChartError", "ESTIMATOR_MISMATCH", path]);
    }
    const baseUnw = makePrRecord();
    const uMismatchCases: [Partial<BenchResultRecord>, string][] = [
      [{ precision: 0.51 }, "$.records[0].precision"],
      [{ recall: 0.41 }, "$.records[0].recall"],
      [{ f1: 0.99 }, "$.records[0].f1"],
      [{ unweighted: { ...baseUnw.unweighted, f1: 0 }, f1: null }, "$.records[0].f1"],
      [{ precisionInterval: WEIGHTED_IV }, "$.records[0].precisionInterval.estimator"],
      [{ recallInterval: WEIGHTED_IV }, "$.records[0].recallInterval.estimator"],
      [{ precisionInterval: { ...UNWEIGHTED_IV, low: 0.1 } }, "$.records[0].precisionInterval"],
      [{ recallInterval: { ...UNWEIGHTED_IV, high: 0.9 } }, "$.records[0].recallInterval"],
    ];
    for (const [patch, path] of uMismatchCases) {
      expect(catchCode(() => extractFieldRecords(makePrResults([{ ...baseUnw, ...patch }]), "office.city")))
        .toEqual(["PrecisionRecallChartError", "ESTIMATOR_MISMATCH", path]);
    }
    const interior = [
      makePrRecord({ armId: "a1", recall: 0.2, precision: 0.3 }),
      makePrRecord({ armId: "a2", recall: 0.7, precision: 0.8 }),
    ];
    expect(computePrecisionRecallBounds(interior, null).bounds).toEqual({
      xMin: 0.17, xMax: 0.73, yMin: 0.27, yMax: 0.83, explicit: false,
    });
    const vp = { rMin: 0.2, rMax: 0.7, pMin: 0.3, pMax: 0.8 };
    const part = computePrecisionRecallBounds([
      makePrRecord({ armId: "in1", recall: 0.2, precision: 0.3 }),
      makePrRecord({ armId: "in2", recall: 0.7, precision: 0.8 }),
      makePrRecord({ armId: "o1", recall: 0.199, precision: 0.5 }),
      makePrRecord({ armId: "o2", recall: 0.701, precision: 0.5 }),
      makePrRecord({ armId: "o3", recall: 0.5, precision: 0.299 }),
      makePrRecord({ armId: "o4", recall: 0.5, precision: 0.801 }),
    ], vp);
    expect([part.inViewportArms.map((r) => r.armId), part.outOfViewportArms.map((r) => r.armId)]).toEqual([
      ["in1", "in2"], ["o1", "o2", "o3", "o4"],
    ]);
  });
});

describe("BD-8 tree-05: iso-F1 top-edge r_start, exact coordinates, clipping and label clamps", () => {
  it("computes exact top-edge r_start, exact pathData and clips symmetric [yClipMin, yMax] tolerances", () => {
    const zoomed = { xMin: 0.2, xMax: 0.8, yMin: 0.4, yMax: 0.8, explicit: true };
    const curves = buildIsoF1Curves(zoomed);
    expect(curves.map((curve) => curve.f1)).toEqual([0.3, 0.4, 0.5, 0.6, 0.7]);
    const f4 = curves[1]!;
    expect([f4.rStart, f4.rEnd, f4.segments.length, f4.segments[0]!.length]).toEqual([0.32 / 1.2, 0.8, 1, 134]);
    expect(f4.segments[0]![0]).toEqual({ r: 0.32 / 1.2, p: 0.8, x: 225.99999999999994, y: 58 });
    expect(f4.segments[0]![133]).toEqual({
      r: 0.39966666666666667, p: 0.40033388981636064, x: 521.26, y: 817.3656093489149,
    });
    expect(f4.labelPos).toEqual({ x: 525.26, y: 814, text: "F1=0.4", anchor: "start" });
    const shortF4 = buildIsoF1Curves({ xMin: 0.2, xMax: 0.273, yMin: 0.4, yMax: 0.8, explicit: true })[1]!;
    expect(shortF4.pathData).toBe("M1294.44 58 L1312.68 74.85 L1330.93 91.2 L1349.18 107.09 L1367.42 122.53"
      + " L1385.67 137.53 L1403.92 152.13 L1410 156.9");
    expect(buildIsoF1Curves({ xMin: 0, xMax: 1, yMin: 0, yMax: 0.3, explicit: true }).map((c) => c.f1))
      .toEqual([0.1, 0.2, 0.3, 0.4]);
    expect(buildIsoF1Curves({ xMin: 0, xMax: 1, yMin: 0, yMax: 0.15, explicit: true }).map((c) => c.f1))
      .toEqual([0.1, 0.2]);
    const b = { xMin: 0.1, xMax: 0.9, yMin: 0.2, yMax: 0.8, explicit: true };
    const { mapX, mapY } = createPrCoordinateMappers(b, PR_DEFAULT_LAYOUT);
    const clipped = clipCurveSamples([
      { r: 0.1, p: 0.9 }, { r: 0.2, p: 0.5 }, { r: 0.3, p: 0.3 }, { r: 0.4, p: 0.1 },
      { r: 0.5, p: Number.NaN }, { r: 0.6, p: 0.2 }, { r: 0.7, p: 0.7 }, { r: 0.8, p: 0.1 }, { r: 0.9, p: 0.4 },
    ], b, mapX, mapY);
    expect([clipped.segments.length, clipped.pathData]).toEqual([
      2, "M244.5 438 L411 691.33 M910.5 818 L1077 184.67",
    ]);
    const lowEps = clipCurveSamples([{ r: 0.2, p: 0.5 }, { r: 0.4, p: 0.2 - 5e-13 }], b, mapX, mapY);
    expect([lowEps.segments[0]?.[1]?.p, lowEps.pathData]).toEqual([0.2, "M244.5 438 L577.5 818"]);
    expect(clipCurveSamples([{ r: 0.2, p: 0.5 }, { r: 0.4, p: 0.2 - 2e-12 }], b, mapX, mapY).segments).toEqual([]);
    const negBounds = { xMin: -0.02, xMax: 0.9, yMin: -0.02, yMax: 0.9, explicit: true };
    const negM = createPrCoordinateMappers(negBounds, PR_DEFAULT_LAYOUT);
    expect(clipCurveSamples([{ r: 0.1, p: 0.5 }, { r: 0.2, p: 0.4 }, { r: 0.3, p: -0.01 }],
      negBounds, negM.mapX, negM.mapY).segments[0]?.map((pt) => pt.r)).toEqual([0.1, 0.2]);
    const topClamp = buildIsoF1Curves({ xMin: 0.2, xMax: 0.268, yMin: 0, yMax: 0.8, explicit: true });
    expect(topClamp[3]?.labelPos).toEqual({ x: 1406, y: 70, text: "F1=0.4", anchor: "end" });
    const asym = buildIsoF1Curves({ xMin: 0, xMax: 1.02, yMin: -0.02, yMax: 100, explicit: false });
    expect([asym[0]?.rStart, asym[0]?.rEnd, asym[8]?.labelPos]).toEqual([
      0.052000000000000005, 1, { x: 1379.8823529411764, y: 808.6310919634255, text: "F1=0.9", anchor: "end" },
    ]);
  });
});

describe("BD-8 tree-06: axis ticks across all steps and IEEE float edges", () => {
  it("builds readable ticks across all steps and IEEE rounding boundaries", () => {
    expect(buildPrTicks(-0.02, 1.02).map((t) => t.label)).toEqual([
      "0.0", "0.1", "0.2", "0.3", "0.4", "0.5", "0.6", "0.7", "0.8", "0.9", "1.0",
    ]);
    expect(buildPrTicks(0.01, 0.08).map((t) => t.label)).toEqual([
      "0.01", "0.02", "0.03", "0.04", "0.05", "0.06", "0.07", "0.08",
    ]);
    expect(buildPrTicks(0.14, 0.28).map((t) => t.label)).toEqual([
      "0.14", "0.16", "0.18", "0.20", "0.22", "0.24", "0.26", "0.28",
    ]);
    expect(buildPrTicks(0.21, 0.29).map((t) => t.label)).toEqual([
      "0.21", "0.22", "0.23", "0.24", "0.25", "0.26", "0.27", "0.28", "0.29",
    ]);
    expect(buildPrTicks(0.1, 0.45).map((t) => t.label)).toEqual([
      "0.10", "0.15", "0.20", "0.25", "0.30", "0.35", "0.40", "0.45",
    ]);
    expect(buildPrTicks(0, 1.5).map((t) => t.label)).toEqual(["0.0", "0.2", "0.4", "0.6", "0.8", "1.0"]);
    expect(buildPrTicks(0.95, 1.02).map((t) => t.label)).toEqual(["0.95", "0.96", "0.97", "0.98", "0.99", "1.00"]);
    expect(buildPrTicks(-0.02, -0.01)).toEqual([]);
  });
});

describe("BD-8 tree-07: widened renderPrAxesAndIso, XML escaping and effort series", () => {
  it("renders exact axes, widened centering, plotHeight, escaped yTitle and groups effort series", () => {
    const bSmall = { xMin: 0.485, xMax: 0.502, yMin: 0.755, yMax: 0.775, explicit: true };
    const axXml = renderPrAxesAndIso({
      bounds: bSmall, layout: PR_DEFAULT_LAYOUT, plotHeight: 900, totalWidth: 1600,
      isoCurves: buildIsoF1Curves(bSmall), title: "T <1&2>", subtitle: "Sub", xTitle: "X", yTitle: "Précision <A&B>",
    });
    expect(axXml).toBe(
      '<text x="800" y="24" font-size="16" font-weight="700" text-anchor="middle" fill="var(--st-se'
      + 'mantic-text-primary, #0f172a)">T &lt;1&amp;2&gt;</text><text x="800" y="44" font-size="12" font-weight="400"'
      + ' text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">Sub</text><line x1="469.76" y1="58" '
      + 'x2="469.76" y2="958" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="469.76" y'
      + '="976" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569'
      + ')">0.49</text><line x1="1253.29" y1="58" x2="1253.29" y2="958" stroke="var(--st-semantic-border-subtle, #e2e'
      + '8f0)" stroke-width="1"/><text x="1253.29" y="976" font-size="11" font-weight="400" text-anchor="middle" fill'
      + '="var(--st-semantic-text-secondary, #475569)">0.50</text><line x1="78" y1="733" x2="1410" y2="733" stroke="v'
      + 'ar(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="737" font-size="11" font-weight='
      + '"400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.76</text><line x1="78" y1="283" '
      + 'x2="1410" y2="283" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="287"'
      + ' font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.77</'
      + 'text><rect x="78" y="58" width="1332" height="900" fill="none" stroke="var(--st-semantic-border-strong, #94a'
      + '3b8)" stroke-width="1"/><text x="744" y="1002" font-size="13" font-weight="700" text-anchor="middle" fill="v'
      + 'ar(--st-semantic-text-primary, #0f172a)">X</text><text x="20" y="508" font-size="13" font-weight="700" text-'
      + 'anchor="middle" fill="var(--st-semantic-text-primary, #0f172a)" transform="rotate(-90 20 508)">Précision &'
      + 'lt;A&amp;B&gt;</text><path d="M428.53 58 L506.88 152.76 L585.23 246.54 L663.59 339.34 L741.94 431.18 L820.29'
      + ' 522.07 L898.64 612.04 L977 701.09 L1055.35 789.24" fill="none" stroke="var(--st-semantic-text-muted, #64748'
      + 'b)" stroke-width="1" stroke-dasharray="4 3" opacity="0.65"/><text x="1059.35" y="786.24" font-size="10" font'
      + '-weight="400" text-anchor="start" fill="var(--st-semantic-text-muted, #64748b)">F1=0.6</text>'
    );
    const mkArm = (over: Partial<BenchResultRecord>, x: number, y: number, color = "#59A14F") => ({
      record: makePrRecord(over), recall: over.recall ?? 0.4, precision: over.precision ?? 0.5, f1: 0.44,
      x, y, color, shape: "square" as const, state: "api_filled" as const, effort: over.effort ?? "low",
    });
    const effort = renderEffortSeries([
      mkArm({ armId: "g2", provider: "Google", model: "gemini-4-argon-high", effort: "high" }, 300, 200),
      mkArm({ armId: "g1", provider: "Google", model: "gemini-4-argon-low", effort: "low" }, 200, 300),
      mkArm({ armId: "g3", provider: "Google", model: "gemini-4-argon-max", effort: "max", incomplete: true },
        400, 100),
      mkArm({ armId: "c1", provider: "Cascades", model: "c2", isCascade: true, effort: "low" }, 500, 150, "#dc2626"),
      mkArm({ armId: "c2", provider: "Cascades", model: "c2", isCascade: true, effort: "high" }, 550, 120, "#dc2626"),
      mkArm({ armId: "e1", provider: "Anthropic", model: "ec", effort: "cascade" }, 600, 110, "#F28E2B"),
      mkArm({ armId: "e2", provider: "Anthropic", model: "ec", effort: "cascade" }, 620, 130, "#F28E2B"),
      mkArm({ armId: "z1", provider: "zai", model: "zai-glm-5.3", effort: "low" }, 100, 400, "#FF9DA7"),
      mkArm({ armId: "z2", provider: "Zhipu", model: "zai-glm-5.3", effort: "high" }, 150, 350, "#FF9DA7"),
    ]);
    expect(effort.effortSegments).toEqual([
      { x1: 200, y1: 300, x2: 300, y2: 200 }, { x1: 100, y1: 400, x2: 150, y2: 350 },
    ]);
    expect(effort.effortPathsXml).toBe(
      '<path d="M200 300 L300 200" fill="none" stroke="#59A14F" stroke-width="1.3" stroke-dasharray="4 2"'
      + ' opacity="0.8"/><path d="M100 400 L150 350" fill="none" stroke="#FF9DA7" stroke-width="1.3"'
      + ' stroke-dasharray="4 2" opacity="0.8"/>',
    );
  });
});

describe("BD-8 tree-08..09: legend swatches, exact-width wrapping and EN/FR .draw() SVGs", () => {
  it("wraps lines on exact > boundary and produces exact provider/shape/state .draw() SVGs", () => {
    expect(wrapLegendLine("one two three four five", 90)).toEqual(["one two three", "four five"]);
    expect(wrapLegendLine("one two three four five", 55)).toEqual(["one two", "three", "four", "five"]);
    expect(wrapLegendLine("a b", 20.56)).toEqual(["a b"]);
    expect(wrapLegendLine("a b", 20.55)).toEqual(["a", "b"]);
    expect(wrapLegendLine("a b", 20.56, 14)).toEqual(["a", "b"]);
    expect(wrapLegendLine("   ", 90)).toEqual([]);
    const a = makePrRecord({ armId: "a1", provider: " OpenAI ", model: "gpt-6-astra", modelLabel: "Astra" });
    const g = makePrRecord({ armId: "g1", provider: "Google", model: "gemini-4-argon", modelLabel: "Argon" });
    const ant = makePrRecord({ armId: "an1", provider: "Anthropic", model: "claude-opus-5", modelLabel: "Opus" });
    const c = makePrRecord({
      armId: "c1", provider: "Cascades", model: "cp", modelLabel: "CP", isCascade: true,
      incomplete: true, isHighlighted: true,
    });
    expect(collectProviderSwatches([c, a, g]).map((it) => [it.label, it.draw(80, 900)])).toEqual([
      ["Google", '<circle cx="85" cy="896" r="5" fill="var(--st-semantic-data-category5, #59A14F)"'
        + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/>'],
      ["OpenAI", '<circle cx="85" cy="896" r="5" fill="var(--st-semantic-data-category1, #4E79A7)"'
        + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/>'],
      ["Cascades", '<circle cx="85" cy="896" r="5" fill="var(--st-semantic-feedback-error, #dc2626)"'
        + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/>'],
    ]);
    const plotted = [
      { record: a, recall: 0.4, precision: 0.5, f1: 0.44, x: 300, y: 300,
        color: "#4E79A7", shape: "circle" as const, state: "api_filled" as const, effort: "low" as const },
      { record: ant, recall: 0.45, precision: 0.55, f1: 0.49, x: 350, y: 250,
        color: "#F28E2B", shape: "circle" as const, state: "api_filled" as const, effort: "low" as const },
      { record: c, recall: 0.5, precision: 0.6, f1: 0.55, x: 400, y: 200,
        color: "#dc2626", shape: "star" as const, state: "incomplete_hollow_dashed" as const,
        effort: "cascade" as const },
    ];
    expect(collectShapeAndStateSwatches(plotted, true, 3, "en").map((it) => [it.label, it.draw(80, 900)])).toEqual([
      ["circle: claude-opus-5, gpt-6-astra", '<circle cx="85" cy="896" r="4.5"'
        + ' fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a)"'
        + ' stroke-width="1"/>'],
      ["star: Cascade", '<polygon points="85,889.25 86.79,893.54 91.42,893.91 87.89,896.94 88.97,901.46 85,899.04'
        + ' 81.03,901.46 82.11,896.94 78.58,893.91 83.21,893.54" fill="var(--st-semantic-text-secondary, #475569)"'
        + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/>'],
      ["Incomplete", '<circle cx="85" cy="896" r="4.5" fill="var(--st-semantic-surface-default, #ffffff)"'
        + ' stroke="var(--st-semantic-text-secondary, #475569)" stroke-width="1.9" stroke-dasharray="3.5 2"/>'],
      ["Highlighted", '<circle cx="85" cy="896" r="4.5" fill="var(--st-semantic-text-secondary, #475569)"'
        + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="2.4"/>'],
      ["Effort progression", '<path d="M80 896 L92 896" fill="none"'
        + ' stroke="var(--st-semantic-text-secondary, #475569)" stroke-width="1.3" stroke-dasharray="4 2"/>'],
      ["Iso-F1 (0.1-0.9)", '<path d="M80 896 L92 896" fill="none"'
        + ' stroke="var(--st-semantic-text-muted, #64748b)" stroke-width="1" stroke-dasharray="4 3"/>'],
    ]);
    expect(collectShapeAndStateSwatches(plotted, true, 3, "fr").map((it) => [it.label, it.draw(80, 900)])).toEqual([
      ["circle: claude-opus-5, gpt-6-astra", '<circle cx="85" cy="896" r="4.5"'
        + ' fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a)"'
        + ' stroke-width="1"/>'],
      ["star: Cascade", '<polygon points="85,889.25 86.79,893.54 91.42,893.91 87.89,896.94 88.97,901.46 85,899.04'
        + ' 81.03,901.46 82.11,896.94 78.58,893.91 83.21,893.54" fill="var(--st-semantic-text-secondary, #475569)"'
        + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/>'],
      ["Incomplet", '<circle cx="85" cy="896" r="4.5" fill="var(--st-semantic-surface-default, #ffffff)"'
        + ' stroke="var(--st-semantic-text-secondary, #475569)" stroke-width="1.9" stroke-dasharray="3.5 2"/>'],
      ["Mis en avant", '<circle cx="85" cy="896" r="4.5" fill="var(--st-semantic-text-secondary, #475569)"'
        + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="2.4"/>'],
      ["Progression d'effort", '<path d="M80 896 L92 896" fill="none"'
        + ' stroke="var(--st-semantic-text-secondary, #475569)" stroke-width="1.3" stroke-dasharray="4 2"/>'],
      ["Courbes iso-F1 (0.1-0.9)", '<path d="M80 896 L92 896" fill="none"'
        + ' stroke="var(--st-semantic-text-muted, #64748b)" stroke-width="1" stroke-dasharray="4 3"/>'],
    ]);
  });
});

describe("BD-8 tree-10..11: legend layout, empty/narrow row guards and symmetric EN/FR notes", () => {
  it("renders legend rows, handles narrow/empty row heights and emits EN/FR out-of-viewport notes", () => {
    const a = makePrRecord({ armId: "a1", provider: "OpenAI", model: "gpt-6-astra", modelLabel: "Astra" });
    const c = makePrRecord({
      armId: "c1", provider: "Cascades", model: "cp", modelLabel: "CP", isCascade: true,
      incomplete: true, isHighlighted: true,
    });
    const n = makePrRecord({ armId: "n1", modelLabel: "NullArm", precision: null, f1: null });
    const o = makePrRecord({ armId: "o1", modelLabel: "OutArm", recall: 0.1234, precision: 0.4567 });
    const plotted = [
      { record: a, recall: 0.4, precision: 0.5, f1: 0.44, x: 300, y: 300,
        color: "#4E79A7", shape: "circle" as const, state: "api_filled" as const, effort: "low" as const },
      { record: c, recall: 0.5, precision: 0.6, f1: 0.55, x: 400, y: 200,
        color: "#dc2626", shape: "star" as const, state: "incomplete_hollow_dashed" as const,
        effort: "cascade" as const },
    ];
    const leg = renderPrLegend({
      ml: 78, totalWidth: 320, legendTop: 890, primaryRecords: [c, a, n, o], plottedArms: plotted,
      nullMetricArms: [n], outOfViewportArms: [o],
      bounds: { xMin: 0.2, xMax: 0.8, yMin: 0.2, yMax: 0.8, explicit: true },
      tieFootnotes: [{ id: 1, tag: "#1", names: ["A", "B", "C", "D"], items: [], text: "#1: A / B / C / D" }],
      estimatorLabel: "Horvitz–Thompson weighted", partitionTag: "eval [pass1]",
      hasEffortPaths: true, isoCount: 5, language: "en",
    });
    expect(leg.legendNotes).toEqual([
      "Estimator: Horvitz–Thompson weighted · Partition: eval [pass1]",
      "#1: A / B / C / D", "Omitted (null precision/recall): NullArm", "Out of viewport: OutArm (R 0.123, P 0.457)",
    ]);
    expect(leg.legendHeight).toBe(266);
    const enEmpty = renderPrLegend({
      ml: 78, totalWidth: 1440, legendTop: 890, primaryRecords: [], plottedArms: [],
      nullMetricArms: [], outOfViewportArms: [],
      bounds: { xMin: 0.2, xMax: 0.8, yMin: 0.2, yMax: 0.8, explicit: false }, tieFootnotes: [],
      estimatorLabel: "Unweighted sample", partitionTag: "eval", hasEffortPaths: false, isoCount: 0, language: "en",
    });
    expect(enEmpty).toEqual({
      legendNotes: ["Estimator: Unweighted sample · Partition: eval", "No numeric primary records in viewport."],
      legendHeight: 44,
      legendXml: '<text x="78" y="890" font-size="11.5" font-weight="400" text-anchor="start"'
        + ' fill="var(--st-semantic-text-secondary, #475569)">Estimator: Unweighted sample · Partition: eval</text>'
        + '<text x="78" y="908" font-size="11.5" font-weight="400" text-anchor="start"'
        + ' fill="var(--st-semantic-text-secondary, #475569)">No numeric primary records in viewport.</text>',
    });
    const frOutEmpty = renderPrLegend({
      ml: 78, totalWidth: 1440, legendTop: 890, primaryRecords: [n, o], plottedArms: [],
      nullMetricArms: [n], outOfViewportArms: [o],
      bounds: { xMin: 0.2, xMax: 0.8, yMin: 0.2, yMax: 0.8, explicit: true }, tieFootnotes: [],
      estimatorLabel: "Échantillon non pondéré", partitionTag: "sealed",
      hasEffortPaths: false, isoCount: 0, language: "fr",
    });
    expect([frOutEmpty.legendHeight, frOutEmpty.legendNotes]).toEqual([102, [
      "Estimateur : Échantillon non pondéré · Partition : sealed", "Omis (précision/rappel nul) : NullArm",
      "Hors cadre : OutArm (R 0.123, P 0.457)", "Aucun bras numérique dans le cadre.",
    ]]);
    const narrow = renderPrLegend({
      ml: 78, totalWidth: 120, legendTop: 890, primaryRecords: [a], plottedArms: [],
      nullMetricArms: [], outOfViewportArms: [],
      bounds: { xMin: 0.2, xMax: 0.8, yMin: 0.2, yMax: 0.8, explicit: false }, tieFootnotes: [],
      estimatorLabel: "Unweighted sample", partitionTag: "eval", hasEffortPaths: false, isoCount: 0, language: "en",
    });
    expect(narrow).toEqual({
      legendNotes: ["Estimator: Unweighted sample · Partition: eval", "No numeric primary records in viewport."],
      legendHeight: 102,
      legendXml: '<circle cx="83" cy="886" r="5" fill="var(--st-semantic-data-category1, #4E79A7)"'
        + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/>'
        + '<text x="93" y="890" font-size="11.5" font-weight="400" text-anchor="start"'
        + ' fill="var(--st-semantic-text-primary, #0f172a)">OpenAI</text>'
        + '<text x="78" y="912" font-size="11.5" font-weight="400" text-anchor="start"'
        + ' fill="var(--st-semantic-text-secondary, #475569)">Estimator: Unweighted sample ·</text>'
        + '<text x="78" y="930" font-size="11.5" font-weight="400" text-anchor="start"'
        + ' fill="var(--st-semantic-text-secondary, #475569)">Partition: eval</text>'
        + '<text x="78" y="948" font-size="11.5" font-weight="400" text-anchor="start"'
        + ' fill="var(--st-semantic-text-secondary, #475569)">No numeric primary records in</text>'
        + '<text x="78" y="966" font-size="11.5" font-weight="400" text-anchor="start"'
        + ' fill="var(--st-semantic-text-secondary, #475569)">viewport.</text>',
    });
    expect(renderPrLegend({
      ml: 78, totalWidth: 1440, legendTop: 890, primaryRecords: [a, o], plottedArms: [],
      nullMetricArms: [], outOfViewportArms: [o],
      bounds: { xMin: 0.2, xMax: 0.8, yMin: 0.2, yMax: 0.8, explicit: false }, tieFootnotes: [],
      estimatorLabel: "Unweighted sample", partitionTag: "eval", hasEffortPaths: false, isoCount: 0, language: "en",
    }).legendNotes).toEqual([
      "Estimator: Unweighted sample · Partition: eval", "No numeric primary records in viewport.",
    ]);
  });
});

describe("BD-8 tree-12: bilingual copy builder and deterministic marker z-order", () => {
  it("builds EN/FR copy with estimator, partition, goldenLabel, viewport and ranks marker layers", () => {
    const en = buildPrCopy({
      fieldDisplay: "office municipality", estimator: "weighted", partition: "eval", goldenLabel: "pass1",
      campaignId: "lotb", bounds: { xMin: 0.2, xMax: 0.8, yMin: 0.3, yMax: 0.9, explicit: true },
      customTitle: null, language: "en", plottedCount: 5, nullCount: 1, outCount: 2,
    });
    expect(en).toEqual({
      estimatorLabel: "Horvitz–Thompson weighted", partitionTag: "eval [pass1]",
      title: "office municipality — Precision vs Recall",
      subtitle: "Horvitz–Thompson weighted · eval [pass1] · lotb · R[0.2, 0.8] P[0.3, 0.9]",
      xTitle: "Recall (Horvitz–Thompson weighted · eval [pass1])",
      yTitle: "Precision (Horvitz–Thompson weighted)",
      description: "office municipality — Precision vs Recall (Horvitz–Thompson weighted, eval [pass1]):"
        + " 5 plotted, 1 null, 2 out of viewport.",
    });
    const fr = buildPrCopy({
      fieldDisplay: "municipalité", estimator: "unweighted", partition: "sealed",
      campaignId: "lotb", bounds: { xMin: -0.02, xMax: 1.02, yMin: -0.02, yMax: 1.02, explicit: false },
      customTitle: "Titre perso", language: "fr", plottedCount: 3, nullCount: 0, outCount: 0,
    });
    expect(fr).toEqual({
      estimatorLabel: "Échantillon non pondéré", partitionTag: "sealed", title: "Titre perso",
      subtitle: "Échantillon non pondéré · sealed · lotb",
      xTitle: "Rappel (Échantillon non pondéré · sealed)", yTitle: "Précision (Échantillon non pondéré)",
      description: "Titre perso (Échantillon non pondéré, sealed) : 3 tracés, 0 nuls, 0 hors cadre.",
    });
    const mk = (over: Partial<BenchResultRecord>) => ({
      record: makePrRecord(over), recall: 0.4, precision: 0.5, f1: 0.44, x: 10, y: 20,
      color: "#111", shape: "circle" as const, state: "api_filled" as const, effort: "low" as const,
    });
    expect([
      armLayerRank(mk({ incomplete: true, isHighlighted: true })),
      armLayerRank(mk({ incomplete: false, isHighlighted: false, isCascade: false })),
      armLayerRank(mk({ incomplete: false, isHighlighted: false, isCascade: true })),
      armLayerRank(mk({ incomplete: false, isHighlighted: true, isCascade: false })),
    ]).toEqual([0, 1, 2, 3]);
  });
});

function makeEstRecord(over: Partial<BenchResultRecord>, weighted: boolean): BenchResultRecord {
  const precision = over.precision === undefined ? 0.76 : over.precision;
  const recall = over.recall === undefined ? 0.49 : over.recall;
  const f1 = over.f1 === undefined ? (precision !== null && recall !== null
    ? (2 * precision * recall) / (precision + recall) : null) : over.f1;
  const iv = weighted ? WEIGHTED_IV : UNWEIGHTED_IV;
  return makePrRecord({
    unweighted: weighted
      ? { precision: precision === null ? null : Number((precision * 0.5).toFixed(4)),
          recall: recall === null ? null : Number((recall * 0.5).toFixed(4)),
          f1: f1 === null ? null : Number((f1 * 0.5).toFixed(4)),
          precisionInterval: UNWEIGHTED_IV, recallInterval: UNWEIGHTED_IV }
      : { precision, recall, f1, precisionInterval: UNWEIGHTED_IV, recallInterval: UNWEIGHTED_IV },
    weighted: weighted
      ? { scheme: "ht_v1", deff: 1.1, nEff: 18, precision, recall, f1,
          precisionInterval: WEIGHTED_IV, recallInterval: WEIGHTED_IV }
      : null,
    precision, recall, f1, precisionInterval: iv, recallInterval: iv, ...over,
  });
}

function makeOrchResults(weighted: boolean, fieldLabels?: BenchResultsFile["corpus"]["fieldLabels"]): BenchResultsFile {
  return makePrResults([
    makeEstRecord({ armId: "iu", provider: "Acme", model: "beta-model", modelLabel: "B1", incomplete: true,
      recall: 0.4926, precision: 0.764 }, weighted),
    makeEstRecord({ armId: "a1", recall: 0.487, precision: 0.768, effort: "low", modelLabel: "A1" }, weighted),
    makeEstRecord({ armId: "ih", provider: "Google", model: "gemini-4-argon", modelLabel: "G1", incomplete: true,
      isHighlighted: true, recall: 0.4885, precision: 0.758 }, weighted),
    makeEstRecord({ armId: "c1", provider: "Cascades", model: "cp", modelLabel: "CP", isCascade: true,
      effort: "cascade", recall: 0.4928, precision: 0.764 }, weighted),
    makeEstRecord({ armId: "a2", recall: 0.4930, precision: 0.764, effort: "high", isHighlighted: true,
      modelLabel: "A2" }, weighted),
    makeEstRecord({ armId: "ac1", provider: "Acme", model: "alpha-model", modelLabel: "Out", recall: 0.15,
      precision: 0.4 }, weighted),
    makeEstRecord({ armId: "nr", recall: null, precision: 0.76, f1: null, modelLabel: "Nil" }, weighted),
    makeEstRecord({ armId: "other", field: "office.province", recall: 0.49, precision: 0.76 }, weighted),
  ], {
    primaryEstimator: weighted ? "weighted" : "unweighted", goldenLabel: "p2",
    fields: ["office.city", "office.province"],
    krippendorffAlphaByField: { "office.city": 0.8, "office.province": 0.7 },
    ...(fieldLabels ? { fieldLabels } : {}),
  });
}

describe("BD-8 tree-13: plot scene radii (r=9/7.5/6), priority, z-order and registry scope", () => {
  it("computes spec marker clearance radii, preserves primaryRecords shape scope and orders markers", () => {
    const res = makeOrchResults(true);
    const bounds = { xMin: 0.485, xMax: 0.499, yMin: 0.755, yMax: 0.775, explicit: true };
    const primary = res.records.filter((r) => r.field === "office.city");
    const inVp = primary.filter((r) => r.recall !== null && r.recall >= 0.485);
    const scene = buildPrPlotScene(primary, inVp, bounds, 13);
    expect(scene.plottedArms.map((arm) => [arm.record.armId, arm.shape, prArmClearanceRadius(arm)])).toEqual([
      ["iu", "square", 6], ["a1", "circle", 6], ["ih", "square", 9], ["c1", "star", 7.5], ["a2", "circle", 6],
    ]);
    expect(scene.labelResult.labels.map((l) => [l.displayText, l.mode, l.distance, l.angleIndex, l.highlighted]))
      .toEqual([["B1", "greedy", 5, 8, false], ["A1", "greedy", 5, 4, false], ["G1", "greedy", 5, 0, true],
        ["CP", "greedy", 11, 3, false], ["A2", "greedy", 5, 0, true]]);
    expect([scene.hasEffortPaths, scene.isoCurves.map((c) => c.f1)]).toEqual([true, [0.6]]);
    expect(scene.markersXml).toBe(
      '<rect x="796.59" y="471.5" width="9" height="9" fill="var(--st-semantic-surface-default, #ffffff)"'
      + ' stroke="var(--st-semantic-data-category6, #EDC948)" stroke-width="1.9" stroke-dasharray="3.5 2"/>'
      + '<g><rect x="406.5" y="699.5" width="9" height="9" fill="var(--st-semantic-surface-default, #ffffff)"'
      + ' stroke="var(--st-semantic-data-category5, #59A14F)" stroke-width="1.9" stroke-dasharray="3.5 2"/>'
      + '<circle cx="411" cy="704" r="9" fill="none" stroke="var(--st-semantic-text-primary, #0f172a)"'
      + ' stroke-width="2.4"/></g>'
      + '<circle cx="268.29" cy="324" r="5" fill="var(--st-semantic-data-category1, #4E79A7)"'
      + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/>'
      + '<polygon points="820.11,468.5 822.1,473.27 827.25,473.68 823.32,477.04 824.52,482.07 820.11,479.38'
      + ' 815.71,482.07 816.9,477.04 812.98,473.68 818.13,473.27" fill="var(--st-semantic-feedback-error, #dc2626)"'
      + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/>'
      + '<circle cx="839.14" cy="476" r="5" fill="var(--st-semantic-data-category1, #4E79A7)"'
      + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="2.4"/>',
    );
    const pRecs = [makePrRecord({ armId: "n1", modelLabel: "WWWW", recall: 0.498, precision: 0.5 }),
      makePrRecord({ armId: "c1", modelLabel: "WWWW", isCascade: true, recall: 0.5, precision: 0.5 }),
      makePrRecord({ armId: "h1", modelLabel: "WWWW", isHighlighted: true, recall: 0.502, precision: 0.5 })];
    expect(buildPrPlotScene(pRecs, pRecs, { xMin: 0, xMax: 1, yMin: 0, yMax: 1, explicit: true }, 240)
      .labelResult.labels.map((l) => l.mode)).toEqual(["column", "greedy", "greedy"]);
  });
});

describe("BD-8 tree-15..27: full-SVG orchestrator proofs across estimators, states and overflow", () => {
  const EXP_ISO_SMALL = [{
    f1: 0.6, rStart: 0.4894736842105262, rEnd: 0.499,
    segments: [[
      { r: 0.4894736842105262, p: 0.775,
        x: 503.63909774435336, y: 58 },
      { r: 0.49047368421052623, p: 0.7725062171870684,
        x: 598.7819548872105, y: 152.76374689140323 },
      { r: 0.49147368421052623, p: 0.770038482682793,
        x: 693.9248120300676, y: 246.5376580538683 },
      { r: 0.49247368421052623, p: 0.7675963904840034,
        x: 789.0676691729249, y: 339.337161607871 },
      { r: 0.49347368421052623, p: 0.7651795429815018,
        x: 884.210526315782, y: 431.1773667029316 },
      { r: 0.49447368421052623, p: 0.7627875507442491,
        x: 979.3533834586392, y: 522.0730717185352 },
      { r: 0.49547368421052623, p: 0.7604200323101777,
        x: 1074.4962406014963, y: 612.0387722132461 },
      { r: 0.49647368421052623, p: 0.7580766139833915,
        x: 1169.6390977443534, y: 701.0886686311215 },
      { r: 0.49747368421052623, p: 0.7557569296375268,
        x: 1264.7819548872105, y: 789.2366737739807 },
    ]],
    labelPos: { x: 1268.7819548872105, y: 786.2366737739807, text: "F1=0.6", anchor: "start" as const },
    pathData: "M503.64 58 L598.78 152.76 L693.92 246.54 L789.07 339.34 L884.21 431.18 L979.35 522.07 L1074.5 61"
      + "2.04 L1169.64 701.09 L1264.78 789.24",
  }];
  const mapExpArms = (recs: readonly BenchResultRecord[], rows: readonly (readonly [
    number, number, number, number, number, number, string, GlyphShape, GlyphState, EffortLevel,
  ])[]) => rows.map(([idx, recall, precision, f1, x, y, color, shape, state, effort]) => ({
    record: recs[idx]!, recall, precision, f1, x, y, color, shape, state, effort,
  }));
  it("renders non-trivial weighted & unweighted Chart 1 SVGs byte-for-byte across all states and iso-F1", () => {
    const wIn = {
      results: { ...makeOrchResults(true, { "office.city": { en: "office city", fr: "ville" } }), campaignId: "c1" },
      field: "office.city", viewport: "0.485,0.499,0.755,0.775", fontSize: 13, title: "PR <1&2>",
    };
    const outW = renderPrecisionRecallChart(wIn);
    expect([outW.slug, outW.estimator, outW.width, outW.height, outW.plotHeight, outW.plottedArms.length])
      .toEqual(["office-city", "weighted", 1440, 996, 760, 5]);
    const expAW = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1440 996" width="1440" height="996" role="img"'
  + ' aria-labelledby="fig-office-city-pr-title" aria-describedby="fig-office-city-pr-desc" font-family="var(--st-font'
  + '-sans, Inter, system-ui, -apple-system, BlinkMacSystemFont, '
  + "'Segoe UI', 'DejaVu Sans', sans-serif)\"><title id=\"fig-office-city-pr-title\">PR &lt;1&amp;2&gt;</title><desc i"
  + 'd="fig-office-city-pr-desc">PR &lt;1&amp;2&gt; (Horvitz–Thompson weighted, eval [p2]): 5 plotted, 1 null, 1 out'
  + ` of viewport.</desc><style>${SVG_THEME_CSS}</style><rect width="1440" height="996" fill="var(--st-semantic-surfac`
  + 'e-default, #ffffff)"/><text x="720" y="24" font-size="16" font-weight="700" text-anchor="middle" fill="var(--st-s'
  + 'emantic-text-primary, #0f172a)">PR &lt;1&amp;2&gt;</text><text x="720" y="44" font-size="12" font-weight="400" te'
  + 'xt-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">Horvitz–Thompson weighted · eval [p2] · '
  + 'c1 · R[0.485, 0.499] P[0.755, 0.775]</text><line x1="553.71" y1="58" x2="553.71" y2="818" stroke="var(--st-seman'
  + 'tic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="553.71" y="836" font-size="11" font-weight="400" text-anc'
  + 'hor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.49</text><line x1="78" y1="628" x2="1410" y2="62'
  + '8" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="632" font-size="11" font-'
  + 'weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.76</text><line x1="78" y1="248'
  + '" x2="1410" y2="248" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="252" fo'
  + 'nt-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.77</text><re'
  + 'ct x="78" y="58" width="1332" height="760" fill="none" stroke="var(--st-semantic-border-strong, #94a3b8)" stroke-'
  + 'width="1"/><text x="744" y="862" font-size="13" font-weight="700" text-anchor="middle" fill="var(--st-semantic-te'
  + 'xt-primary, #0f172a)">Recall (Horvitz–Thompson weighted · eval [p2])</text><text x="20" y="438" font-size="13"'
  + ' font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary, #0f172a)" transform="rotate(-90 20 '
  + '438)">Precision (Horvitz–Thompson weighted)</text><path d="M503.64 58 L598.78 152.76 L693.92 246.54 L789.07 339'
  + '.34 L884.21 431.18 L979.35 522.07 L1074.5 612.04 L1169.64 701.09 L1264.78 789.24" fill="none" stroke="var(--st-se'
  + 'mantic-text-muted, #64748b)" stroke-width="1" stroke-dasharray="4 3" opacity="0.65"/><text x="1268.78" y="786.24"'
  + ' font-size="10" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-muted, #64748b)">F1=0.6</text>'
  + '<path d="M268.29 324 L839.14 476" fill="none" stroke="var(--st-semantic-data-category1, #4E79A7)" stroke-width="1'
  + '.3" stroke-dasharray="4 2" opacity="0.8"/><rect x="796.59" y="471.5" width="9" height="9" fill="var(--st-semantic'
  + '-surface-default, #ffffff)" stroke="var(--st-semantic-data-category6, #EDC948)" stroke-width="1.9" stroke-dasharr'
  + 'ay="3.5 2"/><g><rect x="406.5" y="699.5" width="9" height="9" fill="var(--st-semantic-surface-default, #ffffff)" '
  + 'stroke="var(--st-semantic-data-category5, #59A14F)" stroke-width="1.9" stroke-dasharray="3.5 2"/><circle cx="411"'
  + ' cy="704" r="9" fill="none" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="2.4"/></g><circle cx='
  + '"268.29" cy="324" r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-primary,'
  + ' #0f172a)" stroke-width="1"/><polygon points="820.11,468.5 822.1,473.27 827.25,473.68 823.32,477.04 824.52,482.07'
  + ' 820.11,479.38 815.71,482.07 816.9,477.04 812.98,473.68 818.13,473.27" fill="var(--st-semantic-feedback-error, #d'
  + 'c2626)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><circle cx="839.14" cy="476" r="5" fi'
  + 'll="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="2'
  + '.4"/><path d="M797.86 482.77 L795.59 487.53" fill="none" stroke="var(--st-semantic-data-category6, #EDC948)" stro'
  + 'ke-width="1"/><text x="781.11" y="498.58" font-size="13" font-weight="400" text-anchor="start" fill="var(--st-sem'
  + 'antic-data-category6, #EDC948)">B1</text><path d="M271.52 330.77 L273.79 335.53" fill="none" stroke="var(--st-sem'
  + 'antic-data-category1, #4E79A7)" stroke-width="1"/><text x="275.79" y="346.58" font-size="13" font-weight="400" te'
  + 'xt-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">A1</text><path d="M421.5 704 L425 704" fill="'
  + 'none" stroke="var(--st-semantic-data-category5, #59A14F)" stroke-width="1"/><text x="427" y="708.55" font-size="1'
  + '3" font-weight="700" text-anchor="start" fill="var(--st-semantic-data-category5, #59A14F)">G1</text><path d="M826'
  + '.01 482.8 L833.2 491.08" fill="none" stroke="var(--st-semantic-feedback-error, #dc2626)" stroke-width="1"/><text '
  + 'x="835.2" y="502.13" font-size="13" font-weight="400" text-anchor="start" fill="var(--st-semantic-feedback-error,'
  + ' #dc2626)">CP</text><path d="M846.64 476 L850.14 476" fill="none" stroke="var(--st-semantic-data-category1, #4E79'
  + 'A7)" stroke-width="1"/><text x="852.14" y="480.55" font-size="13" font-weight="700" text-anchor="start" fill="var'
  + '(--st-semantic-data-category1, #4E79A7)">A2</text><circle cx="83" cy="886" r="5" fill="var(--st-semantic-data-cat'
  + 'egory6, #EDC948)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="93" y="890" font-s'
  + 'ize="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Acme</text><circ'
  + 'le cx="151.59" cy="886" r="5" fill="var(--st-semantic-data-category5, #59A14F)" stroke="var(--st-semantic-text-pr'
  + 'imary, #0f172a)" stroke-width="1"/><text x="161.59" y="890" font-size="11.5" font-weight="400" text-anchor="start'
  + '" fill="var(--st-semantic-text-primary, #0f172a)">Google</text><circle cx="226.85" cy="886" r="5" fill="var(--st-'
  + 'semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="2'
  + '36.85" y="890" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f17'
  + '2a)">OpenAI</text><circle cx="303.14" cy="886" r="5" fill="var(--st-semantic-feedback-error, #dc2626)" stroke="va'
  + 'r(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="313.14" y="890" font-size="11.5" font-weight="'
  + '400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Cascades</text><circle cx="83" cy="908" '
  + 'r="4.5" fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a)" strok'
  + 'e-width="1"/><text x="93" y="912" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-'
  + 'text-primary, #0f172a)">circle: gpt-6-astra</text><rect x="222.87" y="903.95" width="8.1" height="8.1" fill="var('
  + '--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text'
  + ' x="236.92" y="912" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, '
  + '#0f172a)">square: beta-model, gemini-4-argon</text><polygon points="469.62,901.25 471.4,905.54 476.03,905.91 472.'
  + '5,908.94 473.58,913.46 469.62,911.04 465.65,913.46 466.73,908.94 463.2,905.91 467.83,905.54" fill="var(--st-seman'
  + 'tic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="479.62'
  + '" y="912" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">'
  + 'star: Cascade</text><circle cx="584.55" cy="908" r="4.5" fill="var(--st-semantic-surface-default, #ffffff)" strok'
  + 'e="var(--st-semantic-text-secondary, #475569)" stroke-width="1.9" stroke-dasharray="3.5 2"/><text x="594.55" y="9'
  + '12" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Incomp'
  + 'lete</text><circle cx="682.12" cy="908" r="4.5" fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--s'
  + 't-semantic-text-primary, #0f172a)" stroke-width="2.4"/><text x="692.12" y="912" font-size="11.5" font-weight="400'
  + '" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Highlighted</text><path d="M775.84 908 L787'
  + '.84 908" fill="none" stroke="var(--st-semantic-text-secondary, #475569)" stroke-width="1.3" stroke-dasharray="4 2'
  + '"/><text x="790.84" y="912" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-p'
  + 'rimary, #0f172a)">Effort progression</text><path d="M923.55 908 L935.55 908" fill="none" stroke="var(--st-semanti'
  + 'c-text-muted, #64748b)" stroke-width="1" stroke-dasharray="4 3"/><text x="938.55" y="912" font-size="11.5" font-w'
  + 'eight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Iso-F1 (0.1-0.9)</text><text x="7'
  + '8" y="934" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary, #475569'
  + ')">Estimator: Horvitz–Thompson weighted · Partition: eval [p2]</text><text x="78" y="952" font-size="11.5" fon'
  + 't-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">Omitted (null precision/reca'
  + 'll): Nil</text><text x="78" y="970" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semanti'
  + 'c-text-secondary, #475569)">Out of viewport: Out (R 0.15, P 0.4)</text></svg>';
    expect(outW.svg).toBe(expAW);
    const EXP_SMALL_ARM_ROWS = [
      [0, 0.4926, 0.764, 0.5989915645392329, 801.0857142857132, 476,
        "var(--st-semantic-data-category6, #EDC948)", "square", "incomplete_hollow_dashed", "low"],
      [1, 0.487, 0.768, 0.5960414342629483, 268.2857142857143, 324,
        "var(--st-semantic-data-category1, #4E79A7)", "circle", "api_filled", "low"],
      [2, 0.4885, 0.758, 0.5941163257119936, 411, 704,
        "var(--st-semantic-data-category5, #59A14F)", "square", "incomplete_hollow_dashed", "low"],
      [3, 0.4928, 0.764, 0.5991394016549968, 820.1142857142878, 476,
        "var(--st-semantic-feedback-error, #dc2626)", "star", "api_filled", "cascade"],
      [4, 0.493, 0.764, 0.5992871917263325, 839.1428571428571, 476,
        "var(--st-semantic-data-category1, #4E79A7)", "circle", "highlighted", "high"],
    ] as const;
    expect([outW.isoCurves, outW.plottedArms]).toEqual([
      EXP_ISO_SMALL, mapExpArms(wIn.results.records, EXP_SMALL_ARM_ROWS),
    ]);
    const EXP_LABELS_13 = {
      labels: [
        { clusterIndex: 0, x: 801.0857142857132, y: 476,
          color: "var(--st-semantic-data-category6, #EDC948)", highlighted: false, radius: 6, priority: 0,
          displayText: "B1",
          parts: [{ text: "B1", color: "var(--st-semantic-data-category6, #EDC948)", highlighted: false }],
          tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
          box: { x1: 779.1057142857131, y1: 485.52627944162884,
            x2: 795.5857142857132, y2: 502.52627944162884 },
          textX: 781.1057142857131, textY: 498.57627944162886, distance: 5, angleIndex: 8,
          leader: { sx: 797.8558062362586, sy: 482.7688768634145,
            tx: 795.5857142857132, ty: 487.52627944162884, length: 12.771261400758961 },
          columnPolyline: null,
          svg: "<path d=\"M797.86 482.77 L795.59 487.53\" fill=\"none\" stroke=\"var(--st-semantic-data-category6"
            + ", #EDC948)\" stroke-width=\"1\"/><text x=\"781.11\" y=\"498.58\" font-size=\"13\" font-weight=\"40"
            + "0\" text-anchor=\"start\" fill=\"var(--st-semantic-data-category6, #EDC948)\">B1</text>",
        },
        { clusterIndex: 1, x: 268.2857142857143, y: 324,
          color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
          displayText: "A1",
          parts: [{ text: "A1", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
          tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
          box: { x1: 273.7857142857143, y1: 333.52627944162884,
            x2: 290.2657142857143, y2: 350.52627944162884 },
          textX: 275.7857142857143, textY: 346.57627944162886, distance: 5, angleIndex: 4,
          leader: { sx: 271.51562233516887, sy: 330.7688768634145,
            tx: 273.7857142857143, ty: 335.52627944162884, length: 12.771261400758961 },
          columnPolyline: null,
          svg: "<path d=\"M271.52 330.77 L273.79 335.53\" fill=\"none\" stroke=\"var(--st-semantic-data-category1"
            + ", #4E79A7)\" stroke-width=\"1\"/><text x=\"275.79\" y=\"346.58\" font-size=\"13\" font-weight=\"40"
            + "0\" text-anchor=\"start\" fill=\"var(--st-semantic-data-category1, #4E79A7)\">A1</text>",
        },
        { clusterIndex: 2, x: 411, y: 704,
          color: "var(--st-semantic-data-category5, #59A14F)", highlighted: true, radius: 9, priority: 2,
          displayText: "G1",
          parts: [{ text: "G1", color: "var(--st-semantic-data-category5, #59A14F)", highlighted: true }],
          tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
          box: { x1: 425, y1: 695.5,
            x2: 442.2288, y2: 712.5 },
          textX: 427, textY: 708.55, distance: 5, angleIndex: 0,
          leader: { sx: 421.5, sy: 704,
            tx: 425, ty: 704, length: 14 },
          columnPolyline: null,
          svg: "<path d=\"M421.5 704 L425 704\" fill=\"none\" stroke=\"var(--st-semantic-data-category5, #59A14F)"
            + "\" stroke-width=\"1\"/><text x=\"427\" y=\"708.55\" font-size=\"13\" font-weight=\"700\" text-anc"
            + "hor=\"start\" fill=\"var(--st-semantic-data-category5, #59A14F)\">G1</text>",
        },
        { clusterIndex: 3, x: 820.1142857142878, y: 476,
          color: "var(--st-semantic-feedback-error, #dc2626)", highlighted: false, radius: 7.5, priority: 1,
          displayText: "CP",
          parts: [{ text: "CP", color: "var(--st-semantic-feedback-error, #dc2626)", highlighted: false }],
          tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
          box: { x1: 833.195761166239, y1: 489.0814754519511,
            x2: 854.355761166239, y2: 506.0814754519511 },
          textX: 835.195761166239, textY: 502.13147545195113, distance: 11, angleIndex: 3,
          leader: { sx: 826.0114567161258, sy: 482.7987774029659,
            tx: 833.195761166239, ty: 491.0814754519511, length: 19.964365800290413 },
          columnPolyline: null,
          svg: "<path d=\"M826.01 482.8 L833.2 491.08\" fill=\"none\" stroke=\"var(--st-semantic-feedback-error, "
            + "#dc2626)\" stroke-width=\"1\"/><text x=\"835.2\" y=\"502.13\" font-size=\"13\" font-weight=\"400"
            + "\" text-anchor=\"start\" fill=\"var(--st-semantic-feedback-error, #dc2626)\">CP</text>",
        },
        { clusterIndex: 4, x: 839.1428571428571, y: 476,
          color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: true, radius: 6, priority: 2,
          displayText: "A2",
          parts: [{ text: "A2", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: true }],
          tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
          box: { x1: 850.1428571428571, y1: 467.5,
            x2: 871.0922571428571, y2: 484.5 },
          textX: 852.1428571428571, textY: 480.55, distance: 5, angleIndex: 0,
          leader: { sx: 846.6428571428571, sy: 476,
            tx: 850.1428571428571, ty: 476, length: 11 },
          columnPolyline: null,
          svg: "<path d=\"M846.64 476 L850.14 476\" fill=\"none\" stroke=\"var(--st-semantic-data-category1, #4E7"
            + "9A7)\" stroke-width=\"1\"/><text x=\"852.14\" y=\"480.55\" font-size=\"13\" font-weight=\"700\" t"
            + "ext-anchor=\"start\" fill=\"var(--st-semantic-data-category1, #4E79A7)\">A2</text>",
        },
      ],
      tieFootnotes: [],
      plotHeight: 760, rightMargin: 30, columnX: 1428,
      totalWidth: 1440, fallbackCount: 0, labelOverlaps: 0, markerOverlaps: 0,
      svg: "<path d=\"M797.86 482.77 L795.59 487.53\" fill=\"none\" stroke=\"var(--st-semantic-data-category6, #E"
        + "DC948)\" stroke-width=\"1\"/><text x=\"781.11\" y=\"498.58\" font-size=\"13\" font-weight=\"400\" tex"
        + "t-anchor=\"start\" fill=\"var(--st-semantic-data-category6, #EDC948)\">B1</text><path d=\"M271.52 330"
        + ".77 L273.79 335.53\" fill=\"none\" stroke=\"var(--st-semantic-data-category1, #4E79A7)\" stroke-width"
        + "=\"1\"/><text x=\"275.79\" y=\"346.58\" font-size=\"13\" font-weight=\"400\" text-anchor=\"start\" fil"
        + "l=\"var(--st-semantic-data-category1, #4E79A7)\">A1</text><path d=\"M421.5 704 L425 704\" fill=\"none"
        + "\" stroke=\"var(--st-semantic-data-category5, #59A14F)\" stroke-width=\"1\"/><text x=\"427\" y=\"708.5"
        + "5\" font-size=\"13\" font-weight=\"700\" text-anchor=\"start\" fill=\"var(--st-semantic-data-category5"
        + ", #59A14F)\">G1</text><path d=\"M826.01 482.8 L833.2 491.08\" fill=\"none\" stroke=\"var(--st-semantic"
        + "-feedback-error, #dc2626)\" stroke-width=\"1\"/><text x=\"835.2\" y=\"502.13\" font-size=\"13\" font-"
        + "weight=\"400\" text-anchor=\"start\" fill=\"var(--st-semantic-feedback-error, #dc2626)\">CP</text><pat"
        + "h d=\"M846.64 476 L850.14 476\" fill=\"none\" stroke=\"var(--st-semantic-data-category1, #4E79A7)\" st"
        + "roke-width=\"1\"/><text x=\"852.14\" y=\"480.55\" font-size=\"13\" font-weight=\"700\" text-anchor=\""
        + "start\" fill=\"var(--st-semantic-data-category1, #4E79A7)\">A2</text>",
    };
    expect(outW).toEqual({
      svg: expAW, slug: "office-city", field: "office.city", estimator: "weighted",
      width: 1440, height: 996, plotHeight: 760,
      bounds: { xMin: 0.485, xMax: 0.499, yMin: 0.755, yMax: 0.775, explicit: true },
      isoCurves: EXP_ISO_SMALL, plottedArms: mapExpArms(wIn.results.records, EXP_SMALL_ARM_ROWS),
      nullMetricArms: [wIn.results.records[6]!], outOfViewportArms: [wIn.results.records[5]!],
      labelResult: EXP_LABELS_13, legendFootnotes: [],
      legendNotes: ["Estimator: Horvitz–Thompson weighted · Partition: eval [p2]",
        "Omitted (null precision/recall): Nil", "Out of viewport: Out (R 0.15, P 0.4)"],
    });
    expect(outW.svg).toBe(renderPrecisionRecallChart(wIn).svg);
    const uOut = renderPrecisionRecallChart({
      results: { ...makeOrchResults(false, { "office.city": { en: "office city", fr: "ville" } }), campaignId: "c1" },
      field: "office.city", viewport: "0.485,0.499,0.755,0.775", language: "fr",
    });
    const expAU = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1440 996" width="1440" height="996" role="img"'
  + ' aria-labelledby="fig-office-city-pr-title" aria-describedby="fig-office-city-pr-desc" font-family="var(--st-font'
  + '-sans, Inter, system-ui, -apple-system, BlinkMacSystemFont, '
  + "'Segoe UI', 'DejaVu Sans', sans-serif)\"><title id=\"fig-office-city-pr-title\">ville — Précision et rappel</t"
  + 'itle><desc id="fig-office-city-pr-desc">ville — Précision et rappel (Échantillon non pondéré, eval [p2]) : '
  + `5 tracés, 1 nuls, 1 hors cadre.</desc><style>${SVG_THEME_CSS}</style><rect width="1440" height="996" fill="var(-`
  + '-st-semantic-surface-default, #ffffff)"/><text x="720" y="24" font-size="16" font-weight="700" text-anchor="middl'
  + 'e" fill="var(--st-semantic-text-primary, #0f172a)">ville — Précision et rappel</text><text x="720" y="44" font'
  + '-size="12" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">Échantillon '
  + 'non pondéré · eval [p2] · c1 · R[0.485, 0.499] P[0.755, 0.775]</text><line x1="553.71" y1="58" x2="553.71" y'
  + '2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="553.71" y="836" font-size="'
  + '11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.49</text><line x1='
  + '"78" y1="628" x2="1410" y2="628" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70'
  + '" y="632" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.'
  + '76</text><line x1="78" y1="248" x2="1410" y2="248" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-widt'
  + 'h="1"/><text x="70" y="252" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secon'
  + 'dary, #475569)">0.77</text><rect x="78" y="58" width="1332" height="760" fill="none" stroke="var(--st-semantic-bo'
  + 'rder-strong, #94a3b8)" stroke-width="1"/><text x="744" y="862" font-size="13" font-weight="700" text-anchor="midd'
  + 'le" fill="var(--st-semantic-text-primary, #0f172a)">Rappel (Échantillon non pondéré · eval [p2])</text><text '
  + 'x="20" y="438" font-size="13" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary, #0f172'
  + 'a)" transform="rotate(-90 20 438)">Précision (Échantillon non pondéré)</text><path d="M503.64 58 L598.78 152.'
  + '76 L693.92 246.54 L789.07 339.34 L884.21 431.18 L979.35 522.07 L1074.5 612.04 L1169.64 701.09 L1264.78 789.24" fi'
  + 'll="none" stroke="var(--st-semantic-text-muted, #64748b)" stroke-width="1" stroke-dasharray="4 3" opacity="0.65"/'
  + '><text x="1268.78" y="786.24" font-size="10" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-m'
  + 'uted, #64748b)">F1=0.6</text><path d="M268.29 324 L839.14 476" fill="none" stroke="var(--st-semantic-data-categor'
  + 'y1, #4E79A7)" stroke-width="1.3" stroke-dasharray="4 2" opacity="0.8"/><rect x="796.59" y="471.5" width="9" heigh'
  + 't="9" fill="var(--st-semantic-surface-default, #ffffff)" stroke="var(--st-semantic-data-category6, #EDC948)" stro'
  + 'ke-width="1.9" stroke-dasharray="3.5 2"/><g><rect x="406.5" y="699.5" width="9" height="9" fill="var(--st-semanti'
  + 'c-surface-default, #ffffff)" stroke="var(--st-semantic-data-category5, #59A14F)" stroke-width="1.9" stroke-dashar'
  + 'ray="3.5 2"/><circle cx="411" cy="704" r="9" fill="none" stroke="var(--st-semantic-text-primary, #0f172a)" stroke'
  + '-width="2.4"/></g><circle cx="268.29" cy="324" r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stroke="va'
  + 'r(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><polygon points="820.11,468.5 822.1,473.27 827.25,473.6'
  + '8 823.32,477.04 824.52,482.07 820.11,479.38 815.71,482.07 816.9,477.04 812.98,473.68 818.13,473.27" fill="var(--s'
  + 't-semantic-feedback-error, #dc2626)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><circle '
  + 'cx="839.14" cy="476" r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-prima'
  + 'ry, #0f172a)" stroke-width="2.4"/><path d="M797.86 482.77 L795.59 487.53" fill="none" stroke="var(--st-semantic-d'
  + 'ata-category6, #EDC948)" stroke-width="1"/><text x="782.55" y="497.3" font-size="11.5" font-weight="400" text-anc'
  + 'hor="start" fill="var(--st-semantic-data-category6, #EDC948)">B1</text><path d="M271.52 330.77 L273.79 335.53" fi'
  + 'll="none" stroke="var(--st-semantic-data-category1, #4E79A7)" stroke-width="1"/><text x="275.79" y="345.3" font-s'
  + 'ize="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">A1</text><path'
  + ' d="M421.5 704 L425 704" fill="none" stroke="var(--st-semantic-data-category5, #59A14F)" stroke-width="1"/><text '
  + 'x="427" y="708.02" font-size="11.5" font-weight="700" text-anchor="start" fill="var(--st-semantic-data-category5,'
  + ' #59A14F)">G1</text><path d="M826.01 482.8 L833.2 491.08" fill="none" stroke="var(--st-semantic-feedback-error, #'
  + 'dc2626)" stroke-width="1"/><text x="835.2" y="500.86" font-size="11.5" font-weight="400" text-anchor="start" fill'
  + '="var(--st-semantic-feedback-error, #dc2626)">CP</text><path d="M846.64 476 L850.14 476" fill="none" stroke="var('
  + '--st-semantic-data-category1, #4E79A7)" stroke-width="1"/><text x="852.14" y="480.02" font-size="11.5" font-weigh'
  + 't="700" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">A2</text><circle cx="83" cy="886" r'
  + '="5" fill="var(--st-semantic-data-category6, #EDC948)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-w'
  + 'idth="1"/><text x="93" y="890" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-tex'
  + 't-primary, #0f172a)">Acme</text><circle cx="151.59" cy="886" r="5" fill="var(--st-semantic-data-category5, #59A14'
  + 'F)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="161.59" y="890" font-size="11.5"'
  + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Google</text><circle cx="2'
  + '26.85" cy="886" r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #'
  + '0f172a)" stroke-width="1"/><text x="236.85" y="890" font-size="11.5" font-weight="400" text-anchor="start" fill="'
  + 'var(--st-semantic-text-primary, #0f172a)">OpenAI</text><circle cx="303.14" cy="886" r="5" fill="var(--st-semantic'
  + '-feedback-error, #dc2626)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="313.14" y'
  + '="890" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Cas'
  + 'cades</text><circle cx="83" cy="908" r="4.5" fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-s'
  + 'emantic-text-primary, #0f172a)" stroke-width="1"/><text x="93" y="912" font-size="11.5" font-weight="400" text-an'
  + 'chor="start" fill="var(--st-semantic-text-primary, #0f172a)">circle: gpt-6-astra</text><rect x="222.87" y="903.95'
  + '" width="8.1" height="8.1" fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-prima'
  + 'ry, #0f172a)" stroke-width="1"/><text x="236.92" y="912" font-size="11.5" font-weight="400" text-anchor="start" f'
  + 'ill="var(--st-semantic-text-primary, #0f172a)">square: beta-model, gemini-4-argon</text><polygon points="469.62,9'
  + '01.25 471.4,905.54 476.03,905.91 472.5,908.94 473.58,913.46 469.62,911.04 465.65,913.46 466.73,908.94 463.2,905.9'
  + '1 467.83,905.54" fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172'
  + 'a)" stroke-width="1"/><text x="479.62" y="912" font-size="11.5" font-weight="400" text-anchor="start" fill="var(-'
  + '-st-semantic-text-primary, #0f172a)">star: Cascade</text><circle cx="584.55" cy="908" r="4.5" fill="var(--st-sema'
  + 'ntic-surface-default, #ffffff)" stroke="var(--st-semantic-text-secondary, #475569)" stroke-width="1.9" stroke-das'
  + 'harray="3.5 2"/><text x="594.55" y="912" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-se'
  + 'mantic-text-primary, #0f172a)">Incomplet</text><circle cx="675.57" cy="908" r="4.5" fill="var(--st-semantic-text-'
  + 'secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="2.4"/><text x="685.57" y="91'
  + '2" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Mis en '
  + 'avant</text><path d="M778.14 908 L790.14 908" fill="none" stroke="var(--st-semantic-text-secondary, #475569)" str'
  + 'oke-width="1.3" stroke-dasharray="4 2"/><text x="793.14" y="912" font-size="11.5" font-weight="400" text-anchor="'
  + 'start" fill="var(--st-semantic-text-primary, #0f172a)">Progression d&#39;effort</text><path d="M935.86 908 L947.8'
  + '6 908" fill="none" stroke="var(--st-semantic-text-muted, #64748b)" stroke-width="1" stroke-dasharray="4 3"/><text'
  + ' x="950.86" y="912" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, '
  + '#0f172a)">Courbes iso-F1 (0.1-0.9)</text><text x="78" y="934" font-size="11.5" font-weight="400" text-anchor="sta'
  + 'rt" fill="var(--st-semantic-text-secondary, #475569)">Estimateur : Échantillon non pondéré · Partition : eval'
  + ' [p2]</text><text x="78" y="952" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-t'
  + 'ext-secondary, #475569)">Omis (précision/rappel nul) : Nil</text><text x="78" y="970" font-size="11.5" font-weig'
  + 'ht="400" text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">Hors cadre : Out (R 0.15, P 0.4)</'
  + 'text></svg>';
    expect(uOut.svg).toBe(expAU);
    const EXP_LABELS_115 = {
      labels: [
        { clusterIndex: 0, x: 801.0857142857132, y: 476,
          color: "var(--st-semantic-data-category6, #EDC948)", highlighted: false, radius: 6, priority: 0,
          displayText: "B1",
          parts: [{ text: "B1", color: "var(--st-semantic-data-category6, #EDC948)", highlighted: false }],
          tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
          box: { x1: 780.5457142857132, y1: 485.52627944162884,
            x2: 795.5857142857132, y2: 501.02627944162884 },
          textX: 782.5457142857132, textY: 497.3012794416288, distance: 5, angleIndex: 8,
          leader: { sx: 797.8558062362586, sy: 482.7688768634145,
            tx: 795.5857142857132, ty: 487.52627944162884, length: 12.771261400758961 },
          columnPolyline: null,
          svg: "<path d=\"M797.86 482.77 L795.59 487.53\" fill=\"none\" stroke=\"var(--st-semantic-data-category6"
            + ", #EDC948)\" stroke-width=\"1\"/><text x=\"782.55\" y=\"497.3\" font-size=\"11.5\" font-weight=\"4"
            + "00\" text-anchor=\"start\" fill=\"var(--st-semantic-data-category6, #EDC948)\">B1</text>",
        },
        { clusterIndex: 1, x: 268.2857142857143, y: 324,
          color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
          displayText: "A1",
          parts: [{ text: "A1", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
          tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
          box: { x1: 273.7857142857143, y1: 333.52627944162884,
            x2: 288.8257142857143, y2: 349.02627944162884 },
          textX: 275.7857142857143, textY: 345.3012794416288, distance: 5, angleIndex: 4,
          leader: { sx: 271.51562233516887, sy: 330.7688768634145,
            tx: 273.7857142857143, ty: 335.52627944162884, length: 12.771261400758961 },
          columnPolyline: null,
          svg: "<path d=\"M271.52 330.77 L273.79 335.53\" fill=\"none\" stroke=\"var(--st-semantic-data-category1"
            + ", #4E79A7)\" stroke-width=\"1\"/><text x=\"275.79\" y=\"345.3\" font-size=\"11.5\" font-weight=\"4"
            + "00\" text-anchor=\"start\" fill=\"var(--st-semantic-data-category1, #4E79A7)\">A1</text>",
        },
        { clusterIndex: 2, x: 411, y: 704,
          color: "var(--st-semantic-data-category5, #59A14F)", highlighted: true, radius: 9, priority: 2,
          displayText: "G1",
          parts: [{ text: "G1", color: "var(--st-semantic-data-category5, #59A14F)", highlighted: true }],
          tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
          box: { x1: 425, y1: 696.25,
            x2: 440.7024, y2: 711.75 },
          textX: 427, textY: 708.025, distance: 5, angleIndex: 0,
          leader: { sx: 421.5, sy: 704,
            tx: 425, ty: 704, length: 14 },
          columnPolyline: null,
          svg: "<path d=\"M421.5 704 L425 704\" fill=\"none\" stroke=\"var(--st-semantic-data-category5, #59A14F)"
            + "\" stroke-width=\"1\"/><text x=\"427\" y=\"708.02\" font-size=\"11.5\" font-weight=\"700\" text-a"
            + "nchor=\"start\" fill=\"var(--st-semantic-data-category5, #59A14F)\">G1</text>",
        },
        { clusterIndex: 3, x: 820.1142857142878, y: 476,
          color: "var(--st-semantic-feedback-error, #dc2626)", highlighted: false, radius: 7.5, priority: 1,
          displayText: "CP",
          parts: [{ text: "CP", color: "var(--st-semantic-feedback-error, #dc2626)", highlighted: false }],
          tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
          box: { x1: 833.195761166239, y1: 489.0814754519511,
            x2: 852.3757611662389, y2: 504.5814754519511 },
          textX: 835.195761166239, textY: 500.8564754519511, distance: 11, angleIndex: 3,
          leader: { sx: 826.0114567161258, sy: 482.7987774029659,
            tx: 833.195761166239, ty: 491.0814754519511, length: 19.964365800290413 },
          columnPolyline: null,
          svg: "<path d=\"M826.01 482.8 L833.2 491.08\" fill=\"none\" stroke=\"var(--st-semantic-feedback-error, "
            + "#dc2626)\" stroke-width=\"1\"/><text x=\"835.2\" y=\"500.86\" font-size=\"11.5\" font-weight=\"400"
            + "\" text-anchor=\"start\" fill=\"var(--st-semantic-feedback-error, #dc2626)\">CP</text>",
        },
        { clusterIndex: 4, x: 839.1428571428571, y: 476,
          color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: true, radius: 6, priority: 2,
          displayText: "A2",
          parts: [{ text: "A2", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: true }],
          tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
          box: { x1: 850.1428571428571, y1: 468.25,
            x2: 869.1365571428571, y2: 483.75 },
          textX: 852.1428571428571, textY: 480.025, distance: 5, angleIndex: 0,
          leader: { sx: 846.6428571428571, sy: 476,
            tx: 850.1428571428571, ty: 476, length: 11 },
          columnPolyline: null,
          svg: "<path d=\"M846.64 476 L850.14 476\" fill=\"none\" stroke=\"var(--st-semantic-data-category1, #4E7"
            + "9A7)\" stroke-width=\"1\"/><text x=\"852.14\" y=\"480.02\" font-size=\"11.5\" font-weight=\"700\""
            + " text-anchor=\"start\" fill=\"var(--st-semantic-data-category1, #4E79A7)\">A2</text>",
        },
      ],
      tieFootnotes: [],
      plotHeight: 760, rightMargin: 30, columnX: 1428,
      totalWidth: 1440, fallbackCount: 0, labelOverlaps: 0, markerOverlaps: 0,
      svg: "<path d=\"M797.86 482.77 L795.59 487.53\" fill=\"none\" stroke=\"var(--st-semantic-data-category6, #E"
        + "DC948)\" stroke-width=\"1\"/><text x=\"782.55\" y=\"497.3\" font-size=\"11.5\" font-weight=\"400\" te"
        + "xt-anchor=\"start\" fill=\"var(--st-semantic-data-category6, #EDC948)\">B1</text><path d=\"M271.52 33"
        + "0.77 L273.79 335.53\" fill=\"none\" stroke=\"var(--st-semantic-data-category1, #4E79A7)\" stroke-widt"
        + "h=\"1\"/><text x=\"275.79\" y=\"345.3\" font-size=\"11.5\" font-weight=\"400\" text-anchor=\"start\" f"
        + "ill=\"var(--st-semantic-data-category1, #4E79A7)\">A1</text><path d=\"M421.5 704 L425 704\" fill=\"no"
        + "ne\" stroke=\"var(--st-semantic-data-category5, #59A14F)\" stroke-width=\"1\"/><text x=\"427\" y=\"708"
        + ".02\" font-size=\"11.5\" font-weight=\"700\" text-anchor=\"start\" fill=\"var(--st-semantic-data-categ"
        + "ory5, #59A14F)\">G1</text><path d=\"M826.01 482.8 L833.2 491.08\" fill=\"none\" stroke=\"var(--st-sema"
        + "ntic-feedback-error, #dc2626)\" stroke-width=\"1\"/><text x=\"835.2\" y=\"500.86\" font-size=\"11.5\""
        + " font-weight=\"400\" text-anchor=\"start\" fill=\"var(--st-semantic-feedback-error, #dc2626)\">CP</tex"
        + "t><path d=\"M846.64 476 L850.14 476\" fill=\"none\" stroke=\"var(--st-semantic-data-category1, #4E79A"
        + "7)\" stroke-width=\"1\"/><text x=\"852.14\" y=\"480.02\" font-size=\"11.5\" font-weight=\"700\" text-"
        + "anchor=\"start\" fill=\"var(--st-semantic-data-category1, #4E79A7)\">A2</text>",
    };
    const uRecs = makeOrchResults(false).records;
    expect(uOut).toEqual({
      svg: expAU, slug: "office-city", field: "office.city", estimator: "unweighted",
      width: 1440, height: 996, plotHeight: 760,
      bounds: { xMin: 0.485, xMax: 0.499, yMin: 0.755, yMax: 0.775, explicit: true },
      isoCurves: EXP_ISO_SMALL, plottedArms: mapExpArms(uRecs, EXP_SMALL_ARM_ROWS),
      nullMetricArms: [uRecs[6]!], outOfViewportArms: [uRecs[5]!],
      labelResult: EXP_LABELS_115, legendFootnotes: [],
      legendNotes: ["Estimateur : Échantillon non pondéré · Partition : eval [p2]",
        "Omis (précision/rappel nul) : Nil", "Hors cadre : Out (R 0.15, P 0.4)"],
    });
    const wFrIn = {
      results: { ...makeOrchResults(true, { "office.city": { en: "office city", fr: "ville" } }), campaignId: "c1" },
      field: "office.city", viewport: "0.485,0.499,0.755,0.775", language: "fr" as const,
    };
    const wFrOut = renderPrecisionRecallChart(wFrIn);
    const expWFr = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1440 996" width="1440" height="996" role="img'
      + '" aria-labelledby="fig-office-city-pr-title" aria-describedby="fig-office-city-pr-desc" font-family="var(--st-'
      + "font-sans, Inter, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'DejaVu Sans', sans-serif)\"><tit"
      + 'le id="fig-office-city-pr-title">ville — Précision et rappel</title><desc id="fig-office-city-pr-desc">vil'
      + 'le — Précision et rappel (Pondéré Horvitz–Thompson, eval [p2]) : 5 tracés, 1 nuls, 1 hors cadre.</des'
      + 'c>'
      + `<style>${SVG_THEME_CSS}</style>`
      + '<rect width="1440" height="996" fill="var(--st-semantic-surface-default, #ffffff)"/><text x="720" y="24" font-'
      + 'size="16" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary, #0f172a)">ville — P'
      + 'récision et rappel</text><text x="720" y="44" font-size="12" font-weight="400" text-anchor="middle" fill="va'
      + 'r(--st-semantic-text-secondary, #475569)">Pondéré Horvitz–Thompson · eval [p2] · c1 · R[0.485, 0.499] '
      + 'P[0.755, 0.775]</text><line x1="553.71" y1="58" x2="553.71" y2="818" stroke="var(--st-semantic-border-subtle, '
      + '#e2e8f0)" stroke-width="1"/><text x="553.71" y="836" font-size="11" font-weight="400" text-anchor="middle" fil'
      + 'l="var(--st-semantic-text-secondary, #475569)">0.49</text><line x1="78" y1="628" x2="1410" y2="628" stroke="va'
      + 'r(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="632" font-size="11" font-weight="40'
      + '0" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.76</text><line x1="78" y1="248" x2="1'
      + '410" y2="248" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="252" font-s'
      + 'ize="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.77</text><rec'
      + 't x="78" y="58" width="1332" height="760" fill="none" stroke="var(--st-semantic-border-strong, #94a3b8)" strok'
      + 'e-width="1"/><text x="744" y="862" font-size="13" font-weight="700" text-anchor="middle" fill="var(--st-semant'
      + 'ic-text-primary, #0f172a)">Rappel (Pondéré Horvitz–Thompson · eval [p2])</text><text x="20" y="438" font'
      + '-size="13" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary, #0f172a)" transform="r'
      + 'otate(-90 20 438)">Précision (Pondéré Horvitz–Thompson)</text><path d="M503.64 58 L598.78 152.76 L693.92'
      + ' 246.54 L789.07 339.34 L884.21 431.18 L979.35 522.07 L1074.5 612.04 L1169.64 701.09 L1264.78 789.24" fill="non'
      + 'e" stroke="var(--st-semantic-text-muted, #64748b)" stroke-width="1" stroke-dasharray="4 3" opacity="0.65"/><te'
      + 'xt x="1268.78" y="786.24" font-size="10" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-mu'
      + 'ted, #64748b)">F1=0.6</text><path d="M268.29 324 L839.14 476" fill="none" stroke="var(--st-semantic-data-categ'
      + 'ory1, #4E79A7)" stroke-width="1.3" stroke-dasharray="4 2" opacity="0.8"/><rect x="796.59" y="471.5" width="9" '
      + 'height="9" fill="var(--st-semantic-surface-default, #ffffff)" stroke="var(--st-semantic-data-category6, #EDC94'
      + '8)" stroke-width="1.9" stroke-dasharray="3.5 2"/><g><rect x="406.5" y="699.5" width="9" height="9" fill="var(-'
      + '-st-semantic-surface-default, #ffffff)" stroke="var(--st-semantic-data-category5, #59A14F)" stroke-width="1.9"'
      + ' stroke-dasharray="3.5 2"/><circle cx="411" cy="704" r="9" fill="none" stroke="var(--st-semantic-text-primary,'
      + ' #0f172a)" stroke-width="2.4"/></g><circle cx="268.29" cy="324" r="5" fill="var(--st-semantic-data-category1, '
      + '#4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><polygon points="820.11,468.5 82'
      + '2.1,473.27 827.25,473.68 823.32,477.04 824.52,482.07 820.11,479.38 815.71,482.07 816.9,477.04 812.98,473.68 81'
      + '8.13,473.27" fill="var(--st-semantic-feedback-error, #dc2626)" stroke="var(--st-semantic-text-primary, #0f172a'
      + ')" stroke-width="1"/><circle cx="839.14" cy="476" r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stro'
      + 'ke="var(--st-semantic-text-primary, #0f172a)" stroke-width="2.4"/><path d="M797.86 482.77 L795.59 487.53" fill'
      + '="none" stroke="var(--st-semantic-data-category6, #EDC948)" stroke-width="1"/><text x="782.55" y="497.3" font-'
      + 'size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category6, #EDC948)">B1</text><'
      + 'path d="M271.52 330.77 L273.79 335.53" fill="none" stroke="var(--st-semantic-data-category1, #4E79A7)" stroke-'
      + 'width="1"/><text x="275.79" y="345.3" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-se'
      + 'mantic-data-category1, #4E79A7)">A1</text><path d="M421.5 704 L425 704" fill="none" stroke="var(--st-semantic-'
      + 'data-category5, #59A14F)" stroke-width="1"/><text x="427" y="708.02" font-size="11.5" font-weight="700" text-a'
      + 'nchor="start" fill="var(--st-semantic-data-category5, #59A14F)">G1</text><path d="M826.01 482.8 L833.2 491.08"'
      + ' fill="none" stroke="var(--st-semantic-feedback-error, #dc2626)" stroke-width="1"/><text x="835.2" y="500.86" '
      + 'font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-feedback-error, #dc2626)">CP</t'
      + 'ext><path d="M846.64 476 L850.14 476" fill="none" stroke="var(--st-semantic-data-category1, #4E79A7)" stroke-w'
      + 'idth="1"/><text x="852.14" y="480.02" font-size="11.5" font-weight="700" text-anchor="start" fill="var(--st-se'
      + 'mantic-data-category1, #4E79A7)">A2</text><circle cx="83" cy="886" r="5" fill="var(--st-semantic-data-category'
      + '6, #EDC948)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="93" y="890" font-siz'
      + 'e="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Acme</text><cir'
      + 'cle cx="151.59" cy="886" r="5" fill="var(--st-semantic-data-category5, #59A14F)" stroke="var(--st-semantic-tex'
      + 't-primary, #0f172a)" stroke-width="1"/><text x="161.59" y="890" font-size="11.5" font-weight="400" text-anchor'
      + '="start" fill="var(--st-semantic-text-primary, #0f172a)">Google</text><circle cx="226.85" cy="886" r="5" fill='
      + '"var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1'
      + '"/><text x="236.85" y="890" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-tex'
      + 't-primary, #0f172a)">OpenAI</text><circle cx="303.14" cy="886" r="5" fill="var(--st-semantic-feedback-error, #'
      + 'dc2626)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="313.14" y="890" font-siz'
      + 'e="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Cascades</text>'
      + '<circle cx="83" cy="908" r="4.5" fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-t'
      + 'ext-primary, #0f172a)" stroke-width="1"/><text x="93" y="912" font-size="11.5" font-weight="400" text-anchor="'
      + 'start" fill="var(--st-semantic-text-primary, #0f172a)">circle: gpt-6-astra</text><rect x="222.87" y="903.95" w'
      + 'idth="8.1" height="8.1" fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-prima'
      + 'ry, #0f172a)" stroke-width="1"/><text x="236.92" y="912" font-size="11.5" font-weight="400" text-anchor="start'
      + '" fill="var(--st-semantic-text-primary, #0f172a)">square: beta-model, gemini-4-argon</text><polygon points="46'
      + '9.62,901.25 471.4,905.54 476.03,905.91 472.5,908.94 473.58,913.46 469.62,911.04 465.65,913.46 466.73,908.94 46'
      + '3.2,905.91 467.83,905.54" fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-pri'
      + 'mary, #0f172a)" stroke-width="1"/><text x="479.62" y="912" font-size="11.5" font-weight="400" text-anchor="sta'
      + 'rt" fill="var(--st-semantic-text-primary, #0f172a)">star: Cascade</text><circle cx="584.55" cy="908" r="4.5" f'
      + 'ill="var(--st-semantic-surface-default, #ffffff)" stroke="var(--st-semantic-text-secondary, #475569)" stroke-w'
      + 'idth="1.9" stroke-dasharray="3.5 2"/><text x="594.55" y="912" font-size="11.5" font-weight="400" text-anchor="'
      + 'start" fill="var(--st-semantic-text-primary, #0f172a)">Incomplet</text><circle cx="675.57" cy="908" r="4.5" fi'
      + 'll="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width'
      + '="2.4"/><text x="685.57" y="912" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semanti'
      + 'c-text-primary, #0f172a)">Mis en avant</text><path d="M778.14 908 L790.14 908" fill="none" stroke="var(--st-se'
      + 'mantic-text-secondary, #475569)" stroke-width="1.3" stroke-dasharray="4 2"/><text x="793.14" y="912" font-size'
      + '="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Progression d&#3'
      + '9;effort</text><path d="M935.86 908 L947.86 908" fill="none" stroke="var(--st-semantic-text-muted, #64748b)" s'
      + 'troke-width="1" stroke-dasharray="4 3"/><text x="950.86" y="912" font-size="11.5" font-weight="400" text-ancho'
      + 'r="start" fill="var(--st-semantic-text-primary, #0f172a)">Courbes iso-F1 (0.1-0.9)</text><text x="78" y="934" '
      + 'font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">Estim'
      + 'ateur : Pondéré Horvitz–Thompson · Partition : eval [p2]</text><text x="78" y="952" font-size="11.5" fon'
      + 't-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">Omis (précision/rappel '
      + 'nul) : Nil</text><text x="78" y="970" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-se'
      + 'mantic-text-secondary, #475569)">Hors cadre : Out (R 0.15, P 0.4)</text></svg>';
    expect(wFrOut.svg).toBe(expWFr);
    expect(wFrOut).toEqual({
      svg: expWFr, slug: "office-city", field: "office.city", estimator: "weighted",
      width: 1440, height: 996, plotHeight: 760,
      bounds: { xMin: 0.485, xMax: 0.499, yMin: 0.755, yMax: 0.775, explicit: true },
      isoCurves: EXP_ISO_SMALL, plottedArms: mapExpArms(wFrIn.results.records, EXP_SMALL_ARM_ROWS),
      nullMetricArms: [wFrIn.results.records[6]!], outOfViewportArms: [wFrIn.results.records[5]!],
      labelResult: EXP_LABELS_115, legendFootnotes: [],
      legendNotes: ["Estimateur : Pondéré Horvitz–Thompson · Partition : eval [p2]",
        "Omis (précision/rappel nul) : Nil", "Hors cadre : Out (R 0.15, P 0.4)"],
    });
  });
  it("renders non-trivial weighted & unweighted overflow SVGs with expanded width, plotHeight and ties", () => {
    const mkSpec = (weighted: boolean) => makePrResults([
      ...[0, 1, 2, 3].map((i) => makeEstRecord({ armId: `t${i}`, modelLabel: `T${i}`,
        recall: 0.4852, precision: 0.7555 }, weighted)),
      ...Array.from({ length: 10 }, (_, i) => makeEstRecord({
        armId: `d${i}`, provider: i === 0 ? "Cascades" : i === 1 ? "Google" : "OpenAI",
        model: i === 0 ? "cp" : i === 1 ? "gemini-4-argon" : "gpt-6-astra",
        effort: i === 0 ? "cascade" : i === 2 ? "high" : "low", isCascade: i === 0,
        incomplete: i === 1, isHighlighted: i === 1, modelLabel: `C${i}`,
        recall: 0.4853 + i * 0.00003, precision: 0.7552 + (i % 2) * 0.00004,
      }, weighted)),
      makeEstRecord({ armId: "out", recall: 0.1, precision: 0.2, modelLabel: "OutB" }, weighted),
      makeEstRecord({ armId: "nil", recall: null, precision: 0.76, f1: null, modelLabel: "NilB" }, weighted),
    ], { primaryEstimator: weighted ? "weighted" : "unweighted" });
    const bW = renderPrecisionRecallChart({
      results: { ...mkSpec(true), campaignId: "c1" }, field: "office.city",
      viewport: "0.485,0.499,0.755,0.775", fontSize: 90,
    });
    expect([bW.width, bW.height, bW.plotHeight, bW.labelResult.labelOverlaps, bW.labelResult.fallbackCount])
      .toEqual([2473.4, 1147, 893, 0, 9]);
    const expBW = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2473.4 1147" width="2473.4" height="1147" rol'
      + 'e="img" aria-labelledby="fig-office-city-pr-title" aria-describedby="fig-office-city-pr-desc" font-family="v'
      + "ar(--st-font-sans, Inter, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'DejaVu Sans', sans-seri"
      + 'f)"><title id="fig-office-city-pr-title">office.city — Precision vs Recall</title><desc id="fig-office-cit'
      + 'y-pr-desc">office.city — Precision vs Recall (Horvitz–Thompson weighted, eval): 14 plotted, 1 null, 1 ou'
      + 't of viewport.</desc>'
      + `<style>${SVG_THEME_CSS}</style>`
      + '<rect width="2473.4" height="1147" fill="var(--st-semantic-surface-default, #ffffff)"/><text x="1236.7" y="2'
      + '4" font-size="16" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary, #0f172a)">off'
      + 'ice.city — Precision vs Recall</text><text x="1236.7" y="44" font-size="12" font-weight="400" text-anchor='
      + '"middle" fill="var(--st-semantic-text-secondary, #475569)">Horvitz–Thompson weighted · eval · c1 · R[0.4'
      + '85, 0.499] P[0.755, 0.775]</text><line x1="553.71" y1="58" x2="553.71" y2="951" stroke="var(--st-semantic-bo'
      + 'rder-subtle, #e2e8f0)" stroke-width="1"/><text x="553.71" y="969" font-size="11" font-weight="400" text-anch'
      + 'or="middle" fill="var(--st-semantic-text-secondary, #475569)">0.49</text><line x1="78" y1="727.75" x2="1410"'
      + ' y2="727.75" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="731.75" fo'
      + 'nt-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.76</tex'
      + 't><line x1="78" y1="281.25" x2="1410" y2="281.25" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-'
      + 'width="1"/><text x="70" y="285.25" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semanti'
      + 'c-text-secondary, #475569)">0.77</text><rect x="78" y="58" width="1332" height="893" fill="none" stroke="var'
      + '(--st-semantic-border-strong, #94a3b8)" stroke-width="1"/><text x="744" y="995" font-size="13" font-weight="'
      + '700" text-anchor="middle" fill="var(--st-semantic-text-primary, #0f172a)">Recall (Horvitz–Thompson weighte'
      + 'd · eval)</text><text x="20" y="504.5" font-size="13" font-weight="700" text-anchor="middle" fill="var(--st-'
      + 'semantic-text-primary, #0f172a)" transform="rotate(-90 20 504.5)">Precision (Horvitz–Thompson weighted)</t'
      + 'ext><path d="M503.64 58 L598.78 169.35 L693.92 279.53 L789.07 388.57 L884.21 496.48 L979.35 603.29 L1074.5 7'
      + '09 L1169.64 813.63 L1264.78 917.2" fill="none" stroke="var(--st-semantic-text-muted, #64748b)" stroke-width='
      + '"1" stroke-dasharray="4 3" opacity="0.65"/><text x="1268.78" y="914.2" font-size="10" font-weight="400" text'
      + '-anchor="start" fill="var(--st-semantic-text-muted, #64748b)">F1=0.6</text><path d="M97.03 928.68 L97.03 928'
      + '.68 L97.03 928.68 L97.03 928.68 L115.11 940.28 L117.96 942.07 L120.81 940.28 L123.67 942.07 L126.52 940.28 L'
      + '129.38 942.07 L132.23 940.28 L112.25 942.07" fill="none" stroke="var(--st-semantic-data-category1, #4E79A7)"'
      + ' stroke-width="1.3" stroke-dasharray="4 2" opacity="0.8"/><g><rect x="104.9" y="935.78" width="9" height="9"'
      + ' fill="var(--st-semantic-surface-default, #ffffff)" stroke="var(--st-semantic-data-category5, #59A14F)" stro'
      + 'ke-width="1.9" stroke-dasharray="3.5 2"/><circle cx="109.4" cy="940.28" r="9" fill="none" stroke="var(--st-s'
      + 'emantic-text-primary, #0f172a)" stroke-width="2.4"/></g><circle cx="97.03" cy="928.68" r="5" fill="var(--st-'
      + 'semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><circ'
      + 'le cx="97.03" cy="928.68" r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-'
      + 'text-primary, #0f172a)" stroke-width="1"/><circle cx="97.03" cy="928.68" r="5" fill="var(--st-semantic-data-'
      + 'category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><circle cx="97.03" '
      + 'cy="928.68" r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, '
      + '#0f172a)" stroke-width="1"/><circle cx="112.25" cy="942.07" r="5" fill="var(--st-semantic-data-category1, #4'
      + 'E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><circle cx="115.11" cy="940.28" '
      + 'r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" st'
      + 'roke-width="1"/><circle cx="117.96" cy="942.07" r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stro'
      + 'ke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><circle cx="120.81" cy="940.28" r="5" fill="'
      + 'var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="'
      + '1"/><circle cx="123.67" cy="942.07" r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st'
      + '-semantic-text-primary, #0f172a)" stroke-width="1"/><circle cx="126.52" cy="940.28" r="5" fill="var(--st-sem'
      + 'antic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><circle '
      + 'cx="129.38" cy="942.07" r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-te'
      + 'xt-primary, #0f172a)" stroke-width="1"/><circle cx="132.23" cy="940.28" r="5" fill="var(--st-semantic-data-c'
      + 'ategory1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><polygon points="106'
      + '.54,934.57 108.53,939.34 113.68,939.75 109.75,943.11 110.95,948.14 106.54,945.45 102.13,948.14 103.33,943.11'
      + ' 99.41,939.75 104.56,939.34" fill="var(--st-semantic-feedback-error, #dc2626)" stroke="var(--st-semantic-tex'
      + 't-primary, #0f172a)" stroke-width="1"/><polyline points="97.03,928.68 1414,105 1424,105" fill="none" stroke='
      + '"var(--st-semantic-text-muted, #64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="136.5" font-siz'
      + 'e="90" font-weight="400" text-anchor="start"><tspan fill="var(--st-semantic-data-category1, #4E79A7)">T0</ts'
      + 'pan><tspan fill="var(--st-semantic-text-secondary, #475569)"> / </tspan><tspan fill="var(--st-semantic-data-'
      + 'category1, #4E79A7)">T1</tspan><tspan fill="var(--st-semantic-text-secondary, #475569)"> (+2 tied, see #1)</'
      + 'tspan></text><polyline points="106.54,942.07 1414,575 1424,575" fill="none" stroke="var(--st-semantic-text-m'
      + 'uted, #64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="606.5" font-size="90" font-weight="400" '
      + 'text-anchor="start" fill="var(--st-semantic-feedback-error, #dc2626)">C0</text><path d="M114.22 930.96 L119.'
      + '4 920.96" fill="none" stroke="var(--st-semantic-data-category5, #59A14F)" stroke-width="1"/><text x="121.4" '
      + 'y="907.46" font-size="90" font-weight="700" text-anchor="start" fill="var(--st-semantic-data-category5, #59A'
      + '14F)">C1</text><polyline points="112.25,942.07 1414,669 1424,669" fill="none" stroke="var(--st-semantic-text'
      + '-muted, #64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="700.5" font-size="90" font-weight="400'
      + '" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">C2</text><polyline points="115.11,94'
      + '0.28 1414,199 1424,199" fill="none" stroke="var(--st-semantic-text-muted, #64748b)" stroke-width="0.8" opaci'
      + 'ty="0.7"/><text x="1428" y="230.5" font-size="90" font-weight="400" text-anchor="start" fill="var(--st-seman'
      + 'tic-data-category1, #4E79A7)">C3</text><polyline points="117.96,942.07 1414,763 1424,763" fill="none" stroke'
      + '="var(--st-semantic-text-muted, #64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="794.5" font-si'
      + 'ze="90" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">C4</text><po'
      + 'lyline points="120.81,940.28 1414,293 1424,293" fill="none" stroke="var(--st-semantic-text-muted, #64748b)" '
      + 'stroke-width="0.8" opacity="0.7"/><text x="1428" y="324.5" font-size="90" font-weight="400" text-anchor="sta'
      + 'rt" fill="var(--st-semantic-data-category1, #4E79A7)">C5</text><polyline points="123.67,942.07 1414,857 1424'
      + ',857" fill="none" stroke="var(--st-semantic-text-muted, #64748b)" stroke-width="0.8" opacity="0.7"/><text x='
      + '"1428" y="888.5" font-size="90" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category1'
      + ', #4E79A7)">C6</text><polyline points="126.52,940.28 1414,387 1424,387" fill="none" stroke="var(--st-semanti'
      + 'c-text-muted, #64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="418.5" font-size="90" font-weigh'
      + 't="400" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">C7</text><path d="M135.81 938.'
      + '21 L217.71 889.07" fill="none" stroke="var(--st-semantic-data-category1, #4E79A7)" stroke-width="1"/><text x'
      + '="219.71" y="875.57" font-size="90" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-categ'
      + 'ory1, #4E79A7)">C8</text><polyline points="132.23,940.28 1414,481 1424,481" fill="none" stroke="var(--st-sem'
      + 'antic-text-muted, #64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="512.5" font-size="90" font-w'
      + 'eight="400" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">C9</text><circle cx="83" c'
      + 'y="1019" r="5" fill="var(--st-semantic-data-category5, #59A14F)" stroke="var(--st-semantic-text-primary, #0f'
      + '172a)" stroke-width="1"/><text x="93" y="1023" font-size="11.5" font-weight="400" text-anchor="start" fill="'
      + 'var(--st-semantic-text-primary, #0f172a)">Google</text><circle cx="158.26" cy="1019" r="5" fill="var(--st-se'
      + 'mantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x'
      + '="168.26" y="1023" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-prima'
      + 'ry, #0f172a)">OpenAI</text><circle cx="234.55" cy="1019" r="5" fill="var(--st-semantic-feedback-error, #dc26'
      + '26)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="244.55" y="1023" font-size'
      + '="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Cascades</text'
      + '><circle cx="83" cy="1041" r="4.5" fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semant'
      + 'ic-text-primary, #0f172a)" stroke-width="1"/><text x="93" y="1045" font-size="11.5" font-weight="400" text-a'
      + 'nchor="start" fill="var(--st-semantic-text-primary, #0f172a)">circle: gpt-6-astra</text><rect x="222.87" y="'
      + '1036.95" width="8.1" height="8.1" fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semanti'
      + 'c-text-primary, #0f172a)" stroke-width="1"/><text x="236.92" y="1045" font-size="11.5" font-weight="400" tex'
      + 't-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">square: gemini-4-argon</text><polygon point'
      + 's="400.04,1034.25 401.83,1038.54 406.46,1038.91 402.93,1041.94 404.01,1046.46 400.04,1044.04 396.07,1046.46 '
      + '397.15,1041.94 393.62,1038.91 398.25,1038.54" fill="var(--st-semantic-text-secondary, #475569)" stroke="var('
      + '--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="410.04" y="1045" font-size="11.5" font-weig'
      + 'ht="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">star: Cascade</text><circle cx='
      + '"514.98" cy="1041" r="4.5" fill="var(--st-semantic-surface-default, #ffffff)" stroke="var(--st-semantic-text'
      + '-secondary, #475569)" stroke-width="1.9" stroke-dasharray="3.5 2"/><text x="524.98" y="1045" font-size="11.5'
      + '" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Incomplete</text><ci'
      + 'rcle cx="612.55" cy="1041" r="4.5" fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semant'
      + 'ic-text-primary, #0f172a)" stroke-width="2.4"/><text x="622.55" y="1045" font-size="11.5" font-weight="400" '
      + 'text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Highlighted</text><path d="M706.27 1041 '
      + 'L718.27 1041" fill="none" stroke="var(--st-semantic-text-secondary, #475569)" stroke-width="1.3" stroke-dash'
      + 'array="4 2"/><text x="721.27" y="1045" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st'
      + '-semantic-text-primary, #0f172a)">Effort progression</text><path d="M853.98 1041 L865.98 1041" fill="none" s'
      + 'troke="var(--st-semantic-text-muted, #64748b)" stroke-width="1" stroke-dasharray="4 3"/><text x="868.98" y="'
      + '1045" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)"'
      + '>Iso-F1 (0.1-0.9)</text><text x="78" y="1067" font-size="11.5" font-weight="400" text-anchor="start" fill="v'
      + 'ar(--st-semantic-text-secondary, #475569)">Estimator: Horvitz–Thompson weighted · Partition: eval</text><t'
      + 'ext x="78" y="1085" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-seco'
      + 'ndary, #475569)">#1: T0 / T1 / T2 / T3</text><text x="78" y="1103" font-size="11.5" font-weight="400" text-a'
      + 'nchor="start" fill="var(--st-semantic-text-secondary, #475569)">Omitted (null precision/recall): NilB</text>'
      + '<text x="78" y="1121" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-se'
      + 'condary, #475569)">Out of viewport: OutB (R 0.1, P 0.2)</text></svg>';
    expect(bW.svg).toBe(expBW);
    const EXP_TIE_1 = [{
      id: 1, tag: "#1", names: ["T0", "T1", "T2", "T3"],
      items: ["T0", "T1", "T2", "T3"].map((text) => ({
        text, color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false,
      })),
      text: "#1: T0 / T1 / T2 / T3",
    }];
    const EXP_OVF_LABELS_A = [
      { clusterIndex: 0, x: 97.0285714285746, y: 928.6750000000025,
        color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
        displayText: "T0 / T1 (+2 tied, see #1)",
        parts: [
          { text: "T0", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false },
          { text: "T1", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false },
          { text: "T2", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false },
          { text: "T3", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false },
        ],
        tieCount: 4, tieFootnoteId: 1, tieNoteSuffix: " (+2 tied, see #1)", mode: "column",
        box: { x1: 1426, y1: 58,
          x2: 2461.4000000000005, y2: 152 },
        textX: 1428, textY: 136.5, distance: null, angleIndex: null,
        leader: null,
        columnPolyline: [[97.0285714285746,928.6750000000025],[1414,105],[1424,105]],
        svg: '<polyline points="97.03,928.68 1414,105 1424,105" fill="none" stroke="var(--st-semantic-text-muted, #6'
          + '4748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="136.5" font-size="90" font-weight="400" text'
          + '-anchor="start"><tspan fill="var(--st-semantic-data-category1, #4E79A7)">T0</tspan><tspan fill="var(--st'
          + '-semantic-text-secondary, #475569)"> / </tspan><tspan fill="var(--st-semantic-data-category1, #4E79A7)">'
          + 'T1</tspan><tspan fill="var(--st-semantic-text-secondary, #475569)"> (+2 tied, see #1)</tspan></text>',
      },
      { clusterIndex: 1, x: 106.54285714285925, y: 942.070000000001,
        color: "var(--st-semantic-feedback-error, #dc2626)", highlighted: false, radius: 7.5, priority: 1,
        displayText: "C0",
        parts: [{ text: "C0", color: "var(--st-semantic-feedback-error, #dc2626)", highlighted: false }],
        tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "column",
        box: { x1: 1426, y1: 528,
          x2: 1540.7, y2: 622 },
        textX: 1428, textY: 606.5, distance: null, angleIndex: null,
        leader: null,
        columnPolyline: [[106.54285714285925,942.070000000001],[1414,575],[1424,575]],
        svg: '<polyline points="106.54,942.07 1414,575 1424,575" fill="none" stroke="var(--st-semantic-text-muted, #'
          + '64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="606.5" font-size="90" font-weight="400" tex'
          + 't-anchor="start" fill="var(--st-semantic-feedback-error, #dc2626)">C0</text>',
      },
      { clusterIndex: 2, x: 109.39714285714254, y: 940.2839999999992,
        color: "var(--st-semantic-data-category5, #59A14F)", highlighted: true, radius: 9, priority: 2,
        displayText: "C1",
        parts: [{ text: "C1", color: "var(--st-semantic-data-category5, #59A14F)", highlighted: true }],
        tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
        box: { x1: 119.39714285714254, y1: 828.9634919243105,
          x2: 214.98114285714252, y2: 922.9634919243105 },
        textX: 121.39714285714254, textY: 907.4634919243105, distance: 11, angleIndex: 20,
        leader: { sx: 114.2236092940378, sy: 930.9590216228917,
          tx: 119.39714285714254, ty: 920.9634919243105, length: 21.75504613423639 },
        columnPolyline: null,
        svg: '<path d="M114.22 930.96 L119.4 920.96" fill="none" stroke="var(--st-semantic-data-category5, #59A14F)"'
          + ' stroke-width="1"/><text x="121.4" y="907.46" font-size="90" font-weight="700" text-anchor="start" fill='
          + '"var(--st-semantic-data-category5, #59A14F)">C1</text>',
      },
      { clusterIndex: 3, x: 112.2514285714311, y: 942.070000000001,
        color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
        displayText: "C2",
        parts: [{ text: "C2", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
        tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "column",
        box: { x1: 1426, y1: 622,
          x2: 1540.7, y2: 716 },
        textX: 1428, textY: 700.5, distance: null, angleIndex: null,
        leader: null,
        columnPolyline: [[112.2514285714311,942.070000000001],[1414,669],[1424,669]],
        svg: '<polyline points="112.25,942.07 1414,669 1424,669" fill="none" stroke="var(--st-semantic-text-muted, #'
          + '64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="700.5" font-size="90" font-weight="400" tex'
          + 't-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">C2</text>',
      },
      { clusterIndex: 4, x: 115.10571428571438, y: 940.2839999999992,
        color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
        displayText: "C3",
        parts: [{ text: "C3", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
        tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "column",
        box: { x1: 1426, y1: 152,
          x2: 1540.7, y2: 246 },
        textX: 1428, textY: 230.5, distance: null, angleIndex: null,
        leader: null,
        columnPolyline: [[115.10571428571438,940.2839999999992],[1414,199],[1424,199]],
        svg: '<polyline points="115.11,940.28 1414,199 1424,199" fill="none" stroke="var(--st-semantic-text-muted, #'
          + '64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="230.5" font-size="90" font-weight="400" tex'
          + 't-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">C3</text>',
      },
      { clusterIndex: 5, x: 117.96000000000296, y: 942.070000000001,
        color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
        displayText: "C4",
        parts: [{ text: "C4", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
        tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "column",
        box: { x1: 1426, y1: 716,
          x2: 1540.7, y2: 810 },
        textX: 1428, textY: 794.5, distance: null, angleIndex: null,
        leader: null,
        columnPolyline: [[117.96000000000296,942.070000000001],[1414,763],[1424,763]],
        svg: '<polyline points="117.96,942.07 1414,763 1424,763" fill="none" stroke="var(--st-semantic-text-muted, #'
          + '64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="794.5" font-size="90" font-weight="400" tex'
          + 't-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">C4</text>',
      },
    ];
    expect(bW.labelResult.labels.slice(0, 6)).toEqual(EXP_OVF_LABELS_A);
    const EXP_OVF_LABELS_B = [
      { clusterIndex: 6, x: 120.81428571428626, y: 940.2839999999992,
        color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
        displayText: "C5",
        parts: [{ text: "C5", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
        tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "column",
        box: { x1: 1426, y1: 246,
          x2: 1540.7, y2: 340 },
        textX: 1428, textY: 324.5, distance: null, angleIndex: null,
        leader: null,
        columnPolyline: [[120.81428571428626,940.2839999999992],[1414,293],[1424,293]],
        svg: '<polyline points="120.81,940.28 1414,293 1424,293" fill="none" stroke="var(--st-semantic-text-muted, #'
          + '64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="324.5" font-size="90" font-weight="400" tex'
          + 't-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">C5</text>',
      },
      { clusterIndex: 7, x: 123.66857142857481, y: 942.070000000001,
        color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
        displayText: "C6",
        parts: [{ text: "C6", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
        tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "column",
        box: { x1: 1426, y1: 810,
          x2: 1540.7, y2: 904 },
        textX: 1428, textY: 888.5, distance: null, angleIndex: null,
        leader: null,
        columnPolyline: [[123.66857142857481,942.070000000001],[1414,857],[1424,857]],
        svg: '<polyline points="123.67,942.07 1414,857 1424,857" fill="none" stroke="var(--st-semantic-text-muted, #'
          + '64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="888.5" font-size="90" font-weight="400" tex'
          + 't-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">C6</text>',
      },
      { clusterIndex: 8, x: 126.5228571428581, y: 940.2839999999992,
        color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
        displayText: "C7",
        parts: [{ text: "C7", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
        tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "column",
        box: { x1: 1426, y1: 340,
          x2: 1540.7, y2: 434 },
        textX: 1428, textY: 418.5, distance: null, angleIndex: null,
        leader: null,
        columnPolyline: [[126.5228571428581,940.2839999999992],[1414,387],[1424,387]],
        svg: '<polyline points="126.52,940.28 1414,387 1424,387" fill="none" stroke="var(--st-semantic-text-muted, #'
          + '64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="418.5" font-size="90" font-weight="400" tex'
          + 't-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">C7</text>',
      },
      { clusterIndex: 9, x: 129.37714285714665, y: 942.070000000001,
        color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
        displayText: "C8",
        parts: [{ text: "C8", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
        tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
        box: { x1: 217.71173404315937, y1: 797.070000000001,
          x2: 332.41173404315936, y2: 891.070000000001 },
        textX: 219.71173404315937, textY: 875.570000000001, distance: 96, angleIndex: 22,
        leader: { sx: 135.80836404116985, sy: 938.2113222365474,
          tx: 217.71173404315937, ty: 889.070000000001, length: 103.01456207740726 },
        columnPolyline: null,
        svg: '<path d="M135.81 938.21 L217.71 889.07" fill="none" stroke="var(--st-semantic-data-category1, #4E79A7)'
          + '" stroke-width="1"/><text x="219.71" y="875.57" font-size="90" font-weight="400" text-anchor="start" fil'
          + 'l="var(--st-semantic-data-category1, #4E79A7)">C8</text>',
      },
      { clusterIndex: 10, x: 132.23142857142994, y: 940.2839999999992,
        color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
        displayText: "C9",
        parts: [{ text: "C9", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
        tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "column",
        box: { x1: 1426, y1: 434,
          x2: 1540.7, y2: 528 },
        textX: 1428, textY: 512.5, distance: null, angleIndex: null,
        leader: null,
        columnPolyline: [[132.23142857142994,940.2839999999992],[1414,481],[1424,481]],
        svg: '<polyline points="132.23,940.28 1414,481 1424,481" fill="none" stroke="var(--st-semantic-text-muted, #'
          + '64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="512.5" font-size="90" font-weight="400" tex'
          + 't-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">C9</text>',
      },
    ];
    const EXP_LABELS_OVF = {
      labels: [...EXP_OVF_LABELS_A, ...EXP_OVF_LABELS_B],
      tieFootnotes: EXP_TIE_1,
      plotHeight: 893, rightMargin: 1063.4000000000003, columnX: 1428,
      totalWidth: 2473.4000000000005, fallbackCount: 9, labelOverlaps: 0, markerOverlaps: 0,
      svg: '<polyline points="97.03,928.68 1414,105 1424,105" fill="none" stroke="var(--st-semantic-text-muted, #647'
        + '48b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="136.5" font-size="90" font-weight="400" text-anc'
        + 'hor="start"><tspan fill="var(--st-semantic-data-category1, #4E79A7)">T0</tspan><tspan fill="var(--st-seman'
        + 'tic-text-secondary, #475569)"> / </tspan><tspan fill="var(--st-semantic-data-category1, #4E79A7)">T1</tspa'
        + 'n><tspan fill="var(--st-semantic-text-secondary, #475569)"> (+2 tied, see #1)</tspan></text><polyline poin'
        + 'ts="106.54,942.07 1414,575 1424,575" fill="none" stroke="var(--st-semantic-text-muted, #64748b)" stroke-wi'
        + 'dth="0.8" opacity="0.7"/><text x="1428" y="606.5" font-size="90" font-weight="400" text-anchor="start" fil'
        + 'l="var(--st-semantic-feedback-error, #dc2626)">C0</text><path d="M114.22 930.96 L119.4 920.96" fill="none"'
        + ' stroke="var(--st-semantic-data-category5, #59A14F)" stroke-width="1"/><text x="121.4" y="907.46" font-siz'
        + 'e="90" font-weight="700" text-anchor="start" fill="var(--st-semantic-data-category5, #59A14F)">C1</text><p'
        + 'olyline points="112.25,942.07 1414,669 1424,669" fill="none" stroke="var(--st-semantic-text-muted, #64748b'
        + ')" stroke-width="0.8" opacity="0.7"/><text x="1428" y="700.5" font-size="90" font-weight="400" text-anchor'
        + '="start" fill="var(--st-semantic-data-category1, #4E79A7)">C2</text><polyline points="115.11,940.28 1414,1'
        + '99 1424,199" fill="none" stroke="var(--st-semantic-text-muted, #64748b)" stroke-width="0.8" opacity="0.7"/'
        + '><text x="1428" y="230.5" font-size="90" font-weight="400" text-anchor="start" fill="var(--st-semantic-dat'
        + 'a-category1, #4E79A7)">C3</text><polyline points="117.96,942.07 1414,763 1424,763" fill="none" stroke="var'
        + '(--st-semantic-text-muted, #64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="794.5" font-size='
        + '"90" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">C4</text><pol'
        + 'yline points="120.81,940.28 1414,293 1424,293" fill="none" stroke="var(--st-semantic-text-muted, #64748b)"'
        + ' stroke-width="0.8" opacity="0.7"/><text x="1428" y="324.5" font-size="90" font-weight="400" text-anchor="'
        + 'start" fill="var(--st-semantic-data-category1, #4E79A7)">C5</text><polyline points="123.67,942.07 1414,857'
        + ' 1424,857" fill="none" stroke="var(--st-semantic-text-muted, #64748b)" stroke-width="0.8" opacity="0.7"/><'
        + 'text x="1428" y="888.5" font-size="90" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-'
        + 'category1, #4E79A7)">C6</text><polyline points="126.52,940.28 1414,387 1424,387" fill="none" stroke="var(-'
        + '-st-semantic-text-muted, #64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="418.5" font-size="9'
        + '0" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">C7</text><path '
        + 'd="M135.81 938.21 L217.71 889.07" fill="none" stroke="var(--st-semantic-data-category1, #4E79A7)" stroke-w'
        + 'idth="1"/><text x="219.71" y="875.57" font-size="90" font-weight="400" text-anchor="start" fill="var(--st-'
        + 'semantic-data-category1, #4E79A7)">C8</text><polyline points="132.23,940.28 1414,481 1424,481" fill="none"'
        + ' stroke="var(--st-semantic-text-muted, #64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="512.5'
        + '" font-size="90" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">C'
        + '9</text>',
    };
    expect(bW.labelResult).toEqual(EXP_LABELS_OVF);
    const bU = renderPrecisionRecallChart({
      results: { ...mkSpec(false), campaignId: "c1" }, field: "office.city",
      viewport: "0.485,0.499,0.755,0.775", fontSize: 90,
    });
    const expBU = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2473.4 1147" width="2473.4" height="1147" rol'
      + 'e="img" aria-labelledby="fig-office-city-pr-title" aria-describedby="fig-office-city-pr-desc" font-family="v'
      + "ar(--st-font-sans, Inter, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'DejaVu Sans', sans-seri"
      + 'f)"><title id="fig-office-city-pr-title">office.city — Precision vs Recall</title><desc id="fig-office-cit'
      + 'y-pr-desc">office.city — Precision vs Recall (Unweighted sample, eval): 14 plotted, 1 null, 1 out of viewp'
      + 'ort.</desc>'
      + `<style>${SVG_THEME_CSS}</style>`
      + '<rect width="2473.4" height="1147" fill="var(--st-semantic-surface-default, #ffffff)"/><text x="1236.7" y="2'
      + '4" font-size="16" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary, #0f172a)">off'
      + 'ice.city — Precision vs Recall</text><text x="1236.7" y="44" font-size="12" font-weight="400" text-anchor='
      + '"middle" fill="var(--st-semantic-text-secondary, #475569)">Unweighted sample · eval · c1 · R[0.485, 0.499]'
      + ' P[0.755, 0.775]</text><line x1="553.71" y1="58" x2="553.71" y2="951" stroke="var(--st-semantic-border-subtl'
      + 'e, #e2e8f0)" stroke-width="1"/><text x="553.71" y="969" font-size="11" font-weight="400" text-anchor="middle'
      + '" fill="var(--st-semantic-text-secondary, #475569)">0.49</text><line x1="78" y1="727.75" x2="1410" y2="727.7'
      + '5" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="731.75" font-size="1'
      + '1" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.76</text><line x1'
      + '="78" y1="281.25" x2="1410" y2="281.25" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/'
      + '><text x="70" y="285.25" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-sec'
      + 'ondary, #475569)">0.77</text><rect x="78" y="58" width="1332" height="893" fill="none" stroke="var(--st-sema'
      + 'ntic-border-strong, #94a3b8)" stroke-width="1"/><text x="744" y="995" font-size="13" font-weight="700" text-'
      + 'anchor="middle" fill="var(--st-semantic-text-primary, #0f172a)">Recall (Unweighted sample · eval)</text><tex'
      + 't x="20" y="504.5" font-size="13" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primar'
      + 'y, #0f172a)" transform="rotate(-90 20 504.5)">Precision (Unweighted sample)</text><path d="M503.64 58 L598.7'
      + '8 169.35 L693.92 279.53 L789.07 388.57 L884.21 496.48 L979.35 603.29 L1074.5 709 L1169.64 813.63 L1264.78 91'
      + '7.2" fill="none" stroke="var(--st-semantic-text-muted, #64748b)" stroke-width="1" stroke-dasharray="4 3" opa'
      + 'city="0.65"/><text x="1268.78" y="914.2" font-size="10" font-weight="400" text-anchor="start" fill="var(--st'
      + '-semantic-text-muted, #64748b)">F1=0.6</text><path d="M97.03 928.68 L97.03 928.68 L97.03 928.68 L97.03 928.6'
      + '8 L115.11 940.28 L117.96 942.07 L120.81 940.28 L123.67 942.07 L126.52 940.28 L129.38 942.07 L132.23 940.28 L'
      + '112.25 942.07" fill="none" stroke="var(--st-semantic-data-category1, #4E79A7)" stroke-width="1.3" stroke-das'
      + 'harray="4 2" opacity="0.8"/><g><rect x="104.9" y="935.78" width="9" height="9" fill="var(--st-semantic-surfa'
      + 'ce-default, #ffffff)" stroke="var(--st-semantic-data-category5, #59A14F)" stroke-width="1.9" stroke-dasharra'
      + 'y="3.5 2"/><circle cx="109.4" cy="940.28" r="9" fill="none" stroke="var(--st-semantic-text-primary, #0f172a)'
      + '" stroke-width="2.4"/></g><circle cx="97.03" cy="928.68" r="5" fill="var(--st-semantic-data-category1, #4E79'
      + 'A7)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><circle cx="97.03" cy="928.68" r="5'
      + '" fill="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke'
      + '-width="1"/><circle cx="97.03" cy="928.68" r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stroke="v'
      + 'ar(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><circle cx="97.03" cy="928.68" r="5" fill="var(--'
      + 'st-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><c'
      + 'ircle cx="112.25" cy="942.07" r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-seman'
      + 'tic-text-primary, #0f172a)" stroke-width="1"/><circle cx="115.11" cy="940.28" r="5" fill="var(--st-semantic-'
      + 'data-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><circle cx="11'
      + '7.96" cy="942.07" r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-pri'
      + 'mary, #0f172a)" stroke-width="1"/><circle cx="120.81" cy="940.28" r="5" fill="var(--st-semantic-data-categor'
      + 'y1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><circle cx="123.67" cy="94'
      + '2.07" r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172'
      + 'a)" stroke-width="1"/><circle cx="126.52" cy="940.28" r="5" fill="var(--st-semantic-data-category1, #4E79A7)'
      + '" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><circle cx="129.38" cy="942.07" r="5" '
      + 'fill="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-w'
      + 'idth="1"/><circle cx="132.23" cy="940.28" r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stroke="va'
      + 'r(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><polygon points="106.54,934.57 108.53,939.34 113.6'
      + '8,939.75 109.75,943.11 110.95,948.14 106.54,945.45 102.13,948.14 103.33,943.11 99.41,939.75 104.56,939.34" f'
      + 'ill="var(--st-semantic-feedback-error, #dc2626)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-wi'
      + 'dth="1"/><polyline points="97.03,928.68 1414,105 1424,105" fill="none" stroke="var(--st-semantic-text-muted,'
      + ' #64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="136.5" font-size="90" font-weight="400" text-'
      + 'anchor="start"><tspan fill="var(--st-semantic-data-category1, #4E79A7)">T0</tspan><tspan fill="var(--st-sema'
      + 'ntic-text-secondary, #475569)"> / </tspan><tspan fill="var(--st-semantic-data-category1, #4E79A7)">T1</tspan'
      + '><tspan fill="var(--st-semantic-text-secondary, #475569)"> (+2 tied, see #1)</tspan></text><polyline points='
      + '"106.54,942.07 1414,575 1424,575" fill="none" stroke="var(--st-semantic-text-muted, #64748b)" stroke-width="'
      + '0.8" opacity="0.7"/><text x="1428" y="606.5" font-size="90" font-weight="400" text-anchor="start" fill="var('
      + '--st-semantic-feedback-error, #dc2626)">C0</text><path d="M114.22 930.96 L119.4 920.96" fill="none" stroke="'
      + 'var(--st-semantic-data-category5, #59A14F)" stroke-width="1"/><text x="121.4" y="907.46" font-size="90" font'
      + '-weight="700" text-anchor="start" fill="var(--st-semantic-data-category5, #59A14F)">C1</text><polyline point'
      + 's="112.25,942.07 1414,669 1424,669" fill="none" stroke="var(--st-semantic-text-muted, #64748b)" stroke-width'
      + '="0.8" opacity="0.7"/><text x="1428" y="700.5" font-size="90" font-weight="400" text-anchor="start" fill="va'
      + 'r(--st-semantic-data-category1, #4E79A7)">C2</text><polyline points="115.11,940.28 1414,199 1424,199" fill="'
      + 'none" stroke="var(--st-semantic-text-muted, #64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="23'
      + '0.5" font-size="90" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">'
      + 'C3</text><polyline points="117.96,942.07 1414,763 1424,763" fill="none" stroke="var(--st-semantic-text-muted'
      + ', #64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="794.5" font-size="90" font-weight="400" text'
      + '-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">C4</text><polyline points="120.81,940.28 1'
      + '414,293 1424,293" fill="none" stroke="var(--st-semantic-text-muted, #64748b)" stroke-width="0.8" opacity="0.'
      + '7"/><text x="1428" y="324.5" font-size="90" font-weight="400" text-anchor="start" fill="var(--st-semantic-da'
      + 'ta-category1, #4E79A7)">C5</text><polyline points="123.67,942.07 1414,857 1424,857" fill="none" stroke="var('
      + '--st-semantic-text-muted, #64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="888.5" font-size="90'
      + '" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">C6</text><polyline'
      + ' points="126.52,940.28 1414,387 1424,387" fill="none" stroke="var(--st-semantic-text-muted, #64748b)" stroke'
      + '-width="0.8" opacity="0.7"/><text x="1428" y="418.5" font-size="90" font-weight="400" text-anchor="start" fi'
      + 'll="var(--st-semantic-data-category1, #4E79A7)">C7</text><path d="M135.81 938.21 L217.71 889.07" fill="none"'
      + ' stroke="var(--st-semantic-data-category1, #4E79A7)" stroke-width="1"/><text x="219.71" y="875.57" font-size'
      + '="90" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">C8</text><poly'
      + 'line points="132.23,940.28 1414,481 1424,481" fill="none" stroke="var(--st-semantic-text-muted, #64748b)" st'
      + 'roke-width="0.8" opacity="0.7"/><text x="1428" y="512.5" font-size="90" font-weight="400" text-anchor="start'
      + '" fill="var(--st-semantic-data-category1, #4E79A7)">C9</text><circle cx="83" cy="1019" r="5" fill="var(--st-'
      + 'semantic-data-category5, #59A14F)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text'
      + ' x="93" y="1023" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary'
      + ', #0f172a)">Google</text><circle cx="158.26" cy="1019" r="5" fill="var(--st-semantic-data-category1, #4E79A7'
      + ')" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="168.26" y="1023" font-size="'
      + '11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">OpenAI</text><ci'
      + 'rcle cx="234.55" cy="1019" r="5" fill="var(--st-semantic-feedback-error, #dc2626)" stroke="var(--st-semantic'
      + '-text-primary, #0f172a)" stroke-width="1"/><text x="244.55" y="1023" font-size="11.5" font-weight="400" text'
      + '-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Cascades</text><circle cx="83" cy="1041" r="'
      + '4.5" fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a)" str'
      + 'oke-width="1"/><text x="93" y="1045" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-s'
      + 'emantic-text-primary, #0f172a)">circle: gpt-6-astra</text><rect x="222.87" y="1036.95" width="8.1" height="8'
      + '.1" fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a)" stro'
      + 'ke-width="1"/><text x="236.92" y="1045" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--s'
      + 't-semantic-text-primary, #0f172a)">square: gemini-4-argon</text><polygon points="400.04,1034.25 401.83,1038.'
      + '54 406.46,1038.91 402.93,1041.94 404.01,1046.46 400.04,1044.04 396.07,1046.46 397.15,1041.94 393.62,1038.91 '
      + '398.25,1038.54" fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0'
      + 'f172a)" stroke-width="1"/><text x="410.04" y="1045" font-size="11.5" font-weight="400" text-anchor="start" f'
      + 'ill="var(--st-semantic-text-primary, #0f172a)">star: Cascade</text><circle cx="514.98" cy="1041" r="4.5" fil'
      + 'l="var(--st-semantic-surface-default, #ffffff)" stroke="var(--st-semantic-text-secondary, #475569)" stroke-w'
      + 'idth="1.9" stroke-dasharray="3.5 2"/><text x="524.98" y="1045" font-size="11.5" font-weight="400" text-ancho'
      + 'r="start" fill="var(--st-semantic-text-primary, #0f172a)">Incomplete</text><circle cx="612.55" cy="1041" r="'
      + '4.5" fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a)" str'
      + 'oke-width="2.4"/><text x="622.55" y="1045" font-size="11.5" font-weight="400" text-anchor="start" fill="var('
      + '--st-semantic-text-primary, #0f172a)">Highlighted</text><path d="M706.27 1041 L718.27 1041" fill="none" stro'
      + 'ke="var(--st-semantic-text-secondary, #475569)" stroke-width="1.3" stroke-dasharray="4 2"/><text x="721.27" '
      + 'y="1045" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172'
      + 'a)">Effort progression</text><path d="M853.98 1041 L865.98 1041" fill="none" stroke="var(--st-semantic-text-'
      + 'muted, #64748b)" stroke-width="1" stroke-dasharray="4 3"/><text x="868.98" y="1045" font-size="11.5" font-we'
      + 'ight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Iso-F1 (0.1-0.9)</text><text '
      + 'x="78" y="1067" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondar'
      + 'y, #475569)">Estimator: Unweighted sample · Partition: eval</text><text x="78" y="1085" font-size="11.5" fon'
      + 't-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">#1: T0 / T1 / T2 / T3</'
      + 'text><text x="78" y="1103" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-te'
      + 'xt-secondary, #475569)">Omitted (null precision/recall): NilB</text><text x="78" y="1121" font-size="11.5" f'
      + 'ont-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">Out of viewport: OutB'
      + ' (R 0.1, P 0.2)</text></svg>';
    expect(bU.svg).toBe(expBU);
    const EXP_ISO_OVF = [
      { f1: 0.6, rStart: 0.4894736842105262, rEnd: 0.499,
        segments: [[
          { r: 0.4894736842105262, p: 0.775, x: 503.63909774435336, y: 58 },
          { r: 0.49047368421052623, p: 0.7725062171870684, x: 598.7819548872105, y: 169.34740259739885 },
          { r: 0.49147368421052623, p: 0.770038482682793, x: 693.9248120300676, y: 279.53174821329526 },
          { r: 0.49247368421052623, p: 0.7675963904840034, x: 789.0676691729249, y: 388.5711648892484 },
          { r: 0.49347368421052623, p: 0.7651795429815018, x: 884.210526315782, y: 496.4834058759446 },
          { r: 0.49447368421052623, p: 0.7627875507442491, x: 979.3533834586392, y: 603.2858592692787 },
          { r: 0.49547368421052623, p: 0.7604200323101777, x: 1074.4962406014963, y: 708.9955573505642 },
          { r: 0.49647368421052623, p: 0.7580766139833915, x: 1169.6390977443534, y: 813.6291856415678 },
          { r: 0.49747368421052623, p: 0.7557569296375268, x: 1264.7819548872105, y: 917.2030916844272 },
        ]],
        labelPos: { x: 1268.7819548872105, y: 914.2030916844272, text: "F1=0.6", anchor: "start" as const },
        pathData: 'M503.64 58 L598.78 169.35 L693.92 279.53 L789.07 388.57 L884.21 496.48 L979.35 603.29 L1074.5 709 '
          + 'L1169.64 813.63 L1264.78 917.2',
      },
    ];
    const EXP_OVF_ARM_ROWS = [
      [0, 0.4852, 0.7555, 0.5909061013943742, 97.0285714285746, 928.6750000000025,
        "var(--st-semantic-data-category1, #4E79A7)", "circle", "api_filled", "low"],
      [1, 0.4852, 0.7555, 0.5909061013943742, 97.0285714285746, 928.6750000000025,
        "var(--st-semantic-data-category1, #4E79A7)", "circle", "api_filled", "low"],
      [2, 0.4852, 0.7555, 0.5909061013943742, 97.0285714285746, 928.6750000000025,
        "var(--st-semantic-data-category1, #4E79A7)", "circle", "api_filled", "low"],
      [3, 0.4852, 0.7555, 0.5909061013943742, 97.0285714285746, 928.6750000000025,
        "var(--st-semantic-data-category1, #4E79A7)", "circle", "api_filled", "low"],
      [4, 0.4853, 0.7552, 0.5908884482063684, 106.54285714285925, 942.070000000001,
        "var(--st-semantic-feedback-error, #dc2626)", "star", "api_filled", "cascade"],
      [5, 0.48533, 0.75524, 0.5909229292986289, 109.39714285714254, 940.2839999999992,
        "var(--st-semantic-data-category5, #59A14F)", "square", "incomplete_hollow_dashed", "low"],
      [6, 0.48536, 0.7552, 0.5909329206164958, 112.2514285714311, 942.070000000001,
        "var(--st-semantic-data-category1, #4E79A7)", "circle", "api_filled", "high"],
      [7, 0.48539, 0.75524, 0.5909674014009012, 115.10571428571438, 940.2839999999992,
        "var(--st-semantic-data-category1, #4E79A7)", "circle", "api_filled", "low"],
      [8, 0.48542, 0.7552, 0.5909773887249923, 117.96000000000296, 942.070000000001,
        "var(--st-semantic-data-category1, #4E79A7)", "circle", "api_filled", "low"],
      [9, 0.48545, 0.75524, 0.5910118692018151, 120.81428571428626, 940.2839999999992,
        "var(--st-semantic-data-category1, #4E79A7)", "circle", "api_filled", "low"],
      [10, 0.48548, 0.7552, 0.5910218525324822, 123.66857142857481, 942.070000000001,
        "var(--st-semantic-data-category1, #4E79A7)", "circle", "api_filled", "low"],
      [11, 0.48551, 0.75524, 0.5910563327019948, 126.5228571428581, 940.2839999999992,
        "var(--st-semantic-data-category1, #4E79A7)", "circle", "api_filled", "low"],
      [12, 0.48554, 0.7552, 0.5910663120395893, 129.37714285714665, 942.070000000001,
        "var(--st-semantic-data-category1, #4E79A7)", "circle", "api_filled", "low"],
      [13, 0.48557, 0.75524, 0.591100791902064, 132.23142857142994, 940.2839999999992,
        "var(--st-semantic-data-category1, #4E79A7)", "circle", "api_filled", "low"],
    ] as const;
    const bWRecs = mkSpec(true).records;
    const bURecs = mkSpec(false).records;
    expect(bW).toEqual({
      svg: expBW, slug: "office-city", field: "office.city", estimator: "weighted",
      width: 2473.4, height: 1147, plotHeight: 893,
      bounds: { xMin: 0.485, xMax: 0.499, yMin: 0.755, yMax: 0.775, explicit: true },
      isoCurves: EXP_ISO_OVF, plottedArms: mapExpArms(bWRecs, EXP_OVF_ARM_ROWS),
      nullMetricArms: [bWRecs[15]!], outOfViewportArms: [bWRecs[14]!],
      labelResult: EXP_LABELS_OVF, legendFootnotes: EXP_TIE_1,
      legendNotes: ["Estimator: Horvitz–Thompson weighted · Partition: eval", "#1: T0 / T1 / T2 / T3",
        "Omitted (null precision/recall): NilB", "Out of viewport: OutB (R 0.1, P 0.2)"],
    });
    expect(bU).toEqual({
      svg: expBU, slug: "office-city", field: "office.city", estimator: "unweighted",
      width: 2473.4, height: 1147, plotHeight: 893,
      bounds: { xMin: 0.485, xMax: 0.499, yMin: 0.755, yMax: 0.775, explicit: true },
      isoCurves: EXP_ISO_OVF, plottedArms: mapExpArms(bURecs, EXP_OVF_ARM_ROWS),
      nullMetricArms: [bURecs[15]!], outOfViewportArms: [bURecs[14]!],
      labelResult: EXP_LABELS_OVF, legendFootnotes: EXP_TIE_1,
      legendNotes: ["Estimator: Unweighted sample · Partition: eval", "#1: T0 / T1 / T2 / T3",
        "Omitted (null precision/recall): NilB", "Out of viewport: OutB (R 0.1, P 0.2)"],
    });
  });
});

describe("BD-8 tree-18: barrel surface, 2x2 copy matrix and Check 6/8 defaults", () => {
  it("exports full chart-pr barrel, 4-cell estimator x language matrix and default/non-default options", async () => {
    const chartPr = await import("../src/bench-dossier/chart-pr.js");
    expect(Object.keys(chartPr).sort()).toEqual([
      "ISO_F1_ASYMPTOTE_EPS", "ISO_F1_LEVELS", "ISO_F1_STEP", "PR_AUTO_PADDING", "PR_BOUNDS_MAX", "PR_BOUNDS_MIN",
      "PR_DEFAULT_LAYOUT", "PR_LABEL_FONT_SIZE", "PR_LANGUAGES", "PR_MARKER_SIZE", "PrecisionRecallChartError",
      "armLayerRank", "buildIsoF1Curves", "buildPrCopy", "buildPrPlotScene", "buildPrTicks", "clipCurveSamples",
      "collectProviderSwatches", "collectShapeAndStateSwatches", "computePrecisionRecallBounds",
      "createPrCoordinateMappers", "extractFieldRecords", "failPr", "parsePrecisionRecallInput",
      "parsePrecisionRecallViewport", "prArmClearanceRadius", "renderEffortSeries", "renderPrAxesAndIso",
      "renderPrLegend", "renderPrecisionRecallChart", "wrapLegendLine",
    ]);
    expect([
      chartPr.ISO_F1_LEVELS, chartPr.PrecisionRecallChartError, chartPr.extractFieldRecords,
      chartPr.parsePrecisionRecallViewport, chartPr.buildIsoF1Curves, chartPr.buildPrTicks,
      chartPr.collectProviderSwatches, chartPr.renderPrLegend, chartPr.buildPrCopy,
      chartPr.buildPrPlotScene, chartPr.renderPrecisionRecallChart,
    ]).toEqual([
      ISO_F1_LEVELS, PrecisionRecallChartError, extractFieldRecords,
      parsePrecisionRecallViewport, buildIsoF1Curves, buildPrTicks,
      collectProviderSwatches, renderPrLegend, buildPrCopy,
      buildPrPlotScene, renderPrecisionRecallChart,
    ]);
    expect(buildPrCopy({
      fieldDisplay: "municipalité", estimator: "weighted", partition: "eval", goldenLabel: "pass1",
      campaignId: "lotb", bounds: { xMin: 0.2, xMax: 0.8, yMin: 0.3, yMax: 0.9, explicit: true },
      customTitle: null, language: "fr", plottedCount: 5, nullCount: 1, outCount: 2,
    })).toEqual({
      estimatorLabel: "Pondéré Horvitz–Thompson", partitionTag: "eval [pass1]",
      title: "municipalité — Précision et rappel",
      subtitle: "Pondéré Horvitz–Thompson · eval [pass1] · lotb · R[0.2, 0.8] P[0.3, 0.9]",
      xTitle: "Rappel (Pondéré Horvitz–Thompson · eval [pass1])",
      yTitle: "Précision (Pondéré Horvitz–Thompson)",
      description: "municipalité — Précision et rappel (Pondéré Horvitz–Thompson, eval [pass1]) :"
        + " 5 tracés, 1 nuls, 2 hors cadre.",
    });
    expect(buildPrCopy({
      fieldDisplay: "office city", estimator: "unweighted", partition: "sealed",
      campaignId: "lotb", bounds: { xMin: -0.02, xMax: 1.02, yMin: -0.02, yMax: 1.02, explicit: false },
      customTitle: "Custom EN", language: "en", plottedCount: 3, nullCount: 0, outCount: 0,
    })).toEqual({
      estimatorLabel: "Unweighted sample", partitionTag: "sealed", title: "Custom EN",
      subtitle: "Unweighted sample · sealed · lotb",
      xTitle: "Recall (Unweighted sample · sealed)", yTitle: "Precision (Unweighted sample)",
      description: "Custom EN (Unweighted sample, sealed): 3 plotted, 0 null, 0 out of viewport.",
    });
    const zoomed = { xMin: 0.2, xMax: 0.8, yMin: 0.4, yMax: 0.8, explicit: true };
    const uCurves = buildIsoF1Curves(zoomed, undefined);
    expect([uCurves.map((c) => c.f1), uCurves[1]?.rStart, uCurves[1]?.rEnd, uCurves[1]?.segments[0]?.length,
      uCurves[1]?.segments[0]?.[0], uCurves[1]?.segments[0]?.[133], uCurves[1]?.labelPos]).toEqual([
      [0.3, 0.4, 0.5, 0.6, 0.7], 0.32 / 1.2, 0.8, 134,
      { r: 0.32 / 1.2, p: 0.8, x: 225.99999999999994, y: 58 },
      { r: 0.39966666666666667, p: 0.40033388981636064, x: 521.26, y: 817.3656093489149 },
      { x: 525.26, y: 814, text: "F1=0.4", anchor: "start" },
    ]);
    const customLayout = { ml: 40, mt: 30, baseIw: 600, baseIh: 400, baseMr: 20 };
    const cF4 = buildIsoF1Curves(zoomed, customLayout)[1]!;
    expect([cF4.rStart, cF4.rEnd, cF4.segments[0]!.length, cF4.segments[0]![0], cF4.segments[0]![133],
      cF4.labelPos]).toEqual([
      0.26666666666666666, 0.8, 134, { r: 0.26666666666666666, p: 0.8, x: 106.66666666666664, y: 30 },
      { r: 0.39966666666666667, p: 0.40033388981636064, x: 239.66666666666663, y: 429.6661101836394 },
      { x: 243.66666666666663, y: 426, text: "F1=0.4", anchor: "start" },
    ]);
    const cShort = buildIsoF1Curves({ xMin: 0.2, xMax: 0.273, yMin: 0.4, yMax: 0.8, explicit: true }, customLayout)[1]!;
    expect([cShort.labelPos, cShort.pathData]).toEqual([
      { x: 636, y: 79.05479452054794, text: "F1=0.4", anchor: "end" },
      "M587.95 30 L596.16 38.87 L604.38 47.48 L612.6 55.84 L620.82 63.96 L629.04 71.86 L637.26 79.54 L640 82.05",
    ]);
    expect(buildIsoF1Curves({ xMin: 0.2, xMax: 0.268, yMin: 0, yMax: 0.8, explicit: true }, customLayout)[3]?.labelPos)
      .toEqual({ x: 636, y: 42, text: "F1=0.4", anchor: "end" });
    const ticks25 = [
      { value: 0, label: "0.00" }, { value: 0.25, label: "0.25" }, { value: 0.5, label: "0.50" },
      { value: 0.75, label: "0.75" }, { value: 1, label: "1.00" },
    ];
    expect(buildPrTicks(0, 2.5)).toEqual(ticks25);
    expect(buildPrTicks(0, 3)).toEqual(ticks25);
    expect(buildPrTicks(-0.02, 1.02)).toEqual([
      { value: 0, label: "0.0" }, { value: 0.1, label: "0.1" }, { value: 0.2, label: "0.2" },
      { value: 0.3, label: "0.3" }, { value: 0.4, label: "0.4" }, { value: 0.5, label: "0.5" },
      { value: 0.6, label: "0.6" }, { value: 0.7, label: "0.7" }, { value: 0.8, label: "0.8" },
      { value: 0.9, label: "0.9" }, { value: 1, label: "1.0" },
    ]);
    const a1 = makePrRecord({ armId: "a1", provider: " OpenAI ", model: "gpt-6-astra" });
    const a2 = makePrRecord({ armId: "a2", provider: "openai", model: "gpt-5.6-sol" });
    const z1 = makePrRecord({ armId: "z1", provider: "Zhipu", model: "zai-glm-5.3" });
    const z2 = makePrRecord({ armId: "z2", provider: "zai", model: "zai-glm-5.3" });
    const g1 = makePrRecord({ armId: "g1", provider: "Google", model: "gemini-4-argon" });
    const c1 = makePrRecord({ armId: "c1", provider: "Cascades", model: "cp", isCascade: true });
    expect(collectProviderSwatches([c1, a1, a2, z1, z2, g1]).map((it) => it.label))
      .toEqual(["Google", "OpenAI", "Zhipu", "Cascades"]);
    expect(collectProviderSwatches([a2, a1]).map((it) => it.label)).toEqual(["openai"]);
    const sceneRes = makeOrchResults(true);
    const scenePrimary = sceneRes.records.filter((r) => r.field === "office.city");
    const sceneInVp = scenePrimary.filter((r) => r.recall !== null && r.recall >= 0.485);
    expect(buildPrPlotScene(scenePrimary, sceneInVp, { xMin: 0.485, xMax: 0.499, yMin: 0.755, yMax: 0.775,
      explicit: true }, 13).plottedArms.map((a) => a.f1)).toEqual([
      0.5989915645392329, 0.5960414342629483, 0.5941163257119936, 0.5991394016549968, 0.5992871917263325,
    ]);
  });
});

describe("BD-8 tree-19: negatives on every viewport key, input field and non-zero record index", () => {
  it("refuses every viewport key, nested input field and non-zero records[1] mismatch symmetrically", () => {
    for (const bad of [",1,0,1", "0, ,0,1", "0,1, ,1", "0,1,0,", "NaN,1,0,1", "0,NaN,0,1", "0,1,Infinity,1",
      "0,1,0,-Infinity"]) {
      expect(catchCode(() => parsePrecisionRecallViewport(bad)))
        .toEqual(["PrecisionRecallChartError", "BAD_VIEWPORT", "$.viewport"]);
    }
    const validVp = { rMin: 0, rMax: 1, pMin: 0, pMax: 1 };
    for (const key of ["rMin", "rMax", "pMin", "pMax"] as const) {
      const missing = { ...validVp };
      delete (missing as Record<string, unknown>)[key];
      expect(catchCode(() => parsePrecisionRecallViewport(missing)))
        .toEqual(["BenchResultsValidationError", "MISSING_KEY", `$.viewport.${key}`]);
      for (const badVal of [undefined, null, "unknown"]) {
        expect(catchCode(() => parsePrecisionRecallViewport({ ...validVp, [key]: badVal })))
          .toEqual(["BenchResultsValidationError", "WRONG_TYPE", `$.viewport.${key}`]);
      }
      for (const nonFin of [Number.NaN, Number.POSITIVE_INFINITY]) {
        expect(catchCode(() => parsePrecisionRecallViewport({ ...validVp, [key]: nonFin })))
          .toEqual(["BenchResultsValidationError", "NON_FINITE", `$.viewport.${key}`]);
      }
      for (const oob of [-0.021, 1.021]) {
        expect(catchCode(() => parsePrecisionRecallViewport({ ...validVp, [key]: oob })))
          .toEqual(["PrecisionRecallChartError", "VIEWPORT_RANGE", `$.viewport.${key}`]);
      }
    }
    for (const [strVp, code, path] of [
      ["-0.021,1,0,1", "VIEWPORT_RANGE", "$.viewport.rMin"],
      ["0,1.021,0,1", "VIEWPORT_RANGE", "$.viewport.rMax"],
      ["0.5,0.5,0,1", "VIEWPORT_ORDER", "$.viewport.rMin"],
      ["0,1,0.5,0.5", "VIEWPORT_ORDER", "$.viewport.pMin"],
    ] as const) {
      expect(catchCode(() => parsePrecisionRecallViewport(strVp))).toEqual(["PrecisionRecallChartError", code, path]);
    }
    const baseIn = { results: makePrResults(), field: "office.city" };
    for (const [bad, exp] of [
      [{ ...baseIn, results: makePrResults([makePrRecord()], { partition: "unknown" as never }) },
        ["BenchResultsValidationError", "BAD_ENUM", "$.corpus.partition"]],
      [{ ...baseIn, results: makePrResults([makePrRecord(), {
        ...makePrRecord(), unweighted: { ...makePrRecord().unweighted, precision: "unknown" as never },
      }]) },
        ["BenchResultsValidationError", "WRONG_TYPE", "$.records[1].unweighted.precision"]],
      [{ ...baseIn, results: makePrResults([makePrRecord(), { ...makePrRecord(), precision: "unknown" as never }]) },
        ["BenchResultsValidationError", "WRONG_TYPE", "$.records[1].precision"]],
      [{ ...baseIn, viewport: { rMin: 0, rMax: "unknown", pMin: 0, pMax: 1 } as never },
        ["BenchResultsValidationError", "WRONG_TYPE", "$.viewport.rMax"]],
      [{ ...baseIn, viewport: { rMin: 0, rMax: 1, pMin: "unknown", pMax: 1 } as never },
        ["BenchResultsValidationError", "WRONG_TYPE", "$.viewport.pMin"]],
      [{ ...baseIn, field: 123 as never }, ["SvgPrimitiveError", "EMPTY_STRING", "$.field"]],
      [{ ...baseIn, fontSize: Number.POSITIVE_INFINITY }, ["SvgPrimitiveError", "BAD_NUMBER", "$.fontSize"]],
    ] as const) {
      expect(catchCode(() => parsePrecisionRecallInput(bad as never))).toEqual(exp);
    }
    expect(catchCode(() => extractFieldRecords(makePrResults(), "unknown")))
      .toEqual(["PrecisionRecallChartError", "UNKNOWN_FIELD", "$.field"]);
    const zeroRec = makePrRecord({ armId: "zero", precision: 0, recall: 0, f1: 0 });
    const zeroOut = extractFieldRecords(makePrResults([zeroRec]), "office.city");
    expect([zeroOut.numericArms, zeroOut.nullMetricArms]).toEqual([[zeroRec], []]);
    const okW = makeEstRecord({ armId: "arm-ok" }, true);
    const badW = makeEstRecord({ armId: "arm-bad" }, true);
    for (const [patch, path] of [
      [{ weighted: null }, "$.records[1].weighted"],
      [{ precision: 0.5 }, "$.records[1].precision"],
      [{ recall: 0.4 }, "$.records[1].recall"],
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
      expect(catchCode(() => extractFieldRecords(
        makePrResults([okW, { ...badW, ...patch }], { primaryEstimator: "weighted" }), "office.city",
      ))).toEqual(["PrecisionRecallChartError", "ESTIMATOR_MISMATCH", path]);
    }
    const okU = makePrRecord({ armId: "arm-ok" });
    const badU = makePrRecord({ armId: "arm-bad" });
    for (const [patch, path] of [
      [{ precision: 0.51 }, "$.records[1].precision"],
      [{ recall: 0.41 }, "$.records[1].recall"],
      [{ f1: 0.99 }, "$.records[1].f1"],
      [{ unweighted: { ...badU.unweighted, f1: 0 }, f1: null }, "$.records[1].f1"],
      [{ unweighted: { ...badU.unweighted, f1: null }, f1: 0 }, "$.records[1].f1"],
      [{ precisionInterval: WEIGHTED_IV }, "$.records[1].precisionInterval.estimator"],
      [{ recallInterval: WEIGHTED_IV }, "$.records[1].recallInterval.estimator"],
      [{ precisionInterval: { ...UNWEIGHTED_IV, method: "design_bootstrap_95" } }, "$.records[1].precisionInterval"],
      [{ precisionInterval: { ...UNWEIGHTED_IV, low: 0.1 } }, "$.records[1].precisionInterval"],
      [{ recallInterval: { ...UNWEIGHTED_IV, high: 0.9 } }, "$.records[1].recallInterval"],
    ] as [Partial<BenchResultRecord>, string][]) {
      expect(catchCode(() => extractFieldRecords(
        makePrResults([okU, { ...badU, ...patch }]), "office.city",
      ))).toEqual(["PrecisionRecallChartError", "ESTIMATOR_MISMATCH", path]);
    }
  });
});

describe("BD-8 tree-28..30: auto-range default mode, counts, EN fieldLabels and sealed partition", () => {
  it("renders auto-range default mode without viewport, distinct counts, EN fieldLabels and sealed", () => {
    const defIn = parsePrecisionRecallInput({
      results: makePrResults([makePrRecord({ recall: 0.4, precision: 0.5 })]), field: "office.city",
    });
    expect([defIn.inViewportArms.length, defIn.outOfViewportArms]).toEqual([1, []]);
    const baseOrch = makeOrchResults(false, { "office.city": { en: "office city", fr: "ville" } });
    const autoRes: BenchResultsFile = {
      ...baseOrch, campaignId: "c2", corpus: { ...baseOrch.corpus, partition: "sealed" },
      records: [
        ...baseOrch.records.filter((r) => r.armId !== "ac1"),
        makeEstRecord({ armId: "nr2", precision: null, recall: 0.45, f1: null, modelLabel: "Nil2" }, false),
      ],
    };
    const autoOut = renderPrecisionRecallChart({ results: autoRes, field: "office.city" });
    const expAuto = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1440 978" width="1440" height="978" role="i'
      + 'mg" aria-labelledby="fig-office-city-pr-title" aria-describedby="fig-office-city-pr-desc" font-family="var(-'
      + "-st-font-sans, Inter, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'DejaVu Sans', sans-serif)\">"
      + '<title id="fig-office-city-pr-title">office city — Precision vs Recall</title><desc id="fig-office-city-pr'
      + '-desc">office city — Precision vs Recall (Unweighted sample, sealed [p2]): 5 plotted, 2 null, 0 out of vie'
      + 'wport.</desc>'
      + `<style>${SVG_THEME_CSS}</style>`
      + '<rect width="1440" height="978" fill="var(--st-semantic-surface-default, #ffffff)"/><text x="720" y="24" fon'
      + 't-size="16" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary, #0f172a)">office ci'
      + 'ty — Precision vs Recall</text><text x="720" y="44" font-size="12" font-weight="400" text-anchor="middle" '
      + 'fill="var(--st-semantic-text-secondary, #475569)">Unweighted sample · sealed [p2] · c2</text><line x1="138'
      + '.55" y1="58" x2="138.55" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text'
      + ' x="138.55" y="836" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secon'
      + 'dary, #475569)">0.46</text><line x1="340.36" y1="58" x2="340.36" y2="818" stroke="var(--st-semantic-border-s'
      + 'ubtle, #e2e8f0)" stroke-width="1"/><text x="340.36" y="836" font-size="11" font-weight="400" text-anchor="mi'
      + 'ddle" fill="var(--st-semantic-text-secondary, #475569)">0.47</text><line x1="542.18" y1="58" x2="542.18" y2='
      + '"818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="542.18" y="836" font-siz'
      + 'e="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.48</text><'
      + 'line x1="744" y1="58" x2="744" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/'
      + '><text x="744" y="836" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-se'
      + 'condary, #475569)">0.49</text><line x1="945.82" y1="58" x2="945.82" y2="818" stroke="var(--st-semantic-borde'
      + 'r-subtle, #e2e8f0)" stroke-width="1"/><text x="945.82" y="836" font-size="11" font-weight="400" text-anchor='
      + '"middle" fill="var(--st-semantic-text-secondary, #475569)">0.50</text><line x1="1147.64" y1="58" x2="1147.64'
      + '" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="1147.64" y="836" fo'
      + 'nt-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.51</'
      + 'text><line x1="1349.45" y1="58" x2="1349.45" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" str'
      + 'oke-width="1"/><text x="1349.45" y="836" font-size="11" font-weight="400" text-anchor="middle" fill="var(--s'
      + 't-semantic-text-secondary, #475569)">0.52</text><line x1="78" y1="796.29" x2="1410" y2="796.29" stroke="var('
      + '--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="800.29" font-size="11" font-weight='
      + '"400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.73</text><line x1="78" y1="687.7'
      + '1" x2="1410" y2="687.71" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y'
      + '="691.71" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569'
      + ')">0.74</text><line x1="78" y1="579.14" x2="1410" y2="579.14" stroke="var(--st-semantic-border-subtle, #e2e8'
      + 'f0)" stroke-width="1"/><text x="70" y="583.14" font-size="11" font-weight="400" text-anchor="end" fill="var('
      + '--st-semantic-text-secondary, #475569)">0.75</text><line x1="78" y1="470.57" x2="1410" y2="470.57" stroke="v'
      + 'ar(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="474.57" font-size="11" font-weig'
      + 'ht="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.76</text><line x1="78" y1="36'
      + '2" x2="1410" y2="362" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="3'
      + '66" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.7'
      + '7</text><line x1="78" y1="253.43" x2="1410" y2="253.43" stroke="var(--st-semantic-border-subtle, #e2e8f0)" s'
      + 'troke-width="1"/><text x="70" y="257.43" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-s'
      + 'emantic-text-secondary, #475569)">0.78</text><line x1="78" y1="144.86" x2="1410" y2="144.86" stroke="var(--s'
      + 't-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="148.86" font-size="11" font-weight="40'
      + '0" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.79</text><rect x="78" y="58" width='
      + '"1332" height="760" fill="none" stroke="var(--st-semantic-border-strong, #94a3b8)" stroke-width="1"/><text x'
      + '="744" y="862" font-size="13" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary, #'
      + '0f172a)">Recall (Unweighted sample · sealed [p2])</text><text x="20" y="438" font-size="13" font-weight="700'
      + '" text-anchor="middle" fill="var(--st-semantic-text-primary, #0f172a)" transform="rotate(-90 20 438)">Precis'
      + 'ion (Unweighted sample)</text><path d="M556.77 58 L576.95 87.75 L597.13 117.18 L617.32 146.29 L637.5 175.08 '
      + 'L657.68 203.56 L677.86 231.74 L698.04 259.62 L718.23 287.2 L738.41 314.49 L758.59 341.49 L778.77 368.22 L798'
      + '.95 394.66 L819.13 420.83 L839.32 446.74 L859.5 472.38 L879.68 497.75 L899.86 522.88 L920.04 547.74 L940.23 '
      + '572.36 L960.41 596.74 L980.59 620.87 L1000.77 644.77 L1020.95 668.43 L1041.13 691.85 L1061.32 715.06 L1081.5'
      + ' 738.03 L1101.68 760.79 L1121.86 783.33 L1142.04 805.65" fill="none" stroke="var(--st-semantic-text-muted, #'
      + '64748b)" stroke-width="1" stroke-dasharray="4 3" opacity="0.65"/><text x="1146.04" y="802.65" font-size="10"'
      + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-muted, #64748b)">F1=0.6</text><path d="M'
      + '683.45 383.71 L804.55 427.14" fill="none" stroke="var(--st-semantic-data-category1, #4E79A7)" stroke-width="'
      + '1.3" stroke-dasharray="4 2" opacity="0.8"/><circle cx="796.47" cy="427.14" r="5" fill="var(--st-semantic-sur'
      + 'face-default, #ffffff)" stroke="var(--st-semantic-data-category6, #EDC948)" stroke-width="1.9" stroke-dashar'
      + 'ray="3.5 2"/><g><rect x="709.23" y="487.79" width="9" height="9" fill="var(--st-semantic-surface-default, #f'
      + 'fffff)" stroke="var(--st-semantic-data-category5, #59A14F)" stroke-width="1.9" stroke-dasharray="3.5 2"/><ci'
      + 'rcle cx="713.73" cy="492.29" r="9" fill="none" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-widt'
      + 'h="2.4"/></g><circle cx="683.45" cy="383.71" r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stroke='
      + '"var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><polygon points="800.51,419.64 802.49,424.41 80'
      + '7.64,424.83 803.72,428.19 804.92,433.21 800.51,430.52 796.1,433.21 797.3,428.19 793.38,424.83 798.53,424.41"'
      + ' fill="var(--st-semantic-feedback-error, #dc2626)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-'
      + 'width="1"/><circle cx="804.55" cy="427.14" r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stroke="v'
      + 'ar(--st-semantic-text-primary, #0f172a)" stroke-width="2.4"/><path d="M788.97 427.14 L785.85 427.14" fill="n'
      + 'one" stroke="var(--st-semantic-data-category6, #EDC948)" stroke-width="1"/><text x="772.81" y="434.01" font-'
      + 'size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category6, #EDC948)">B1</text'
      + '><path d="M686.68 390.48 L688.95 395.24" fill="none" stroke="var(--st-semantic-data-category1, #4E79A7)" str'
      + 'oke-width="1"/><text x="690.95" y="405.02" font-size="11.5" font-weight="400" text-anchor="start" fill="var('
      + '--st-semantic-data-category1, #4E79A7)">A1</text><path d="M724.23 492.29 L727.73 492.29" fill="none" stroke='
      + '"var(--st-semantic-data-category5, #59A14F)" stroke-width="1"/><text x="729.73" y="496.31" font-size="11.5" '
      + 'font-weight="700" text-anchor="start" fill="var(--st-semantic-data-category5, #59A14F)">G1</text><path d="M8'
      + '04.62 435.15 L809.76 445.16" fill="none" stroke="var(--st-semantic-feedback-error, #dc2626)" stroke-width="1'
      + '"/><text x="811.76" y="454.94" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semanti'
      + 'c-feedback-error, #dc2626)">CP</text><path d="M812.05 427.14 L815.55 427.14" fill="none" stroke="var(--st-se'
      + 'mantic-data-category1, #4E79A7)" stroke-width="1"/><text x="817.55" y="431.17" font-size="11.5" font-weight='
      + '"700" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">A2</text><circle cx="83" cy="886'
      + '" r="5" fill="var(--st-semantic-data-category6, #EDC948)" stroke="var(--st-semantic-text-primary, #0f172a)" '
      + 'stroke-width="1"/><text x="93" y="890" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st'
      + '-semantic-text-primary, #0f172a)">Acme</text><circle cx="151.59" cy="886" r="5" fill="var(--st-semantic-data'
      + '-category5, #59A14F)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="161.59" y'
      + '="890" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)'
      + '">Google</text><circle cx="226.85" cy="886" r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stroke="'
      + 'var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="236.85" y="890" font-size="11.5" font-w'
      + 'eight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">OpenAI</text><circle cx="303'
      + '.14" cy="886" r="5" fill="var(--st-semantic-feedback-error, #dc2626)" stroke="var(--st-semantic-text-primary'
      + ', #0f172a)" stroke-width="1"/><text x="313.14" y="890" font-size="11.5" font-weight="400" text-anchor="start'
      + '" fill="var(--st-semantic-text-primary, #0f172a)">Cascades</text><circle cx="83" cy="908" r="4.5" fill="var('
      + '--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/>'
      + '<text x="93" y="912" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-pri'
      + 'mary, #0f172a)">circle: beta-model, gpt-6-astra</text><rect x="292.44" y="903.95" width="8.1" height="8.1" f'
      + 'ill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-wi'
      + 'dth="1"/><text x="306.49" y="912" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-sema'
      + 'ntic-text-primary, #0f172a)">square: gemini-4-argon</text><polygon points="469.62,901.25 471.4,905.54 476.03'
      + ',905.91 472.5,908.94 473.58,913.46 469.62,911.04 465.65,913.46 466.73,908.94 463.2,905.91 467.83,905.54" fil'
      + 'l="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-widt'
      + 'h="1"/><text x="479.62" y="912" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semant'
      + 'ic-text-primary, #0f172a)">star: Cascade</text><circle cx="584.55" cy="908" r="4.5" fill="var(--st-semantic-'
      + 'surface-default, #ffffff)" stroke="var(--st-semantic-text-secondary, #475569)" stroke-width="1.9" stroke-das'
      + 'harray="3.5 2"/><text x="594.55" y="912" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--'
      + 'st-semantic-text-primary, #0f172a)">Incomplete</text><circle cx="682.12" cy="908" r="4.5" fill="var(--st-sem'
      + 'antic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="2.4"/><text '
      + 'x="692.12" y="912" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-prima'
      + 'ry, #0f172a)">Highlighted</text><path d="M775.84 908 L787.84 908" fill="none" stroke="var(--st-semantic-text'
      + '-secondary, #475569)" stroke-width="1.3" stroke-dasharray="4 2"/><text x="790.84" y="912" font-size="11.5" f'
      + 'ont-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Effort progression</tex'
      + 't><path d="M923.55 908 L935.55 908" fill="none" stroke="var(--st-semantic-text-muted, #64748b)" stroke-width'
      + '="1" stroke-dasharray="4 3"/><text x="938.55" y="912" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">Iso-F1 (0.1-0.9)</text><text x="78" y="934" font-size="11.5'
      + '" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">Estimator: Unweigh'
      + 'ted sample · Partition: sealed [p2]</text><text x="78" y="952" font-size="11.5" font-weight="400" text-ancho'
      + 'r="start" fill="var(--st-semantic-text-secondary, #475569)">Omitted (null precision/recall): Nil, Nil2</text'
      + '></svg>';
    expect(autoOut.svg).toBe(expAuto);
    const EXP_ISO_AUTO = [
      { f1: 0.6, rStart: 0.480722891566265, rEnd: 0.523,
        segments: [[
          { r: 0.480722891566265, p: 0.798, x: 556.7710843373483, y: 58 },
          { r: 0.481722891566265, p: 0.7952595637472651, x: 576.9529025191664, y: 87.75330788683596 },
          { r: 0.482722891566265, p: 0.7925491230383754, x: 597.1347207009846, y: 117.18094986906715 },
          { r: 0.483722891566265, p: 0.7898681880779068, x: 617.3165388828028, y: 146.28824372558347 },
          { r: 0.484722891566265, p: 0.7872162796764937, x: 637.498357064621, y: 175.08039208378352 },
          { r: 0.485722891566265, p: 0.7845929289652935, x: 657.6801752464393, y: 203.56248551967053 },
          { r: 0.486722891566265, p: 0.7819976771196283, x: 677.8619934282574, y: 231.73950555832153 },
          { r: 0.487722891566265, p: 0.7794300750914576, x: 698.0438116100756, y: 259.616327578461 },
          { r: 0.488722891566265, p: 0.7768896833503576, x: 718.2256297918938, y: 287.1977236246894 },
          { r: 0.48972289156626503, p: 0.774376071632692, x: 738.407447973712, y: 314.48836513077333 },
          { r: 0.49072289156626503, p: 0.7718888186986734, x: 758.5892661555301, y: 341.4928255572602 },
          { r: 0.49172289156626503, p: 0.7694275120970275, x: 778.7710843373484, y: 368.21558294655836 },
          { r: 0.49272289156626503, p: 0.7669917479369843, x: 798.9529025191666, y: 394.66102239845605 },
          { r: 0.49372289156626503, p: 0.7645811306673301, x: 819.1347207009849, y: 420.83343846898725 },
          { r: 0.49472289156626503, p: 0.7621952728622695, x: 839.316538882803, y: 446.7370374953597 },
          { r: 0.49572289156626503, p: 0.7598337950138504, x: 859.4983570646211, y: 472.37593984962433 },
          { r: 0.49672289156626503, p: 0.7574963253307202, x: 879.6801752464395, y: 497.7541821236093 },
          { r: 0.49772289156626504, p: 0.7551824995429895, x: 899.8619934282576, y: 522.8757192475421 },
          { r: 0.49872289156626504, p: 0.7528919607129866, x: 920.0438116100757, y: 547.744426544717 },
          { r: 0.49972289156626504, p: 0.7506243590516981, x: 940.225629791894, y: 572.3641017244206 },
          { r: 0.500722891566265, p: 0.7483793517406963, x: 960.4074479737122, y: 596.7384668152978 },
          { r: 0.501722891566265, p: 0.746156602759362, x: 980.5892661555305, y: 620.8711700412123 },
          { r: 0.502722891566265, p: 0.7439557827172234, x: 1000.7710843373486, y: 644.7657876415744 },
          { r: 0.503722891566265, p: 0.7417765686912295, x: 1020.9529025191667, y: 668.4258256380792 },
          { r: 0.504722891566265, p: 0.7396186440677965, x: 1041.1347207009849, y: 691.8547215496375 },
          { r: 0.505722891566265, p: 0.7374816983894582, x: 1061.3165388828033, y: 715.0558460573108 },
          { r: 0.506722891566265, p: 0.735365427205968, x: 1081.4983570646214, y: 738.0325046209189 },
          { r: 0.507722891566265, p: 0.7332695319297025, x: 1101.6801752464396, y: 760.7879390489446 },
          { r: 0.508722891566265, p: 0.7311937196952205, x: 1121.8619934282576, y: 783.32532902332 },
          { r: 0.509722891566265, p: 0.7291377032228413, x: 1142.043811610076, y: 805.6477935805797 },
        ]],
        labelPos: { x: 1146.043811610076, y: 802.6477935805797, text: "F1=0.6", anchor: "start" as const },
        pathData: 'M556.77 58 L576.95 87.75 L597.13 117.18 L617.32 146.29 L637.5 175.08 L657.68 203.56 L677.86 231.74'
          + ' L698.04 259.62 L718.23 287.2 L738.41 314.49 L758.59 341.49 L778.77 368.22 L798.95 394.66 L819.13 420.83'
          + ' L839.32 446.74 L859.5 472.38 L879.68 497.75 L899.86 522.88 L920.04 547.74 L940.23 572.36 L960.41 596.74'
          + ' L980.59 620.87 L1000.77 644.77 L1020.95 668.43 L1041.13 691.85 L1061.32 715.06 L1081.5 738.03 L1101.68 '
          + '760.79 L1121.86 783.33 L1142.04 805.65',
      },
    ];
    const EXP_AUTO_ARM_ROWS = [
      [0, 0.4926, 0.764, 0.5989915645392329, 796.4727272727266, 427.14285714285717,
        "var(--st-semantic-data-category6, #EDC948)", "circle", "incomplete_hollow_dashed", "low"],
      [1, 0.487, 0.768, 0.5960414342629483, 683.4545454545448, 383.7142857142857,
        "var(--st-semantic-data-category1, #4E79A7)", "circle", "api_filled", "low"],
      [2, 0.4885, 0.758, 0.5941163257119936, 713.7272727272722, 492.2857142857143,
        "var(--st-semantic-data-category5, #59A14F)", "square", "incomplete_hollow_dashed", "low"],
      [3, 0.4928, 0.764, 0.5991394016549968, 800.5090909090908, 427.14285714285717,
        "var(--st-semantic-feedback-error, #dc2626)", "star", "api_filled", "cascade"],
      [4, 0.493, 0.764, 0.5992871917263325, 804.545454545454, 427.14285714285717,
        "var(--st-semantic-data-category1, #4E79A7)", "circle", "highlighted", "high"],
    ] as const;
    const mapAutoArms = (recs: readonly BenchResultRecord[], rows: readonly (readonly [
      number, number, number, number, number, number, string, GlyphShape, GlyphState, EffortLevel,
    ])[]) => rows.map(([idx, recall, precision, f1, x, y, color, shape, state, effort]) => ({
      record: recs[idx]!, recall, precision, f1, x, y, color, shape, state, effort,
    }));
    expect([autoOut.isoCurves, autoOut.plottedArms]).toEqual([
      EXP_ISO_AUTO, mapAutoArms(autoRes.records, EXP_AUTO_ARM_ROWS),
    ]);
    const EXP_AUTO_LABELS = {
      labels: [
      { clusterIndex: 0, x: 796.4727272727266, y: 427.14285714285717,
        color: "var(--st-semantic-data-category6, #EDC948)", highlighted: false, radius: 6, priority: 0,
        displayText: "B1",
        parts: [{ text: "B1", color: "var(--st-semantic-data-category6, #EDC948)", highlighted: false }],
        tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
        box: { x1: 770.807543183547, y1: 422.2398666389849,
          x2: 785.8475431835469, y2: 437.7398666389849 },
        textX: 772.807543183547, textY: 434.01486663898487, distance: 5, angleIndex: 11,
        leader: { sx: 788.9727272727266, sy: 427.14285714285717,
          tx: 785.8475431835469, ty: 427.14285714285717, length: 10.625184089179697 },
        columnPolyline: null,
        svg: '<path d="M788.97 427.14 L785.85 427.14" fill="none" stroke="var(--st-semantic-data-category6, #EDC948)'
          + '" stroke-width="1"/><text x="772.81" y="434.01" font-size="11.5" font-weight="400" text-anchor="start" f'
          + 'ill="var(--st-semantic-data-category6, #EDC948)">B1</text>',
      },
      { clusterIndex: 1, x: 683.4545454545448, y: 383.7142857142857,
        color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
        displayText: "A1",
        parts: [{ text: "A1", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
        tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
        box: { x1: 688.9545454545448, y1: 393.24056515591457,
          x2: 703.9945454545448, y2: 408.74056515591457 },
        textX: 690.9545454545448, textY: 405.01556515591454, distance: 5, angleIndex: 4,
        leader: { sx: 686.6844535039994, sy: 390.4831625777002,
          tx: 688.9545454545448, ty: 395.24056515591457, length: 12.771261400758961 },
        columnPolyline: null,
        svg: '<path d="M686.68 390.48 L688.95 395.24" fill="none" stroke="var(--st-semantic-data-category1, #4E79A7)'
          + '" stroke-width="1"/><text x="690.95" y="405.02" font-size="11.5" font-weight="400" text-anchor="start" f'
          + 'ill="var(--st-semantic-data-category1, #4E79A7)">A1</text>',
      },
      { clusterIndex: 2, x: 713.7272727272722, y: 492.2857142857143,
        color: "var(--st-semantic-data-category5, #59A14F)", highlighted: true, radius: 9, priority: 2,
        displayText: "G1",
        parts: [{ text: "G1", color: "var(--st-semantic-data-category5, #59A14F)", highlighted: true }],
        tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
        box: { x1: 727.7272727272722, y1: 484.5357142857143,
          x2: 743.4296727272722, y2: 500.0357142857143 },
        textX: 729.7272727272722, textY: 496.31071428571425, distance: 5, angleIndex: 0,
        leader: { sx: 724.2272727272722, sy: 492.2857142857143,
          tx: 727.7272727272722, ty: 492.2857142857143, length: 14 },
        columnPolyline: null,
        svg: '<path d="M724.23 492.29 L727.73 492.29" fill="none" stroke="var(--st-semantic-data-category5, #59A14F)'
          + '" stroke-width="1"/><text x="729.73" y="496.31" font-size="11.5" font-weight="700" text-anchor="start" f'
          + 'ill="var(--st-semantic-data-category5, #59A14F)">G1</text>',
      },
      { clusterIndex: 3, x: 800.5090909090908, y: 427.14285714285717,
        color: "var(--st-semantic-feedback-error, #dc2626)", highlighted: false, radius: 7.5, priority: 1,
        displayText: "CP",
        parts: [{ text: "CP", color: "var(--st-semantic-feedback-error, #dc2626)", highlighted: false }],
        tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
        box: { x1: 809.7590909090908, y1: 443.1643271128693,
          x2: 828.9390909090907, y2: 458.6643271128693 },
        textX: 811.7590909090908, textY: 454.93932711286925, distance: 11, angleIndex: 4,
        leader: { sx: 804.6188323101981, sy: 435.14973079091885,
          tx: 809.7590909090908, ty: 445.1643271128693, length: 20.256748995829717 },
        columnPolyline: null,
        svg: '<path d="M804.62 435.15 L809.76 445.16" fill="none" stroke="var(--st-semantic-feedback-error, #dc2626)'
          + '" stroke-width="1"/><text x="811.76" y="454.94" font-size="11.5" font-weight="400" text-anchor="start" f'
          + 'ill="var(--st-semantic-feedback-error, #dc2626)">CP</text>',
      },
      { clusterIndex: 4, x: 804.545454545454, y: 427.14285714285717,
        color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: true, radius: 6, priority: 2,
        displayText: "A2",
        parts: [{ text: "A2", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: true }],
        tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
        box: { x1: 815.545454545454, y1: 419.39285714285717,
          x2: 834.539154545454, y2: 434.89285714285717 },
        textX: 817.545454545454, textY: 431.16785714285714, distance: 5, angleIndex: 0,
        leader: { sx: 812.045454545454, sy: 427.14285714285717,
          tx: 815.545454545454, ty: 427.14285714285717, length: 11 },
        columnPolyline: null,
        svg: '<path d="M812.05 427.14 L815.55 427.14" fill="none" stroke="var(--st-semantic-data-category1, #4E79A7)'
          + '" stroke-width="1"/><text x="817.55" y="431.17" font-size="11.5" font-weight="700" text-anchor="start" f'
          + 'ill="var(--st-semantic-data-category1, #4E79A7)">A2</text>',
      },
      ],
      tieFootnotes: [], plotHeight: 760, rightMargin: 30, columnX: 1428, totalWidth: 1440,
      fallbackCount: 0, labelOverlaps: 0, markerOverlaps: 0,
      svg: '<path d="M788.97 427.14 L785.85 427.14" fill="none" stroke="var(--st-semantic-data-category6, #EDC948)" '
        + 'stroke-width="1"/><text x="772.81" y="434.01" font-size="11.5" font-weight="400" text-anchor="start" fill='
        + '"var(--st-semantic-data-category6, #EDC948)">B1</text><path d="M686.68 390.48 L688.95 395.24" fill="none" '
        + 'stroke="var(--st-semantic-data-category1, #4E79A7)" stroke-width="1"/><text x="690.95" y="405.02" font-siz'
        + 'e="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">A1</text>'
        + '<path d="M724.23 492.29 L727.73 492.29" fill="none" stroke="var(--st-semantic-data-category5, #59A14F)" st'
        + 'roke-width="1"/><text x="729.73" y="496.31" font-size="11.5" font-weight="700" text-anchor="start" fill="v'
        + 'ar(--st-semantic-data-category5, #59A14F)">G1</text><path d="M804.62 435.15 L809.76 445.16" fill="none" st'
        + 'roke="var(--st-semantic-feedback-error, #dc2626)" stroke-width="1"/><text x="811.76" y="454.94" font-size='
        + '"11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-feedback-error, #dc2626)">CP</text><p'
        + 'ath d="M812.05 427.14 L815.55 427.14" fill="none" stroke="var(--st-semantic-data-category1, #4E79A7)" stro'
        + 'ke-width="1"/><text x="817.55" y="431.17" font-size="11.5" font-weight="700" text-anchor="start" fill="var'
        + '(--st-semantic-data-category1, #4E79A7)">A2</text>',
    };
    expect(autoOut).toEqual({
      svg: expAuto, slug: "office-city", field: "office.city", estimator: "unweighted",
      width: 1440, height: 978, plotHeight: 760,
      bounds: { xMin: 0.457, xMax: 0.523, yMin: 0.728, yMax: 0.798, explicit: false },
      isoCurves: EXP_ISO_AUTO, plottedArms: mapAutoArms(autoRes.records, EXP_AUTO_ARM_ROWS),
      nullMetricArms: [autoRes.records[5]!, autoRes.records[7]!], outOfViewportArms: [],
      labelResult: EXP_AUTO_LABELS, legendFootnotes: [],
      legendNotes: [
        "Estimator: Unweighted sample · Partition: sealed [p2]",
        "Omitted (null precision/recall): Nil, Nil2",
      ],
    });
  });
});

describe("BD-8 tree-31: iso-F1 rEnd clamp (F-ISO03) and MINOR 4 nit assertions", () => {
  it("clamps iso-F1 grid to rEnd, pins right-label threshold, firstIdx and detail messages", () => {
    const iso06 = buildIsoF1Curves({ xMin: 0, xMax: 0.6, yMin: 0, yMax: 1, explicit: true })
      .find((c) => c.f1 === 0.4)!;
    expect([iso06.segments[0]?.length, iso06.segments[0]?.[350]]).toEqual([
      351, { r: 0.6, p: 0.3, x: 1410, y: 590 },
    ]);
    const iso21 = buildIsoF1Curves({ xMin: 0, xMax: 0.21, yMin: 0, yMax: 0.15, explicit: true })[0]!;
    expect(iso21.segments.at(-1)?.at(-1)).toEqual({
      r: 0.21, p: 0.06562500000000002, x: 1410, y: 485.49999999999994,
    });
    expect(buildIsoF1Curves({ xMin: 0, xMax: 0.619, yMin: 0.12, yMax: 0.8, explicit: true })[1]?.labelPos).toEqual({
      x: 1363.5776598199861, y: 814, text: "F1=0.2", anchor: "end",
    });
    expect(catchCode(() => extractFieldRecords(makePrResults([
      makePrRecord({ armId: "a" }),
      makePrRecord({ armId: "b", isPrimaryComparator: false }),
      makePrRecord({ armId: "b", comparator: "alt", isPrimaryComparator: false }),
    ]), "office.city"))).toEqual([
      "PrecisionRecallChartError", "PRIMARY_COMPARATOR", "$.records[1].isPrimaryComparator",
    ]);
    const catchMsg = (fn: () => unknown): string => {
      try { fn(); } catch (err) { return (err as Error).message; }
      throw new Error("expected error");
    };
    expect([
      catchMsg(() => extractFieldRecords(makePrResults(), "bad.field")),
      catchMsg(() => parsePrecisionRecallViewport("bad")),
      catchMsg(() => parsePrecisionRecallViewport({ rMin: -0.1, rMax: 1, pMin: 0, pMax: 1 })),
      catchMsg(() => parsePrecisionRecallViewport({ rMin: 0.6, rMax: 0.4, pMin: 0, pMax: 1 })),
      catchMsg(() => parsePrecisionRecallViewport({ rMin: 0, rMax: 1, pMin: 0.8, pMax: 0.2 })),
    ]).toEqual([
      "UNKNOWN_FIELD at $.field: bad.field",
      "BAD_VIEWPORT at $.viewport: expected rMin,rMax,pMin,pMax",
      "VIEWPORT_RANGE at $.viewport.rMin: outside [-0.02, 1.02]",
      "VIEWPORT_ORDER at $.viewport.rMin: rMin must be < rMax",
      "VIEWPORT_ORDER at $.viewport.pMin: pMin must be < pMax",
    ]);
  });
});

describe("BD-8 tree-32..36: full-SVG overflow geometry with multi-gridline Y, iso-F1 and effort", () => {
  it("scales Y gridlines, iso-F1 curves, effort paths and markers to expanded plotHeight", () => {
    const ovf2Res = makePrResults([
      ...Array.from({ length: 11 }, (_, i) => makeEstRecord({
        armId: `m${i}`, provider: i === 0 ? "Google" : "OpenAI",
        model: i === 0 ? "gemini-4-argon" : "gpt-6-astra",
        effort: i === 1 ? "low" : i === 2 ? "high" : "medium",
        isHighlighted: i === 0, modelLabel: `M${i}`,
        recall: 0.53 + i * 0.0001, precision: 0.522 + (i % 2) * 0.0002,
      }, false)),
      makeEstRecord({ armId: "hi", provider: "OpenAI", model: "gpt-6-astra", effort: "max",
        modelLabel: "Hi", recall: 0.57, precision: 0.68 }, false),
    ], { fields: ["office.city"], krippendorffAlphaByField: { "office.city": 0.8 }, partition: "sealed" });
    const ovf2 = renderPrecisionRecallChart({
      results: { ...ovf2Res, campaignId: "c3" }, field: "office.city",
      viewport: "0.52,0.58,0.52,0.70", fontSize: 105,
    });
    const EXP_OVF2_ARM_ROWS = [
      [0, 0.53, 0.522, 0.5259695817490494, 300.0000000000004, 1082.4888888888888,
        "var(--st-semantic-data-category5, #59A14F)", "square", "highlighted", "medium"],
      [1, 0.5301, 0.5222, 0.5261203459089613, 302.2200000000002, 1081.337777777778,
        "var(--st-semantic-data-category1, #4E79A7)", "circle", "api_filled", "low"],
      [2, 0.5302, 0.522, 0.5260680478996389, 304.43999999999994, 1082.4888888888888,
        "var(--st-semantic-data-category1, #4E79A7)", "circle", "api_filled", "high"],
      [3, 0.5303, 0.5222, 0.5262188313539192, 306.6599999999997, 1081.337777777778,
        "var(--st-semantic-data-category1, #4E79A7)", "circle", "api_filled", "medium"],
      [4, 0.5304, 0.522, 0.5261664766248575, 308.8799999999994, 1082.4888888888888,
        "var(--st-semantic-data-category1, #4E79A7)", "circle", "api_filled", "medium"],
      [5, 0.5305, 0.5222, 0.5263172793768405, 311.0999999999992, 1081.337777777778,
        "var(--st-semantic-data-category1, #4E79A7)", "circle", "api_filled", "medium"],
      [6, 0.5306000000000001, 0.522, 0.5262648679460384, 313.3200000000014, 1082.4888888888888,
        "var(--st-semantic-data-category1, #4E79A7)", "circle", "api_filled", "medium"],
      [7, 0.5307000000000001, 0.5222, 0.5264156899990502, 315.5400000000012, 1081.337777777778,
        "var(--st-semantic-data-category1, #4E79A7)", "circle", "api_filled", "medium"],
      [8, 0.5308, 0.522, 0.5263632218844986, 317.76000000000096, 1082.4888888888888,
        "var(--st-semantic-data-category1, #4E79A7)", "circle", "api_filled", "medium"],
      [9, 0.5309, 0.5222, 0.5265140632418572, 319.9800000000007, 1081.337777777778,
        "var(--st-semantic-data-category1, #4E79A7)", "circle", "api_filled", "medium"],
      [10, 0.531, 0.522, 0.5264615384615385, 322.2000000000005, 1082.4888888888888,
        "var(--st-semantic-data-category1, #4E79A7)", "circle", "api_filled", "medium"],
      [11, 0.57, 0.68, 0.62016, 1187.9999999999995, 173.11111111111063,
        "var(--st-semantic-data-category1, #4E79A7)", "circle", "api_filled", "max"],
    ] as const;
    const mapOvf2Arms = (recs: readonly BenchResultRecord[], rows: readonly (readonly [
      number, number, number, number, number, number, string, GlyphShape, GlyphState, EffortLevel,
    ])[]) => rows.map(([idx, recall, precision, f1, x, y, color, shape, state, effort]) => ({
      record: recs[idx]!, recall, precision, f1, x, y, color, shape, state, effort,
    }));
    expect([ovf2.width, ovf2.height, ovf2.plotHeight, ovf2.plottedArms]).toEqual([
      1623.65, 1236, 1036, mapOvf2Arms(ovf2Res.records, EXP_OVF2_ARM_ROWS),
    ]);
    const expOvf2 = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1623.65 1236" width="1623.65" height="1236"'
      + ' role="img" aria-labelledby="fig-office-city-pr-title" aria-describedby="fig-office-city-pr-desc" font-famil'
      + "y=\"var(--st-font-sans, Inter, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'DejaVu Sans', sans-"
      + 'serif)"><title id="fig-office-city-pr-title">office.city — Precision vs Recall</title><desc id="fig-office'
      + '-city-pr-desc">office.city — Precision vs Recall (Unweighted sample, sealed): 12 plotted, 0 null, 0 out of'
      + ' viewport.</desc>'
      + `<style>${SVG_THEME_CSS}</style>`
      + '<rect width="1623.65" height="1236" fill="var(--st-semantic-surface-default, #ffffff)"/><text x="811.83" y="'
      + '24" font-size="16" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary, #0f172a)">of'
      + 'fice.city — Precision vs Recall</text><text x="811.83" y="44" font-size="12" font-weight="400" text-anchor'
      + '="middle" fill="var(--st-semantic-text-secondary, #475569)">Unweighted sample · sealed · c3 · R[0.52, 0.58'
      + '] P[0.52, 0.7]</text><line x1="78" y1="58" x2="78" y2="1094" stroke="var(--st-semantic-border-subtle, #e2e8f'
      + '0)" stroke-width="1"/><text x="78" y="1112" font-size="11" font-weight="400" text-anchor="middle" fill="var('
      + '--st-semantic-text-secondary, #475569)">0.52</text><line x1="300" y1="58" x2="300" y2="1094" stroke="var(--s'
      + 't-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="300" y="1112" font-size="11" font-weight="400'
      + '" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.53</text><line x1="522" y1="58" x'
      + '2="522" y2="1094" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="522" y="1112'
      + '" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.'
      + '54</text><line x1="744" y1="58" x2="744" y2="1094" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke'
      + '-width="1"/><text x="744" y="1112" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-sema'
      + 'ntic-text-secondary, #475569)">0.55</text><line x1="966" y1="58" x2="966" y2="1094" stroke="var(--st-semanti'
      + 'c-border-subtle, #e2e8f0)" stroke-width="1"/><text x="966" y="1112" font-size="11" font-weight="400" text-an'
      + 'chor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.56</text><line x1="1188" y1="58" x2="1188"'
      + ' y2="1094" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="1188" y="1112" font'
      + '-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.57</te'
      + 'xt><line x1="1410" y1="58" x2="1410" y2="1094" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-wid'
      + 'th="1"/><text x="1410" y="1112" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semanti'
      + 'c-text-secondary, #475569)">0.58</text><line x1="78" y1="1094" x2="1410" y2="1094" stroke="var(--st-semantic'
      + '-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="1098" font-size="11" font-weight="400" text-anch'
      + 'or="end" fill="var(--st-semantic-text-secondary, #475569)">0.52</text><line x1="78" y1="978.89" x2="1410" y2'
      + '="978.89" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="982.89" font-'
      + 'size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.54</text><'
      + 'line x1="78" y1="863.78" x2="1410" y2="863.78" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-wid'
      + 'th="1"/><text x="70" y="867.78" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-t'
      + 'ext-secondary, #475569)">0.56</text><line x1="78" y1="748.67" x2="1410" y2="748.67" stroke="var(--st-semanti'
      + 'c-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="752.67" font-size="11" font-weight="400" text-a'
      + 'nchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.58</text><line x1="78" y1="633.56" x2="1410"'
      + ' y2="633.56" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="637.56" fo'
      + 'nt-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.60</tex'
      + 't><line x1="78" y1="518.44" x2="1410" y2="518.44" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-'
      + 'width="1"/><text x="70" y="522.44" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semanti'
      + 'c-text-secondary, #475569)">0.62</text><line x1="78" y1="403.33" x2="1410" y2="403.33" stroke="var(--st-sema'
      + 'ntic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="407.33" font-size="11" font-weight="400" tex'
      + 't-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.64</text><line x1="78" y1="288.22" x2="14'
      + '10" y2="288.22" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="292.22"'
      + ' font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.66</'
      + 'text><line x1="78" y1="173.11" x2="1410" y2="173.11" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stro'
      + 'ke-width="1"/><text x="70" y="177.11" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-sema'
      + 'ntic-text-secondary, #475569)">0.68</text><line x1="78" y1="58" x2="1410" y2="58" stroke="var(--st-semantic-'
      + 'border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="62" font-size="11" font-weight="400" text-anchor='
      + '"end" fill="var(--st-semantic-text-secondary, #475569)">0.70</text><rect x="78" y="58" width="1332" height="'
      + '1036" fill="none" stroke="var(--st-semantic-border-strong, #94a3b8)" stroke-width="1"/><text x="744" y="1138'
      + '" font-size="13" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary, #0f172a)">Reca'
      + 'll (Unweighted sample · sealed)</text><text x="20" y="576" font-size="13" font-weight="700" text-anchor="mid'
      + 'dle" fill="var(--st-semantic-text-primary, #0f172a)" transform="rotate(-90 20 576)">Precision (Unweighted sa'
      + 'mple)</text><path d="M189 58 L211.2 68.19 L233.4 78.28 L255.6 88.29 L277.8 98.21 L300 108.05 L322.2 117.8 L3'
      + '44.4 127.46 L366.6 137.05 L388.8 146.55 L411 155.97 L433.2 165.31 L455.4 174.57 L477.6 183.75 L499.8 192.86 '
      + 'L522 201.89 L544.2 210.84 L566.4 219.73 L588.6 228.53 L610.8 237.27 L633 245.94 L655.2 254.53 L677.4 263.06 '
      + 'L699.6 271.51 L721.8 279.9 L744 288.22 L766.2 296.48 L788.4 304.67 L810.6 312.79 L832.8 320.85 L855 328.85 L'
      + '877.2 336.78 L899.4 344.66 L921.6 352.47 L943.8 360.22 L966 367.91 L988.2 375.55 L1010.4 383.12 L1032.6 390.'
      + '64 L1054.8 398.1 L1077 405.51 L1099.2 412.85 L1121.4 420.15 L1143.6 427.39 L1165.8 434.57 L1188 441.7 L1210.'
      + '2 448.78 L1232.4 455.81 L1254.6 462.79 L1276.8 469.71 L1299 476.59 L1321.2 483.41 L1343.4 490.19 L1365.6 496'
      + '.91 L1387.8 503.59 L1410 510.22" fill="none" stroke="var(--st-semantic-text-muted, #64748b)" stroke-width="1'
      + '" stroke-dasharray="4 3" opacity="0.65"/><text x="1406" y="507.22" font-size="10" font-weight="400" text-anc'
      + 'hor="end" fill="var(--st-semantic-text-muted, #64748b)">F1=0.6</text><path d="M302.22 1081.34 L306.66 1081.3'
      + '4 L308.88 1082.49 L311.1 1081.34 L313.32 1082.49 L315.54 1081.34 L317.76 1082.49 L319.98 1081.34 L322.2 1082'
      + '.49 L304.44 1082.49 L1188 173.11" fill="none" stroke="var(--st-semantic-data-category1, #4E79A7)" stroke-wid'
      + 'th="1.3" stroke-dasharray="4 2" opacity="0.8"/><circle cx="302.22" cy="1081.34" r="5" fill="var(--st-semanti'
      + 'c-data-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><circle cx="'
      + '304.44" cy="1082.49" r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-'
      + 'primary, #0f172a)" stroke-width="1"/><circle cx="306.66" cy="1081.34" r="5" fill="var(--st-semantic-data-cat'
      + 'egory1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><circle cx="308.88" cy'
      + '="1082.49" r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #'
      + '0f172a)" stroke-width="1"/><circle cx="311.1" cy="1081.34" r="5" fill="var(--st-semantic-data-category1, #4E'
      + '79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><circle cx="313.32" cy="1082.49" '
      + 'r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" st'
      + 'roke-width="1"/><circle cx="315.54" cy="1081.34" r="5" fill="var(--st-semantic-data-category1, #4E79A7)" str'
      + 'oke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><circle cx="317.76" cy="1082.49" r="5" fill'
      + '="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width'
      + '="1"/><circle cx="319.98" cy="1081.34" r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stroke="var(-'
      + '-st-semantic-text-primary, #0f172a)" stroke-width="1"/><circle cx="322.2" cy="1082.49" r="5" fill="var(--st-'
      + 'semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><circ'
      + 'le cx="1188" cy="173.11" r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-t'
      + 'ext-primary, #0f172a)" stroke-width="1"/><rect x="295.5" y="1077.99" width="9" height="9" fill="var(--st-sem'
      + 'antic-data-category5, #59A14F)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="2.4"/><path '
      + 'd="M293.89 1078.13 L285.28 1071.99" fill="none" stroke="var(--st-semantic-data-category5, #59A14F)" stroke-w'
      + 'idth="1"/><text x="124.12" y="1056.24" font-size="105" font-weight="700" text-anchor="start" fill="var(--st-'
      + 'semantic-data-category5, #59A14F)">M0</text><path d="M305.91 1074.81 L353.22 991" fill="none" stroke="var(--'
      + 'st-semantic-data-category1, #4E79A7)" stroke-width="1"/><text x="355.22" y="975.25" font-size="105" font-wei'
      + 'ght="400" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">M1</text><polyline points="3'
      + '04.44,1082.49 1414,549 1424,549" fill="none" stroke="var(--st-semantic-text-muted, #64748b)" stroke-width="0'
      + '.8" opacity="0.7"/><text x="1428" y="585.75" font-size="105" font-weight="400" text-anchor="start" fill="var'
      + '(--st-semantic-data-category1, #4E79A7)">M2</text><polyline points="306.66,1081.34 1414,113 1424,113" fill="'
      + 'none" stroke="var(--st-semantic-text-muted, #64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="14'
      + '9.75" font-size="105" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)'
      + '">M3</text><polyline points="308.88,1082.49 1414,658 1424,658" fill="none" stroke="var(--st-semantic-text-mu'
      + 'ted, #64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="694.75" font-size="105" font-weight="400"'
      + ' text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">M4</text><polyline points="311.1,1081'
      + '.34 1414,222 1424,222" fill="none" stroke="var(--st-semantic-text-muted, #64748b)" stroke-width="0.8" opacit'
      + 'y="0.7"/><text x="1428" y="258.75" font-size="105" font-weight="400" text-anchor="start" fill="var(--st-sema'
      + 'ntic-data-category1, #4E79A7)">M5</text><polyline points="313.32,1082.49 1414,767 1424,767" fill="none" stro'
      + 'ke="var(--st-semantic-text-muted, #64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="803.75" font'
      + '-size="105" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">M6</text'
      + '><polyline points="315.54,1081.34 1414,331 1424,331" fill="none" stroke="var(--st-semantic-text-muted, #6474'
      + '8b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="367.75" font-size="105" font-weight="400" text-anch'
      + 'or="start" fill="var(--st-semantic-data-category1, #4E79A7)">M7</text><polyline points="317.76,1082.49 1414,'
      + '876 1424,876" fill="none" stroke="var(--st-semantic-text-muted, #64748b)" stroke-width="0.8" opacity="0.7"/>'
      + '<text x="1428" y="912.75" font-size="105" font-weight="400" text-anchor="start" fill="var(--st-semantic-data'
      + '-category1, #4E79A7)">M8</text><polyline points="319.98,1081.34 1414,440 1424,440" fill="none" stroke="var(-'
      + '-st-semantic-text-muted, #64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="476.75" font-size="10'
      + '5" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">M9</text><polylin'
      + 'e points="322.2,1082.49 1414,985 1424,985" fill="none" stroke="var(--st-semantic-text-muted, #64748b)" strok'
      + 'e-width="0.8" opacity="0.7"/><text x="1428" y="1021.75" font-size="105" font-weight="400" text-anchor="start'
      + '" fill="var(--st-semantic-data-category1, #4E79A7)">M10</text><path d="M1195.5 173.11 L1199 173.11" fill="no'
      + 'ne" stroke="var(--st-semantic-data-category1, #4E79A7)" stroke-width="1"/><text x="1201" y="209.86" font-siz'
      + 'e="105" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">Hi</text><ci'
      + 'rcle cx="83" cy="1162" r="5" fill="var(--st-semantic-data-category5, #59A14F)" stroke="var(--st-semantic-tex'
      + 't-primary, #0f172a)" stroke-width="1"/><text x="93" y="1166" font-size="11.5" font-weight="400" text-anchor='
      + '"start" fill="var(--st-semantic-text-primary, #0f172a)">Google</text><circle cx="158.26" cy="1162" r="5" fil'
      + 'l="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-widt'
      + 'h="1"/><text x="168.26" y="1166" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-seman'
      + 'tic-text-primary, #0f172a)">OpenAI</text><circle cx="83" cy="1184" r="4.5" fill="var(--st-semantic-text-seco'
      + 'ndary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="93" y="1188" f'
      + 'ont-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">circle'
      + ': gpt-6-astra</text><rect x="222.87" y="1179.95" width="8.1" height="8.1" fill="var(--st-semantic-text-secon'
      + 'dary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="236.92" y="1188'
      + '" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">squ'
      + 'are: gemini-4-argon</text><circle cx="400.04" cy="1184" r="4.5" fill="var(--st-semantic-text-secondary, #475'
      + '569)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="2.4"/><text x="410.04" y="1188" font-s'
      + 'ize="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Highlighted'
      + '</text><path d="M493.76 1184 L505.76 1184" fill="none" stroke="var(--st-semantic-text-secondary, #475569)" s'
      + 'troke-width="1.3" stroke-dasharray="4 2"/><text x="508.76" y="1188" font-size="11.5" font-weight="400" text-'
      + 'anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Effort progression</text><path d="M641.47 118'
      + '4 L653.47 1184" fill="none" stroke="var(--st-semantic-text-muted, #64748b)" stroke-width="1" stroke-dasharra'
      + 'y="4 3"/><text x="656.47" y="1188" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-sem'
      + 'antic-text-primary, #0f172a)">Iso-F1 (0.1-0.9)</text><text x="78" y="1210" font-size="11.5" font-weight="400'
      + '" text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">Estimator: Unweighted sample · Parti'
      + 'tion: sealed</text></svg>';
    expect(ovf2.svg).toBe(expOvf2);
    const EXP_ISO_OVF2 = [
      { f1: 0.6, rStart: 0.525, rEnd: 0.58,
        segments: [[
          { r: 0.525, p: 0.7, x: 189.0000000000002, y: 58 },
          { r: 0.526, p: 0.6982300884955751, x: 211.20000000000024, y: 68.18682399213412 },
          { r: 0.527, p: 0.69647577092511, x: 233.4000000000003, y: 78.28389623103305 },
          { r: 0.528, p: 0.6947368421052631, x: 255.60000000000034, y: 88.29239766081878 },
          { r: 0.529, p: 0.6930131004366812, x: 277.80000000000035, y: 98.2134885977681 },
          { r: 0.53, p: 0.6913043478260869, x: 300.0000000000004, y: 108.04830917874426 },
          { r: 0.531, p: 0.6896103896103895, x: 322.2000000000005, y: 117.79797979798047 },
          { r: 0.532, p: 0.6879310344827585, x: 344.4000000000005, y: 127.46360153256751 },
          { r: 0.533, p: 0.6862660944206008, x: 366.60000000000053, y: 137.04625655698612 },
          { r: 0.534, p: 0.6846153846153845, x: 388.8000000000006, y: 146.5470085470089 },
          { r: 0.535, p: 0.6829787234042553, x: 411.00000000000057, y: 155.96690307328618 },
          { r: 0.536, p: 0.6813559322033897, x: 433.20000000000067, y: 165.30696798493443 },
          { r: 0.537, p: 0.6797468354430378, x: 455.4000000000007, y: 174.5682137834043 },
          { r: 0.538, p: 0.6781512605042016, x: 477.6000000000007, y: 183.75163398692837 },
          { r: 0.539, p: 0.6765690376569037, x: 499.8000000000008, y: 192.85820548582092 },
          { r: 0.54, p: 0.6749999999999999, x: 522.0000000000008, y: 201.88888888888903 },
          { r: 0.541, p: 0.6734439834024895, x: 544.2000000000008, y: 210.8446288612272 },
          { r: 0.542, p: 0.6719008264462808, x: 566.400000000001, y: 219.72635445362812 },
          { r: 0.543, p: 0.6703703703703703, x: 588.6000000000009, y: 228.53497942386855 },
          { r: 0.544, p: 0.6688524590163933, x: 610.800000000001, y: 237.27140255009147 },
          { r: 0.545, p: 0.6673469387755101, x: 633.000000000001, y: 245.9365079365083 },
          { r: 0.546, p: 0.6658536585365852, x: 655.2000000000011, y: 254.53116531165392 },
          { r: 0.547, p: 0.6643724696356273, x: 677.4000000000011, y: 263.0562303193891 },
          { r: 0.548, p: 0.6629032258064516, x: 699.6000000000012, y: 271.5125448028675 },
          { r: 0.549, p: 0.66144578313253, x: 721.8000000000012, y: 279.9009370816606 },
          { r: 0.55, p: 0.6599999999999999, x: 744.0000000000011, y: 288.2222222222225 },
          { r: 0.551, p: 0.6585657370517927, x: 766.2000000000013, y: 296.4772023019043 },
          { r: 0.552, p: 0.657142857142857, x: 788.4000000000013, y: 304.6666666666672 },
          { r: 0.553, p: 0.6557312252964426, x: 810.6000000000014, y: 312.7913921826971 },
          { r: 0.554, p: 0.6543307086614172, x: 832.8000000000014, y: 320.85214348206534 },
          { r: 0.555, p: 0.6529411764705881, x: 855.0000000000014, y: 328.8496732026148 },
          { r: 0.556, p: 0.6515624999999998, x: 877.2000000000014, y: 336.7847222222231 },
          { r: 0.557, p: 0.6501945525291827, x: 899.4000000000016, y: 344.6580198875929 },
          { r: 0.558, p: 0.6488372093023255, x: 921.6000000000016, y: 352.47028423772656 },
          { r: 0.559, p: 0.6474903474903474, x: 943.8000000000017, y: 360.2222222222226 },
          { r: 0.56, p: 0.6461538461538461, x: 966.0000000000016, y: 367.91452991453025 },
          { r: 0.561, p: 0.6448275862068964, x: 988.2000000000016, y: 375.54789272030723 },
          { r: 0.562, p: 0.6435114503816792, x: 1010.4000000000017, y: 383.12298558100167 },
          { r: 0.5630000000000001, p: 0.6422053231939163, x: 1032.6000000000017, y: 390.64047317279267 },
          { r: 0.5640000000000001, p: 0.6409090909090908, x: 1054.800000000002, y: 398.10101010101084 },
          { r: 0.5650000000000001, p: 0.6396226415094338, x: 1077.0000000000018, y: 405.50524109014736 },
          { r: 0.5660000000000001, p: 0.638345864661654, x: 1099.2000000000019, y: 412.8538011695913 },
          { r: 0.5670000000000001, p: 0.6370786516853931, x: 1121.400000000002, y: 420.14731585518166 },
          { r: 0.5680000000000001, p: 0.635820895522388, x: 1143.600000000002, y: 427.38640132670025 },
          { r: 0.5690000000000001, p: 0.6345724907063196, x: 1165.800000000002, y: 434.5716646014048 },
          { r: 0.5700000000000001, p: 0.6333333333333332, x: 1188.000000000002, y: 441.7037037037044 },
          { r: 0.5710000000000001, p: 0.6321033210332102, x: 1210.200000000002, y: 448.78310783107884 },
          { r: 0.5720000000000001, p: 0.6308823529411763, x: 1232.4000000000021, y: 455.81045751634053 },
          { r: 0.5730000000000001, p: 0.6296703296703295, x: 1254.6000000000022, y: 462.7863247863254 },
          { r: 0.5740000000000001, p: 0.6284671532846714, x: 1276.8000000000022, y: 469.7112733171134 },
          { r: 0.5750000000000001, p: 0.6272727272727271, x: 1299.0000000000023, y: 476.58585858585957 },
          { r: 0.5760000000000001, p: 0.626086956521739, x: 1321.2000000000023, y: 483.4106280193246 },
          { r: 0.5770000000000001, p: 0.6249097472924187, x: 1343.4000000000024, y: 490.1861211391903 },
          { r: 0.5780000000000001, p: 0.6237410071942445, x: 1365.6000000000024, y: 496.912869704237 },
          { r: 0.5790000000000001, p: 0.6225806451612902, x: 1387.8000000000025, y: 503.59139784946296 },
          { r: 0.58, p: 0.6214285714285714, x: 1410, y: 510.22222222222194 },
        ]],
        labelPos: { x: 1406, y: 507.22222222222194, text: "F1=0.6", anchor: "end" as const },
        pathData: 'M189 58 L211.2 68.19 L233.4 78.28 L255.6 88.29 L277.8 98.21 L300 108.05 L322.2 117.8 L344.4 127.46'
          + ' L366.6 137.05 L388.8 146.55 L411 155.97 L433.2 165.31 L455.4 174.57 L477.6 183.75 L499.8 192.86 L522 20'
          + '1.89 L544.2 210.84 L566.4 219.73 L588.6 228.53 L610.8 237.27 L633 245.94 L655.2 254.53 L677.4 263.06 L69'
          + '9.6 271.51 L721.8 279.9 L744 288.22 L766.2 296.48 L788.4 304.67 L810.6 312.79 L832.8 320.85 L855 328.85 '
          + 'L877.2 336.78 L899.4 344.66 L921.6 352.47 L943.8 360.22 L966 367.91 L988.2 375.55 L1010.4 383.12 L1032.6'
          + ' 390.64 L1054.8 398.1 L1077 405.51 L1099.2 412.85 L1121.4 420.15 L1143.6 427.39 L1165.8 434.57 L1188 441'
          + '.7 L1210.2 448.78 L1232.4 455.81 L1254.6 462.79 L1276.8 469.71 L1299 476.59 L1321.2 483.41 L1343.4 490.1'
          + '9 L1365.6 496.91 L1387.8 503.59 L1410 510.22',
      },
    ];
    expect(ovf2.isoCurves).toEqual(EXP_ISO_OVF2);
    const EXP_OVF2_LABELS_A = [
      { clusterIndex: 0, x: 300.0000000000004, y: 1082.4888888888888,
        color: "var(--st-semantic-data-category5, #59A14F)", highlighted: true, radius: 6, priority: 2,
        displayText: "M0",
        parts: [{ text: "M0", color: "var(--st-semantic-data-category5, #59A14F)", highlighted: true }],
        tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
        box: { x1: 122.1185681356649, y1: 964.9888888888888,
          x2: 285.2775681356649, y2: 1073.9888888888888 },
        textX: 124.1185681356649, textY: 1056.2388888888888, distance: 11, angleIndex: 14,
        leader: { sx: 293.89385743171556, sy: 1078.1340039379654,
          tx: 285.2775681356649, ty: 1071.9888888888888, length: 18.083141320025142 },
        columnPolyline: null,
        svg: '<path d="M293.89 1078.13 L285.28 1071.99" fill="none" stroke="var(--st-semantic-data-category5, #59A14'
          + 'F)" stroke-width="1"/><text x="124.12" y="1056.24" font-size="105" font-weight="700" text-anchor="start"'
          + ' fill="var(--st-semantic-data-category5, #59A14F)">M0</text>',
      },
      { clusterIndex: 1, x: 302.2200000000002, y: 1081.337777777778,
        color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
        displayText: "M1",
        parts: [{ text: "M1", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
        tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
        box: { x1: 353.2200000000002, y1: 884.0031865917653,
          x2: 479.0200000000002, y2: 993.0031865917653 },
        textX: 355.2200000000002, textY: 975.2531865917653, distance: 96, angleIndex: 20,
        leader: { sx: 305.90721359171465, sy: 1074.8067398871303,
          tx: 353.2200000000002, ty: 991.0031865917653, length: 103.73687080659438 },
        columnPolyline: null,
        svg: '<path d="M305.91 1074.81 L353.22 991" fill="none" stroke="var(--st-semantic-data-category1, #4E79A7)" '
          + 'stroke-width="1"/><text x="355.22" y="975.25" font-size="105" font-weight="400" text-anchor="start" fill'
          + '="var(--st-semantic-data-category1, #4E79A7)">M1</text>',
      },
      { clusterIndex: 2, x: 304.43999999999994, y: 1082.4888888888888,
        color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
        displayText: "M2",
        parts: [{ text: "M2", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
        tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "column",
        box: { x1: 1426, y1: 494.5,
          x2: 1580.15, y2: 603.5 },
        textX: 1428, textY: 585.75, distance: null, angleIndex: null,
        leader: null,
        columnPolyline: [[304.43999999999994,1082.4888888888888],[1414,549],[1424,549]],
        svg: '<polyline points="304.44,1082.49 1414,549 1424,549" fill="none" stroke="var(--st-semantic-text-muted, '
          + '#64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="585.75" font-size="105" font-weight="400" '
          + 'text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">M2</text>',
      },
      { clusterIndex: 3, x: 306.6599999999997, y: 1081.337777777778,
        color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
        displayText: "M3",
        parts: [{ text: "M3", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
        tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "column",
        box: { x1: 1426, y1: 58.5,
          x2: 1580.15, y2: 167.5 },
        textX: 1428, textY: 149.75, distance: null, angleIndex: null,
        leader: null,
        columnPolyline: [[306.6599999999997,1081.337777777778],[1414,113],[1424,113]],
        svg: '<polyline points="306.66,1081.34 1414,113 1424,113" fill="none" stroke="var(--st-semantic-text-muted, '
          + '#64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="149.75" font-size="105" font-weight="400" '
          + 'text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">M3</text>',
      },
      { clusterIndex: 4, x: 308.8799999999994, y: 1082.4888888888888,
        color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
        displayText: "M4",
        parts: [{ text: "M4", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
        tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "column",
        box: { x1: 1426, y1: 603.5,
          x2: 1580.15, y2: 712.5 },
        textX: 1428, textY: 694.75, distance: null, angleIndex: null,
        leader: null,
        columnPolyline: [[308.8799999999994,1082.4888888888888],[1414,658],[1424,658]],
        svg: '<polyline points="308.88,1082.49 1414,658 1424,658" fill="none" stroke="var(--st-semantic-text-muted, '
          + '#64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="694.75" font-size="105" font-weight="400" '
          + 'text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">M4</text>',
      },
      { clusterIndex: 5, x: 311.0999999999992, y: 1081.337777777778,
        color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
        displayText: "M5",
        parts: [{ text: "M5", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
        tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "column",
        box: { x1: 1426, y1: 167.5,
          x2: 1580.15, y2: 276.5 },
        textX: 1428, textY: 258.75, distance: null, angleIndex: null,
        leader: null,
        columnPolyline: [[311.0999999999992,1081.337777777778],[1414,222],[1424,222]],
        svg: '<polyline points="311.1,1081.34 1414,222 1424,222" fill="none" stroke="var(--st-semantic-text-muted, #'
          + '64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="258.75" font-size="105" font-weight="400" t'
          + 'ext-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">M5</text>',
      },
    ];
    expect(ovf2.labelResult.labels.slice(0, 6)).toEqual(EXP_OVF2_LABELS_A);
    const EXP_OVF2_LABELS_B = [
      { clusterIndex: 6, x: 313.3200000000014, y: 1082.4888888888888,
        color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
        displayText: "M6",
        parts: [{ text: "M6", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
        tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "column",
        box: { x1: 1426, y1: 712.5,
          x2: 1580.15, y2: 821.5 },
        textX: 1428, textY: 803.75, distance: null, angleIndex: null,
        leader: null,
        columnPolyline: [[313.3200000000014,1082.4888888888888],[1414,767],[1424,767]],
        svg: '<polyline points="313.32,1082.49 1414,767 1424,767" fill="none" stroke="var(--st-semantic-text-muted, '
          + '#64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="803.75" font-size="105" font-weight="400" '
          + 'text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">M6</text>',
      },
      { clusterIndex: 7, x: 315.5400000000012, y: 1081.337777777778,
        color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
        displayText: "M7",
        parts: [{ text: "M7", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
        tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "column",
        box: { x1: 1426, y1: 276.5,
          x2: 1580.15, y2: 385.5 },
        textX: 1428, textY: 367.75, distance: null, angleIndex: null,
        leader: null,
        columnPolyline: [[315.5400000000012,1081.337777777778],[1414,331],[1424,331]],
        svg: '<polyline points="315.54,1081.34 1414,331 1424,331" fill="none" stroke="var(--st-semantic-text-muted, '
          + '#64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="367.75" font-size="105" font-weight="400" '
          + 'text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">M7</text>',
      },
      { clusterIndex: 8, x: 317.76000000000096, y: 1082.4888888888888,
        color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
        displayText: "M8",
        parts: [{ text: "M8", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
        tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "column",
        box: { x1: 1426, y1: 821.5,
          x2: 1580.15, y2: 930.5 },
        textX: 1428, textY: 912.75, distance: null, angleIndex: null,
        leader: null,
        columnPolyline: [[317.76000000000096,1082.4888888888888],[1414,876],[1424,876]],
        svg: '<polyline points="317.76,1082.49 1414,876 1424,876" fill="none" stroke="var(--st-semantic-text-muted, '
          + '#64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="912.75" font-size="105" font-weight="400" '
          + 'text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">M8</text>',
      },
      { clusterIndex: 9, x: 319.9800000000007, y: 1081.337777777778,
        color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
        displayText: "M9",
        parts: [{ text: "M9", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
        tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "column",
        box: { x1: 1426, y1: 385.5,
          x2: 1580.15, y2: 494.5 },
        textX: 1428, textY: 476.75, distance: null, angleIndex: null,
        leader: null,
        columnPolyline: [[319.9800000000007,1081.337777777778],[1414,440],[1424,440]],
        svg: '<polyline points="319.98,1081.34 1414,440 1424,440" fill="none" stroke="var(--st-semantic-text-muted, '
          + '#64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="476.75" font-size="105" font-weight="400" '
          + 'text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">M9</text>',
      },
      { clusterIndex: 10, x: 322.2000000000005, y: 1082.4888888888888,
        color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
        displayText: "M10",
        parts: [{ text: "M10", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
        tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "column",
        box: { x1: 1426, y1: 930.5,
          x2: 1611.65, y2: 1039.5 },
        textX: 1428, textY: 1021.75, distance: null, angleIndex: null,
        leader: null,
        columnPolyline: [[322.2000000000005,1082.4888888888888],[1414,985],[1424,985]],
        svg: '<polyline points="322.2,1082.49 1414,985 1424,985" fill="none" stroke="var(--st-semantic-text-muted, #'
          + '64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="1021.75" font-size="105" font-weight="400" '
          + 'text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">M10</text>',
      },
      { clusterIndex: 11, x: 1187.9999999999995, y: 173.11111111111063,
        color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false, radius: 6, priority: 0,
        displayText: "Hi",
        parts: [{ text: "Hi", color: "var(--st-semantic-data-category1, #4E79A7)", highlighted: false }],
        tieCount: 1, tieFootnoteId: null, tieNoteSuffix: null, mode: "greedy",
        box: { x1: 1198.9999999999995, y1: 118.61111111111063,
          x2: 1303.7999999999995, y2: 227.61111111111063 },
        textX: 1200.9999999999995, textY: 209.86111111111063, distance: 5, angleIndex: 0,
        leader: { sx: 1195.4999999999995, sy: 173.11111111111063,
          tx: 1198.9999999999995, ty: 173.11111111111063, length: 11 },
        columnPolyline: null,
        svg: '<path d="M1195.5 173.11 L1199 173.11" fill="none" stroke="var(--st-semantic-data-category1, #4E79A7)" '
          + 'stroke-width="1"/><text x="1201" y="209.86" font-size="105" font-weight="400" text-anchor="start" fill="'
          + 'var(--st-semantic-data-category1, #4E79A7)">Hi</text>',
      },
    ];
    const EXP_LABELS_OVF2 = {
      labels: [...EXP_OVF2_LABELS_A, ...EXP_OVF2_LABELS_B],
      tieFootnotes: [], plotHeight: 1036, rightMargin: 213.65, columnX: 1428, totalWidth: 1623.65,
      fallbackCount: 9, labelOverlaps: 0, markerOverlaps: 0,
      svg: '<path d="M293.89 1078.13 L285.28 1071.99" fill="none" stroke="var(--st-semantic-data-category5, #59A14F)'
        + '" stroke-width="1"/><text x="124.12" y="1056.24" font-size="105" font-weight="700" text-anchor="start" fil'
        + 'l="var(--st-semantic-data-category5, #59A14F)">M0</text><path d="M305.91 1074.81 L353.22 991" fill="none" '
        + 'stroke="var(--st-semantic-data-category1, #4E79A7)" stroke-width="1"/><text x="355.22" y="975.25" font-siz'
        + 'e="105" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">M1</text><'
        + 'polyline points="304.44,1082.49 1414,549 1424,549" fill="none" stroke="var(--st-semantic-text-muted, #6474'
        + '8b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="585.75" font-size="105" font-weight="400" text-an'
        + 'chor="start" fill="var(--st-semantic-data-category1, #4E79A7)">M2</text><polyline points="306.66,1081.34 1'
        + '414,113 1424,113" fill="none" stroke="var(--st-semantic-text-muted, #64748b)" stroke-width="0.8" opacity="'
        + '0.7"/><text x="1428" y="149.75" font-size="105" font-weight="400" text-anchor="start" fill="var(--st-seman'
        + 'tic-data-category1, #4E79A7)">M3</text><polyline points="308.88,1082.49 1414,658 1424,658" fill="none" str'
        + 'oke="var(--st-semantic-text-muted, #64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="694.75" f'
        + 'ont-size="105" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">M4<'
        + '/text><polyline points="311.1,1081.34 1414,222 1424,222" fill="none" stroke="var(--st-semantic-text-muted,'
        + ' #64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="258.75" font-size="105" font-weight="400" t'
        + 'ext-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">M5</text><polyline points="313.32,108'
        + '2.49 1414,767 1424,767" fill="none" stroke="var(--st-semantic-text-muted, #64748b)" stroke-width="0.8" opa'
        + 'city="0.7"/><text x="1428" y="803.75" font-size="105" font-weight="400" text-anchor="start" fill="var(--st'
        + '-semantic-data-category1, #4E79A7)">M6</text><polyline points="315.54,1081.34 1414,331 1424,331" fill="non'
        + 'e" stroke="var(--st-semantic-text-muted, #64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="367'
        + '.75" font-size="105" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7'
        + ')">M7</text><polyline points="317.76,1082.49 1414,876 1424,876" fill="none" stroke="var(--st-semantic-text'
        + '-muted, #64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" y="912.75" font-size="105" font-weight='
        + '"400" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">M8</text><polyline points="319'
        + '.98,1081.34 1414,440 1424,440" fill="none" stroke="var(--st-semantic-text-muted, #64748b)" stroke-width="0'
        + '.8" opacity="0.7"/><text x="1428" y="476.75" font-size="105" font-weight="400" text-anchor="start" fill="v'
        + 'ar(--st-semantic-data-category1, #4E79A7)">M9</text><polyline points="322.2,1082.49 1414,985 1424,985" fil'
        + 'l="none" stroke="var(--st-semantic-text-muted, #64748b)" stroke-width="0.8" opacity="0.7"/><text x="1428" '
        + 'y="1021.75" font-size="105" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category1, '
        + '#4E79A7)">M10</text><path d="M1195.5 173.11 L1199 173.11" fill="none" stroke="var(--st-semantic-data-categ'
        + 'ory1, #4E79A7)" stroke-width="1"/><text x="1201" y="209.86" font-size="105" font-weight="400" text-anchor='
        + '"start" fill="var(--st-semantic-data-category1, #4E79A7)">Hi</text>',
    };
    expect(ovf2).toEqual({
      svg: expOvf2, slug: "office-city", field: "office.city", estimator: "unweighted",
      width: 1623.65, height: 1236, plotHeight: 1036,
      bounds: { xMin: 0.52, xMax: 0.58, yMin: 0.52, yMax: 0.7, explicit: true },
      isoCurves: EXP_ISO_OVF2, plottedArms: mapOvf2Arms(ovf2Res.records, EXP_OVF2_ARM_ROWS),
      nullMetricArms: [], outOfViewportArms: [], labelResult: EXP_LABELS_OVF2, legendFootnotes: [],
      legendNotes: ["Estimator: Unweighted sample · Partition: sealed"],
    });
  });
});
