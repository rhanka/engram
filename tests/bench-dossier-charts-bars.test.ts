import { describe, expect, it } from "vitest";
import type { BenchInterval, BenchResultRecord, BenchResultsFile } from "../src/bench-dossier/results-types.js";
import { BenchResultsValidationError } from "../src/bench-dossier/results-guards.js";
import { SvgPrimitiveError } from "../src/bench-dossier/svg-primitives.js";
import {
  BAR_CHART_INNER_WIDTH, BAR_CHART_LEFT_MARGIN, BAR_CHART_RIGHT_MARGIN, BAR_CHART_ROW_HEIGHT,
  BAR_CHART_TOP_MARGIN, BAR_CHART_WIDTH, BAR_GLYPH_SIZE, BAR_GUTTER_FONT_SIZE, BAR_LANGUAGES,
  BAR_LABEL_FONT_SIZE, BarChartError, RECALL_DOT_RADIUS, failBar,
} from "../src/bench-dossier/charts-bars-types.js";
import {
  extractBarFieldRecords, parseBarChartInput, sortAcceptanceRecords, sortRecallRecords,
} from "../src/bench-dossier/charts-bars-input.js";
import {
  buildAcceptanceCopy, buildRecallCopy, formatAcceptanceRightGutter, formatRecallRightGutter,
} from "../src/bench-dossier/charts-bars-copy.js";
import { computeBarMargins, createBarXMapper, renderBarAxes } from "../src/bench-dossier/charts-bars-axes.js";
import {
  collectBarFamilySwatches, collectSharedStateSwatches, renderBarLegendShell,
} from "../src/bench-dossier/charts-bars-legend.js";
import { collectRecallLegendItems } from "../src/bench-dossier/charts-bars-swatches.js";
import { collectAcceptanceLegendItems } from "../src/bench-dossier/charts-bars-acc-legend.js";
import { buildRecallPlotScene, resolveRecallWhisker } from "../src/bench-dossier/charts-bars-recall-scene.js";
import { renderRecallSortedChart } from "../src/bench-dossier/charts-bars-recall.js";
import {
  buildAcceptancePlotScene, buildFailHatchDefs,
} from "../src/bench-dossier/charts-bars-acceptance-scene.js";
import { renderAcceptanceChart } from "../src/bench-dossier/charts-bars-acceptance.js";
import {
  OVERVIEW_SHEET_PRESETS, OVERVIEW_SHEET_SIZES, extractOverviewPanelBody, parseOverviewSheetInput,
  renderFieldOverviewSheet,
} from "../src/bench-dossier/charts-bars-overview.js";
import { renderPrecisionRecallChart } from "../src/bench-dossier/chart-pr.js";
import { PrecisionRecallChartError } from "../src/bench-dossier/chart-pr-types.js";
import { renderF1CostChart } from "../src/bench-dossier/chart-cost.js";
import { F1CostChartError } from "../src/bench-dossier/chart-cost-types.js";
import { SVG_THEME_CSS } from "../src/bench-dossier/svg-primitives.js";
import { estimateTextWidthPx } from "../src/bench-dossier/label-placer.js";
import type { PlottedAcceptanceArm, PlottedRecallBarArm } from "../src/bench-dossier/charts-bars-types.js";

function catchBar(fn: () => unknown): readonly [string, string, string, string] {
  try { fn(); } catch (err) {
    if (err instanceof BarChartError || err instanceof SvgPrimitiveError
      || err instanceof BenchResultsValidationError || err instanceof PrecisionRecallChartError
      || err instanceof F1CostChartError) return [err.name, err.code, err.path, err.message] as const;
    throw err;
  }
  throw new Error("expected error");
}

describe("BD-10 tree-01: charts-bars types, constants and error metadata", () => {
  it("exports exact bar geometry constants and closed BarChartError metadata", () => {
    expect([
      BAR_CHART_WIDTH, BAR_CHART_ROW_HEIGHT, BAR_CHART_LEFT_MARGIN, BAR_CHART_INNER_WIDTH, BAR_CHART_RIGHT_MARGIN,
      BAR_CHART_LEFT_MARGIN + BAR_CHART_INNER_WIDTH + BAR_CHART_RIGHT_MARGIN, BAR_CHART_TOP_MARGIN,
      BAR_LABEL_FONT_SIZE, BAR_GUTTER_FONT_SIZE, BAR_GLYPH_SIZE, RECALL_DOT_RADIUS, BAR_LANGUAGES,
    ]).toEqual([1300, 22, 250, 800, 250, 1300, 58, 11.5, 11, 10, 3.8, ["en", "fr"]]);
    const plainErr = new BarChartError("UNKNOWN_FIELD", "$.field");
    const detailErr = new BarChartError("COUNT_IDENTITY", "$.records[1].accepted", "sum mismatch");
    expect([
      plainErr instanceof Error, plainErr.name, plainErr.code, plainErr.path, plainErr.message,
      detailErr.code, detailErr.path, detailErr.message,
      catchBar(() => failBar("ESTIMATOR_MISMATCH", "$.records[1].recallInterval", "wrong estimator")),
    ]).toEqual([
      true, "BarChartError", "UNKNOWN_FIELD", "$.field", "UNKNOWN_FIELD at $.field",
      "COUNT_IDENTITY", "$.records[1].accepted", "COUNT_IDENTITY at $.records[1].accepted: sum mismatch",
      ["BarChartError", "ESTIMATOR_MISMATCH", "$.records[1].recallInterval",
        "ESTIMATOR_MISMATCH at $.records[1].recallInterval: wrong estimator"],
    ]);
  });
});

const UNWEIGHTED_WILSON_IV: BenchInterval = {
  estimator: "unweighted", method: "wilson_95_unweighted", clustering: "independent_site",
  valid: true, low: 0.28, high: 0.72,
};
const CLUSTERED_NONE_IV: BenchInterval = {
  estimator: "unweighted", method: "none", clustering: "clustered_record_invalid", valid: false, low: null, high: null,
};
const BOOTSTRAP_IV: BenchInterval = {
  estimator: "weighted", method: "design_bootstrap_95", clustering: "group_resampled",
  valid: true, low: 0.34, high: 0.76,
};

function makeBarRecord(over: Partial<BenchResultRecord> = {}, weighted = false): BenchResultRecord {
  const precision = over.precision === undefined ? 0.6 : over.precision;
  const recall = over.recall === undefined ? 0.5 : over.recall;
  const f1 = over.f1 === undefined ? (precision !== null && recall !== null
    ? (2 * precision * recall) / (precision + recall) : null) : over.f1;
  const pIv = over.precisionInterval ?? (weighted ? BOOTSTRAP_IV : UNWEIGHTED_WILSON_IV);
  const rIv = over.recallInterval ?? (weighted ? BOOTSTRAP_IV : UNWEIGHTED_WILSON_IV);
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
      siteRecallInterval: UNWEIGHTED_WILSON_IV, siteAbstentionSpecificity: 1,
      siteAbstentionInterval: UNWEIGHTED_WILSON_IV,
    },
    unweighted: weighted
      ? {
        precision: 0.1, recall: 0.2, f1: 0.13, precisionInterval: CLUSTERED_NONE_IV,
        recallInterval: CLUSTERED_NONE_IV,
      }
      : { precision, recall, f1, precisionInterval: pIv, recallInterval: rIv },
    weighted: weighted ? {
      scheme: "ht_v1", deff: 1.14, nEff: 18, precision, recall, f1, precisionInterval: pIv, recallInterval: rIv,
    } : null,
    precision, recall, f1, precisionInterval: pIv, recallInterval: rIv,
    indeterminate: { precision: false, recall: false, f1: false }, calls: 20, callsPerItem: 1,
    tokens: { input: 100, output: 50, reasoning: 0, cached: "unknown", total: 150 }, cost: {
      currency: "CAD", costBasisItems: 20, costUnknownReason: null, apiEquivalentTotal: 0.2,
      apiEquivalentPerItem: 0.01, tariffStatus: "primary", tariffSource: "src", tariffAsOf: "2026-11-20",
      fxApplied: null, seatStatus: "unknown", seatMethod: "unknown", seatUnknownReason: "missing-observation",
      seatSharePerItem: "unknown", seatCostPerItem: "unknown", seatPlan: null, seatMonthlyPrice: null,
      seatLimitScale: null, seatPlanSource: null, seatPlanAsOf: null,
    }, ...over,
  };
}

function makeBarResults(
  records: BenchResultRecord[] = [makeBarRecord()], over: Partial<BenchResultsFile["corpus"]> = {},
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

describe("BD-10 tree-02: primary bar extraction for weighted and unweighted records", () => {
  it("extracts primary records for target field under both unweighted and weighted estimators", () => {
    const rA = makeBarRecord({ armId: "a", recall: 0.7, accepted: 18, failed: 2 });
    const rSec = makeBarRecord({ armId: "a", comparator: "alt", isPrimaryComparator: false, recall: 0.1 });
    const rOther = makeBarRecord({ armId: "a", field: "office.province", recall: 0.99 });
    const resU = makeBarResults([rA, rSec, rOther], { fields: ["office.city", "office.province"] });
    const rW = makeBarRecord({ armId: "w", recall: 0.8 }, true);
    const resW = makeBarResults([rW], { primaryEstimator: "weighted" });
    expect([
      extractBarFieldRecords(resU, "office.city", { requireCounts: true }),
      extractBarFieldRecords(resW, "office.city"),
    ]).toEqual([[rA], [rW]]);
  });
});

describe("BD-10 tree-03: parseBarChartInput defaults and deterministic recall/acceptance sorting", () => {
  it("parses absent/undefined/explicit defaults and sorts recall and acceptance with full tie-breakers", () => {
    const rA = makeBarRecord({
      armId: "a", recall: 0.7, f1: 0.65, precision: 0.6, accepted: 18, failed: 2,
      unverifiedQuotesNulled: 3, unverifiedWholeRecordsDropped: 2,
    });
    const rB = makeBarRecord({
      armId: "b", recall: 0.7, f1: 0.72, precision: 0.75, accepted: 18, failed: 2,
      unverifiedQuotesNulled: 3, unverifiedWholeRecordsDropped: 1,
    });
    const rC = makeBarRecord({
      armId: "c", recall: 0.7, f1: 0.72, precision: 0.78, accepted: 18, failed: 2,
      unverifiedQuotesNulled: 1, unverifiedWholeRecordsDropped: null,
    });
    const rF = makeBarRecord({
      armId: "f", recall: 0.7, f1: 0.72, precision: null, accepted: 20, failed: 0,
    });
    const rNull = makeBarRecord({
      armId: "nil", recall: null, f1: null, precision: 0.9, accepted: 19, failed: 1,
      recallInterval: CLUSTERED_NONE_IV, precisionInterval: CLUSTERED_NONE_IV,
    });
    const rNull2 = makeBarRecord({
      armId: "nil2", recall: null, f1: 0.4, precision: 0.8, accepted: 19, failed: 1,
      recallInterval: CLUSTERED_NONE_IV, precisionInterval: CLUSTERED_NONE_IV,
    });
    const rInc = makeBarRecord({
      armId: "inc", incomplete: true, recall: 0.95, f1: 0.9, accepted: 20, failed: 0,
    });
    const res = makeBarResults([rNull, rA, rB, rInc, rC, rNull2, rF]);
    const dAbs = parseBarChartInput({ results: res, field: "  office.city  " }, { requireCounts: true });
    const dUnd = parseBarChartInput({
      results: res, field: "office.city", fontSize: undefined, language: undefined, title: undefined,
    });
    const dExp = parseBarChartInput({
      results: res, field: "office.city", fontSize: 13.5, language: "fr", title: "  Titre  ",
    });
    expect([
      dAbs.field, dAbs.fontSize, dAbs.language, dAbs.title, dAbs.primaryRecords.length,
      dUnd.fontSize, dUnd.language, dUnd.title, dExp.fontSize, dExp.language, dExp.title,
    ]).toEqual(["office.city", 11.5, "en", null, 7, 11.5, "en", null, 13.5, "fr", "Titre"]);
    expect(sortRecallRecords([rNull, rA, rB, rInc, rC, rNull2, rF]).map((r) => r.armId))
      .toEqual(["c", "b", "f", "a", "nil2", "nil", "inc"]);
    expect(sortAcceptanceRecords([rNull, rA, rB, rInc, rC, rF]).map((r) => r.armId))
      .toEqual(["f", "nil", "c", "b", "a", "inc"]);
    const z0 = makeBarRecord({ armId: "z0", attempted: 0, accepted: 0, failed: 0 });
    expect(sortAcceptanceRecords([z0, rF]).map((r) => r.armId)).toEqual(["f", "z0"]);
  });
});

describe("BD-10 tree-04: negatives across every field, non-zero records[1] and symmetric invariants", () => {
  it("refuses closed inputs, unknown field, non-zero comparator/count/estimator mismatches", () => {
    const baseRes = makeBarResults([makeBarRecord({ armId: "a" }), makeBarRecord({ armId: "b" })]);
    const baseIn = { results: baseRes, field: "office.city" };
    expect([
      catchBar(() => parseBarChartInput(null as never)),
      catchBar(() => parseBarChartInput({ ...baseIn, extra: 1 } as never)),
      catchBar(() => parseBarChartInput({ field: "office.city" } as never)),
      catchBar(() => parseBarChartInput({ results: baseRes } as never)),
      catchBar(() => parseBarChartInput({ ...baseIn, field: "  " })),
      catchBar(() => parseBarChartInput({ ...baseIn, field: 123 as never })),
      catchBar(() => parseBarChartInput({ ...baseIn, fontSize: null as never })),
      catchBar(() => parseBarChartInput({ ...baseIn, fontSize: "unknown" as never })),
      catchBar(() => parseBarChartInput({ ...baseIn, fontSize: 0 })),
      catchBar(() => parseBarChartInput({ ...baseIn, fontSize: Number.POSITIVE_INFINITY })),
      catchBar(() => parseBarChartInput({ ...baseIn, language: "de" as never })),
      catchBar(() => parseBarChartInput({ ...baseIn, language: null as never })),
      catchBar(() => parseBarChartInput({ ...baseIn, title: "   " })),
      catchBar(() => parseBarChartInput({ ...baseIn, title: null as never })),
      catchBar(() => parseBarChartInput({ ...baseIn, results: makeBarResults(
        [makeBarRecord(), { ...makeBarRecord(), precision: "unknown" as never }],
      ) })),
      catchBar(() => extractBarFieldRecords(baseRes, "office.unknown")),
      catchBar(() => extractBarFieldRecords(makeBarResults([
        makeBarRecord({ armId: "a" }),
        makeBarRecord({ armId: "b", isPrimaryComparator: false }),
        makeBarRecord({ armId: "b", comparator: "alt", isPrimaryComparator: false }),
      ]), "office.city")),
      catchBar(() => extractBarFieldRecords(makeBarResults([
        makeBarRecord({ armId: "a" }),
        makeBarRecord({ armId: "b", isPrimaryComparator: true }),
        makeBarRecord({ armId: "b", comparator: "alt", isPrimaryComparator: true }),
      ]), "office.city")),
      catchBar(() => extractBarFieldRecords(makeBarResults([
        makeBarRecord({ armId: "a" }), makeBarRecord({ armId: "b", attempted: 19, accepted: 19, failed: 0 }),
      ]), "office.city", { requireCounts: true })),
      catchBar(() => extractBarFieldRecords(makeBarResults([
        makeBarRecord({ armId: "a" }), makeBarRecord({ armId: "b", attempted: 20, accepted: 19, failed: 0 }),
      ]), "office.city", { requireCounts: true })),
      catchBar(() => extractBarFieldRecords(makeBarResults([
        makeBarRecord({ armId: "a", attempted: 0, accepted: 0, failed: 0 }),
      ], { goldenIds: 0 }), "office.city", { requireCounts: true })),
    ]).toEqual([
      ["BenchResultsValidationError", "NOT_OBJECT", "$", "NOT_OBJECT at $"],
      ["BenchResultsValidationError", "UNKNOWN_KEY", "$.extra", "UNKNOWN_KEY at $.extra"],
      ["BenchResultsValidationError", "MISSING_KEY", "$.results", "MISSING_KEY at $.results"],
      ["BenchResultsValidationError", "MISSING_KEY", "$.field", "MISSING_KEY at $.field"],
      ["SvgPrimitiveError", "EMPTY_STRING", "$.field", "EMPTY_STRING at $.field"],
      ["SvgPrimitiveError", "EMPTY_STRING", "$.field", "EMPTY_STRING at $.field"],
      ["SvgPrimitiveError", "BAD_NUMBER", "$.fontSize", "BAD_NUMBER at $.fontSize"],
      ["SvgPrimitiveError", "BAD_NUMBER", "$.fontSize", "BAD_NUMBER at $.fontSize"],
      ["SvgPrimitiveError", "NON_POSITIVE", "$.fontSize", "NON_POSITIVE at $.fontSize"],
      ["SvgPrimitiveError", "BAD_NUMBER", "$.fontSize", "BAD_NUMBER at $.fontSize"],
      ["SvgPrimitiveError", "BAD_ENUM", "$.language", "BAD_ENUM at $.language"],
      ["SvgPrimitiveError", "BAD_ENUM", "$.language", "BAD_ENUM at $.language"],
      ["SvgPrimitiveError", "EMPTY_STRING", "$.title", "EMPTY_STRING at $.title"],
      ["SvgPrimitiveError", "EMPTY_STRING", "$.title", "EMPTY_STRING at $.title"],
      ["BenchResultsValidationError", "WRONG_TYPE", "$.records[1].precision",
        "WRONG_TYPE at $.records[1].precision"],
      ["BarChartError", "UNKNOWN_FIELD", "$.field", "UNKNOWN_FIELD at $.field: office.unknown"],
      ["BarChartError", "PRIMARY_COMPARATOR", "$.records[1].isPrimaryComparator",
        "PRIMARY_COMPARATOR at $.records[1].isPrimaryComparator"],
      ["BarChartError", "PRIMARY_COMPARATOR", "$.records[2].isPrimaryComparator",
        "PRIMARY_COMPARATOR at $.records[2].isPrimaryComparator"],
      ["BarChartError", "ATTEMPTED_MISMATCH", "$.records[1].attempted",
        "ATTEMPTED_MISMATCH at $.records[1].attempted"],
      ["BarChartError", "COUNT_IDENTITY", "$.records[1].accepted", "COUNT_IDENTITY at $.records[1].accepted"],
      ["BarChartError", "COUNT_IDENTITY", "$.records[0].accepted", "COUNT_IDENTITY at $.records[0].accepted"],
    ]);
  });
});

describe("BD-10 tree-05: symmetric N3 estimator mismatches at records[1] and sort rate tie-breakers", () => {
  it("refuses every weighted and unweighted mismatch at records[1] and pins rate-vs-accepted sort", () => {
    const okW = makeBarRecord({ armId: "w-ok" }, true);
    const badW = makeBarRecord({ armId: "w-bad" }, true);
    for (const [patch, path] of [
      [{ weighted: null }, "$.records[1].weighted"],
      [{ precision: 0.5 }, "$.records[1].precision"],
      [{ recall: 0.4 }, "$.records[1].recall"],
      [{ f1: 0.1 }, "$.records[1].f1"],
      [{ weighted: { ...badW.weighted!, f1: 0 }, f1: null }, "$.records[1].f1"],
      [{ weighted: { ...badW.weighted!, f1: null }, f1: 0 }, "$.records[1].f1"],
      [{ precisionInterval: UNWEIGHTED_WILSON_IV }, "$.records[1].precisionInterval.estimator"],
      [{ recallInterval: UNWEIGHTED_WILSON_IV }, "$.records[1].recallInterval.estimator"],
      [{ precisionInterval: { ...BOOTSTRAP_IV, method: "wilson_95_unweighted" } }, "$.records[1].precisionInterval"],
      [{ precisionInterval: { ...BOOTSTRAP_IV, clustering: "independent_site" } }, "$.records[1].precisionInterval"],
      [{ precisionInterval: { ...BOOTSTRAP_IV, valid: false } }, "$.records[1].precisionInterval"],
      [{ precisionInterval: { ...BOOTSTRAP_IV, low: 0.1 } }, "$.records[1].precisionInterval"],
      [{ recallInterval: { ...BOOTSTRAP_IV, high: 0.9 } }, "$.records[1].recallInterval"],
    ] as [Partial<BenchResultRecord>, string][]) {
      expect(catchBar(() => extractBarFieldRecords(
        makeBarResults([okW, { ...badW, ...patch }], { primaryEstimator: "weighted" }), "office.city",
      ))).toEqual(["BarChartError", "ESTIMATOR_MISMATCH", path, `ESTIMATOR_MISMATCH at ${path}`]);
    }
    const okU = makeBarRecord({ armId: "u-ok" });
    const badU = makeBarRecord({ armId: "u-bad" });
    for (const [patch, path] of [
      [{ precision: 0.51 }, "$.records[1].precision"],
      [{ recall: 0.41 }, "$.records[1].recall"],
      [{ f1: 0.99 }, "$.records[1].f1"],
      [{ unweighted: { ...badU.unweighted, f1: 0 }, f1: null }, "$.records[1].f1"],
      [{ unweighted: { ...badU.unweighted, f1: null }, f1: 0 }, "$.records[1].f1"],
      [{ precisionInterval: BOOTSTRAP_IV }, "$.records[1].precisionInterval.estimator"],
      [{ recallInterval: BOOTSTRAP_IV }, "$.records[1].recallInterval.estimator"],
      [{ recallInterval: { ...UNWEIGHTED_WILSON_IV, method: "design_bootstrap_95" } }, "$.records[1].recallInterval"],
      [{ recallInterval: { ...UNWEIGHTED_WILSON_IV, low: 0.1 } }, "$.records[1].recallInterval"],
      [{ recallInterval: { ...UNWEIGHTED_WILSON_IV, high: 0.9 } }, "$.records[1].recallInterval"],
    ] as [Partial<BenchResultRecord>, string][]) {
      expect(catchBar(() => extractBarFieldRecords(
        makeBarResults([okU, { ...badU, ...patch }]), "office.city",
      ))).toEqual(["BarChartError", "ESTIMATOR_MISMATCH", path, `ESTIMATOR_MISMATCH at ${path}`]);
    }
    const rSmall = makeBarRecord({ armId: "s9", attempted: 10, accepted: 9, failed: 1 });
    const rLarge = makeBarRecord({ armId: "l18", attempted: 20, accepted: 18, failed: 2 });
    const rLarge2 = makeBarRecord({ armId: "l18-2", attempted: 20, accepted: 18, failed: 2 });
    const rDrop0 = makeBarRecord({
      armId: "d0", attempted: 20, accepted: 18, failed: 2, unverifiedWholeRecordsDropped: 0,
    });
    expect(sortAcceptanceRecords([rSmall, rLarge, rLarge2, rDrop0]).map((r) => r.armId))
      .toEqual(["l18", "l18-2", "d0", "s9"]);
  });
});

describe("BD-10 tree-06: EN/FR 2x2 copy matrix, customTitle edge cases and right gutters", () => {
  it("covers full estimator x language matrix, empty customTitle and exact gutter formatting", () => {
    expect([
      buildRecallCopy({
        fieldDisplay: "municipalité", estimator: "weighted", partition: "eval", goldenLabel: "pass2",
        campaignId: "lotb", customTitle: null, language: "fr", armCount: 6, whiskerCount: 6, nullRecallCount: 1,
      }),
      buildRecallCopy({
        fieldDisplay: "office city", estimator: "unweighted", partition: "sealed",
        campaignId: "c1", customTitle: "   ", language: "en", armCount: 4, whiskerCount: 0, nullRecallCount: 0,
      }),
      buildRecallCopy({
        fieldDisplay: "ville", estimator: "unweighted", partition: "pilot",
        campaignId: "c2", customTitle: "Custom FR", language: "fr", armCount: 2, whiskerCount: 2, nullRecallCount: 0,
      }),
      buildRecallCopy({
        fieldDisplay: "office province", estimator: "weighted", partition: "blind", goldenLabel: "p1",
        campaignId: "c3", customTitle: "", language: "en", armCount: 3, whiskerCount: 3, nullRecallCount: 1,
      }),
    ]).toEqual([
      {
        estimatorLabel: "Pondéré Horvitz–Thompson", partitionTag: "eval [pass2]",
        title: "municipalité — Rappel trié et F1", subtitle: "Pondéré Horvitz–Thompson · eval [pass2] · lotb",
        xTitle: "Rappel (Pondéré Horvitz–Thompson · eval [pass2])",
        description: "municipalité — Rappel trié et F1 (Pondéré Horvitz–Thompson, eval [pass2]) :"
          + " 6 bras, 6 intervalles, 1 rappels nuls.",
      },
      {
        estimatorLabel: "Unweighted sample", partitionTag: "sealed",
        title: "office city — Sorted Recall & F1", subtitle: "Unweighted sample · sealed · c1",
        xTitle: "Recall (Unweighted sample · sealed)",
        description: "office city — Sorted Recall & F1 (Unweighted sample, sealed):"
          + " 4 arms, 0 whiskers, 0 null recall.",
      },
      {
        estimatorLabel: "Échantillon non pondéré", partitionTag: "pilot",
        title: "Custom FR", subtitle: "Échantillon non pondéré · pilot · c2",
        xTitle: "Rappel (Échantillon non pondéré · pilot)",
        description: "Custom FR (Échantillon non pondéré, pilot) : 2 bras, 2 intervalles, 0 rappels nuls.",
      },
      {
        estimatorLabel: "Horvitz–Thompson weighted", partitionTag: "blind [p1]",
        title: "office province — Sorted Recall & F1", subtitle: "Horvitz–Thompson weighted · blind [p1] · c3",
        xTitle: "Recall (Horvitz–Thompson weighted · blind [p1])",
        description: "office province — Sorted Recall & F1 (Horvitz–Thompson weighted, blind [p1]):"
          + " 3 arms, 3 whiskers, 1 null recall.",
      },
    ]);
    expect([
      formatRecallRightGutter({ recall: 0.75, f1: 0.8 }),
      formatRecallRightGutter({ recall: 0, f1: null }),
      formatRecallRightGutter({ recall: null, f1: null }),
    ]).toEqual(["R 0.750 · F1 0.800", "R 0.000 · F1 n/a", "R n/a · F1 n/a"]);
  });
});

describe("BD-10 tree-07: acceptance EN/FR 2x2 copy matrix and #509/quote-drop gutter", () => {
  it("covers full acceptance estimator x language matrix and nulled/dropped/insufficient gutters", () => {
    expect([
      buildAcceptanceCopy({
        fieldDisplay: "adresse", estimator: "weighted", partition: "eval", goldenLabel: "pass1",
        campaignId: "lotb", customTitle: "", language: "fr", armCount: 5, insufficientTotal: 4, nulledTotal: 7,
      }),
      buildAcceptanceCopy({
        fieldDisplay: "address", estimator: "unweighted", partition: "eval",
        campaignId: "c4", customTitle: "Custom Acc", language: "en", armCount: 2, insufficientTotal: 0, nulledTotal: 1,
      }),
      buildAcceptanceCopy({
        fieldDisplay: "ville", estimator: "unweighted", partition: "sealed",
        campaignId: "c5", customTitle: null, language: "fr", armCount: 3, insufficientTotal: 1, nulledTotal: 0,
      }),
      buildAcceptanceCopy({
        fieldDisplay: "city", estimator: "weighted", partition: "pilot", goldenLabel: "p2",
        campaignId: "c6", customTitle: "  ", language: "en", armCount: 4, insufficientTotal: 2, nulledTotal: 3,
      }),
    ]).toEqual([
      {
        estimatorLabel: "Pondéré Horvitz–Thompson", partitionTag: "eval [pass1]",
        title: "adresse — Acceptation et rejets", subtitle: "Pondéré Horvitz–Thompson · eval [pass1] · lotb",
        xTitle: "Taux d'acceptation (Pondéré Horvitz–Thompson · eval [pass1])",
        description: "adresse — Acceptation et rejets (Pondéré Horvitz–Thompson, eval [pass1]) :"
          + " 5 bras, 7 citations annulées, 4 unités insuffisantes.",
      },
      {
        estimatorLabel: "Unweighted sample", partitionTag: "eval",
        title: "Custom Acc", subtitle: "Unweighted sample · eval · c4",
        xTitle: "Acceptance rate (Unweighted sample · eval)",
        description: "Custom Acc (Unweighted sample, eval): 2 arms, 1 nulled quotes, 0 insufficient units.",
      },
      {
        estimatorLabel: "Échantillon non pondéré", partitionTag: "sealed",
        title: "ville — Acceptation et rejets", subtitle: "Échantillon non pondéré · sealed · c5",
        xTitle: "Taux d'acceptation (Échantillon non pondéré · sealed)",
        description: "ville — Acceptation et rejets (Échantillon non pondéré, sealed) :"
          + " 3 bras, 0 citations annulées, 1 unités insuffisantes.",
      },
      {
        estimatorLabel: "Horvitz–Thompson weighted", partitionTag: "pilot [p2]",
        title: "city — Acceptance & Drops", subtitle: "Horvitz–Thompson weighted · pilot [p2] · c6",
        xTitle: "Acceptance rate (Horvitz–Thompson weighted · pilot [p2])",
        description: "city — Acceptance & Drops (Horvitz–Thompson weighted, pilot [p2]):"
          + " 4 arms, 3 nulled quotes, 2 insufficient units.",
      },
    ]);
    expect([
      formatAcceptanceRightGutter({
        accepted: 18, attempted: 20, unverifiedQuotesNulled: 0, unverifiedWholeRecordsDropped: null, insufficient: 0,
      }),
      formatAcceptanceRightGutter({
        accepted: 18, attempted: 20, unverifiedQuotesNulled: 2, unverifiedWholeRecordsDropped: 0, insufficient: 0,
      }),
      formatAcceptanceRightGutter({
        accepted: 17, attempted: 20, unverifiedQuotesNulled: 3, unverifiedWholeRecordsDropped: 2, insufficient: 5,
      }),
    ]).toEqual(["18/20 · nulled:0", "18/20 · nulled:2", "17/20 · nulled:3 · dropped:2 · gold-insuff:5"]);
  });
});

describe("BD-10 tree-08: dynamic bar margins, X mapper and linear decimal/percent axes", () => {
  it("computes default 1300 and overflow-expanded margins and renders decimal/percent bar axes", () => {
    const emptyLayout = computeBarMargins([], [], 11.5);
    const stdLayout = computeBarMargins(
      [{ text: "Astra low", highlighted: false }, { text: "Cascade", highlighted: true }],
      [{ text: "R 0.750 · F1 0.800", highlighted: false }, { text: "18/20 · nulled:2", highlighted: true }], 11.5,
    );
    const wideLayout = computeBarMargins(
      [{ text: "WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW", highlighted: true }],
      [{ text: "1000/1000 · nulled:999 · dropped:999 · gold-insuff:999", highlighted: true }], 13,
    );
    expect([emptyLayout, stdLayout, wideLayout]).toEqual([
      { ml: 250, mt: 58, iw: 800, mr: 250, totalWidth: 1300, plotHeight: 22 },
      { ml: 250, mt: 58, iw: 800, mr: 250, totalWidth: 1300, plotHeight: 44 },
      { ml: 461, mt: 58, iw: 800, mr: 336, totalWidth: 1597, plotHeight: 22 },
    ]);
    const mapX = createBarXMapper(stdLayout.ml, stdLayout.iw);
    expect([mapX(0), mapX(0.5), mapX(1)]).toEqual([250, 650, 1050]);
    const decAxes = renderBarAxes({
      layout: emptyLayout, tickMode: "decimal", title: "T <1>", subtitle: "S", xTitle: "Recall",
    });
    const EXP_DEC = '<text x="650" y="24" font-size="16" font-weight="700" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">T &lt;1&gt;</text><text x="650" y="44" font-size="12"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">S</text>'
      + '<line x1="250" y1="58" x2="250" y2="80" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ' stroke-width="1"/><text x="250" y="96" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0.0</text><line x1="330" y1="58" x2="330" y2="80"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="330" y="96" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.1</text>'
      + '<line x1="410" y1="58" x2="410" y2="80" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ' stroke-width="1"/><text x="410" y="96" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0.2</text><line x1="490" y1="58" x2="490" y2="80"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="490" y="96" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.3</text>'
      + '<line x1="570" y1="58" x2="570" y2="80" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ' stroke-width="1"/><text x="570" y="96" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0.4</text><line x1="650" y1="58" x2="650" y2="80"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="650" y="96" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.5</text>'
      + '<line x1="730" y1="58" x2="730" y2="80" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ' stroke-width="1"/><text x="730" y="96" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0.6</text><line x1="810" y1="58" x2="810" y2="80"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="810" y="96" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.7</text>'
      + '<line x1="890" y1="58" x2="890" y2="80" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ' stroke-width="1"/><text x="890" y="96" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0.8</text><line x1="970" y1="58" x2="970" y2="80"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="970" y="96" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.9</text>'
      + '<line x1="1050" y1="58" x2="1050" y2="80" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ' stroke-width="1"/><text x="1050" y="96" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">1.0</text><rect x="250" y="58" width="800"'
      + ' height="22" fill="none" stroke="var(--st-semantic-border-strong, #94a3b8)" stroke-width="1"/>'
      + '<text x="650" y="120" font-size="13" font-weight="700" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">Recall</text>';
    expect(decAxes).toBe(EXP_DEC);
  });
});

describe("BD-10 tree-09: renderBarAxes percent ticks and asymmetric margin centering", () => {
  it("renders exact percent axes with asymmetric ml/mr centering title at 690 and xTitle at 720", () => {
    const pctAxes = renderBarAxes({
      layout: { ml: 320, mt: 58, iw: 800, mr: 260, totalWidth: 1380, plotHeight: 44 },
      tickMode: "percent", title: "Acc", subtitle: "Sub", xTitle: "Acceptance",
    });
    const EXP_PCT = '<text x="690" y="24" font-size="16" font-weight="700" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">Acc</text><text x="690" y="44" font-size="12"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">Sub</text>'
      + '<line x1="320" y1="58" x2="320" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ' stroke-width="1"/><text x="320" y="118" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0%</text><line x1="400" y1="58" x2="400" y2="102"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="400" y="118" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">10%</text>'
      + '<line x1="480" y1="58" x2="480" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ' stroke-width="1"/><text x="480" y="118" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">20%</text><line x1="560" y1="58" x2="560" y2="102"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="560" y="118" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">30%</text>'
      + '<line x1="640" y1="58" x2="640" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ' stroke-width="1"/><text x="640" y="118" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">40%</text><line x1="720" y1="58" x2="720" y2="102"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="720" y="118" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">50%</text>'
      + '<line x1="800" y1="58" x2="800" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ' stroke-width="1"/><text x="800" y="118" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">60%</text><line x1="880" y1="58" x2="880" y2="102"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="880" y="118" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">70%</text>'
      + '<line x1="960" y1="58" x2="960" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ' stroke-width="1"/><text x="960" y="118" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">80%</text><line x1="1040" y1="58" x2="1040" y2="102"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="1040" y="118" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">90%</text>'
      + '<line x1="1120" y1="58" x2="1120" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ' stroke-width="1"/><text x="1120" y="118" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">100%</text><rect x="320" y="58" width="800"'
      + ' height="44" fill="none" stroke="var(--st-semantic-border-strong, #94a3b8)" stroke-width="1"/>'
      + '<text x="720" y="142" font-size="13" font-weight="700" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">Acceptance</text>';
    expect(pctAxes).toBe(EXP_PCT);
  });
});

describe("BD-10 tree-10: bar legend shell wrapping at totalWidth - 30 and shared swatches", () => {
  it("wraps legend rows at exact totalWidth - 30 boundary and builds shared family/state swatches", () => {
    const oRec = makeBarRecord({ armId: "o", provider: "OpenAI", model: "gpt-6-astra" });
    const zRec = makeBarRecord({ armId: "z", provider: "Zhipu", model: "zai-glm-5-3" });
    const n250 = ["Estimator: Unweighted sample · Partition: eval", "No primary records for field."];
    const wFit = renderBarLegendShell({
      ml: 250, totalWidth: 425, legendTop: 140, primaryRecords: [oRec, zRec], extraSwatches: [], legendNotes: n250,
    });
    const wWrap = renderBarLegendShell({
      ml: 250, totalWidth: 424, legendTop: 140, primaryRecords: [oRec, zRec], extraSwatches: [], legendNotes: n250,
    });
    const notesTailFit = '<text x="250" y="162" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">Estimator: Unweighted sample ·</text>'
      + '<text x="250" y="180" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">Partition: eval</text>'
      + '<text x="250" y="198" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">No primary records for field.</text>';
    const notesTailWrap = '<text x="250" y="184" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">Estimator: Unweighted sample ·</text>'
      + '<text x="250" y="202" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">Partition: eval</text>'
      + '<text x="250" y="220" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">No primary records for field.</text>';
    expect([wFit, wWrap]).toEqual([
      {
        legendHeight: 84, legendNotes: n250,
        legendXml: '<circle cx="255" cy="136" r="5" fill="var(--st-semantic-data-category1, #4E79A7)"'
          + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="265" y="140"'
          + ' font-size="11.5" font-weight="400" text-anchor="start"'
          + ' fill="var(--st-semantic-text-primary, #0f172a)">OpenAI</text><circle cx="331.29" cy="136" r="5"'
          + ' fill="var(--st-semantic-data-category8, #FF9DA7)" stroke="var(--st-semantic-text-primary, #0f172a)"'
          + ' stroke-width="1"/><text x="341.29" y="140" font-size="11.5" font-weight="400" text-anchor="start"'
          + ` fill="var(--st-semantic-text-primary, #0f172a)">Zhipu</text>${notesTailFit}`,
      },
      {
        legendHeight: 106, legendNotes: n250,
        legendXml: '<circle cx="255" cy="136" r="5" fill="var(--st-semantic-data-category1, #4E79A7)"'
          + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="265" y="140"'
          + ' font-size="11.5" font-weight="400" text-anchor="start"'
          + ' fill="var(--st-semantic-text-primary, #0f172a)">OpenAI</text><circle cx="255" cy="158" r="5"'
          + ' fill="var(--st-semantic-data-category8, #FF9DA7)" stroke="var(--st-semantic-text-primary, #0f172a)"'
          + ' stroke-width="1"/><text x="265" y="162" font-size="11.5" font-weight="400" text-anchor="start"'
          + ` fill="var(--st-semantic-text-primary, #0f172a)">Zhipu</text>${notesTailWrap}`,
      },
    ]);
    const starRec = makeBarRecord({
      armId: "c", provider: "Cascades", model: "cp", isCascade: true, incomplete: true, isHighlighted: true,
    });
    const fams = collectBarFamilySwatches([{ record: oRec, shape: "circle" }, { record: starRec, shape: "star" }]);
    expect([
      fams.map((s) => [s.label, s.draw(250, 140)]),
      collectSharedStateSwatches([{ record: oRec }, { record: starRec }], "en").map((s) => s.label),
      collectSharedStateSwatches([{ record: starRec }], "fr").map((s) => s.label),
    ]).toEqual([
      [
        ["circle: gpt-6-astra", '<circle cx="255" cy="136" r="4.5" fill="var(--st-semantic-text-secondary, #475569)"'
          + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/>'],
        ["star: Cascade", '<polygon points="255,129.25 256.79,133.54 261.42,133.91 257.89,136.94 258.97,141.46'
          + ' 255,139.04 251.03,141.46 252.11,136.94 248.58,133.91 253.21,133.54"'
          + ' fill="var(--st-semantic-text-secondary, #475569)"'
          + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/>'],
      ],
      ["Incomplete", "Highlighted"],
      ["Incomplet", "Mis en avant"],
    ]);
  });
});

describe("BD-10 tree-11: Chart 3 recall legend swatches, CI methods and omitted notes", () => {
  it("emits EN/FR recall CI swatches (bootstrap, Wilson, one-sided) and clustered/zero-support/null notes", () => {
    const oRec = makeBarRecord({ armId: "o", provider: "OpenAI", model: "gpt-6-astra" });
    const mkArm = (over: Partial<PlottedRecallBarArm>): PlottedRecallBarArm => ({
      record: oRec, recall: 0.5, precision: 0.6, f1: 0.54, whisker: null, barWidth: 400, f1X: 682,
      whiskerLowX: null, whiskerHighX: null, y: 58, rowCenterY: 69,
      color: "var(--st-semantic-data-category1, #4E79A7)", shape: "circle", state: "api_filled", effort: "low",
      rightText: "R 0.500 · F1 0.540", ...over,
    });
    const clusRec = makeBarRecord({
      armId: "c1", modelLabel: "Clus", recallInterval: CLUSTERED_NONE_IV, precisionInterval: CLUSTERED_NONE_IV,
    });
    const nilRec = makeBarRecord({
      armId: "n1", modelLabel: "NilR", recall: null, f1: null,
      recallInterval: { ...CLUSTERED_NONE_IV, clustering: "independent_site" },
      precisionInterval: { ...CLUSTERED_NONE_IV, clustering: "independent_site" },
    });
    const zeroCiRec = makeBarRecord({
      armId: "z0", modelLabel: "ZeroCI", recall: 0, f1: null,
      recallInterval: { ...CLUSTERED_NONE_IV, clustering: "independent_site" },
      precisionInterval: { ...CLUSTERED_NONE_IV, clustering: "independent_site" },
    });
    const rClus = collectRecallLegendItems([
      mkArm({ record: clusRec }), mkArm({ record: nilRec, recall: null, f1: null }),
      mkArm({ record: zeroCiRec, recall: 0, f1: null }),
    ], "Unweighted sample", "eval", "en");
    const rFullFr = collectRecallLegendItems([
      mkArm({
        record: makeBarRecord({ incomplete: true, isHighlighted: true }),
        whisker: { low: 0.3, high: 0.7, oneSided: false, method: "design_bootstrap_95" },
      }),
      mkArm({ whisker: { low: 0.2, high: 0.8, oneSided: false, method: "wilson_95_unweighted" } }),
      mkArm({ whisker: { low: 0.4, high: 1, oneSided: true, method: "clopper_pearson_95_one_sided" } }),
    ], "Pondéré Horvitz–Thompson", "eval [pass2]", "fr");
    const rEmptyFr = collectRecallLegendItems([], "Échantillon non pondéré", "sealed", "fr");
    const wSvg = '<path d="M80 113 V119 M80 116 H92 M92 113 V119" fill="none"'
      + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1.5"/>';
    expect([
      rClus.swatches.map((s) => [s.label, s.draw(80, 120)]), rClus.legendNotes,
      rFullFr.swatches.map((s) => s.label),
      [rFullFr.swatches[4]!.draw(80, 120), rFullFr.swatches[5]!.draw(80, 120), rFullFr.swatches[6]!.draw(80, 120)],
      rFullFr.legendNotes, rEmptyFr.legendNotes,
    ]).toEqual([
      [
        ["circle: gpt-6-astra", '<circle cx="85" cy="116" r="4.5" fill="var(--st-semantic-text-secondary, #475569)"'
          + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/>'],
        ["F1", '<circle cx="85" cy="116" r="3.8" fill="var(--st-semantic-text-primary, #0f172a)"'
          + ' stroke="var(--st-semantic-surface-default, #ffffff)" stroke-width="1.2"/>'],
      ],
      [
        "Estimator: Unweighted sample · Partition: eval",
        "CI omitted: clustered multi-record unweighted",
        "CI omitted (zero-support/invalid): ZeroCI",
        "Null recall: NilR",
      ],
      [
        "circle: gpt-6-astra", "Incomplet", "Mis en avant", "F1",
        "Bootstrap stratifié par grappe 95 %", "Wilson 95 % descriptif, niveau site",
        "Clopper–Pearson unilatéral 95 %",
      ],
      [wSvg, wSvg, wSvg],
      ["Estimateur : Pondéré Horvitz–Thompson · Partition : eval [pass2]"],
      ["Estimateur : Échantillon non pondéré · Partition : sealed", "Aucun enregistrement primaire pour ce champ."],
    ]);
  });
});

describe("BD-10 tree-12: Chart 4 acceptance legend swatches, #509/quote-drop and ceiling notes", () => {
  it("builds EN/FR acceptance swatches and ceiling/quote-drop/#509 legend notes", () => {
    const oRec = makeBarRecord({ armId: "o", provider: "OpenAI", model: "gpt-6-astra" });
    const mkAcc = (over: Partial<PlottedAcceptanceArm>): PlottedAcceptanceArm => ({
      record: oRec, accepted: 20, attempted: 20, failed: 0, acceptanceRate: 1, acceptedWidth: 800, failedWidth: 0,
      y: 58, rowCenterY: 69, color: "var(--st-semantic-data-category1, #4E79A7)", shape: "circle",
      state: "api_filled", unverifiedQuotesNulled: 0, unverifiedWholeRecordsDropped: null, insufficient: 0,
      rightText: "20/20 · nulled:0", ...over,
    });
    const aFail = mkAcc({
      record: makeBarRecord({
        armId: "af", modelLabel: "FailA", incomplete: true, isHighlighted: true, accepted: 18, failed: 2,
      }),
      accepted: 18, failed: 2, acceptanceRate: 0.9, acceptedWidth: 720, failedWidth: 80,
      unverifiedQuotesNulled: 3, unverifiedWholeRecordsDropped: 2, insufficient: 4,
    });
    const aNul = mkAcc({
      record: makeBarRecord({ armId: "an", modelLabel: "NulA", accepted: 20, failed: 0 }),
      unverifiedQuotesNulled: 1, unverifiedWholeRecordsDropped: null,
    });
    const accEn = collectAcceptanceLegendItems(
      [aFail, aNul], "office-city", "acceptance", 0.05, "Unweighted sample", "eval", "en",
    );
    const accFr = collectAcceptanceLegendItems(
      [aFail], "office-city", "overview", 0.05, "Pondéré Horvitz–Thompson", "eval [pass1]", "fr",
    );
    const accDis = collectAcceptanceLegendItems(
      [aNul], "office-city", "acceptance", 1, "Unweighted sample", "eval", "en",
    );
    const accEmpty = collectAcceptanceLegendItems(
      [], "office-city", "acceptance", 0, "Unweighted sample", "eval", "en",
    );
    const accEmptyFr = collectAcceptanceLegendItems(
      [], "office-city", "acceptance", 0, "Échantillon non pondéré", "eval", "fr",
    );
    expect([
      accEn.swatches.map((s) => s.label),
      accEn.swatches[1]!.draw(80, 120), accEn.swatches[2]!.draw(80, 120), accEn.swatches[5]!.draw(80, 120),
      accEn.legendNotes, accFr.swatches.map((s) => s.label), accFr.legendNotes,
      accDis.swatches.map((s) => s.label), accDis.legendNotes,
      accEmpty.swatches, accEmpty.legendNotes, accEmptyFr.legendNotes,
    ]).toEqual([
      ["circle: gpt-6-astra", "Accepted", "Failed tail", "Incomplete", "Highlighted", "Acceptance ceiling (95%)"],
      '<rect x="80" y="111" width="12" height="9" fill="var(--st-semantic-text-secondary, #475569)"'
        + ' fill-opacity="0.82"/>',
      '<rect x="80" y="111" width="12" height="9" fill="url(#fig-office-city-acceptance-fail-hatch)"'
        + ' stroke="var(--st-semantic-feedback-error, #dc2626)" stroke-width="0.75"/>',
      '<path d="M86 111 V120" fill="none" stroke="var(--st-semantic-feedback-error, #dc2626)"'
        + ' stroke-width="1.4" stroke-dasharray="4 3"/>',
      [
        "Estimator: Unweighted sample · Partition: eval",
        "Above 5% failure ceiling: FailA",
        "Golden #509 insufficient: FailA (4)",
        "Quote drops: 4 nulled, 2 whole records dropped",
      ],
      ["circle: gpt-6-astra", "Accepté", "Échecs", "Incomplet", "Mis en avant", "Plafond d'acceptation (95 %)"],
      [
        "Estimateur : Pondéré Horvitz–Thompson · Partition : eval [pass1]",
        "Au-dessus du plafond (5 %) : FailA",
        "Unités #509 insuffisantes : FailA (4)",
        "Rejets de citation : 3 annulées, 2 enregistrements rejetés",
      ],
      ["circle: gpt-6-astra", "Accepted"],
      ["Estimator: Unweighted sample · Partition: eval", "Quote drops: 1 nulled"],
      [],
      ["Estimator: Unweighted sample · Partition: eval", "No primary records for field."],
      ["Estimateur : Échantillon non pondéré · Partition : eval", "Aucun enregistrement primaire pour ce champ."],
    ]);
  });
});

describe("BD-10 tree-13: conditional recall whiskers and buildRecallPlotScene", () => {
  it("resolves estimator-paired whiskers (never siteRecallInterval fallback) and builds recall scene", () => {
    const oU = makeBarRecord({
      armId: "u-ok", modelLabel: "UW", recall: 0.5, f1: 0.6, recallInterval: UNWEIGHTED_WILSON_IV,
    });
    const oClus = makeBarRecord({
      armId: "u-clus", provider: "Google", model: "gemini-4-argon", modelLabel: "Clus", recall: 0.7, f1: 0.65,
      recallInterval: CLUSTERED_NONE_IV, precisionInterval: CLUSTERED_NONE_IV,
    });
    const oCp = makeBarRecord({
      armId: "u-cp", provider: "Anthropic", model: "claude-opus-5", modelLabel: "CP1", recall: 0.4, f1: null,
      precision: null, recallInterval: {
        estimator: "unweighted", method: "clopper_pearson_95_one_sided", clustering: "independent_site",
        valid: true, low: 0.25, high: null,
      },
    });
    const oNull = makeBarRecord({
      armId: "u-nil", provider: "Zhipu", model: "zai-glm-5-3", modelLabel: "NilR", recall: null, f1: null,
      recallInterval: UNWEIGHTED_WILSON_IV,
    });
    const oW = makeBarRecord({ armId: "w-1", recall: 0.6, recallInterval: BOOTSTRAP_IV }, true);
    expect([
      resolveRecallWhisker(oU, "unweighted"),
      resolveRecallWhisker(oU, "weighted"),
      resolveRecallWhisker(oClus, "unweighted"),
      resolveRecallWhisker(oCp, "unweighted"),
      resolveRecallWhisker(oNull, "unweighted"),
      resolveRecallWhisker(oW, "weighted"),
    ]).toEqual([
      { low: 0.28, high: 0.72, oneSided: false, method: "wilson_95_unweighted" },
      null,
      null,
      { low: 0.25, high: 1, oneSided: true, method: "clopper_pearson_95_one_sided" },
      null,
      { low: 0.34, high: 0.76, oneSided: false, method: "design_bootstrap_95" },
    ]);
    const scene = buildRecallPlotScene([oU, oClus, oCp, oNull], 11.5, "unweighted");
    expect([
      scene.plottedArms.map((a) => [a.record.armId, a.whisker?.method ?? null, a.barWidth, a.f1X]),
      scene.nullRecallArms.map((r) => r.armId),
      scene.whiskerCount,
    ]).toEqual([
      [["u-clus", null, 560, 770], ["u-ok", "wilson_95_unweighted", 400, 730],
        ["u-cp", "clopper_pearson_95_one_sided", 320, null], ["u-nil", null, 0, null]],
      ["u-nil"],
      2,
    ]);
  });
});

describe("BD-10 tree-14: renderRecallSortedChart orchestrator empty-field exact SVG and result", () => {
  it("renders empty-field Chart 3 SVG byte-for-byte with complete RecallSortedChartResult", () => {
    const emptyRes = makeBarResults([], {
      partition: "sealed", primaryEstimator: "unweighted",
      fieldLabels: { "office.city": { en: "office municipality", fr: "municipalité" } },
    });
    const out = renderRecallSortedChart({ results: emptyRes, field: "office.city" });
    const EXP_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1300 190" width="1300" height="190"'
      + ' role="img" aria-labelledby="fig-office-city-recall-title" aria-describedby="fig-office-city-recall-desc"'
      + ' font-family="var(--st-font-sans, Inter, system-ui, -apple-system, BlinkMacSystemFont, \'Segoe UI\','
      + ' \'DejaVu Sans\', sans-serif)"><title id="fig-office-city-recall-title">office municipality — Sorted'
      + ' Recall &amp; F1</title><desc id="fig-office-city-recall-desc">office municipality — Sorted Recall &amp;'
      + ' F1 (Unweighted sample, sealed): 0 arms, 0 whiskers, 0 null recall.</desc>'
      + `<style>${SVG_THEME_CSS}</style>`
      + '<rect width="1300" height="190" fill="var(--st-semantic-surface-default, #ffffff)"/><text x="650" y="24"'
      + ' font-size="16" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary, #0f172a)">'
      + 'office municipality — Sorted Recall &amp; F1</text><text x="650" y="44" font-size="12" font-weight="400"'
      + ' text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">Unweighted sample · sealed ·'
      + ' lotb-eval</text><line x1="250" y1="58" x2="250" y2="80" stroke="var(--st-semantic-border-subtle, #e2e8f0)'
      + '" stroke-width="1"/><text x="250" y="96" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0.0</text><line x1="330" y1="58" x2="330" y2="80"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="330" y="96" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.1</text>'
      + '<line x1="410" y1="58" x2="410" y2="80" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ' stroke-width="1"/><text x="410" y="96" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0.2</text><line x1="490" y1="58" x2="490" y2="80"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="490" y="96" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.3</text>'
      + '<line x1="570" y1="58" x2="570" y2="80" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ' stroke-width="1"/><text x="570" y="96" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0.4</text><line x1="650" y1="58" x2="650" y2="80"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="650" y="96" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.5</text>'
      + '<line x1="730" y1="58" x2="730" y2="80" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ' stroke-width="1"/><text x="730" y="96" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0.6</text><line x1="810" y1="58" x2="810" y2="80"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="810" y="96" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.7</text>'
      + '<line x1="890" y1="58" x2="890" y2="80" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ' stroke-width="1"/><text x="890" y="96" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0.8</text><line x1="970" y1="58" x2="970" y2="80"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="970" y="96" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.9</text>'
      + '<line x1="1050" y1="58" x2="1050" y2="80" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ' stroke-width="1"/><text x="1050" y="96" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">1.0</text><rect x="250" y="58" width="800"'
      + ' height="22" fill="none" stroke="var(--st-semantic-border-strong, #94a3b8)" stroke-width="1"/>'
      + '<text x="650" y="120" font-size="13" font-weight="700" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">Recall (Unweighted sample · sealed)</text>'
      + '<text x="250" y="146" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">Estimator: Unweighted sample · Partition: sealed</text>'
      + '<text x="250" y="164" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">No primary records for field.</text></svg>';
    expect(out.svg).toBe(EXP_SVG);
    expect(out).toEqual({
      svg: EXP_SVG, slug: "office-city", field: "office.city", estimator: "unweighted",
      width: 1300, height: 190,
      layout: { ml: 250, mt: 58, iw: 800, mr: 250, totalWidth: 1300, plotHeight: 22 },
      plottedArms: [], nullRecallArms: [], whiskerCount: 0,
      legendNotes: ["Estimator: Unweighted sample · Partition: sealed", "No primary records for field."],
    });
  });
});

describe("BD-10 tree-15: Chart 4 acceptance scene, distinct fail hatch and ceiling line", () => {
  it("renders distinct hatch fill for Cascade/Meta failures, incomplete/0-accepted bars and ceiling", () => {
    expect(buildFailHatchDefs("office-city", "acceptance")).toBe(
      '<defs><pattern id="fig-office-city-acceptance-fail-hatch" width="6" height="6"'
      + ' patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6"'
      + ' fill="var(--st-semantic-feedback-error, #dc2626)" fill-opacity="0.18"/>'
      + '<line x1="0" y1="0" x2="0" y2="6" stroke="var(--st-semantic-feedback-error, #dc2626)"'
      + ' stroke-width="2"/></pattern></defs>',
    );
    const casFail = makeBarRecord({
      armId: "cp", provider: "Cascades", model: "cp", modelLabel: "CP", isCascade: true, effort: "cascade",
      isHighlighted: true, accepted: 15, failed: 5, unverifiedQuotesNulled: 2,
      unverifiedWholeRecordsDropped: 1, insufficient: 3,
    });
    const incZero = makeBarRecord({
      armId: "iz", provider: "Meta", model: "muse-spark-1.3", modelLabel: "MetaInc", incomplete: true,
      accepted: 0, failed: 20, unverifiedQuotesNulled: 0, unverifiedWholeRecordsDropped: 0, insufficient: 0,
    });
    const okFull = makeBarRecord({
      armId: "ok", provider: "Google", model: "gemini-4-argon", modelLabel: "Argon",
      accepted: 20, failed: 0, unverifiedQuotesNulled: 1, unverifiedWholeRecordsDropped: null,
    });
    const s1 = buildAcceptancePlotScene([casFail, incZero, okFull], "office-city", "acceptance", 0.05, 11.5);
    const sNoFail = buildAcceptancePlotScene([okFull], "office-city", "acceptance", 1, 11.5);
    const EXP_NO_FAIL = '<rect x="233.5" y="64.5" width="9" height="9"'
      + ' fill="var(--st-semantic-data-category5, #59A14F)" stroke="var(--st-semantic-text-primary, #0f172a)"'
      + ' stroke-width="1"/><text x="228" y="73" font-size="11.5" font-weight="400" text-anchor="end"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">Argon</text><rect x="250" y="61" width="800"'
      + ' height="16" fill="var(--st-semantic-data-category5, #59A14F)" fill-opacity="0.82"/><text x="1060"'
      + ' y="73" font-size="11" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">20/20 · nulled:1</text>';
    expect([
      s1.plottedArms.map((a) => [a.record.armId, a.acceptanceRate, a.acceptedWidth, a.failedWidth, a.rightText]),
      sNoFail.barsXml,
    ]).toEqual([
      [
        ["ok", 1, 800, 0, "20/20 · nulled:1"],
        ["cp", 0.75, 600, 200, "15/20 · nulled:2 · dropped:1 · gold-insuff:3"],
        ["iz", 0, 0, 800, "0/20 · nulled:0"],
      ],
      EXP_NO_FAIL,
    ]);
  });
});

describe("BD-10 tree-16: renderAcceptanceChart orchestrator empty-field exact SVG and result", () => {
  it("renders empty-field Chart 4 SVG byte-for-byte with complete AcceptanceChartResult", () => {
    const emptyRes = makeBarResults([], {
      partition: "pilot", primaryEstimator: "weighted",
      fieldLabels: { "office.city": { en: "office municipality", fr: "municipalité" } },
    });
    const out = renderAcceptanceChart({ results: emptyRes, field: "office.city", language: "fr" });
    const EXP_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1300 212" width="1300" height="212"'
      + ' role="img" aria-labelledby="fig-office-city-acceptance-title"'
      + ' aria-describedby="fig-office-city-acceptance-desc" font-family="var(--st-font-sans, Inter,'
      + ' system-ui, -apple-system, BlinkMacSystemFont, \'Segoe UI\', \'DejaVu Sans\', sans-serif)">'
      + '<title id="fig-office-city-acceptance-title">municipalité — Acceptation et rejets</title>'
      + '<desc id="fig-office-city-acceptance-desc">municipalité — Acceptation et rejets'
      + ' (Pondéré Horvitz–Thompson, pilot) : 0 bras, 0 citations annulées, 0 unités insuffisantes.</desc>'
      + `<style>${SVG_THEME_CSS}</style>`
      + '<rect width="1300" height="212" fill="var(--st-semantic-surface-default, #ffffff)"/><text x="650" y="24"'
      + ' font-size="16" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary, #0f172a)">'
      + 'municipalité — Acceptation et rejets</text><text x="650" y="44" font-size="12" font-weight="400"'
      + ' text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">Pondéré Horvitz–Thompson · pilot'
      + ' · lotb-eval</text><line x1="250" y1="58" x2="250" y2="80" stroke="var(--st-semantic-border-subtle,'
      + ' #e2e8f0)" stroke-width="1"/><text x="250" y="96" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0%</text><line x1="330" y1="58" x2="330" y2="80"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="330" y="96" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">10%</text>'
      + '<line x1="410" y1="58" x2="410" y2="80" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ' stroke-width="1"/><text x="410" y="96" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">20%</text><line x1="490" y1="58" x2="490" y2="80"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="490" y="96" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">30%</text>'
      + '<line x1="570" y1="58" x2="570" y2="80" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ' stroke-width="1"/><text x="570" y="96" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">40%</text><line x1="650" y1="58" x2="650" y2="80"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="650" y="96" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">50%</text>'
      + '<line x1="730" y1="58" x2="730" y2="80" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ' stroke-width="1"/><text x="730" y="96" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">60%</text><line x1="810" y1="58" x2="810" y2="80"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="810" y="96" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">70%</text>'
      + '<line x1="890" y1="58" x2="890" y2="80" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ' stroke-width="1"/><text x="890" y="96" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">80%</text><line x1="970" y1="58" x2="970" y2="80"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="970" y="96" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">90%</text>'
      + '<line x1="1050" y1="58" x2="1050" y2="80" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ' stroke-width="1"/><text x="1050" y="96" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">100%</text><rect x="250" y="58" width="800"'
      + ' height="22" fill="none" stroke="var(--st-semantic-border-strong, #94a3b8)" stroke-width="1"/>'
      + '<text x="650" y="120" font-size="13" font-weight="700" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">Taux d&#39;acceptation (Pondéré Horvitz–Thompson'
      + ' · pilot)</text><line x1="1010" y1="58" x2="1010" y2="80"'
      + ' stroke="var(--st-semantic-feedback-error, #dc2626)" stroke-width="1.4" stroke-dasharray="4 3"/>'
      + '<path d="M256 137 V146" fill="none" stroke="var(--st-semantic-feedback-error, #dc2626)"'
      + ' stroke-width="1.4" stroke-dasharray="4 3"/><text x="265" y="146" font-size="11.5" font-weight="400"'
      + ' text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Plafond d&#39;acceptation (95 %)'
      + '</text><text x="250" y="168" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">Estimateur : Pondéré Horvitz–Thompson · Partition :'
      + ' pilot</text><text x="250" y="186" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">Aucun enregistrement primaire pour ce champ.'
      + '</text></svg>';
    expect(out.svg).toBe(EXP_SVG);
    expect(out).toEqual({
      svg: EXP_SVG, slug: "office-city", field: "office.city", estimator: "weighted", failureCeiling: 0.05,
      width: 1300, height: 212,
      layout: { ml: 250, mt: 58, iw: 800, mr: 250, totalWidth: 1300, plotHeight: 22 },
      plottedArms: [],
      legendNotes: [
        "Estimateur : Pondéré Horvitz–Thompson · Partition : pilot",
        "Aucun enregistrement primaire pour ce champ.",
      ],
    });
  });
});

describe("BD-10 tree-17: 2x2 overview presets, panel body scoping and input validation", () => {
  it("validates presets, scopes panel IDs without duplicates and parses sheetSize/viewport", () => {
    expect([Object.isFrozen(OVERVIEW_SHEET_PRESETS), OVERVIEW_SHEET_PRESETS, OVERVIEW_SHEET_SIZES]).toEqual([
      true,
      {
        "2000x1500": { width: 2000, height: 1500 },
        "1600x1200": { width: 1600, height: 1200 },
        "1500x1125": { width: 1500, height: 1125 },
      },
      ["2000x1500", "1600x1200", "1500x1125"],
    ]);
    const samplePanel = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" width="10" height="10">'
      + '<title id="fig-office-city-acceptance-title">T</title><desc id="fig-office-city-acceptance-desc">D</desc>'
      + '<style>:root{}</style><defs><pattern id="fig-office-city-acceptance-fail-hatch"></pattern></defs>'
      + '<rect fill="url(#fig-office-city-acceptance-fail-hatch)"/></svg>';
    expect(extractOverviewPanelBody(samplePanel, "office-city")).toBe(
      '<defs><pattern id="fig-office-city-overview-sub-acceptance-fail-hatch"></pattern></defs>'
      + '<rect fill="url(#fig-office-city-overview-sub-acceptance-fail-hatch)"/>',
    );
    expect(catchBar(() => extractOverviewPanelBody("<svg></svg>", "office-city"))).toEqual([
      "BarChartError", "INVALID_PANEL_SVG", "$.panelSvg", "INVALID_PANEL_SVG at $.panelSvg",
    ]);
    const res = makeBarResults([makeBarRecord()]);
    const pAbs = parseOverviewSheetInput({ results: res, field: "  office.city  " });
    const pUnd = parseOverviewSheetInput({
      results: res, field: "office.city", sheetSize: undefined, viewport: undefined,
      fontSize: undefined, language: undefined, title: undefined,
    });
    const pExp = parseOverviewSheetInput({
      results: res, field: "office.city", sheetSize: "1600x1200", viewport: "0.1,0.9,0.2,0.8",
      fontSize: 13, language: "fr", title: "  Vue  ",
    });
    expect([
      pAbs.field, pAbs.sheetSize, pAbs.viewport, pAbs.fontSize, pAbs.language, pAbs.title,
      pUnd.sheetSize, pUnd.viewport,
      pExp.sheetSize, pExp.viewport, pExp.fontSize, pExp.language, pExp.title,
      catchBar(() => parseOverviewSheetInput({ results: res, field: "office.city", sheetSize: "800x600" as never })),
      catchBar(() => parseOverviewSheetInput({ results: res, field: "office.city", extra: 1 } as never)),
      catchBar(() => parseOverviewSheetInput({ results: res, field: "office.city", viewport: "0.9,0.1,0,1" })),
    ]).toEqual([
      "office.city", "2000x1500", null, 11.5, "en", null, "2000x1500", null,
      "1600x1200", { rMin: 0.1, rMax: 0.9, pMin: 0.2, pMax: 0.8 }, 13, "fr", "Vue",
      ["SvgPrimitiveError", "BAD_ENUM", "$.sheetSize", "BAD_ENUM at $.sheetSize"],
      ["BenchResultsValidationError", "UNKNOWN_KEY", "$.extra", "UNKNOWN_KEY at $.extra"],
      ["PrecisionRecallChartError", "VIEWPORT_ORDER", "$.viewport.rMin",
        "VIEWPORT_ORDER at $.viewport.rMin: rMin must be < rMax"],
    ]);
  });
});

describe("BD-10 tree-18: charts-bars barrel surface, leaf identities and sheetSize null/unknown", () => {
  it("exports exact 42-key sorted barrel, leaf identities and sheetSize null/unknown negatives", async () => {
    const bars = await import("../src/bench-dossier/charts-bars.js");
    expect(Object.keys(bars).sort()).toEqual([
      "BAR_CHART_INNER_WIDTH", "BAR_CHART_LEFT_MARGIN", "BAR_CHART_RIGHT_MARGIN", "BAR_CHART_ROW_HEIGHT",
      "BAR_CHART_TOP_MARGIN", "BAR_CHART_WIDTH", "BAR_GLYPH_SIZE", "BAR_GUTTER_FONT_SIZE",
      "BAR_LABEL_FONT_SIZE", "BAR_LANGUAGES", "BarChartError", "OVERVIEW_SHEET_PRESETS",
      "OVERVIEW_SHEET_SIZES", "RECALL_DOT_RADIUS", "buildAcceptanceCopy", "buildAcceptancePlotScene",
      "buildFailHatchDefs", "buildRecallCopy", "buildRecallPlotScene", "collectAcceptanceLegendItems",
      "collectBarFamilySwatches", "collectRecallLegendItems", "collectSharedStateSwatches", "computeBarMargins",
      "createBarXMapper", "extractBarFieldRecords", "extractOverviewPanelBody", "failBar",
      "formatAcceptanceRightGutter", "formatRecallRightGutter", "parseBarChartInput", "parseOverviewSheetInput",
      "renderAcceptanceChart", "renderBarAxes", "renderBarLegendShell", "renderFieldOverviewSheet",
      "renderRecallSortedChart", "resolveBarHeaderLabels", "resolveBarTitle", "resolveRecallWhisker",
      "sortAcceptanceRecords", "sortRecallRecords",
    ]);
    expect([
      bars.BAR_CHART_WIDTH, bars.BarChartError, bars.extractBarFieldRecords, bars.parseBarChartInput,
      bars.sortRecallRecords, bars.sortAcceptanceRecords, bars.buildRecallCopy, bars.buildAcceptanceCopy,
      bars.computeBarMargins, bars.renderBarAxes, bars.renderBarLegendShell, bars.collectRecallLegendItems,
      bars.collectAcceptanceLegendItems, bars.resolveRecallWhisker, bars.buildRecallPlotScene,
      bars.renderRecallSortedChart, bars.buildAcceptancePlotScene, bars.renderAcceptanceChart,
      bars.extractOverviewPanelBody, bars.parseOverviewSheetInput, bars.renderFieldOverviewSheet,
    ]).toEqual([
      BAR_CHART_WIDTH, BarChartError, extractBarFieldRecords, parseBarChartInput,
      sortRecallRecords, sortAcceptanceRecords, buildRecallCopy, buildAcceptanceCopy,
      computeBarMargins, renderBarAxes, renderBarLegendShell, collectRecallLegendItems,
      collectAcceptanceLegendItems, resolveRecallWhisker, buildRecallPlotScene,
      renderRecallSortedChart, buildAcceptancePlotScene, renderAcceptanceChart,
      extractOverviewPanelBody, parseOverviewSheetInput, renderFieldOverviewSheet,
    ]);
    const res = makeBarResults([makeBarRecord()]);
    expect([
      catchBar(() => parseOverviewSheetInput({ results: res, field: "office.city", sheetSize: null as never })),
      catchBar(() => parseOverviewSheetInput({ results: res, field: "office.city", sheetSize: "unknown" as never })),
      parseOverviewSheetInput({ results: res, field: "office.city", sheetSize: "1500x1125" }).sheetSize,
    ]).toEqual([
      ["SvgPrimitiveError", "BAD_ENUM", "$.sheetSize", "BAD_ENUM at $.sheetSize"],
      ["SvgPrimitiveError", "BAD_ENUM", "$.sheetSize", "BAD_ENUM at $.sheetSize"],
      "1500x1125",
    ]);
  });
});

describe("BD-10 tree-19: Chart 3 orchestrator unweighted clustered EN sealed exact SVG and result", () => {
  it("renders unweighted clustered Chart 3 with long-label margin, star, null recall and outerRing", () => {
    const mkC = (over: Partial<BenchResultRecord>) =>
      makeBarRecord({ recallInterval: CLUSTERED_NONE_IV, precisionInterval: CLUSTERED_NONE_IV, ...over });
    const rHi = mkC({ armId: "a1", modelLabel: "Astra ultra long label for ml expansion check", effort: "xhigh",
      isHighlighted: true, recall: 0.85, precision: 0.9, f1: 0.874 });
    const rCas = mkC({ armId: "cas", provider: "Cascades", model: "cascade-city", modelLabel: "Cascade",
      effort: "cascade", isCascade: true, recall: 0.72, precision: 0.8, f1: 0.758 });
    const rNil = mkC({ armId: "mis", provider: "Mistral", model: "mistral-small-2603", modelLabel: "MisNil",
      recall: null, precision: 0.75, f1: null });
    const rInc = mkC({ armId: "opu", provider: "Anthropic", model: "claude-opus-5", modelLabel: "OpusInc",
      effort: "high", incomplete: true, isHighlighted: true, recall: 0.92, precision: 0.95, f1: 0.935 });
    const res = { ...makeBarResults([
      rNil, rInc, mkC({ armId: "a1", comparator: "alt", isPrimaryComparator: false, recall: 0.1 }),
      rCas, mkC({ armId: "a1", field: "office.province", recall: 0.99 }), rHi,
    ], { partition: "sealed", goldenLabel: "g1", fields: ["office.province", "office.city"],
      fieldLabels: { "office.city": { en: "office municipality", fr: "municipalité" } } }),
    campaignId: "lotb-sealed" };
    const out = renderRecallSortedChart({ results: res, field: "office.city" });
    const EXP_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1352 318" width="1352" height="318"'
      + ' role="img" aria-labelledby="fig-office-city-recall-title" aria-describedby="fig-office-city-recall-desc"'
      + ' font-family="var(--st-font-sans, Inter, system-ui, -apple-system, BlinkMacSystemFont, \'Segoe UI\', \'DejaVu'
      + ' Sans\', sans-serif)"><title id="fig-office-city-recall-title">office municipality — Sorted Recall &amp; F1'
      + '</title><desc id="fig-office-city-recall-desc">office municipality — Sorted Recall &amp; F1 (Unweighted'
      + ' sample, sealed [g1]): 4 arms, 0 whiskers, 1 null recall.</desc><style>'
      + `${SVG_THEME_CSS}`
      + '</style><rect width="1352" height="318" fill="var(--st-semantic-surface-default, #ffffff)"/><text x="676"'
      + ' y="24" font-size="16" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary,'
      + ' #0f172a)">office municipality — Sorted Recall &amp; F1</text><text x="676" y="44" font-size="12"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">Unweighted sample ·'
      + ' sealed [g1] · lotb-sealed</text><line x1="302" y1="58" x2="302" y2="146" stroke="var(--st-semantic-border-su'
      + 'btle, #e2e8f0)" stroke-width="1"/><text x="302" y="162" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0.0</text><line x1="382" y1="58" x2="382" y2="146"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="382" y="162" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.1</text><line'
      + ' x1="462" y1="58" x2="462" y2="146" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/>'
      + '<text x="462" y="162" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-seco'
      + 'ndary, #475569)">0.2</text><line x1="542" y1="58" x2="542" y2="146" stroke="var(--st-semantic-border-subtle,'
      + ' #e2e8f0)" stroke-width="1"/><text x="542" y="162" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0.3</text><line x1="622" y1="58" x2="622" y2="146"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="622" y="162" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.4</text><line'
      + ' x1="702" y1="58" x2="702" y2="146" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/>'
      + '<text x="702" y="162" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-seco'
      + 'ndary, #475569)">0.5</text><line x1="782" y1="58" x2="782" y2="146" stroke="var(--st-semantic-border-subtle,'
      + ' #e2e8f0)" stroke-width="1"/><text x="782" y="162" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0.6</text><line x1="862" y1="58" x2="862" y2="146"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="862" y="162" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.7</text><line'
      + ' x1="942" y1="58" x2="942" y2="146" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/>'
      + '<text x="942" y="162" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-seco'
      + 'ndary, #475569)">0.8</text><line x1="1022" y1="58" x2="1022" y2="146" stroke="var(--st-semantic-border-subtle'
      + ', #e2e8f0)" stroke-width="1"/><text x="1022" y="162" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0.9</text><line x1="1102" y1="58" x2="1102" y2="146"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="1102" y="162" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">1.0</text><rect'
      + ' x="302" y="58" width="800" height="88" fill="none" stroke="var(--st-semantic-border-strong, #94a3b8)"'
      + ' stroke-width="1"/><text x="702" y="186" font-size="13" font-weight="700" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">Recall (Unweighted sample · sealed [g1])</text><circle'
      + ' cx="290" cy="69" r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-prim'
      + 'ary, #0f172a)" stroke-width="2.4"/><text x="280" y="73" font-size="11.5" font-weight="700" text-anchor="end"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">Astra ultra long label for ml expansion check</text><rect'
      + ' x="302" y="61" width="680" height="16" fill="var(--st-semantic-data-category1, #4E79A7)" fill-opacity="0.78"'
      + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1.4"/><circle cx="1001.2" cy="69" r="3.8"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)" stroke="var(--st-semantic-surface-default, #ffffff)"'
      + ' stroke-width="1.2"/><text x="1112" y="73" font-size="11" font-weight="700" text-anchor="start"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">R 0.850 · F1 0.874</text><polygon points="290,83.5'
      + ' 291.98,88.27 297.13,88.68 293.21,92.04 294.41,97.07 290,94.38 285.59,97.07 286.79,92.04 282.87,88.68'
      + ' 288.02,88.27" fill="var(--st-semantic-feedback-error, #dc2626)" stroke="var(--st-semantic-text-primary,'
      + ' #0f172a)" stroke-width="1"/><text x="280" y="95" font-size="11.5" font-weight="400" text-anchor="end"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">Cascade</text><rect x="302" y="83" width="576" height="16"'
      + ' fill="var(--st-semantic-feedback-error, #dc2626)" fill-opacity="0.78"/><circle cx="908.4" cy="91" r="3.8"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)" stroke="var(--st-semantic-surface-default, #ffffff)"'
      + ' stroke-width="1.2"/><text x="1112" y="95" font-size="11" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">R 0.720 · F1 0.758</text><circle cx="290" cy="113" r="5"'
      + ' fill="var(--st-semantic-data-category7, #B07AA1)" stroke="var(--st-semantic-text-primary, #0f172a)"'
      + ' stroke-width="1"/><text x="280" y="117" font-size="11.5" font-weight="400" text-anchor="end"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">MisNil</text><text x="1112" y="117" font-size="11"'
      + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">R n/a · F1 n/a'
      + '</text><g><circle cx="290" cy="135" r="5" fill="var(--st-semantic-surface-default, #ffffff)"'
      + ' stroke="var(--st-semantic-data-category2, #F28E2B)" stroke-width="1.9" stroke-dasharray="3.5 2"/><circle'
      + ' cx="290" cy="135" r="9" fill="none" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="2.4"/>'
      + '</g><text x="280" y="139" font-size="11.5" font-weight="700" text-anchor="end" fill="var(--st-semantic-text-p'
      + 'rimary, #0f172a)">OpusInc</text><rect x="302" y="127" width="736" height="16" fill="var(--st-semantic-surface'
      + '-default, #ffffff)" stroke="var(--st-semantic-data-category2, #F28E2B)" stroke-width="1.5" stroke-dasharray="'
      + '3.5 2"/><circle cx="1050" cy="135" r="3.8" fill="var(--st-semantic-text-primary, #0f172a)" stroke="var(--st-s'
      + 'emantic-surface-default, #ffffff)" stroke-width="1.2"/><text x="1112" y="139" font-size="11"'
      + ' font-weight="700" text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">R 0.920 · F1 0.935'
      + '</text><circle cx="307" cy="208" r="5" fill="var(--st-semantic-data-category2, #F28E2B)" stroke="var(--st-sem'
      + 'antic-text-primary, #0f172a)" stroke-width="1"/><text x="317" y="212" font-size="11.5" font-weight="400"'
      + ' text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Anthropic</text><circle cx="398.82"'
      + ' cy="208" r="5" fill="var(--st-semantic-data-category7, #B07AA1)" stroke="var(--st-semantic-text-primary,'
      + ' #0f172a)" stroke-width="1"/><text x="408.82" y="212" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">Mistral</text><circle cx="476.73" cy="208" r="5"'
      + ' fill="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)"'
      + ' stroke-width="1"/><text x="486.73" y="212" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">OpenAI</text><circle cx="553.02" cy="208" r="5"'
      + ' fill="var(--st-semantic-feedback-error, #dc2626)" stroke="var(--st-semantic-text-primary, #0f172a)"'
      + ' stroke-width="1"/><text x="563.02" y="212" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">Cascades</text><circle cx="307" cy="230" r="4.5"'
      + ' fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a)"'
      + ' stroke-width="1"/><text x="317" y="234" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">circle: claude-opus-5, gpt-6-astra, mistral-small-4</text>'
      + '<polygon points="636.3,223.25 638.08,227.54 642.71,227.91 639.18,230.94 640.26,235.46 636.3,233.04'
      + ' 632.33,235.46 633.41,230.94 629.88,227.91 634.51,227.54" fill="var(--st-semantic-text-secondary, #475569)"'
      + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="646.3" y="234" font-size="11.5"'
      + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">star: Cascade</text>'
      + '<circle cx="751.23" cy="230" r="4.5" fill="var(--st-semantic-surface-default, #ffffff)" stroke="var(--st-sema'
      + 'ntic-text-secondary, #475569)" stroke-width="1.9" stroke-dasharray="3.5 2"/><text x="761.23" y="234"'
      + ' font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary,'
      + ' #0f172a)">Incomplete</text><circle cx="848.8" cy="230" r="4.5" fill="var(--st-semantic-text-secondary,'
      + ' #475569)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="2.4"/><text x="858.8" y="234"'
      + ' font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary,'
      + ' #0f172a)">Highlighted</text><circle cx="947.52" cy="230" r="3.8" fill="var(--st-semantic-text-primary,'
      + ' #0f172a)" stroke="var(--st-semantic-surface-default, #ffffff)" stroke-width="1.2"/><text x="957.52" y="234"'
      + ' font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">F1'
      + '</text><text x="302" y="256" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-t'
      + 'ext-secondary, #475569)">Estimator: Unweighted sample · Partition: sealed [g1]</text><text x="302" y="274"'
      + ' font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">CI'
      + ' omitted: clustered multi-record unweighted</text><text x="302" y="292" font-size="11.5" font-weight="400"'
      + ' text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">Null recall: MisNil</text></svg>';
    expect(out.svg).toBe(EXP_SVG);
    expect(out).toEqual({
      svg: EXP_SVG, slug: "office-city", field: "office.city", estimator: "unweighted", width: 1352, height: 318,
      layout: { ml: 302, mt: 58, iw: 800, mr: 250, totalWidth: 1352, plotHeight: 88 },
      plottedArms: [
        { record: rHi, recall: 0.85, precision: 0.9, f1: 0.874, whisker: null, barWidth: 680, f1X: 1001.2,
          whiskerLowX: null, whiskerHighX: null, y: 58, rowCenterY: 69, color: "var(--st-semantic-data-category1,"
          + " #4E79A7)", shape: "circle", state: "highlighted", effort: "xhigh", rightText: "R 0.850 · F1 0.874" },
        { record: rCas, recall: 0.72, precision: 0.8, f1: 0.758, whisker: null, barWidth: 576, f1X: 908.4,
          whiskerLowX: null, whiskerHighX: null, y: 80, rowCenterY: 91, color: "var(--st-semantic-feedback-error,"
          + " #dc2626)", shape: "star", state: "api_filled", effort: "cascade", rightText: "R 0.720 · F1 0.758" },
        { record: rNil, recall: null, precision: 0.75, f1: null, whisker: null, barWidth: 0, f1X: null,
          whiskerLowX: null, whiskerHighX: null, y: 102, rowCenterY: 113, color: "var(--st-semantic-data-category7,"
          + " #B07AA1)", shape: "circle", state: "api_filled", effort: "low", rightText: "R n/a · F1 n/a" },
        { record: rInc, recall: 0.92, precision: 0.95, f1: 0.935, whisker: null, barWidth: 736, f1X: 1050,
          whiskerLowX: null, whiskerHighX: null, y: 124, rowCenterY: 135, color: "var(--st-semantic-data-category2,"
          + " #F28E2B)", shape: "circle", state: "incomplete_hollow_dashed", effort: "high",
          rightText: "R 0.920 · F1 0.935" },
      ],
      nullRecallArms: [rNil], whiskerCount: 0, legendNotes: [
        "Estimator: Unweighted sample · Partition: sealed [g1]",
        "CI omitted: clustered multi-record unweighted", "Null recall: MisNil",
      ],
    });
  });
});

describe("BD-10 tree-20: Chart 3 orchestrator weighted HT FR eval bootstrap exact SVG and result", () => {
  it("renders weighted HT FR Chart 3 with bootstrap whiskers, zai alias and field fallback", () => {
    const wIv1: BenchInterval = { ...BOOTSTRAP_IV, low: 0.68, high: 0.88 };
    const wIv2: BenchInterval = { ...BOOTSTRAP_IV, low: 0.42, high: 0.66 };
    const wZero: BenchInterval = {
      estimator: "weighted", method: "none", clustering: "group_resampled", valid: false, low: null, high: null,
    };
    const r1 = makeBarRecord({ armId: "c1", field: "office.full_address", provider: "Cohere", model: "command-a",
      modelLabel: "Cohere HT", effort: "high", isHighlighted: true, recall: 0.78, precision: 0.84, f1: 0.809,
      recallInterval: wIv1 }, true);
    const r2 = makeBarRecord({ armId: "z1", field: "office.full_address", provider: "Zhipu", model: "zai-glm-5-3",
      modelLabel: "GLM HT", effort: "medium", recall: 0.54, precision: 0.62, f1: 0.577, recallInterval: wIv2 }, true);
    const r3 = makeBarRecord({ armId: "g1", field: "office.full_address", provider: "Google",
      model: "gemini-4-hydrogen", modelLabel: "Hydro0CI", recall: 0.3, precision: 0.4, f1: 0.343,
      recallInterval: wZero }, true);
    const res = { ...makeBarResults([
      r3, makeBarRecord({ armId: "c1", field: "office.full_address", comparator: "alt",
        isPrimaryComparator: false, recall: 0.1 }, true), r1,
      makeBarRecord({ armId: "c1", field: "office.city", recall: 0.99 }, true), r2,
    ], { partition: "eval", goldenLabel: "pass2", primaryEstimator: "weighted",
      fields: ["office.city", "office.full_address"],
      krippendorffAlphaByField: { "office.city": 0.8, "office.full_address": 0.85 } }), campaignId: "lotb-ht-fr" };
    const out = renderRecallSortedChart({
      results: res, field: "office.full_address", fontSize: 13, language: "fr", title: undefined,
    });
    const EXP_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1300 278" width="1300" height="278"'
      + ' role="img" aria-labelledby="fig-office-full-address-recall-title" aria-describedby="fig-office-full-address-'
      + 'recall-desc" font-family="var(--st-font-sans, Inter, system-ui, -apple-system, BlinkMacSystemFont, \'Segoe'
      + ' UI\', \'DejaVu Sans\', sans-serif)"><title id="fig-office-full-address-recall-title">office.full_address —'
      + ' Rappel trié et F1</title><desc id="fig-office-full-address-recall-desc">office.full_address —'
      + ' Rappel trié et F1 (Pondéré Horvitz–Thompson, eval [pass2]) : 3 bras, 2 intervalles, 0 rappels nuls.'
      + '</desc><style>'
      + `${SVG_THEME_CSS}`
      + '</style><rect width="1300" height="278" fill="var(--st-semantic-surface-default, #ffffff)"/><text x="650"'
      + ' y="24" font-size="16" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary,'
      + ' #0f172a)">office.full_address — Rappel trié et F1</text><text x="650" y="44" font-size="12"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">Pondéré'
      + ' Horvitz–Thompson · eval [pass2] · lotb-ht-fr</text><line x1="250" y1="58" x2="250" y2="124"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="250" y="140" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.0</text><line'
      + ' x1="330" y1="58" x2="330" y2="124" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/>'
      + '<text x="330" y="140" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-seco'
      + 'ndary, #475569)">0.1</text><line x1="410" y1="58" x2="410" y2="124" stroke="var(--st-semantic-border-subtle,'
      + ' #e2e8f0)" stroke-width="1"/><text x="410" y="140" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0.2</text><line x1="490" y1="58" x2="490" y2="124"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="490" y="140" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.3</text><line'
      + ' x1="570" y1="58" x2="570" y2="124" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/>'
      + '<text x="570" y="140" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-seco'
      + 'ndary, #475569)">0.4</text><line x1="650" y1="58" x2="650" y2="124" stroke="var(--st-semantic-border-subtle,'
      + ' #e2e8f0)" stroke-width="1"/><text x="650" y="140" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0.5</text><line x1="730" y1="58" x2="730" y2="124"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="730" y="140" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.6</text><line'
      + ' x1="810" y1="58" x2="810" y2="124" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/>'
      + '<text x="810" y="140" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-seco'
      + 'ndary, #475569)">0.7</text><line x1="890" y1="58" x2="890" y2="124" stroke="var(--st-semantic-border-subtle,'
      + ' #e2e8f0)" stroke-width="1"/><text x="890" y="140" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0.8</text><line x1="970" y1="58" x2="970" y2="124"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="970" y="140" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.9</text><line'
      + ' x1="1050" y1="58" x2="1050" y2="124" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/>'
      + '<text x="1050" y="140" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-sec'
      + 'ondary, #475569)">1.0</text><rect x="250" y="58" width="800" height="66" fill="none" stroke="var(--st-semanti'
      + 'c-border-strong, #94a3b8)" stroke-width="1"/><text x="650" y="164" font-size="13" font-weight="700"'
      + ' text-anchor="middle" fill="var(--st-semantic-text-primary, #0f172a)">'
      + 'Rappel (Pondéré Horvitz–Thompson · eval [pass2])</text>'
      + '<circle cx="238" cy="69" r="5" fill="var(--st-semantic-data-category4, #76B7B2)"'
      + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="2.4"/><text x="228" y="73" font-size="13"'
      + ' font-weight="700" text-anchor="end" fill="var(--st-semantic-text-primary, #0f172a)">Cohere HT</text><rect'
      + ' x="250" y="61" width="624" height="16" fill="var(--st-semantic-data-category4, #76B7B2)" fill-opacity="0.78"'
      + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1.4"/><path d="M794 65 V73 M794 69 H954 M954'
      + ' 65 V73" fill="none" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1.5"/><circle cx="897.2"'
      + ' cy="69" r="3.8" fill="var(--st-semantic-text-primary, #0f172a)" stroke="var(--st-semantic-surface-default,'
      + ' #ffffff)" stroke-width="1.2"/><text x="1060" y="73" font-size="11" font-weight="700" text-anchor="start"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">R 0.780 · F1 0.809</text><circle cx="238" cy="91" r="5"'
      + ' fill="var(--st-semantic-data-category8, #FF9DA7)" stroke="var(--st-semantic-text-primary, #0f172a)"'
      + ' stroke-width="1"/><text x="228" y="95" font-size="13" font-weight="400" text-anchor="end" fill="var(--st-sem'
      + 'antic-text-primary, #0f172a)">GLM HT</text><rect x="250" y="83" width="432" height="16" fill="var(--st-semant'
      + 'ic-data-category8, #FF9DA7)" fill-opacity="0.78"/><path d="M586 87 V95 M586 91 H778 M778 87 V95" fill="none"'
      + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1.5"/><circle cx="711.6" cy="91" r="3.8"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)" stroke="var(--st-semantic-surface-default, #ffffff)"'
      + ' stroke-width="1.2"/><text x="1060" y="95" font-size="11" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">R 0.540 · F1 0.577</text><polygon points="238,107.2'
      + ' 243.02,115.9 232.98,115.9" fill="var(--st-semantic-data-category5, #59A14F)" stroke="var(--st-semantic-text-'
      + 'primary, #0f172a)" stroke-width="1"/><text x="228" y="117" font-size="13" font-weight="400" text-anchor="end"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">Hydro0CI</text><rect x="250" y="105" width="240" height="16"'
      + ' fill="var(--st-semantic-data-category5, #59A14F)" fill-opacity="0.78"/><circle cx="524.4" cy="113" r="3.8"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)" stroke="var(--st-semantic-surface-default, #ffffff)"'
      + ' stroke-width="1.2"/><text x="1060" y="117" font-size="11" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">R 0.300 · F1 0.343</text><circle cx="255" cy="186" r="5"'
      + ' fill="var(--st-semantic-data-category4, #76B7B2)" stroke="var(--st-semantic-text-primary, #0f172a)"'
      + ' stroke-width="1"/><text x="265" y="190" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">Cohere</text><circle cx="333.37" cy="186" r="5"'
      + ' fill="var(--st-semantic-data-category5, #59A14F)" stroke="var(--st-semantic-text-primary, #0f172a)"'
      + ' stroke-width="1"/><text x="343.37" y="190" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">Google</text><circle cx="408.63" cy="186" r="5"'
      + ' fill="var(--st-semantic-data-category8, #FF9DA7)" stroke="var(--st-semantic-text-primary, #0f172a)"'
      + ' stroke-width="1"/><text x="418.63" y="190" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">Zhipu</text><circle cx="255" cy="208" r="4.5"'
      + ' fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a)"'
      + ' stroke-width="1"/><text x="265" y="212" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">circle: command-a, zai-glm-5.3</text><polygon'
      + ' points="471.71,202.78 476.23,210.61 467.19,210.61" fill="var(--st-semantic-text-secondary, #475569)"'
      + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="481.71" y="212"'
      + ' font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary,'
      + ' #0f172a)">triangle: gemini-4-hydrogen</text><circle cx="668.3" cy="208" r="4.5" fill="var(--st-semantic-text'
      + '-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="2.4"/><text x="678.3"'
      + ' y="212" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary,'
      + ' #0f172a)">Mis en avant</text><circle cx="775.87" cy="208" r="3.8" fill="var(--st-semantic-text-primary,'
      + ' #0f172a)" stroke="var(--st-semantic-surface-default, #ffffff)" stroke-width="1.2"/><text x="785.87" y="212"'
      + ' font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">F1'
      + '</text><path d="M819.91 205 V211 M819.91 208 H831.91 M831.91 205 V211" fill="none" stroke="var(--st-semantic-'
      + 'text-primary, #0f172a)" stroke-width="1.5"/><text x="834.91" y="212" font-size="11.5" font-weight="400"'
      + ' text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Bootstrap stratifié par grappe 95 %'
      + '</text><text x="250" y="234" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-t'
      + 'ext-secondary, #475569)">Estimateur : Pondéré Horvitz–Thompson ·'
      + ' Partition : eval [pass2]</text><text x="250"'
      + ' y="252" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary,'
      + ' #475569)">IC omis (support nul/invalide) : Hydro0CI</text></svg>';
    expect(out.svg).toBe(EXP_SVG);
    expect(out).toEqual({
      svg: EXP_SVG, slug: "office-full-address", field: "office.full_address", estimator: "weighted", width: 1300,
      height: 278, layout: { ml: 250, mt: 58, iw: 800, mr: 250, totalWidth: 1300, plotHeight: 66 },
      plottedArms: [
        { record: r1, recall: 0.78, precision: 0.84, f1: 0.809,
          whisker: { low: 0.68, high: 0.88, oneSided: false, method: "design_bootstrap_95" }, barWidth: 624, f1X: 897.2,
          whiskerLowX: 794, whiskerHighX: 954, y: 58, rowCenterY: 69, color: "var(--st-semantic-data-category4,"
          + " #76B7B2)", shape: "circle", state: "highlighted", effort: "high", rightText: "R 0.780 · F1 0.809" },
        { record: r2, recall: 0.54, precision: 0.62, f1: 0.577,
          whisker: { low: 0.42, high: 0.66, oneSided: false, method: "design_bootstrap_95" }, barWidth: 432,
          f1X: 711.5999999999999, whiskerLowX: 586, whiskerHighX: 778, y: 80, rowCenterY: 91,
          color: "var(--st-semantic-data-category8, #FF9DA7)", shape: "circle", state: "api_filled", effort: "medium",
          rightText: "R 0.540 · F1 0.577" },
        { record: r3, recall: 0.3, precision: 0.4, f1: 0.343, whisker: null, barWidth: 240, f1X: 524.4000000000001,
          whiskerLowX: null, whiskerHighX: null, y: 102, rowCenterY: 113, color: "var(--st-semantic-data-category5,"
          + " #59A14F)", shape: "triangle", state: "api_filled", effort: "low", rightText: "R 0.300 · F1 0.343" },
      ],
      nullRecallArms: [], whiskerCount: 2, legendNotes: [
        "Estimateur : Pondéré Horvitz–Thompson · Partition : eval [pass2]",
        "IC omis (support nul/invalide) : Hydro0CI",
      ],
    });
  });
});

describe("BD-10 tree-21: Chart 3 orchestrator unweighted scalar EN pilot Wilson + CP exact SVG", () => {
  it("renders Wilson & one-sided Clopper-Pearson whiskers, zero recall and trimmed custom title", () => {
    const ivW: BenchInterval = { ...UNWEIGHTED_WILSON_IV, low: 0.5, high: 0.78 };
    const ivCp: BenchInterval = {
      estimator: "unweighted", method: "clopper_pearson_95_one_sided", clustering: "independent_site",
      valid: true, low: 0.25, high: null,
    };
    const ivZero: BenchInterval = {
      estimator: "unweighted", method: "none", clustering: "independent_site", valid: false, low: null, high: null,
    };
    const r1 = makeBarRecord({ armId: "o1", field: "office.province", provider: "OpenAI", model: "gpt-5.6-sol",
      modelLabel: "Sol Wilson", effort: "high", recall: 0.65, precision: 0.72, f1: 0.683, recallInterval: ivW });
    const r2 = makeBarRecord({ armId: "a2", field: "office.province", provider: "Anthropic",
      model: "claude-fable-5-2", modelLabel: "Fable CP", effort: "medium", recall: 0.45, precision: 0.55, f1: 0.495,
      recallInterval: ivCp });
    const r3 = makeBarRecord({ armId: "m3", field: "office.province", provider: "Meta", model: "muse-spark-1.3",
      modelLabel: "Muse Zero", recall: 0, precision: 0, f1: null, recallInterval: ivZero });
    const res = { ...makeBarResults([r3, r1, r2], { partition: "pilot", currency: "USD",
      fields: ["office.province"], krippendorffAlphaByField: { "office.province": 0.9 } }),
    campaignId: "pilot-wilson" };
    const out = renderRecallSortedChart({
      results: res, field: "office.province",
      fontSize: undefined, language: undefined, title: "  Province Custom Title  ",
    });
    const EXP_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1300 278" width="1300" height="278"'
      + ' role="img" aria-labelledby="fig-office-province-recall-title"'
      + ' aria-describedby="fig-office-province-recall-desc" font-family="var(--st-font-sans, Inter, system-ui,'
      + ' -apple-system, BlinkMacSystemFont, \'Segoe UI\', \'DejaVu Sans\', sans-serif)"><title'
      + ' id="fig-office-province-recall-title">Province Custom Title</title><desc'
      + ' id="fig-office-province-recall-desc">Province Custom Title (Unweighted sample, pilot): 3 arms, 2 whiskers,'
      + ' 0 null recall.</desc><style>'
      + `${SVG_THEME_CSS}`
      + '</style><rect width="1300" height="278" fill="var(--st-semantic-surface-default, #ffffff)"/><text x="650"'
      + ' y="24" font-size="16" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary,'
      + ' #0f172a)">Province Custom Title</text><text x="650" y="44" font-size="12" font-weight="400"'
      + ' text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">Unweighted sample · pilot ·'
      + ' pilot-wilson</text><line x1="250" y1="58" x2="250" y2="124" stroke="var(--st-semantic-border-subtle,'
      + ' #e2e8f0)" stroke-width="1"/><text x="250" y="140" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0.0</text><line x1="330" y1="58" x2="330" y2="124"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="330" y="140" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.1</text><line'
      + ' x1="410" y1="58" x2="410" y2="124" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/>'
      + '<text x="410" y="140" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0.2</text><line x1="490" y1="58" x2="490" y2="124"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="490" y="140" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.3</text><line'
      + ' x1="570" y1="58" x2="570" y2="124" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/>'
      + '<text x="570" y="140" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0.4</text><line x1="650" y1="58" x2="650" y2="124"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="650" y="140" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.5</text><line'
      + ' x1="730" y1="58" x2="730" y2="124" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/>'
      + '<text x="730" y="140" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0.6</text><line x1="810" y1="58" x2="810" y2="124"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="810" y="140" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.7</text><line'
      + ' x1="890" y1="58" x2="890" y2="124" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/>'
      + '<text x="890" y="140" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0.8</text><line x1="970" y1="58" x2="970" y2="124"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="970" y="140" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.9</text><line'
      + ' x1="1050" y1="58" x2="1050" y2="124" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/>'
      + '<text x="1050" y="140" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">1.0</text><rect x="250" y="58" width="800" height="66"'
      + ' fill="none" stroke="var(--st-semantic-border-strong, #94a3b8)" stroke-width="1"/><text x="650" y="164"'
      + ' font-size="13" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary,'
      + ' #0f172a)">Recall (Unweighted sample · pilot)</text><rect x="233.5" y="64.5" width="9" height="9"'
      + ' fill="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)"'
      + ' stroke-width="1"/><text x="228" y="73" font-size="11.5" font-weight="400" text-anchor="end"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">Sol Wilson</text><rect x="250" y="61" width="520"'
      + ' height="16" fill="var(--st-semantic-data-category1, #4E79A7)" fill-opacity="0.78"/><path d="M650 65 V73'
      + ' M650 69 H874 M874 65 V73" fill="none" stroke="var(--st-semantic-text-primary, #0f172a)"'
      + ' stroke-width="1.5"/><circle cx="796.4" cy="69" r="3.8" fill="var(--st-semantic-text-primary, #0f172a)"'
      + ' stroke="var(--st-semantic-surface-default, #ffffff)" stroke-width="1.2"/><text x="1060" y="73"'
      + ' font-size="11" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">R'
      + ' 0.650 · F1 0.683</text><polygon points="238,85.2 243.8,91 238,96.8 232.2,91"'
      + ' fill="var(--st-semantic-data-category2, #F28E2B)" stroke="var(--st-semantic-text-primary, #0f172a)"'
      + ' stroke-width="1"/><text x="228" y="95" font-size="11.5" font-weight="400" text-anchor="end"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">Fable CP</text><rect x="250" y="83" width="360" height="16"'
      + ' fill="var(--st-semantic-data-category2, #F28E2B)" fill-opacity="0.78"/><path d="M450 87 V95 M450 91 H1050"'
      + ' fill="none" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1.5"/><circle cx="646" cy="91"'
      + ' r="3.8" fill="var(--st-semantic-text-primary, #0f172a)" stroke="var(--st-semantic-surface-default,'
      + ' #ffffff)" stroke-width="1.2"/><text x="1060" y="95" font-size="11" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">R 0.450 · F1 0.495</text><circle cx="238" cy="113" r="5"'
      + ' fill="var(--st-semantic-data-category3, #E15759)" stroke="var(--st-semantic-text-primary, #0f172a)"'
      + ' stroke-width="1"/><text x="228" y="117" font-size="11.5" font-weight="400" text-anchor="end"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">Muse Zero</text><text x="1060" y="117" font-size="11"'
      + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">R 0.000 · F1 n/a'
      + '</text><circle cx="255" cy="186" r="5" fill="var(--st-semantic-data-category2, #F28E2B)"'
      + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="265" y="190" font-size="11.5"'
      + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Anthropic</text>'
      + '<circle cx="346.82" cy="186" r="5" fill="var(--st-semantic-data-category3, #E15759)"'
      + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="356.82" y="190"'
      + ' font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Meta'
      + '</text><circle cx="411.27" cy="186" r="5" fill="var(--st-semantic-data-category1, #4E79A7)"'
      + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="421.27" y="190"'
      + ' font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary,'
      + ' #0f172a)">OpenAI</text><circle cx="255" cy="208" r="4.5" fill="var(--st-semantic-text-secondary, #475569)"'
      + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="265" y="212" font-size="11.5"'
      + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">circle:'
      + ' muse-spark-1.3</text><rect x="417.87" y="203.95" width="8.1" height="8.1"'
      + ' fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a)"'
      + ' stroke-width="1"/><text x="431.92" y="212" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">square: gpt-5.6-sol</text><polygon points="568.94,202.78'
      + ' 574.16,208 568.94,213.22 563.72,208" fill="var(--st-semantic-text-secondary, #475569)"'
      + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="578.94" y="212"'
      + ' font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary,'
      + ' #0f172a)">diamond: claude-fable-5.2</text><circle cx="755.52" cy="208" r="3.8"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)" stroke="var(--st-semantic-surface-default, #ffffff)"'
      + ' stroke-width="1.2"/><text x="765.52" y="212" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">F1</text><path d="M799.56 205 V211 M799.56 208 H811.56'
      + ' M811.56 205 V211" fill="none" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1.5"/><text'
      + ' x="814.56" y="212" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">descriptive 95% Wilson, site-level</text><path d="M1026.73'
      + ' 205 V211 M1026.73 208 H1038.73 M1038.73 205 V211" fill="none" stroke="var(--st-semantic-text-primary,'
      + ' #0f172a)" stroke-width="1.5"/><text x="1041.73" y="212" font-size="11.5" font-weight="400"'
      + ' text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">one-sided 95% Clopper–Pearson</text>'
      + '<text x="250" y="234" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">Estimator: Unweighted sample · Partition: pilot</text>'
      + '<text x="250" y="252" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">CI omitted (zero-support/invalid): Muse Zero</text></svg>';
    expect(out.svg).toBe(EXP_SVG);
    expect(out).toEqual({
      svg: EXP_SVG, slug: "office-province", field: "office.province", estimator: "unweighted", width: 1300,
      height: 278, layout: { ml: 250, mt: 58, iw: 800, mr: 250, totalWidth: 1300, plotHeight: 66 },
      plottedArms: [
        { record: r1, recall: 0.65, precision: 0.72, f1: 0.683,
          whisker: { low: 0.5, high: 0.78, oneSided: false, method: "wilson_95_unweighted" }, barWidth: 520,
          f1X: 796.4000000000001, whiskerLowX: 650, whiskerHighX: 874, y: 58, rowCenterY: 69,
          color: "var(--st-semantic-data-category1, #4E79A7)", shape: "square", state: "api_filled", effort: "high",
          rightText: "R 0.650 · F1 0.683" },
        { record: r2, recall: 0.45, precision: 0.55, f1: 0.495,
          whisker: { low: 0.25, high: 1, oneSided: true, method: "clopper_pearson_95_one_sided" }, barWidth: 360,
          f1X: 646, whiskerLowX: 450, whiskerHighX: 1050, y: 80, rowCenterY: 91,
          color: "var(--st-semantic-data-category2, #F28E2B)", shape: "diamond", state: "api_filled",
          effort: "medium", rightText: "R 0.450 · F1 0.495" },
        { record: r3, recall: 0, precision: 0, f1: null, whisker: null, barWidth: 0, f1X: null, whiskerLowX: null,
          whiskerHighX: null, y: 102, rowCenterY: 113, color: "var(--st-semantic-data-category3, #E15759)",
          shape: "circle", state: "api_filled", effort: "low", rightText: "R 0.000 · F1 n/a" },
      ],
      nullRecallArms: [], whiskerCount: 2,
      legendNotes: ["Estimator: Unweighted sample · Partition: pilot", "CI omitted (zero-support/invalid): Muse Zero"],
    });
  });
});

describe("BD-10 tree-22: Chart 4 orchestrator weighted EN #509/drops and distinct hatch", () => {
  it("renders weighted EN Chart 4 with Cascade hatch fill, #509 gutter, ceiling boundary and mr > 250", () => {
    const rBound = makeBarRecord({ armId: "g1", field: "office.full_address", provider: "Google",
      model: "gemini-4-argon", modelLabel: "Argon Bound", accepted: 19, failed: 1, unverifiedQuotesNulled: 1,
      unverifiedWholeRecordsDropped: 0, insufficient: 0 }, true);
    const rCas = makeBarRecord({ armId: "cas", field: "office.full_address", provider: "Cascades",
      model: "cas-addr", modelLabel: "Cascade #509", effort: "cascade", isCascade: true, accepted: 16, failed: 4,
      unverifiedQuotesNulled: 2, unverifiedWholeRecordsDropped: 3, insufficient: 5 }, true);
    const res = { ...makeBarResults([rCas, rBound], {
      partition: "eval", goldenLabel: "pass1", primaryEstimator: "weighted",
      fields: ["office.city", "office.full_address"],
      fieldLabels: { "office.full_address": { en: "office full address", fr: "adresse complète" } },
      krippendorffAlphaByField: { "office.city": 0.8, "office.full_address": 0.85 },
    }), campaignId: "lotb-acc-509" };
    const out = renderAcceptanceChart({ results: res, field: "office.full_address" });
    const EXP_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1309 292" width="1309" height="292"'
      + ' role="img" aria-labelledby="fig-office-full-address-acceptance-title"'
      + ' aria-describedby="fig-office-full-address-acceptance-desc" font-family="var(--st-font-sans, Inter,'
      + ' system-ui, -apple-system, BlinkMacSystemFont, \'Segoe UI\', \'DejaVu Sans\', sans-serif)"><title'
      + ' id="fig-office-full-address-acceptance-title">office full address — Acceptance &amp; Drops</title><desc'
      + ' id="fig-office-full-address-acceptance-desc">office full address — Acceptance &amp; Drops'
      + ' (Horvitz–Thompson weighted, eval [pass1]): 2 arms, 3 nulled quotes, 5 insufficient units.</desc><style>'
      + `${SVG_THEME_CSS}`
      + '</style><rect width="1309" height="292" fill="var(--st-semantic-surface-default, #ffffff)"/><text x="654.5"'
      + ' y="24" font-size="16" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary,'
      + ' #0f172a)">office full address — Acceptance &amp; Drops</text><text x="654.5" y="44" font-size="12"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">Horvitz–Thompson'
      + ' weighted · eval [pass1] · lotb-acc-509</text><line x1="250" y1="58" x2="250" y2="102"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="250" y="118" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0%</text><line'
      + ' x1="330" y1="58" x2="330" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/>'
      + '<text x="330" y="118" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">10%</text><line x1="410" y1="58" x2="410" y2="102"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="410" y="118" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">20%</text><line'
      + ' x1="490" y1="58" x2="490" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/>'
      + '<text x="490" y="118" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">30%</text><line x1="570" y1="58" x2="570" y2="102"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="570" y="118" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">40%</text><line'
      + ' x1="650" y1="58" x2="650" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/>'
      + '<text x="650" y="118" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">50%</text><line x1="730" y1="58" x2="730" y2="102"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="730" y="118" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">60%</text><line'
      + ' x1="810" y1="58" x2="810" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/>'
      + '<text x="810" y="118" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">70%</text><line x1="890" y1="58" x2="890" y2="102"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="890" y="118" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">80%</text><line'
      + ' x1="970" y1="58" x2="970" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/>'
      + '<text x="970" y="118" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">90%</text><line x1="1050" y1="58" x2="1050" y2="102"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="1050" y="118" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">100%</text><rect'
      + ' x="250" y="58" width="800" height="44" fill="none" stroke="var(--st-semantic-border-strong, #94a3b8)"'
      + ' stroke-width="1"/><text x="650" y="142" font-size="13" font-weight="700" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">Acceptance rate (Horvitz–Thompson weighted · eval'
      + ' [pass1])</text><defs><pattern id="fig-office-full-address-acceptance-fail-hatch" width="6" height="6"'
      + ' patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6"'
      + ' fill="var(--st-semantic-feedback-error, #dc2626)" fill-opacity="0.18"/><line x1="0" y1="0" x2="0" y2="6"'
      + ' stroke="var(--st-semantic-feedback-error, #dc2626)" stroke-width="2"/></pattern></defs><rect x="233.5"'
      + ' y="64.5" width="9" height="9" fill="var(--st-semantic-data-category5, #59A14F)"'
      + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="228" y="73" font-size="11.5"'
      + ' font-weight="400" text-anchor="end" fill="var(--st-semantic-text-primary, #0f172a)">Argon Bound</text><rect'
      + ' x="250" y="61" width="760" height="16" fill="var(--st-semantic-data-category5, #59A14F)"'
      + ' fill-opacity="0.82"/><rect x="1010" y="61" width="40" height="16"'
      + ' fill="url(#fig-office-full-address-acceptance-fail-hatch)" stroke="var(--st-semantic-feedback-error,'
      + ' #dc2626)" stroke-width="0.75"/><text x="1060" y="73" font-size="11" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">19/20 · nulled:1</text><polygon points="238,83.5'
      + ' 239.98,88.27 245.13,88.68 241.21,92.04 242.41,97.07 238,94.38 233.59,97.07 234.79,92.04 230.87,88.68'
      + ' 236.02,88.27" fill="var(--st-semantic-feedback-error, #dc2626)" stroke="var(--st-semantic-text-primary,'
      + ' #0f172a)" stroke-width="1"/><text x="228" y="95" font-size="11.5" font-weight="400" text-anchor="end"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">Cascade #509</text><rect x="250" y="83" width="640"'
      + ' height="16" fill="var(--st-semantic-feedback-error, #dc2626)" fill-opacity="0.82"/><rect x="890" y="83"'
      + ' width="160" height="16" fill="url(#fig-office-full-address-acceptance-fail-hatch)"'
      + ' stroke="var(--st-semantic-feedback-error, #dc2626)" stroke-width="0.75"/><text x="1060" y="95"'
      + ' font-size="11" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary,'
      + ' #475569)">16/20 · nulled:2 · dropped:3 · gold-insuff:5</text><line x1="1010" y1="58" x2="1010" y2="102"'
      + ' stroke="var(--st-semantic-feedback-error, #dc2626)" stroke-width="1.4" stroke-dasharray="4 3"/><circle'
      + ' cx="255" cy="164" r="5" fill="var(--st-semantic-data-category5, #59A14F)"'
      + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="265" y="168" font-size="11.5"'
      + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Google</text><circle'
      + ' cx="330.26" cy="164" r="5" fill="var(--st-semantic-feedback-error, #dc2626)"'
      + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="340.26" y="168"'
      + ' font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary,'
      + ' #0f172a)">Cascades</text><rect x="250.95" y="181.95" width="8.1" height="8.1"'
      + ' fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a)"'
      + ' stroke-width="1"/><text x="265" y="190" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">square: gemini-4-argon</text><polygon points="428.13,179.25'
      + ' 429.91,183.54 434.54,183.91 431.01,186.94 432.09,191.46 428.13,189.04 424.16,191.46 425.24,186.94'
      + ' 421.71,183.91 426.34,183.54" fill="var(--st-semantic-text-secondary, #475569)"'
      + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="438.13" y="190"'
      + ' font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary,'
      + ' #0f172a)">star: Cascade</text><rect x="538.06" y="181" width="12" height="9"'
      + ' fill="var(--st-semantic-text-secondary, #475569)" fill-opacity="0.82"/><text x="553.06" y="190"'
      + ' font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary,'
      + ' #0f172a)">Accepted</text><rect x="626.43" y="181" width="12" height="9"'
      + ' fill="url(#fig-office-full-address-acceptance-fail-hatch)" stroke="var(--st-semantic-feedback-error,'
      + ' #dc2626)" stroke-width="0.75"/><text x="641.43" y="190" font-size="11.5" font-weight="400"'
      + ' text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Failed tail</text><path d="M724.94 181'
      + ' V190" fill="none" stroke="var(--st-semantic-feedback-error, #dc2626)" stroke-width="1.4"'
      + ' stroke-dasharray="4 3"/><text x="733.94" y="190" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">Acceptance ceiling (95%)</text><text x="250" y="212"'
      + ' font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary,'
      + ' #475569)">Estimator: Horvitz–Thompson weighted · Partition: eval [pass1]</text><text x="250" y="230"'
      + ' font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary,'
      + ' #475569)">Above 5% failure ceiling: Cascade #509</text><text x="250" y="248" font-size="11.5"'
      + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">Golden #509'
      + ' insufficient: Cascade #509 (5)</text><text x="250" y="266" font-size="11.5" font-weight="400"'
      + ' text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">Quote drops: 3 nulled, 3 whole'
      + ' records dropped</text></svg>';
    expect(out.svg).toBe(EXP_SVG);
    expect(out).toEqual({
      svg: EXP_SVG, slug: "office-full-address", field: "office.full_address", estimator: "weighted",
      failureCeiling: 0.05, width: 1309, height: 292,
      layout: { ml: 250, mt: 58, iw: 800, mr: 259, totalWidth: 1309, plotHeight: 44 },
      plottedArms: [
        { record: rBound, accepted: 19, attempted: 20, failed: 1, acceptanceRate: 0.95, acceptedWidth: 760,
          failedWidth: 40, y: 58, rowCenterY: 69, color: "var(--st-semantic-data-category5, #59A14F)",
          shape: "square", state: "api_filled", unverifiedQuotesNulled: 1, unverifiedWholeRecordsDropped: 0,
          insufficient: 0, rightText: "19/20 · nulled:1" },
        { record: rCas, accepted: 16, attempted: 20, failed: 4, acceptanceRate: 0.8, acceptedWidth: 640,
          failedWidth: 160, y: 80, rowCenterY: 91, color: "var(--st-semantic-feedback-error, #dc2626)",
          shape: "star", state: "api_filled", unverifiedQuotesNulled: 2, unverifiedWholeRecordsDropped: 3,
          insufficient: 5, rightText: "16/20 · nulled:2 · dropped:3 · gold-insuff:5" },
      ],
      legendNotes: [
        "Estimator: Horvitz–Thompson weighted · Partition: eval [pass1]",
        "Above 5% failure ceiling: Cascade #509", "Golden #509 insufficient: Cascade #509 (5)",
        "Quote drops: 3 nulled, 3 whole records dropped",
      ],
    });
  });
});

describe("BD-10 tree-23: Chart 4 orchestrator unweighted FR blind zero-accepted & disabled ceiling", () => {
  it("renders unweighted FR Chart 4 with 0/20 hatch tail, outerRing, disabled ceiling and custom title", () => {
    const rFull = makeBarRecord({ armId: "g1", provider: "Google", model: "gemini-4-argon", modelLabel: "Argon Ok",
      accepted: 20, failed: 0 });
    const rZeroInc = makeBarRecord({ armId: "m1", provider: "Meta", model: "muse-spark-1.3",
      modelLabel: "Muse ZeroInc", incomplete: true, isHighlighted: true, accepted: 0, failed: 20 });
    const res = { ...makeBarResults([
      rZeroInc, makeBarRecord({ armId: "g1", comparator: "alt", isPrimaryComparator: false, accepted: 0, failed: 20 }),
      makeBarRecord({ armId: "g1", field: "office.province", accepted: 10, failed: 10 }), rFull,
    ], { partition: "blind", fields: ["office.city", "office.province"],
      fieldLabels: { "office.city": { en: "office municipality", fr: "municipalité" } },
      krippendorffAlphaByField: { "office.city": 0.8, "office.province": 0.85 } }),
    supportFloors: { recallMinPositives: 30, precisionMinPredictions: 30, failureCeiling: 1 },
    campaignId: "blind-acc-fr" };
    const out = renderAcceptanceChart({
      results: res, field: "office.city", fontSize: 12.5, language: "fr", title: "  Acceptation aveugle  ",
    });
    const EXP_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1300 238" width="1300" height="238"'
      + ' role="img" aria-labelledby="fig-office-city-acceptance-title"'
      + ' aria-describedby="fig-office-city-acceptance-desc" font-family="var(--st-font-sans, Inter, system-ui,'
      + ' -apple-system, BlinkMacSystemFont, \'Segoe UI\', \'DejaVu Sans\', sans-serif)"><title'
      + ' id="fig-office-city-acceptance-title">Acceptation aveugle</title><desc'
      + ' id="fig-office-city-acceptance-desc">Acceptation aveugle (Échantillon non pondéré, blind) : 2 bras, 0'
      + ' citations annulées, 0 unités insuffisantes.</desc><style>'
      + `${SVG_THEME_CSS}`
      + '</style><rect width="1300" height="238" fill="var(--st-semantic-surface-default, #ffffff)"/><text x="650"'
      + ' y="24" font-size="16" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary,'
      + ' #0f172a)">Acceptation aveugle</text><text x="650" y="44" font-size="12" font-weight="400"'
      + ' text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">Échantillon non pondéré · blind'
      + ' · blind-acc-fr</text><line x1="250" y1="58" x2="250" y2="102" stroke="var(--st-semantic-border-subtle,'
      + ' #e2e8f0)" stroke-width="1"/><text x="250" y="118" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0%</text><line x1="330" y1="58" x2="330" y2="102"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="330" y="118" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">10%</text><line'
      + ' x1="410" y1="58" x2="410" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/>'
      + '<text x="410" y="118" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">20%</text><line x1="490" y1="58" x2="490" y2="102"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="490" y="118" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">30%</text><line'
      + ' x1="570" y1="58" x2="570" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/>'
      + '<text x="570" y="118" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">40%</text><line x1="650" y1="58" x2="650" y2="102"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="650" y="118" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">50%</text><line'
      + ' x1="730" y1="58" x2="730" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/>'
      + '<text x="730" y="118" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">60%</text><line x1="810" y1="58" x2="810" y2="102"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="810" y="118" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">70%</text><line'
      + ' x1="890" y1="58" x2="890" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/>'
      + '<text x="890" y="118" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">80%</text><line x1="970" y1="58" x2="970" y2="102"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="970" y="118" font-size="11"'
      + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">90%</text><line'
      + ' x1="1050" y1="58" x2="1050" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/>'
      + '<text x="1050" y="118" font-size="11" font-weight="400" text-anchor="middle"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">100%</text><rect x="250" y="58" width="800" height="44"'
      + ' fill="none" stroke="var(--st-semantic-border-strong, #94a3b8)" stroke-width="1"/><text x="650" y="142"'
      + ' font-size="13" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary, #0f172a)">Taux'
      + ' d&#39;acceptation (Échantillon non pondéré · blind)</text><defs><pattern'
      + ' id="fig-office-city-acceptance-fail-hatch" width="6" height="6" patternUnits="userSpaceOnUse"'
      + ' patternTransform="rotate(45)"><rect width="6" height="6" fill="var(--st-semantic-feedback-error, #dc2626)"'
      + ' fill-opacity="0.18"/><line x1="0" y1="0" x2="0" y2="6" stroke="var(--st-semantic-feedback-error, #dc2626)"'
      + ' stroke-width="2"/></pattern></defs><rect x="233.5" y="64.5" width="9" height="9"'
      + ' fill="var(--st-semantic-data-category5, #59A14F)" stroke="var(--st-semantic-text-primary, #0f172a)"'
      + ' stroke-width="1"/><text x="228" y="73" font-size="12.5" font-weight="400" text-anchor="end"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">Argon Ok</text><rect x="250" y="61" width="800" height="16"'
      + ' fill="var(--st-semantic-data-category5, #59A14F)" fill-opacity="0.82"/><text x="1060" y="73" font-size="11"'
      + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">20/20 · nulled:0'
      + '</text><g><circle cx="238" cy="91" r="5" fill="var(--st-semantic-surface-default, #ffffff)"'
      + ' stroke="var(--st-semantic-data-category3, #E15759)" stroke-width="1.9" stroke-dasharray="3.5 2"/><circle'
      + ' cx="238" cy="91" r="9" fill="none" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="2.4"/>'
      + '</g><text x="228" y="95" font-size="12.5" font-weight="700" text-anchor="end"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">Muse ZeroInc</text><rect x="250" y="83" width="800"'
      + ' height="16" fill="url(#fig-office-city-acceptance-fail-hatch)" stroke="var(--st-semantic-feedback-error,'
      + ' #dc2626)" stroke-width="0.75"/><text x="1060" y="95" font-size="11" font-weight="700" text-anchor="start"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">0/20 · nulled:0</text><circle cx="255" cy="164" r="5"'
      + ' fill="var(--st-semantic-data-category5, #59A14F)" stroke="var(--st-semantic-text-primary, #0f172a)"'
      + ' stroke-width="1"/><text x="265" y="168" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">Google</text><circle cx="330.26" cy="164" r="5"'
      + ' fill="var(--st-semantic-data-category3, #E15759)" stroke="var(--st-semantic-text-primary, #0f172a)"'
      + ' stroke-width="1"/><text x="340.26" y="168" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">Meta</text><circle cx="255" cy="186" r="4.5"'
      + ' fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a)"'
      + ' stroke-width="1"/><text x="265" y="190" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">circle: muse-spark-1.3</text><rect x="417.87" y="181.95"'
      + ' width="8.1" height="8.1" fill="var(--st-semantic-text-secondary, #475569)"'
      + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="431.92" y="190"'
      + ' font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary,'
      + ' #0f172a)">square: gemini-4-argon</text><rect x="590.04" y="181" width="12" height="9"'
      + ' fill="var(--st-semantic-text-secondary, #475569)" fill-opacity="0.82"/><text x="605.04" y="190"'
      + ' font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary,'
      + ' #0f172a)">Accepté</text><rect x="671.86" y="181" width="12" height="9"'
      + ' fill="url(#fig-office-city-acceptance-fail-hatch)" stroke="var(--st-semantic-feedback-error, #dc2626)"'
      + ' stroke-width="0.75"/><text x="686.86" y="190" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">Échecs</text><circle cx="754.18" cy="186" r="4.5"'
      + ' fill="var(--st-semantic-surface-default, #ffffff)" stroke="var(--st-semantic-text-secondary, #475569)"'
      + ' stroke-width="1.9" stroke-dasharray="3.5 2"/><text x="764.18" y="190" font-size="11.5" font-weight="400"'
      + ' text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Incomplet</text><circle cx="845.2"'
      + ' cy="186" r="4.5" fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary,'
      + ' #0f172a)" stroke-width="2.4"/><text x="855.2" y="190" font-size="11.5" font-weight="400"'
      + ' text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Mis en avant</text><text x="250"'
      + ' y="212" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary,'
      + ' #475569)">Estimateur : Échantillon non pondéré · Partition : blind</text></svg>';
    expect(out.svg).toBe(EXP_SVG);
    expect(out).toEqual({
      svg: EXP_SVG, slug: "office-city", field: "office.city", estimator: "unweighted", failureCeiling: 1,
      width: 1300, height: 238, layout: { ml: 250, mt: 58, iw: 800, mr: 250, totalWidth: 1300, plotHeight: 44 },
      plottedArms: [
        { record: rFull, accepted: 20, attempted: 20, failed: 0, acceptanceRate: 1, acceptedWidth: 800, failedWidth: 0,
          y: 58, rowCenterY: 69, color: "var(--st-semantic-data-category5, #59A14F)", shape: "square",
          state: "api_filled", unverifiedQuotesNulled: 0, unverifiedWholeRecordsDropped: null, insufficient: 0,
          rightText: "20/20 · nulled:0" },
        { record: rZeroInc, accepted: 0, attempted: 20, failed: 20, acceptanceRate: 0, acceptedWidth: 0,
          failedWidth: 800, y: 80, rowCenterY: 91, color: "var(--st-semantic-data-category3, #E15759)",
          shape: "circle", state: "incomplete_hollow_dashed", unverifiedQuotesNulled: 0,
          unverifiedWholeRecordsDropped: null, insufficient: 0, rightText: "0/20 · nulled:0" },
      ],
      legendNotes: ["Estimateur : Échantillon non pondéré · Partition : blind"],
    });
  });
});

function makeOvCaseF() {
  const bIv1: BenchInterval = { estimator: "weighted", method: "design_bootstrap_95",
    clustering: "group_resampled", valid: true, low: 0.62, high: 0.86 };
  const bIv2: BenchInterval = { estimator: "weighted", method: "design_bootstrap_95",
    clustering: "group_resampled", valid: true, low: 0.5, high: 0.78 };
  const b1 = makeBarRecord({ armId: "o1", provider: "OpenAI", model: "gpt-6-astra", modelLabel: "Astra",
    effort: "high", precision: 0.85, recall: 0.75, f1: 0.797, accepted: 18, failed: 2, unverifiedQuotesNulled: 1,
    precisionInterval: bIv1, recallInterval: bIv1 }, true);
  const b2 = makeBarRecord({ armId: "c1", provider: "Cascades", model: "cas-city", modelLabel: "Casc",
    effort: "cascade", isCascade: true, isHighlighted: true, precision: 0.75, recall: 0.65, f1: 0.696,
    accepted: 16, failed: 4, insufficient: 2, unverifiedWholeRecordsDropped: 1, precisionInterval: bIv2,
    recallInterval: bIv2 }, true);
  const r1: BenchResultRecord = {
    ...b1, cost: { ...b1.cost, apiEquivalentTotal: 0.4, apiEquivalentPerItem: 0.02 },
  };
  const r2: BenchResultRecord = { ...b2, cost: { ...b2.cost, apiEquivalentTotal: 1, apiEquivalentPerItem: 0.05 } };
  const results = { ...makeBarResults([r1, r2], { partition: "eval", goldenLabel: "pass2",
    primaryEstimator: "weighted", costBasisLabel: "attempted_id",
    fieldLabels: { "office.city": { en: "office municipality", fr: "municipalité" } } }), campaignId: "ov-ht-fr" };
  return { r1, r2, results };
}

const OV_F_PR_BODY = '<rect width="1440" height="960" fill="var(--st-semantic-surface-default, #ffffff)"/><text'
  + ' x="720" y="24" font-size="16" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary,'
  + ' #0f172a)">municipalité — Précision et rappel</text><text x="720" y="44" font-size="12" font-weight="400"'
  + ' text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">Pondéré Horvitz–Thompson · eval'
  + ' [pass2] · ov-ht-fr</text><line x1="78" y1="58" x2="78" y2="818" stroke="var(--st-semantic-border-subtle,'
  + ' #e2e8f0)" stroke-width="1"/><text x="78" y="836" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.62</text><line x1="244.5" y1="58" x2="244.5" y2="818"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="244.5" y="836" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.64</text><line'
  + ' x1="411" y1="58" x2="411" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text'
  + ' x="411" y="836" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">0.66</text><line x1="577.5" y1="58" x2="577.5" y2="818" stroke="var(--st-semantic-border-subtle,'
  + ' #e2e8f0)" stroke-width="1"/><text x="577.5" y="836" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.68</text><line x1="744" y1="58" x2="744" y2="818"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="744" y="836" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.70</text><line'
  + ' x1="910.5" y1="58" x2="910.5" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/>'
  + '<text x="910.5" y="836" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.72</text><line x1="1077" y1="58" x2="1077" y2="818"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="1077" y="836" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.74</text><line'
  + ' x1="1243.5" y1="58" x2="1243.5" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/>'
  + '<text x="1243.5" y="836" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.76</text><line x1="1410" y1="58" x2="1410" y2="818"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="1410" y="836" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.78</text><line'
  + ' x1="78" y1="818" x2="1410" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text'
  + ' x="70" y="822" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">0.72</text><line x1="78" y1="723" x2="1410" y2="723" stroke="var(--st-semantic-border-subtle,'
  + ' #e2e8f0)" stroke-width="1"/><text x="70" y="727" font-size="11" font-weight="400" text-anchor="end"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.74</text><line x1="78" y1="628" x2="1410" y2="628"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="632" font-size="11"'
  + ' font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.76</text><line x1="78"'
  + ' y1="533" x2="1410" y2="533" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70"'
  + ' y="537" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">0.78</text><line x1="78" y1="438" x2="1410" y2="438" stroke="var(--st-semantic-border-subtle,'
  + ' #e2e8f0)" stroke-width="1"/><text x="70" y="442" font-size="11" font-weight="400" text-anchor="end"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.80</text><line x1="78" y1="343" x2="1410" y2="343"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="347" font-size="11"'
  + ' font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.82</text><line x1="78"'
  + ' y1="248" x2="1410" y2="248" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70"'
  + ' y="252" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">0.84</text><line x1="78" y1="153" x2="1410" y2="153" stroke="var(--st-semantic-border-subtle,'
  + ' #e2e8f0)" stroke-width="1"/><text x="70" y="157" font-size="11" font-weight="400" text-anchor="end"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.86</text><line x1="78" y1="58" x2="1410" y2="58"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="62" font-size="11"'
  + ' font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.88</text><rect x="78"'
  + ' y="58" width="1332" height="760" fill="none" stroke="var(--st-semantic-border-strong, #94a3b8)"'
  + ' stroke-width="1"/><text x="744" y="862" font-size="13" font-weight="700" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">Rappel (Pondéré Horvitz–Thompson · eval [pass2])</text>'
  + '<text x="20" y="438" font-size="13" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary,'
  + ' #0f172a)" transform="rotate(-90 20 438)">Précision (Pondéré Horvitz–Thompson)</text><path d="M78 420.41'
  + ' L86.33 428.36 L94.65 436.25 L102.98 444.09 L111.3 451.87 L119.63 459.59 L127.95 467.26 L136.28 474.87 L144.6'
  + ' 482.42 L152.93 489.93 L161.25 497.38 L169.58 504.77 L177.9 512.11 L186.23 519.4 L194.55 526.64 L202.88 533.83'
  + ' L211.2 540.97 L219.53 548.06 L227.85 555.1 L236.18 562.09 L244.5 569.03 L252.83 575.93 L261.15 582.78 L269.48'
  + ' 589.58 L277.8 596.33 L286.13 603.04 L294.45 609.71 L302.78 616.32 L311.1 622.9 L319.43 629.43 L327.75 635.92'
  + ' L336.08 642.36 L344.4 648.76 L352.73 655.12 L361.05 661.44 L369.38 667.71 L377.7 673.95 L386.03 680.14 L394.35'
  + ' 686.3 L402.68 692.41 L411 698.48 L419.33 704.52 L427.65 710.52 L435.98 716.47 L444.3 722.39 L452.63 728.28'
  + ' L460.95 734.12 L469.28 739.93 L477.6 745.7 L485.93 751.44 L494.25 757.14 L502.58 762.81 L510.9 768.43 L519.23'
  + ' 774.03 L527.55 779.59 L535.88 785.12 L544.2 790.61 L552.53 796.07 L560.85 801.49 L569.18 806.88 L577.5 812.24'
  + ' L585.83 817.57" fill="none" stroke="var(--st-semantic-text-muted, #64748b)" stroke-width="1"'
  + ' stroke-dasharray="4 3" opacity="0.65"/><text x="589.83" y="814" font-size="10" font-weight="400"'
  + ' text-anchor="start" fill="var(--st-semantic-text-muted, #64748b)">F1=0.7</text><path d="M1021.5 58 L1029.83'
  + ' 64.82 L1038.15 71.6 L1046.48 78.34 L1054.8 85.04 L1063.13 91.69 L1071.45 98.31 L1079.78 104.9 L1088.1 111.44'
  + ' L1096.43 117.94 L1104.75 124.41 L1113.08 130.84 L1121.4 137.23 L1129.73 143.58 L1138.05 149.9 L1146.38 156.18'
  + ' L1154.7 162.43 L1163.03 168.64 L1171.35 174.81 L1179.68 180.95 L1188 187.06 L1196.33 193.13 L1204.65 199.16'
  + ' L1212.98 205.17 L1221.3 211.13 L1229.63 217.07 L1237.95 222.97 L1246.28 228.84 L1254.6 234.68 L1262.93 240.48'
  + ' L1271.25 246.26 L1279.58 252 L1287.9 257.71 L1296.23 263.39 L1304.55 269.03 L1312.88 274.65 L1321.2 280.24'
  + ' L1329.53 285.79 L1337.85 291.32 L1346.18 296.82 L1354.5 302.29 L1362.83 307.72 L1371.15 313.13 L1379.48 318.51'
  + ' L1387.8 323.87 L1396.13 329.19 L1404.45 334.49 L1410 338" fill="none" stroke="var(--st-semantic-text-muted,'
  + ' #64748b)" stroke-width="1" stroke-dasharray="4 3" opacity="0.65"/><text x="1406" y="335" font-size="10"'
  + ' font-weight="400" text-anchor="end" fill="var(--st-semantic-text-muted, #64748b)">F1=0.8</text><circle'
  + ' cx="1160.25" cy="200.5" r="5" fill="var(--st-semantic-data-category1, #4E79A7)"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><polygon points="327.75,668 329.73,672.77'
  + ' 334.88,673.18 330.96,676.54 332.16,681.57 327.75,678.87 323.34,681.57 324.54,676.54 320.62,673.18'
  + ' 325.77,672.77" fill="var(--st-semantic-feedback-error, #dc2626)" stroke="var(--st-semantic-text-primary,'
  + ' #0f172a)" stroke-width="2.4"/><path d="M1167.75 200.5 L1171.25 200.5" fill="none"'
  + ' stroke="var(--st-semantic-data-category1, #4E79A7)" stroke-width="1"/><text x="1173.25" y="204.53"'
  + ' font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">Astra'
  + '</text><path d="M336.75 675.5 L340.25 675.5" fill="none" stroke="var(--st-semantic-feedback-error, #dc2626)"'
  + ' stroke-width="1"/><text x="342.25" y="679.52" font-size="11.5" font-weight="700" text-anchor="start"'
  + ' fill="var(--st-semantic-feedback-error, #dc2626)">Casc</text><circle cx="83" cy="886" r="5"'
  + ' fill="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke-width="1"/><text x="93" y="890" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">OpenAI</text><circle cx="159.29" cy="886" r="5"'
  + ' fill="var(--st-semantic-feedback-error, #dc2626)" stroke="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke-width="1"/><text x="169.29" y="890" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">Cascades</text><circle cx="83" cy="908" r="4.5"'
  + ' fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke-width="1"/><text x="93" y="912" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">circle: gpt-6-astra</text><polygon points="226.92,901.25'
  + ' 228.7,905.54 233.33,905.91 229.8,908.94 230.88,913.46 226.92,911.04 222.95,913.46 224.03,908.94 220.5,905.91'
  + ' 225.13,905.54" fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary,'
  + ' #0f172a)" stroke-width="1"/><text x="236.92" y="912" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">star: Cascade</text><circle cx="341.85" cy="908" r="4.5"'
  + ' fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke-width="2.4"/><text x="351.85" y="912" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">Mis en avant</text><path d="M444.43 908 L456.43 908"'
  + ' fill="none" stroke="var(--st-semantic-text-muted, #64748b)" stroke-width="1" stroke-dasharray="4 3"/><text'
  + ' x="459.43" y="912" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary,'
  + ' #0f172a)">Courbes iso-F1 (0.1-0.9)</text><text x="78" y="934" font-size="11.5" font-weight="400"'
  + ' text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">Estimateur : Pondéré Horvitz–Thompson'
  + ' · Partition : eval [pass2]</text>';

const EXP_F_PR_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1440 960" width="1440" height="960"'
  + ' role="img" aria-labelledby="fig-office-city-pr-title" aria-describedby="fig-office-city-pr-desc"'
  + ' font-family="var(--st-font-sans, Inter, system-ui, -apple-system, BlinkMacSystemFont, \'Segoe UI\', \'DejaVu'
  + ' Sans\', sans-serif)"><title id="fig-office-city-pr-title">municipalité — Précision et rappel</title><desc'
  + ' id="fig-office-city-pr-desc">municipalité — Précision et rappel'
  + ' (Pondéré Horvitz–Thompson, eval [pass2]) : 2'
  + ` tracés, 0 nuls, 0 hors cadre.</desc><style>${SVG_THEME_CSS}</style>${OV_F_PR_BODY}</svg>`;

describe("BD-10 tree-24: Case F fixture and Chart 1 panel for 2000x1500 FR overview", () => {
  it("renders exact Case F Chart 1 PR SVG matching overview top-left panel", () => {
    const { results } = makeOvCaseF();
    const pr = renderPrecisionRecallChart({ results, field: "office.city", fontSize: 11.5, language: "fr" });
    expect([pr.svg, pr.bounds, pr.width, pr.height]).toEqual([
      EXP_F_PR_SVG, { xMin: 0.62, xMax: 0.78, yMin: 0.72, yMax: 0.88, explicit: false }, 1440, 960,
    ]);
  });
});

const OV_F_COST_BODY = '<rect width="1440" height="960" fill="var(--st-semantic-surface-default, #ffffff)"/>'
  + '<text x="720" y="24" font-size="16" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary,'
  + ' #0f172a)">municipalité — F1 et coût</text><text x="720" y="44" font-size="12" font-weight="400"'
  + ' text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">Pondéré Horvitz–Thompson · eval'
  + ' [pass2] · ov-ht-fr · CAD</text><line x1="231.69" y1="58" x2="231.69" y2="818"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="231.69" y="836" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.01</text><line'
  + ' x1="540.13" y1="58" x2="540.13" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/>'
  + '<text x="540.13" y="836" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.02</text><line x1="947.87" y1="58" x2="947.87" y2="818"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="947.87" y="836" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.05</text><line'
  + ' x1="1256.31" y1="58" x2="1256.31" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
  + ' stroke-width="1"/><text x="1256.31" y="836" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.1</text><line x1="78" y1="751.91" x2="1410" y2="751.91"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="755.91" font-size="11"'
  + ' font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.68</text><line x1="78"'
  + ' y1="657.5" x2="1410" y2="657.5" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text'
  + ' x="70" y="661.5" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">0.70</text><line x1="78" y1="563.09" x2="1410" y2="563.09" stroke="var(--st-semantic-border-subtle,'
  + ' #e2e8f0)" stroke-width="1"/><text x="70" y="567.09" font-size="11" font-weight="400" text-anchor="end"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.72</text><line x1="78" y1="468.68" x2="1410" y2="468.68"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="472.68" font-size="11"'
  + ' font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.74</text><line x1="78"'
  + ' y1="374.27" x2="1410" y2="374.27" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text'
  + ' x="70" y="378.27" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">0.76</text><line x1="78" y1="279.86" x2="1410" y2="279.86" stroke="var(--st-semantic-border-subtle,'
  + ' #e2e8f0)" stroke-width="1"/><text x="70" y="283.86" font-size="11" font-weight="400" text-anchor="end"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.78</text><line x1="78" y1="185.45" x2="1410" y2="185.45"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="189.45" font-size="11"'
  + ' font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.80</text><line x1="78"'
  + ' y1="91.04" x2="1410" y2="91.04" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text'
  + ' x="70" y="95.04" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">0.82</text><rect x="78" y="58" width="1332" height="760" fill="none"'
  + ' stroke="var(--st-semantic-border-strong, #94a3b8)" stroke-width="1"/><text x="744" y="862" font-size="13"'
  + ' font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary, #0f172a)">Coût par identifiant'
  + ' tenté, CAD (échelle log)</text><text x="20" y="438" font-size="13" font-weight="700" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)" transform="rotate(-90 20 438)">F1 (Pondéré Horvitz–Thompson'
  + ' · eval [pass2])</text><circle cx="540.13" cy="199.61" r="5" fill="var(--st-semantic-data-category1, #4E79A7)"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><polygon points="947.87,668.89'
  + ' 949.85,673.65 955,674.07 951.08,677.43 952.28,682.45 947.87,679.76 943.46,682.45 944.66,677.43 940.73,674.07'
  + ' 945.88,673.65" fill="var(--st-semantic-feedback-error, #dc2626)" stroke="var(--st-semantic-text-primary,'
  + ' #0f172a)" stroke-width="2.4"/><path d="M547.63 199.61 L551.13 199.61" fill="none"'
  + ' stroke="var(--st-semantic-data-category1, #4E79A7)" stroke-width="1"/><text x="553.13" y="203.64"'
  + ' font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category1, #4E79A7)">Astra'
  + '</text><path d="M956.87 676.39 L960.37 676.39" fill="none" stroke="var(--st-semantic-feedback-error, #dc2626)"'
  + ' stroke-width="1"/><text x="962.37" y="680.41" font-size="11.5" font-weight="700" text-anchor="start"'
  + ' fill="var(--st-semantic-feedback-error, #dc2626)">Casc</text><circle cx="83" cy="886" r="5"'
  + ' fill="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke-width="1"/><text x="93" y="890" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">OpenAI</text><circle cx="159.29" cy="886" r="5"'
  + ' fill="var(--st-semantic-feedback-error, #dc2626)" stroke="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke-width="1"/><text x="169.29" y="890" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">Cascades</text><circle cx="83" cy="908" r="4.5"'
  + ' fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke-width="1"/><text x="93" y="912" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">circle: gpt-6-astra</text><polygon points="226.92,901.25'
  + ' 228.7,905.54 233.33,905.91 229.8,908.94 230.88,913.46 226.92,911.04 222.95,913.46 224.03,908.94 220.5,905.91'
  + ' 225.13,905.54" fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary,'
  + ' #0f172a)" stroke-width="1"/><text x="236.92" y="912" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">star: Cascade</text><circle cx="341.85" cy="908" r="4.5"'
  + ' fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke-width="1"/><text x="351.85" y="912" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">Coût API (plein)</text><circle cx="469.21" cy="908" r="4.5"'
  + ' fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke-width="2.4"/><text x="479.21" y="912" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">Mis en avant</text><text x="78" y="934" font-size="11.5"'
  + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">Estimateur : Pondéré'
  + ' Horvitz–Thompson · Partition : eval [pass2] · Devise : CAD</text>';

const EXP_F_COST_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1440 960" width="1440" height="960"'
  + ' role="img" aria-labelledby="fig-office-city-cost-title" aria-describedby="fig-office-city-cost-desc"'
  + ' font-family="var(--st-font-sans, Inter, system-ui, -apple-system, BlinkMacSystemFont, \'Segoe UI\', \'DejaVu'
  + ' Sans\', sans-serif)"><title id="fig-office-city-cost-title">municipalité — F1 et coût</title><desc'
  + ' id="fig-office-city-cost-desc">municipalité — F1 et coût'
  + ' (Pondéré Horvitz–Thompson, eval [pass2], CAD) : 2'
  + ` tracés, 0 F1 nul, 0 à coût nul, 0 source manquante.</desc><style>${SVG_THEME_CSS}</style>`
  + `${OV_F_COST_BODY}</svg>`;

describe("BD-10 tree-25: Case F Chart 2 Cost panel for 2000x1500 FR overview", () => {
  it("renders exact Case F Chart 2 F1-Cost SVG matching overview top-right panel", () => {
    const { results } = makeOvCaseF();
    const cost = renderF1CostChart({ results, field: "office.city", fontSize: 11.5, language: "fr" });
    expect([cost.svg, cost.bounds, cost.xTicks, cost.costBasisLabel, cost.currency, cost.legendNotes]).toEqual([
      EXP_F_COST_SVG, { logXMin: -2.15, logXMax: -0.85, yMin: 0.666, yMax: 0.827, hasPositiveCosts: true },
      [
        { value: 0.01, logValue: -2, label: "0.01" }, { value: 0.02, logValue: -1.6989700043360187, label: "0.02" },
        { value: 0.05, logValue: -1.3010299956639813, label: "0.05" }, { value: 0.1, logValue: -1, label: "0.1" },
      ],
      "attempted_id", "CAD", ["Estimateur : Pondéré Horvitz–Thompson · Partition : eval [pass2] · Devise : CAD"],
    ]);
  });
});

const OV_F_REC_BODY = '<rect width="1300" height="238" fill="var(--st-semantic-surface-default, #ffffff)"/>'
  + '<text x="650" y="24" font-size="16" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary,'
  + ' #0f172a)">municipalité — Rappel trié et F1</text><text x="650" y="44" font-size="12" font-weight="400"'
  + ' text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">Pondéré Horvitz–Thompson · eval'
  + ' [pass2] · ov-ht-fr</text><line x1="250" y1="58" x2="250" y2="102" stroke="var(--st-semantic-border-subtle,'
  + ' #e2e8f0)" stroke-width="1"/><text x="250" y="118" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.0</text><line x1="330" y1="58" x2="330" y2="102"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="330" y="118" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.1</text><line'
  + ' x1="410" y1="58" x2="410" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text'
  + ' x="410" y="118" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">0.2</text><line x1="490" y1="58" x2="490" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
  + ' stroke-width="1"/><text x="490" y="118" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.3</text><line x1="570" y1="58" x2="570" y2="102"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="570" y="118" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.4</text><line'
  + ' x1="650" y1="58" x2="650" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text'
  + ' x="650" y="118" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">0.5</text><line x1="730" y1="58" x2="730" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
  + ' stroke-width="1"/><text x="730" y="118" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.6</text><line x1="810" y1="58" x2="810" y2="102"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="810" y="118" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.7</text><line'
  + ' x1="890" y1="58" x2="890" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text'
  + ' x="890" y="118" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">0.8</text><line x1="970" y1="58" x2="970" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
  + ' stroke-width="1"/><text x="970" y="118" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.9</text><line x1="1050" y1="58" x2="1050" y2="102"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="1050" y="118" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">1.0</text><rect'
  + ' x="250" y="58" width="800" height="44" fill="none" stroke="var(--st-semantic-border-strong, #94a3b8)"'
  + ' stroke-width="1"/><text x="650" y="142" font-size="13" font-weight="700" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">Rappel (Pondéré Horvitz–Thompson · eval [pass2])</text>'
  + '<circle cx="238" cy="69" r="5" fill="var(--st-semantic-data-category1, #4E79A7)"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="228" y="73" font-size="11.5"'
  + ' font-weight="400" text-anchor="end" fill="var(--st-semantic-text-primary, #0f172a)">Astra</text><rect x="250"'
  + ' y="61" width="600" height="16" fill="var(--st-semantic-data-category1, #4E79A7)" fill-opacity="0.78"/><path'
  + ' d="M746 65 V73 M746 69 H938 M938 65 V73" fill="none" stroke="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke-width="1.5"/><circle cx="887.6" cy="69" r="3.8" fill="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke="var(--st-semantic-surface-default, #ffffff)" stroke-width="1.2"/><text x="1060" y="73" font-size="11"'
  + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">R 0.750 · F1 0.797'
  + '</text><polygon points="238,83.5 239.98,88.27 245.13,88.68 241.21,92.04 242.41,97.07 238,94.38 233.59,97.07'
  + ' 234.79,92.04 230.87,88.68 236.02,88.27" fill="var(--st-semantic-feedback-error, #dc2626)"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="2.4"/><text x="228" y="95" font-size="11.5"'
  + ' font-weight="700" text-anchor="end" fill="var(--st-semantic-text-primary, #0f172a)">Casc</text><rect x="250"'
  + ' y="83" width="520" height="16" fill="var(--st-semantic-feedback-error, #dc2626)" fill-opacity="0.78"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1.4"/><path d="M650 87 V95 M650 91 H874 M874 87'
  + ' V95" fill="none" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1.5"/><circle cx="806.8"'
  + ' cy="91" r="3.8" fill="var(--st-semantic-text-primary, #0f172a)" stroke="var(--st-semantic-surface-default,'
  + ' #ffffff)" stroke-width="1.2"/><text x="1060" y="95" font-size="11" font-weight="700" text-anchor="start"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">R 0.650 · F1 0.696</text><circle cx="255" cy="164" r="5"'
  + ' fill="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke-width="1"/><text x="265" y="168" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">OpenAI</text><circle cx="331.29" cy="164" r="5"'
  + ' fill="var(--st-semantic-feedback-error, #dc2626)" stroke="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke-width="1"/><text x="341.29" y="168" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">Cascades</text><circle cx="255" cy="186" r="4.5"'
  + ' fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke-width="1"/><text x="265" y="190" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">circle: gpt-6-astra</text><polygon points="398.92,179.25'
  + ' 400.7,183.54 405.33,183.91 401.8,186.94 402.88,191.46 398.92,189.04 394.95,191.46 396.03,186.94 392.5,183.91'
  + ' 397.13,183.54" fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary,'
  + ' #0f172a)" stroke-width="1"/><text x="408.92" y="190" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">star: Cascade</text><circle cx="513.85" cy="186" r="4.5"'
  + ' fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke-width="2.4"/><text x="523.85" y="190" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">Mis en avant</text><circle cx="621.43" cy="186" r="3.8"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)" stroke="var(--st-semantic-surface-default, #ffffff)"'
  + ' stroke-width="1.2"/><text x="631.43" y="190" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">F1</text><path d="M665.47 183 V189 M665.47 186 H677.47 M677.47'
  + ' 183 V189" fill="none" stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1.5"/><text x="680.47"'
  + ' y="190" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary,'
  + ' #0f172a)">Bootstrap stratifié par grappe 95 %</text><text x="250" y="212" font-size="11.5" font-weight="400"'
  + ' text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">Estimateur : Pondéré Horvitz–Thompson'
  + ' · Partition : eval [pass2]</text>';

function buildOvFRecallExpected(r1: BenchResultRecord, r2: BenchResultRecord) {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1300 238" width="1300" height="238"'
    + ' role="img" aria-labelledby="fig-office-city-recall-title" aria-describedby="fig-office-city-recall-desc"'
    + ' font-family="var(--st-font-sans, Inter, system-ui, -apple-system, BlinkMacSystemFont, \'Segoe UI\', \'DejaVu'
    + ' Sans\', sans-serif)"><title id="fig-office-city-recall-title">municipalité — Rappel trié et F1</title>'
    + '<desc id="fig-office-city-recall-desc">municipalité — Rappel trié et F1 (Pondéré Horvitz–Thompson, eval'
    + ` [pass2]) : 2 bras, 2 intervalles, 0 rappels nuls.</desc><style>${SVG_THEME_CSS}</style>${OV_F_REC_BODY}</svg>`;
  return {
    svg, slug: "office-city", field: "office.city", estimator: "weighted" as const, width: 1300, height: 238,
    layout: { ml: 250, mt: 58, iw: 800, mr: 250, totalWidth: 1300, plotHeight: 44 },
    plottedArms: [
      { record: r1, recall: 0.75, precision: 0.85, f1: 0.797,
        whisker: { low: 0.62, high: 0.86, oneSided: false, method: "design_bootstrap_95" as const }, barWidth: 600,
        f1X: 887.6, whiskerLowX: 746, whiskerHighX: 938, y: 58, rowCenterY: 69,
        color: "var(--st-semantic-data-category1, #4E79A7)", shape: "circle" as const, state: "api_filled" as const,
        effort: "high" as const, rightText: "R 0.750 · F1 0.797" },
      { record: r2, recall: 0.65, precision: 0.75, f1: 0.696,
        whisker: { low: 0.5, high: 0.78, oneSided: false, method: "design_bootstrap_95" as const }, barWidth: 520,
        f1X: 806.8, whiskerLowX: 650, whiskerHighX: 874, y: 80, rowCenterY: 91,
        color: "var(--st-semantic-feedback-error, #dc2626)", shape: "star" as const, state: "highlighted" as const,
        effort: "cascade" as const, rightText: "R 0.650 · F1 0.696" },
    ],
    nullRecallArms: [], whiskerCount: 2,
    legendNotes: ["Estimateur : Pondéré Horvitz–Thompson · Partition : eval [pass2]"],
  };
}

describe("BD-10 tree-26: Case F Chart 3 Recall panel for 2000x1500 FR overview", () => {
  it("renders exact Case F Chart 3 Recall result matching overview bottom-left panel", () => {
    const { r1, r2, results } = makeOvCaseF();
    const rec = renderRecallSortedChart({ results, field: "office.city", fontSize: 11.5, language: "fr" });
    expect(rec).toEqual(buildOvFRecallExpected(r1, r2));
  });
});

function makeOvFAccBody(hatchId: string): string {
  return '<rect width="1320" height="292" fill="var(--st-semantic-surface-default, #ffffff)"/>'
  + '<text x="660" y="24" font-size="16" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary,'
  + ' #0f172a)">municipalité — Acceptation et rejets</text><text x="660" y="44" font-size="12" font-weight="400"'
  + ' text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">Pondéré Horvitz–Thompson · eval'
  + ' [pass2] · ov-ht-fr</text><line x1="250" y1="58" x2="250" y2="102" stroke="var(--st-semantic-border-subtle,'
  + ' #e2e8f0)" stroke-width="1"/><text x="250" y="118" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0%</text><line x1="330" y1="58" x2="330" y2="102"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="330" y="118" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">10%</text><line'
  + ' x1="410" y1="58" x2="410" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text'
  + ' x="410" y="118" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">20%</text><line x1="490" y1="58" x2="490" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
  + ' stroke-width="1"/><text x="490" y="118" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">30%</text><line x1="570" y1="58" x2="570" y2="102"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="570" y="118" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">40%</text><line'
  + ' x1="650" y1="58" x2="650" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text'
  + ' x="650" y="118" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">50%</text><line x1="730" y1="58" x2="730" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
  + ' stroke-width="1"/><text x="730" y="118" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">60%</text><line x1="810" y1="58" x2="810" y2="102"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="810" y="118" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">70%</text><line'
  + ' x1="890" y1="58" x2="890" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text'
  + ' x="890" y="118" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">80%</text><line x1="970" y1="58" x2="970" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
  + ' stroke-width="1"/><text x="970" y="118" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">90%</text><line x1="1050" y1="58" x2="1050" y2="102"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="1050" y="118" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">100%</text><rect'
  + ' x="250" y="58" width="800" height="44" fill="none" stroke="var(--st-semantic-border-strong, #94a3b8)"'
  + ' stroke-width="1"/><text x="650" y="142" font-size="13" font-weight="700" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">Taux d&#39;acceptation (Pondéré Horvitz–Thompson · eval'
  + ` [pass2])</text><defs><pattern id="${hatchId}" width="6" height="6"`
  + ' patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6"'
  + ' fill="var(--st-semantic-feedback-error, #dc2626)" fill-opacity="0.18"/><line x1="0" y1="0" x2="0" y2="6"'
  + ' stroke="var(--st-semantic-feedback-error, #dc2626)" stroke-width="2"/></pattern></defs><circle cx="238" cy="69"'
  + ' r="5" fill="var(--st-semantic-data-category1, #4E79A7)" stroke="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke-width="1"/><text x="228" y="73" font-size="11.5" font-weight="400" text-anchor="end"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">Astra</text><rect x="250" y="61" width="720" height="16"'
  + ' fill="var(--st-semantic-data-category1, #4E79A7)" fill-opacity="0.82"/><rect x="970" y="61" width="80"'
  + ` height="16" fill="url(#${hatchId})" stroke="var(--st-semantic-feedback-error,`
  + ' #dc2626)" stroke-width="0.75"/><text x="1060" y="73" font-size="11" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">18/20 · nulled:1</text><polygon points="238,83.5'
  + ' 239.98,88.27 245.13,88.68 241.21,92.04 242.41,97.07 238,94.38 233.59,97.07 234.79,92.04 230.87,88.68'
  + ' 236.02,88.27" fill="var(--st-semantic-feedback-error, #dc2626)" stroke="var(--st-semantic-text-primary,'
  + ' #0f172a)" stroke-width="2.4"/><text x="228" y="95" font-size="11.5" font-weight="700" text-anchor="end"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">Casc</text><rect x="250" y="83" width="640" height="16"'
  + ' fill="var(--st-semantic-feedback-error, #dc2626)" fill-opacity="0.82" stroke="var(--st-semantic-text-primary,'
  + ' #0f172a)" stroke-width="1.4"/><rect x="890" y="83" width="160" height="16"'
  + ` fill="url(#${hatchId})" stroke="var(--st-semantic-feedback-error, #dc2626)"`
  + ' stroke-width="0.75"/><text x="1060" y="95" font-size="11" font-weight="700" text-anchor="start"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">16/20 · nulled:0 · dropped:1 · gold-insuff:2</text><line'
  + ' x1="1010" y1="58" x2="1010" y2="102" stroke="var(--st-semantic-feedback-error, #dc2626)" stroke-width="1.4"'
  + ' stroke-dasharray="4 3"/><circle cx="255" cy="164" r="5" fill="var(--st-semantic-data-category1, #4E79A7)"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="265" y="168" font-size="11.5"'
  + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">OpenAI</text><circle'
  + ' cx="331.29" cy="164" r="5" fill="var(--st-semantic-feedback-error, #dc2626)"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="341.29" y="168" font-size="11.5"'
  + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Cascades</text><circle'
  + ' cx="255" cy="186" r="4.5" fill="var(--st-semantic-text-secondary, #475569)"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="265" y="190" font-size="11.5"'
  + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">circle: gpt-6-astra'
  + '</text><polygon points="398.92,179.25 400.7,183.54 405.33,183.91 401.8,186.94 402.88,191.46 398.92,189.04'
  + ' 394.95,191.46 396.03,186.94 392.5,183.91 397.13,183.54" fill="var(--st-semantic-text-secondary, #475569)"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="408.92" y="190" font-size="11.5"'
  + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">star: Cascade</text><rect'
  + ' x="508.85" y="181" width="12" height="9" fill="var(--st-semantic-text-secondary, #475569)"'
  + ' fill-opacity="0.82"/><text x="523.85" y="190" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">Accepté</text><rect x="590.66" y="181" width="12" height="9"'
  + ` fill="url(#${hatchId})" stroke="var(--st-semantic-feedback-error, #dc2626)"`
  + ' stroke-width="0.75"/><text x="605.66" y="190" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">Échecs</text><circle cx="672.99" cy="186" r="4.5"'
  + ' fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke-width="2.4"/><text x="682.99" y="190" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">Mis en avant</text><path d="M781.57 181 V190" fill="none"'
  + ' stroke="var(--st-semantic-feedback-error, #dc2626)" stroke-width="1.4" stroke-dasharray="4 3"/><text x="790.57"'
  + ' y="190" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary,'
  + ' #0f172a)">Plafond d&#39;acceptation (95 %)</text><text x="250" y="212" font-size="11.5" font-weight="400"'
  + ' text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">Estimateur : Pondéré Horvitz–Thompson'
  + ' · Partition : eval [pass2]</text><text x="250" y="230" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">Au-dessus du plafond (5 %) : Astra, Casc</text><text x="250"'
  + ' y="248" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">Unités #509 insuffisantes : Casc (2)</text><text x="250" y="266" font-size="11.5" font-weight="400"'
  + ' text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">Rejets de citation : 1 annulées, 1'
  + ' enregistrements rejetés</text>';
}

function buildOvFAccExpected(r1: BenchResultRecord, r2: BenchResultRecord) {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1320 292" width="1320" height="292"'
    + ' role="img" aria-labelledby="fig-office-city-acceptance-title"'
    + ' aria-describedby="fig-office-city-acceptance-desc" font-family="var(--st-font-sans, Inter, system-ui,'
    + ' -apple-system, BlinkMacSystemFont, \'Segoe UI\', \'DejaVu Sans\', sans-serif)"><title'
    + ' id="fig-office-city-acceptance-title">municipalité — Acceptation et rejets</title><desc'
    + ' id="fig-office-city-acceptance-desc">municipalité — Acceptation et rejets (Pondéré Horvitz–Thompson,'
    + ` eval [pass2]) : 2 bras, 1 citations annulées, 2 unités insuffisantes.</desc><style>${SVG_THEME_CSS}</style>`
    + `${makeOvFAccBody("fig-office-city-acceptance-fail-hatch")}</svg>`;
  return {
    svg, slug: "office-city", field: "office.city", estimator: "weighted" as const, failureCeiling: 0.05,
    width: 1320, height: 292, layout: { ml: 250, mt: 58, iw: 800, mr: 270, totalWidth: 1320, plotHeight: 44 },
    plottedArms: [
      { record: r1, accepted: 18, attempted: 20, failed: 2, acceptanceRate: 0.9, acceptedWidth: 720, failedWidth: 80,
        y: 58, rowCenterY: 69, color: "var(--st-semantic-data-category1, #4E79A7)", shape: "circle" as const,
        state: "api_filled" as const, unverifiedQuotesNulled: 1, unverifiedWholeRecordsDropped: null, insufficient: 0,
        rightText: "18/20 · nulled:1" },
      { record: r2, accepted: 16, attempted: 20, failed: 4, acceptanceRate: 0.8, acceptedWidth: 640, failedWidth: 160,
        y: 80, rowCenterY: 91, color: "var(--st-semantic-feedback-error, #dc2626)", shape: "star" as const,
        state: "highlighted" as const, unverifiedQuotesNulled: 0, unverifiedWholeRecordsDropped: 1, insufficient: 2,
        rightText: "16/20 · nulled:0 · dropped:1 · gold-insuff:2" },
    ],
    legendNotes: ["Estimateur : Pondéré Horvitz–Thompson · Partition : eval [pass2]",
      "Au-dessus du plafond (5 %) : Astra, Casc", "Unités #509 insuffisantes : Casc (2)",
      "Rejets de citation : 1 annulées, 1 enregistrements rejetés"],
  };
}

describe("BD-10 tree-27: Case F Chart 4 Acceptance panel for 2000x1500 FR overview", () => {
  it("renders exact Case F Chart 4 Acceptance result matching overview bottom-right panel", () => {
    const { r1, r2, results } = makeOvCaseF();
    const acc = renderAcceptanceChart({ results, field: "office.city", fontSize: 11.5, language: "fr" });
    expect(acc).toEqual(buildOvFAccExpected(r1, r2));
  });
});

describe("BD-10 tree-28: 2x2 overview default 2000x1500 weighted FR full SVG, result and IDs", () => {
  it("renders complete 2000x1500 FR overview SVG and zero duplicate IDs across all 5 field SVGs", () => {
    const { r1, r2, results } = makeOvCaseF();
    const out = renderFieldOverviewSheet({ results, field: "office.city", language: "fr" });
    const outUnd = renderFieldOverviewSheet({
      results, field: "office.city", sheetSize: undefined, viewport: undefined,
      fontSize: undefined, language: "fr", title: undefined,
    });
    const EXP_OV = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2000 1500" width="2000" height="1500"'
      + ' role="img" aria-labelledby="fig-office-city-overview-title"'
      + ' aria-describedby="fig-office-city-overview-desc" font-family="var(--st-font-sans, Inter, system-ui,'
      + ' -apple-system, BlinkMacSystemFont, \'Segoe UI\', \'DejaVu Sans\', sans-serif)"><title'
      + ' id="fig-office-city-overview-title">municipalité — Vue d&#39;ensemble 2×2</title><desc'
      + ' id="fig-office-city-overview-desc">municipalité — Vue d&#39;ensemble 2×2'
      + ' (Pondéré Horvitz–Thompson, eval [pass2]) : 4 graphiques (2000x1500).</desc>'
      + `<style>${SVG_THEME_CSS}</style><rect width="2000" height="1500"`
      + ' fill="var(--st-semantic-surface-default, #ffffff)"/><text x="16" y="28" font-size="18" font-weight="700"'
      + ' text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">municipalité — Vue d&#39;ensemble'
      + ' 2×2</text><text x="16" y="46" font-size="12" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-secondary, #475569)">Pondéré Horvitz–Thompson · eval [pass2] · ov-ht-fr ·'
      + ' 2000x1500</text><line x1="16" y1="54" x2="1984" y2="54" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ` stroke-width="1"/><g transform="translate(16,94.5) scale(0.68)">${OV_F_PR_BODY}</g><rect x="16" y="70"`
      + ' width="978" height="701" fill="none" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ` stroke-width="1"/><g transform="translate(1006,94.5) scale(0.68)">${OV_F_COST_BODY}</g><rect x="1006"`
      + ' y="70" width="978" height="701" fill="none" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ` stroke-width="1"/><g transform="translate(16,1043.98) scale(0.75)">${OV_F_REC_BODY}</g><rect x="16"`
      + ' y="783" width="978" height="701" fill="none" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
      + ' stroke-width="1"/><g transform="translate(1006,1025.33) scale(0.74)">'
      + `${makeOvFAccBody("fig-office-city-overview-sub-acceptance-fail-hatch")}</g><rect x="1006" y="783" width="978"`
      + ' height="701" fill="none" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/></svg>';
    const ids = [out.panels.pr.svg, out.panels.cost.svg, out.panels.recall.svg, out.panels.acceptance.svg, out.svg]
      .flatMap((s) => [...s.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
    expect([out.svg, outUnd.svg, new Set(ids).size, ids]).toEqual([EXP_OV, EXP_OV, 12, [
      "fig-office-city-pr-title", "fig-office-city-pr-desc", "fig-office-city-cost-title", "fig-office-city-cost-desc",
      "fig-office-city-recall-title", "fig-office-city-recall-desc", "fig-office-city-acceptance-title",
      "fig-office-city-acceptance-desc", "fig-office-city-acceptance-fail-hatch", "fig-office-city-overview-title",
      "fig-office-city-overview-desc", "fig-office-city-overview-sub-acceptance-fail-hatch",
    ]]);
    expect(out).toEqual({
      svg: EXP_OV, slug: "office-city", field: "office.city", estimator: "weighted", sheetSize: "2000x1500",
      width: 2000, height: 1500, panels: {
        pr: { ...renderPrecisionRecallChart({ results, field: "office.city", fontSize: 11.5, language: "fr" }),
          svg: EXP_F_PR_SVG },
        cost: { ...renderF1CostChart({ results, field: "office.city", fontSize: 11.5, language: "fr" }),
          svg: EXP_F_COST_SVG },
        recall: buildOvFRecallExpected(r1, r2),
        acceptance: buildOvFAccExpected(r1, r2),
      },
    });
  });
});

function makeOvCaseG() {
  const mk = (over: Partial<BenchResultRecord>) => makeBarRecord({
    field: "office.province", precisionInterval: CLUSTERED_NONE_IV, recallInterval: CLUSTERED_NONE_IV, ...over,
  });
  const b1 = mk({ armId: "a1", provider: "Anthropic", model: "claude-opus-5", modelLabel: "OpusIn", effort: "medium",
    precision: 0.03, recall: 0.05, f1: 0.0375, accepted: 20, failed: 0 });
  const b2 = mk({ armId: "g2", provider: "Google", model: "gemini-4-argon", modelLabel: "ArgOut", effort: "high",
    precision: 0.8, recall: 0.5, f1: 0.615, accepted: 20, failed: 0, unverifiedQuotesNulled: 2 });
  const r1: BenchResultRecord = { ...b1, cost: { ...b1.cost, currency: "USD" } };
  const r2: BenchResultRecord = { ...b2, cost: { ...b2.cost, currency: "USD", apiEquivalentTotal: 0,
    apiEquivalentPerItem: 0, seatStatus: "measured", seatMethod: "weekly_burn_delta", seatUnknownReason: null,
    seatSharePerItem: 0.002, seatCostPerItem: 0.04, seatPlan: "Pro", seatMonthlyPrice: 20, seatLimitScale: 1,
    seatPlanSource: "bill", seatPlanAsOf: "2026-11-20" } };
  const results = { ...makeBarResults([r1, r2], { partition: "sealed", currency: "USD", fields: ["office.province"],
    krippendorffAlphaByField: { "office.province": 0.9 } }), campaignId: "ov-1600" };
  return { r1, r2, results };
}

const OV_G_PR_BODY = '<rect width="1440" height="978" fill="var(--st-semantic-surface-default, #ffffff)"/><text'
  + ' x="720" y="24" font-size="16" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary,'
  + ' #0f172a)">office.province — Precision vs Recall</text><text x="720" y="44" font-size="12" font-weight="400"'
  + ' text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">Unweighted sample · sealed · ov-1600'
  + ' · R[0.02, 0.08] P[0.01, 0.04]</text><line x1="78" y1="58" x2="78" y2="818"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="78" y="836" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.02</text><line'
  + ' x1="300" y1="58" x2="300" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text'
  + ' x="300" y="836" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">0.03</text><line x1="522" y1="58" x2="522" y2="818" stroke="var(--st-semantic-border-subtle,'
  + ' #e2e8f0)" stroke-width="1"/><text x="522" y="836" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.04</text><line x1="744" y1="58" x2="744" y2="818"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="744" y="836" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.05</text><line'
  + ' x1="966" y1="58" x2="966" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text'
  + ' x="966" y="836" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">0.06</text><line x1="1188" y1="58" x2="1188" y2="818" stroke="var(--st-semantic-border-subtle,'
  + ' #e2e8f0)" stroke-width="1"/><text x="1188" y="836" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.07</text><line x1="1410" y1="58" x2="1410" y2="818"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="1410" y="836" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.08</text><line'
  + ' x1="78" y1="818" x2="1410" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text'
  + ' x="70" y="822" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">0.01</text><line x1="78" y1="564.67" x2="1410" y2="564.67" stroke="var(--st-semantic-border-subtle,'
  + ' #e2e8f0)" stroke-width="1"/><text x="70" y="568.67" font-size="11" font-weight="400" text-anchor="end"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.02</text><line x1="78" y1="311.33" x2="1410" y2="311.33"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="315.33" font-size="11"'
  + ' font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.03</text><line x1="78"'
  + ' y1="58" x2="1410" y2="58" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70"'
  + ' y="62" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">0.04</text><rect x="78" y="58" width="1332" height="760" fill="none"'
  + ' stroke="var(--st-semantic-border-strong, #94a3b8)" stroke-width="1"/><text x="744" y="862" font-size="13"'
  + ' font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary, #0f172a)">Recall (Unweighted'
  + ' sample · sealed)</text><text x="20" y="438" font-size="13" font-weight="700" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)" transform="rotate(-90 20 438)">Precision (Unweighted sample)'
  + '</text><circle cx="744" cy="311.33" r="5" fill="var(--st-semantic-data-category2, #F28E2B)"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><path d="M751.5 311.33 L755 311.33"'
  + ' fill="none" stroke="var(--st-semantic-data-category2, #F28E2B)" stroke-width="1"/><text x="757" y="315.88"'
  + ' font-size="13" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category2, #F28E2B)">OpusIn'
  + '</text><circle cx="83" cy="886" r="5" fill="var(--st-semantic-data-category2, #F28E2B)"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="93" y="890" font-size="11.5"'
  + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Anthropic</text><circle'
  + ' cx="174.82" cy="886" r="5" fill="var(--st-semantic-data-category5, #59A14F)"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="184.82" y="890" font-size="11.5"'
  + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Google</text><circle'
  + ' cx="83" cy="908" r="4.5" fill="var(--st-semantic-text-secondary, #475569)"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="93" y="912" font-size="11.5"'
  + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">circle: claude-opus-5'
  + '</text><text x="78" y="934" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">Estimator: Unweighted sample · Partition: sealed</text><text'
  + ' x="78" y="952" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">Out of viewport: ArgOut (R 0.5, P 0.8)</text>';

const OV_G_COST_BODY = '<rect width="1440" height="960" fill="var(--st-semantic-surface-default, #ffffff)"/>'
  + '<text x="720" y="24" font-size="16" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary,'
  + ' #0f172a)">office.province — F1 vs Cost</text><text x="720" y="44" font-size="12" font-weight="400"'
  + ' text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">Unweighted sample · sealed · ov-1600'
  + ' · USD</text><line x1="231.69" y1="58" x2="231.69" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
  + ' stroke-width="1"/><text x="231.69" y="836" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.01</text><line x1="540.13" y1="58" x2="540.13" y2="818"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="540.13" y="836" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.02</text><line'
  + ' x1="947.87" y1="58" x2="947.87" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/>'
  + '<text x="947.87" y="836" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.05</text><line x1="1256.31" y1="58" x2="1256.31" y2="818"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="1256.31" y="836" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.1</text><line'
  + ' x1="78" y1="707.73" x2="1410" y2="707.73" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/>'
  + '<text x="70" y="711.73" font-size="11" font-weight="400" text-anchor="end"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.1</text><line x1="78" y1="588.51" x2="1410" y2="588.51"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="592.51" font-size="11"'
  + ' font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.2</text><line x1="78"'
  + ' y1="469.29" x2="1410" y2="469.29" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text'
  + ' x="70" y="473.29" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">0.3</text><line x1="78" y1="350.08" x2="1410" y2="350.08" stroke="var(--st-semantic-border-subtle,'
  + ' #e2e8f0)" stroke-width="1"/><text x="70" y="354.08" font-size="11" font-weight="400" text-anchor="end"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.4</text><line x1="78" y1="230.86" x2="1410" y2="230.86"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="234.86" font-size="11"'
  + ' font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.5</text><line x1="78"'
  + ' y1="111.65" x2="1410" y2="111.65" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text'
  + ' x="70" y="115.65" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">0.6</text><rect x="78" y="58" width="1332" height="760" fill="none"'
  + ' stroke="var(--st-semantic-border-strong, #94a3b8)" stroke-width="1"/><text x="744" y="862" font-size="13"'
  + ' font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary, #0f172a)">Cost per extracted'
  + ' startup packet, USD (log scale)</text><text x="20" y="438" font-size="13" font-weight="700"'
  + ' text-anchor="middle" fill="var(--st-semantic-text-primary, #0f172a)" transform="rotate(-90 20 438)">F1'
  + ' (Unweighted sample · sealed)</text><rect x="844.07" y="89.26" width="9" height="9"'
  + ' fill="var(--st-semantic-surface-default, #ffffff)" stroke="var(--st-semantic-data-category5, #59A14F)"'
  + ' stroke-width="1.9"/><circle cx="231.69" cy="782.24" r="5" fill="var(--st-semantic-data-category2, #F28E2B)"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><path d="M239.19 782.24 L242.69 782.24"'
  + ' fill="none" stroke="var(--st-semantic-data-category2, #F28E2B)" stroke-width="1"/><text x="244.69" y="786.79"'
  + ' font-size="13" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category2, #F28E2B)">OpusIn'
  + '</text><path d="M856.07 93.76 L859.57 93.76" fill="none" stroke="var(--st-semantic-data-category5, #59A14F)"'
  + ' stroke-width="1"/><text x="861.57" y="98.31" font-size="13" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-data-category5, #59A14F)">ArgOut</text><circle cx="83" cy="886" r="5"'
  + ' fill="var(--st-semantic-data-category2, #F28E2B)" stroke="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke-width="1"/><text x="93" y="890" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">Anthropic</text><circle cx="174.82" cy="886" r="5"'
  + ' fill="var(--st-semantic-data-category5, #59A14F)" stroke="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke-width="1"/><text x="184.82" y="890" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">Google</text><circle cx="83" cy="908" r="4.5"'
  + ' fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke-width="1"/><text x="93" y="912" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">circle: claude-opus-5</text><rect x="239.08" y="903.95"'
  + ' width="8.1" height="8.1" fill="var(--st-semantic-text-secondary, #475569)"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="253.13" y="912" font-size="11.5"'
  + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">square: gemini-4-argon'
  + '</text><circle cx="416.25" cy="908" r="4.5" fill="var(--st-semantic-text-secondary, #475569)"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="426.25" y="912" font-size="11.5"'
  + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">API cost (filled)</text>'
  + '<circle cx="546.02" cy="908" r="4.5" fill="var(--st-semantic-surface-default, #ffffff)"'
  + ' stroke="var(--st-semantic-text-secondary, #475569)" stroke-width="1.9"/><text x="556.02" y="912"'
  + ' font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Seat'
  + ' measured (solid hollow)</text><text x="78" y="934" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">Estimator: Unweighted sample · Partition: sealed ·'
  + ' Currency: USD</text>';

describe("BD-10 tree-29: Case G PR (viewport & empty iso) and Cost panels for 1600x1200 overview", () => {
  it("verifies Case G top panels with explicit viewport forwarding and zero isoCurves", () => {
    const { r2, results } = makeOvCaseG();
    const pr = renderPrecisionRecallChart({
      results, field: "office.province", viewport: "0.02,0.08,0.01,0.04", fontSize: 13,
    });
    const cost = renderF1CostChart({ results, field: "office.province", fontSize: 13 });
    expect([pr.isoCurves, pr.outOfViewportArms, pr.bounds, pr.height, cost.legendNotes]).toEqual([
      [], [r2], { xMin: 0.02, xMax: 0.08, yMin: 0.01, yMax: 0.04, explicit: true }, 978,
      ["Estimator: Unweighted sample · Partition: sealed · Currency: USD"],
    ]);
  });
});

const OV_G_REC_BODY = '<rect width="1300" height="256" fill="var(--st-semantic-surface-default, #ffffff)"/>'
  + '<text x="650" y="24" font-size="16" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary,'
  + ' #0f172a)">office.province — Sorted Recall &amp; F1</text><text x="650" y="44" font-size="12"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">Unweighted sample ·'
  + ' sealed · ov-1600</text><line x1="250" y1="58" x2="250" y2="102" stroke="var(--st-semantic-border-subtle,'
  + ' #e2e8f0)" stroke-width="1"/><text x="250" y="118" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.0</text><line x1="330" y1="58" x2="330" y2="102"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="330" y="118" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.1</text><line'
  + ' x1="410" y1="58" x2="410" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text'
  + ' x="410" y="118" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">0.2</text><line x1="490" y1="58" x2="490" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
  + ' stroke-width="1"/><text x="490" y="118" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.3</text><line x1="570" y1="58" x2="570" y2="102"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="570" y="118" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.4</text><line'
  + ' x1="650" y1="58" x2="650" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text'
  + ' x="650" y="118" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">0.5</text><line x1="730" y1="58" x2="730" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
  + ' stroke-width="1"/><text x="730" y="118" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.6</text><line x1="810" y1="58" x2="810" y2="102"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="810" y="118" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.7</text><line'
  + ' x1="890" y1="58" x2="890" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text'
  + ' x="890" y="118" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">0.8</text><line x1="970" y1="58" x2="970" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
  + ' stroke-width="1"/><text x="970" y="118" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.9</text><line x1="1050" y1="58" x2="1050" y2="102"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="1050" y="118" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">1.0</text><rect'
  + ' x="250" y="58" width="800" height="44" fill="none" stroke="var(--st-semantic-border-strong, #94a3b8)"'
  + ' stroke-width="1"/><text x="650" y="142" font-size="13" font-weight="700" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">Recall (Unweighted sample · sealed)</text><rect x="233.5"'
  + ' y="64.5" width="9" height="9" fill="var(--st-semantic-data-category5, #59A14F)"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="228" y="73" font-size="13"'
  + ' font-weight="400" text-anchor="end" fill="var(--st-semantic-text-primary, #0f172a)">ArgOut</text><rect x="250"'
  + ' y="61" width="400" height="16" fill="var(--st-semantic-data-category5, #59A14F)" fill-opacity="0.78"/><circle'
  + ' cx="742" cy="69" r="3.8" fill="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke="var(--st-semantic-surface-default, #ffffff)" stroke-width="1.2"/><text x="1060" y="73" font-size="11"'
  + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">R 0.500 · F1 0.615'
  + '</text><circle cx="238" cy="91" r="5" fill="var(--st-semantic-data-category2, #F28E2B)"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="228" y="95" font-size="13"'
  + ' font-weight="400" text-anchor="end" fill="var(--st-semantic-text-primary, #0f172a)">OpusIn</text><rect x="250"'
  + ' y="83" width="40" height="16" fill="var(--st-semantic-data-category2, #F28E2B)" fill-opacity="0.78"/><circle'
  + ' cx="280" cy="91" r="3.8" fill="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke="var(--st-semantic-surface-default, #ffffff)" stroke-width="1.2"/><text x="1060" y="95" font-size="11"'
  + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">R 0.050 · F1 0.037'
  + '</text><circle cx="255" cy="164" r="5" fill="var(--st-semantic-data-category2, #F28E2B)"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="265" y="168" font-size="11.5"'
  + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Anthropic</text><circle'
  + ' cx="346.82" cy="164" r="5" fill="var(--st-semantic-data-category5, #59A14F)"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="356.82" y="168" font-size="11.5"'
  + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Google</text><circle'
  + ' cx="255" cy="186" r="4.5" fill="var(--st-semantic-text-secondary, #475569)"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="265" y="190" font-size="11.5"'
  + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">circle: claude-opus-5'
  + '</text><rect x="411.08" y="181.95" width="8.1" height="8.1" fill="var(--st-semantic-text-secondary, #475569)"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="425.13" y="190" font-size="11.5"'
  + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">square: gemini-4-argon'
  + '</text><circle cx="588.25" cy="186" r="3.8" fill="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke="var(--st-semantic-surface-default, #ffffff)" stroke-width="1.2"/><text x="598.25" y="190"'
  + ' font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">F1'
  + '</text><text x="250" y="212" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">Estimator: Unweighted sample · Partition: sealed</text><text'
  + ' x="250" y="230" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">CI omitted: clustered multi-record unweighted</text>';

function buildOvGRecallExpected(r1: BenchResultRecord, r2: BenchResultRecord) {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1300 256" width="1300" height="256"'
    + ' role="img" aria-labelledby="fig-office-province-recall-title"'
    + ' aria-describedby="fig-office-province-recall-desc" font-family="var(--st-font-sans, Inter, system-ui,'
    + ' -apple-system, BlinkMacSystemFont, \'Segoe UI\', \'DejaVu Sans\', sans-serif)"><title'
    + ' id="fig-office-province-recall-title">office.province — Sorted Recall &amp; F1</title><desc'
    + ' id="fig-office-province-recall-desc">office.province — Sorted Recall &amp; F1 (Unweighted sample, sealed):'
    + ` 2 arms, 0 whiskers, 0 null recall.</desc><style>${SVG_THEME_CSS}</style>${OV_G_REC_BODY}</svg>`;
  return {
    svg, slug: "office-province", field: "office.province", estimator: "unweighted" as const, width: 1300,
    height: 256, layout: { ml: 250, mt: 58, iw: 800, mr: 250, totalWidth: 1300, plotHeight: 44 },
    plottedArms: [
      { record: r2, recall: 0.5, precision: 0.8, f1: 0.615, whisker: null, barWidth: 400, f1X: 742,
        whiskerLowX: null, whiskerHighX: null, y: 58, rowCenterY: 69,
        color: "var(--st-semantic-data-category5, #59A14F)", shape: "square" as const, state: "api_filled" as const,
        effort: "high" as const, rightText: "R 0.500 · F1 0.615" },
      { record: r1, recall: 0.05, precision: 0.03, f1: 0.0375, whisker: null, barWidth: 40, f1X: 280,
        whiskerLowX: null, whiskerHighX: null, y: 80, rowCenterY: 91,
        color: "var(--st-semantic-data-category2, #F28E2B)", shape: "circle" as const, state: "api_filled" as const,
        effort: "medium" as const, rightText: "R 0.050 · F1 0.037" },
    ],
    nullRecallArms: [], whiskerCount: 0,
    legendNotes: ["Estimator: Unweighted sample · Partition: sealed", "CI omitted: clustered multi-record unweighted"],
  };
}

describe("BD-10 tree-30: Case G Chart 3 Recall panel for 1600x1200 overview", () => {
  it("renders exact Case G Chart 3 unweighted clustered Recall result", () => {
    const { r1, r2, results } = makeOvCaseG();
    expect(renderRecallSortedChart({ results, field: "office.province", fontSize: 13 }))
      .toEqual(buildOvGRecallExpected(r1, r2));
  });
});

const OV_G_ACC_BODY = '<rect width="1300" height="256" fill="var(--st-semantic-surface-default, #ffffff)"/>'
  + '<text x="650" y="24" font-size="16" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary,'
  + ' #0f172a)">office.province — Acceptance &amp; Drops</text><text x="650" y="44" font-size="12"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">Unweighted sample ·'
  + ' sealed · ov-1600</text><line x1="250" y1="58" x2="250" y2="102" stroke="var(--st-semantic-border-subtle,'
  + ' #e2e8f0)" stroke-width="1"/><text x="250" y="118" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0%</text><line x1="330" y1="58" x2="330" y2="102"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="330" y="118" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">10%</text><line'
  + ' x1="410" y1="58" x2="410" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text'
  + ' x="410" y="118" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">20%</text><line x1="490" y1="58" x2="490" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
  + ' stroke-width="1"/><text x="490" y="118" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">30%</text><line x1="570" y1="58" x2="570" y2="102"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="570" y="118" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">40%</text><line'
  + ' x1="650" y1="58" x2="650" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text'
  + ' x="650" y="118" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">50%</text><line x1="730" y1="58" x2="730" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
  + ' stroke-width="1"/><text x="730" y="118" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">60%</text><line x1="810" y1="58" x2="810" y2="102"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="810" y="118" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">70%</text><line'
  + ' x1="890" y1="58" x2="890" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text'
  + ' x="890" y="118" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">80%</text><line x1="970" y1="58" x2="970" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
  + ' stroke-width="1"/><text x="970" y="118" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">90%</text><line x1="1050" y1="58" x2="1050" y2="102"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="1050" y="118" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">100%</text><rect'
  + ' x="250" y="58" width="800" height="44" fill="none" stroke="var(--st-semantic-border-strong, #94a3b8)"'
  + ' stroke-width="1"/><text x="650" y="142" font-size="13" font-weight="700" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">Acceptance rate (Unweighted sample · sealed)</text><circle'
  + ' cx="238" cy="69" r="5" fill="var(--st-semantic-data-category2, #F28E2B)"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="228" y="73" font-size="13"'
  + ' font-weight="400" text-anchor="end" fill="var(--st-semantic-text-primary, #0f172a)">OpusIn</text><rect x="250"'
  + ' y="61" width="800" height="16" fill="var(--st-semantic-data-category2, #F28E2B)" fill-opacity="0.82"/><text'
  + ' x="1060" y="73" font-size="11" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">20/20 · nulled:0</text><rect x="233.5" y="86.5" width="9" height="9"'
  + ' fill="var(--st-semantic-data-category5, #59A14F)" stroke="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke-width="1"/><text x="228" y="95" font-size="13" font-weight="400" text-anchor="end"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">ArgOut</text><rect x="250" y="83" width="800" height="16"'
  + ' fill="var(--st-semantic-data-category5, #59A14F)" fill-opacity="0.82"/><text x="1060" y="95" font-size="11"'
  + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">20/20 · nulled:2'
  + '</text><line x1="1010" y1="58" x2="1010" y2="102" stroke="var(--st-semantic-feedback-error, #dc2626)"'
  + ' stroke-width="1.4" stroke-dasharray="4 3"/><circle cx="255" cy="164" r="5"'
  + ' fill="var(--st-semantic-data-category2, #F28E2B)" stroke="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke-width="1"/><text x="265" y="168" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">Anthropic</text><circle cx="346.82" cy="164" r="5"'
  + ' fill="var(--st-semantic-data-category5, #59A14F)" stroke="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke-width="1"/><text x="356.82" y="168" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">Google</text><circle cx="255" cy="186" r="4.5"'
  + ' fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke-width="1"/><text x="265" y="190" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">circle: claude-opus-5</text><rect x="411.08" y="181.95"'
  + ' width="8.1" height="8.1" fill="var(--st-semantic-text-secondary, #475569)"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="425.13" y="190" font-size="11.5"'
  + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">square: gemini-4-argon'
  + '</text><rect x="583.25" y="181" width="12" height="9" fill="var(--st-semantic-text-secondary, #475569)"'
  + ' fill-opacity="0.82"/><text x="598.25" y="190" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">Accepted</text><path d="M677.63 181 V190" fill="none"'
  + ' stroke="var(--st-semantic-feedback-error, #dc2626)" stroke-width="1.4" stroke-dasharray="4 3"/><text x="686.63"'
  + ' y="190" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary,'
  + ' #0f172a)">Acceptance ceiling (95%)</text><text x="250" y="212" font-size="11.5" font-weight="400"'
  + ' text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">Estimator: Unweighted sample ·'
  + ' Partition: sealed</text><text x="250" y="230" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">Quote drops: 2 nulled</text>';

function buildOvGAccExpected(r1: BenchResultRecord, r2: BenchResultRecord) {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1300 256" width="1300" height="256"'
    + ' role="img" aria-labelledby="fig-office-province-acceptance-title"'
    + ' aria-describedby="fig-office-province-acceptance-desc" font-family="var(--st-font-sans, Inter, system-ui,'
    + ' -apple-system, BlinkMacSystemFont, \'Segoe UI\', \'DejaVu Sans\', sans-serif)"><title'
    + ' id="fig-office-province-acceptance-title">office.province — Acceptance &amp; Drops</title><desc'
    + ' id="fig-office-province-acceptance-desc">office.province — Acceptance &amp; Drops (Unweighted sample, sealed)'
    + `: 2 arms, 2 nulled quotes, 0 insufficient units.</desc><style>${SVG_THEME_CSS}</style>${OV_G_ACC_BODY}</svg>`;
  return {
    svg, slug: "office-province", field: "office.province", estimator: "unweighted" as const, failureCeiling: 0.05,
    width: 1300, height: 256, layout: { ml: 250, mt: 58, iw: 800, mr: 250, totalWidth: 1300, plotHeight: 44 },
    plottedArms: [
      { record: r1, accepted: 20, attempted: 20, failed: 0, acceptanceRate: 1, acceptedWidth: 800, failedWidth: 0,
        y: 58, rowCenterY: 69, color: "var(--st-semantic-data-category2, #F28E2B)", shape: "circle" as const,
        state: "api_filled" as const, unverifiedQuotesNulled: 0, unverifiedWholeRecordsDropped: null, insufficient: 0,
        rightText: "20/20 · nulled:0" },
      { record: r2, accepted: 20, attempted: 20, failed: 0, acceptanceRate: 1, acceptedWidth: 800, failedWidth: 0,
        y: 80, rowCenterY: 91, color: "var(--st-semantic-data-category5, #59A14F)", shape: "square" as const,
        state: "api_filled" as const, unverifiedQuotesNulled: 2, unverifiedWholeRecordsDropped: null, insufficient: 0,
        rightText: "20/20 · nulled:2" },
    ],
    legendNotes: ["Estimator: Unweighted sample · Partition: sealed", "Quote drops: 2 nulled"],
  };
}

describe("BD-10 tree-31: 2x2 overview 1600x1200 unweighted EN sealed viewport & custom title", () => {
  it("renders complete 1600x1200 EN overview SVG and forwards explicit viewport and fontSize", () => {
    const { r1, r2, results } = makeOvCaseG();
    const out = renderFieldOverviewSheet({
      results, field: "office.province", sheetSize: "1600x1200", viewport: "0.02,0.08,0.01,0.04",
      fontSize: 13, title: "  Province 1600 Sheet  ",
    });
    const EXP_OV_G = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1200" width="1600" height="1200"'
      + ' role="img" aria-labelledby="fig-office-province-overview-title"'
      + ' aria-describedby="fig-office-province-overview-desc" font-family="var(--st-font-sans, Inter, system-ui,'
      + ' -apple-system, BlinkMacSystemFont, \'Segoe UI\', \'DejaVu Sans\', sans-serif)"><title'
      + ' id="fig-office-province-overview-title">Province 1600 Sheet</title><desc'
      + ' id="fig-office-province-overview-desc">Province 1600 Sheet (Unweighted sample, sealed): 4 charts'
      + ` (1600x1200).</desc><style>${SVG_THEME_CSS}</style><rect width="1600" height="1200"`
      + ' fill="var(--st-semantic-surface-default, #ffffff)"/><text x="16" y="28" font-size="18" font-weight="700"'
      + ' text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Province 1600 Sheet</text><text x="16"'
      + ' y="46" font-size="12" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary,'
      + ' #475569)">Unweighted sample · sealed · ov-1600 · 1600x1200</text><line x1="16" y1="54" x2="1584" y2="54"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><g transform="translate(16,81.3)'
      + ` scale(0.54)">${OV_G_PR_BODY}</g><rect x="16" y="70" width="778" height="551" fill="none"`
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><g transform="translate(806,86.17)'
      + ` scale(0.54)">${OV_G_COST_BODY}</g><rect x="806" y="70" width="778" height="551" fill="none"`
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><g transform="translate(16,831.9)'
      + ` scale(0.6)">${OV_G_REC_BODY}</g><rect x="16" y="633" width="778" height="551" fill="none"`
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><g transform="translate(806,831.9)'
      + ` scale(0.6)">${OV_G_ACC_BODY}</g><rect x="806" y="633" width="778" height="551" fill="none"`
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/></svg>';
    expect(out.svg).toBe(EXP_OV_G);
    expect(out).toEqual({
      svg: EXP_OV_G, slug: "office-province", field: "office.province", estimator: "unweighted", sheetSize: "1600x1200",
      width: 1600, height: 1200, panels: {
        pr: renderPrecisionRecallChart({ results, field: "office.province", viewport: "0.02,0.08,0.01,0.04",
          fontSize: 13 }),
        cost: renderF1CostChart({ results, field: "office.province", fontSize: 13 }),
        recall: buildOvGRecallExpected(r1, r2), acceptance: buildOvGAccExpected(r1, r2),
      },
    });
  });
});

function makeOvCaseH() {
  const wIv1: BenchInterval = { ...UNWEIGHTED_WILSON_IV, low: 0.01, high: 0.18 };
  const wIv2: BenchInterval = { ...UNWEIGHTED_WILSON_IV, low: 0.02, high: 0.22 };
  const b1 = makeBarRecord({ armId: "mis1", provider: "Mistral", model: "mistral-small-2603", modelLabel: "MisEst",
    precision: 0.02, recall: 0.03, accepted: 17, failed: 3, unverifiedQuotesNulled: 1, insufficient: 1,
    precisionInterval: wIv1, recallInterval: wIv1 });
  const r2 = makeBarRecord({ armId: "z2", provider: "Zhipu", model: "zai-glm-5-3", modelLabel: "GlmOk",
    precision: 0.015, recall: 0.05, accepted: 20, failed: 0, precisionInterval: wIv1, recallInterval: wIv2 });
  const r1: BenchResultRecord = { ...b1, cost: { ...b1.cost, apiEquivalentTotal: 0.4, apiEquivalentPerItem: 0.02,
    seatStatus: "estimated", seatMethod: "api_cost_proportional", seatUnknownReason: null, seatSharePerItem: 0.001,
    seatCostPerItem: 0.03, seatPlan: "Team", seatMonthlyPrice: 30, seatLimitScale: 1, seatPlanSource: "est",
    seatPlanAsOf: "2026-11-20" } };
  const results = { ...makeBarResults([r1, r2], { partition: "pilot", costBasisLabel: "supplied_id",
    fieldLabels: { "office.city": { en: "office municipality", fr: "municipalité" } } }), campaignId: "ov-1500" };
  return { r1, r2, results };
}

const OV_H_PR_BODY = '<rect width="1440" height="960" fill="var(--st-semantic-surface-default, #ffffff)"/><text'
  + ' x="720" y="24" font-size="16" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary,'
  + ' #0f172a)">municipalité — Précision et rappel</text><text x="720" y="44" font-size="12" font-weight="400"'
  + ' text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">Échantillon non pondéré · pilot ·'
  + ' ov-1500</text><line x1="78" y1="58" x2="78" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
  + ' stroke-width="1"/><text x="78" y="836" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.00</text><line x1="244.5" y1="58" x2="244.5" y2="818"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="244.5" y="836" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.01</text><line'
  + ' x1="411" y1="58" x2="411" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text'
  + ' x="411" y="836" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">0.02</text><line x1="577.5" y1="58" x2="577.5" y2="818" stroke="var(--st-semantic-border-subtle,'
  + ' #e2e8f0)" stroke-width="1"/><text x="577.5" y="836" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.03</text><line x1="744" y1="58" x2="744" y2="818"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="744" y="836" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.04</text><line'
  + ' x1="910.5" y1="58" x2="910.5" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/>'
  + '<text x="910.5" y="836" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.05</text><line x1="1077" y1="58" x2="1077" y2="818"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="1077" y="836" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.06</text><line'
  + ' x1="1243.5" y1="58" x2="1243.5" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/>'
  + '<text x="1243.5" y="836" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.07</text><line x1="1410" y1="58" x2="1410" y2="818"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="1410" y="836" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.08</text><line'
  + ' x1="78" y1="642.62" x2="1410" y2="642.62" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/>'
  + '<text x="70" y="646.62" font-size="11" font-weight="400" text-anchor="end"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.00</text><line x1="78" y1="525.69" x2="1410" y2="525.69"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="529.69" font-size="11"'
  + ' font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.01</text><line x1="78"'
  + ' y1="408.77" x2="1410" y2="408.77" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text'
  + ' x="70" y="412.77" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">0.02</text><line x1="78" y1="291.85" x2="1410" y2="291.85" stroke="var(--st-semantic-border-subtle,'
  + ' #e2e8f0)" stroke-width="1"/><text x="70" y="295.85" font-size="11" font-weight="400" text-anchor="end"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.03</text><line x1="78" y1="174.92" x2="1410" y2="174.92"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="178.92" font-size="11"'
  + ' font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.04</text><line x1="78"'
  + ' y1="58" x2="1410" y2="58" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70"'
  + ' y="62" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">0.05</text><rect x="78" y="58" width="1332" height="760" fill="none"'
  + ' stroke="var(--st-semantic-border-strong, #94a3b8)" stroke-width="1"/><text x="744" y="862" font-size="13"'
  + ' font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary, #0f172a)">Rappel (Échantillon non'
  + ' pondéré · pilot)</text><text x="20" y="438" font-size="13" font-weight="700" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)" transform="rotate(-90 20 438)">Précision (Échantillon non'
  + ' pondéré)</text><circle cx="577.5" cy="408.77" r="5" fill="var(--st-semantic-data-category7, #B07AA1)"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><circle cx="910.5" cy="467.23" r="5"'
  + ' fill="var(--st-semantic-data-category8, #FF9DA7)" stroke="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke-width="1"/><path d="M585 408.77 L588.5 408.77" fill="none" stroke="var(--st-semantic-data-category7,'
  + ' #B07AA1)" stroke-width="1"/><text x="590.5" y="412.79" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-data-category7, #B07AA1)">MisEst</text><path d="M918 467.23 L921.5 467.23" fill="none"'
  + ' stroke="var(--st-semantic-data-category8, #FF9DA7)" stroke-width="1"/><text x="923.5" y="471.26"'
  + ' font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category8, #FF9DA7)">GlmOk'
  + '</text><circle cx="83" cy="886" r="5" fill="var(--st-semantic-data-category7, #B07AA1)"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="93" y="890" font-size="11.5"'
  + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Mistral</text><circle'
  + ' cx="160.91" cy="886" r="5" fill="var(--st-semantic-data-category8, #FF9DA7)"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="170.91" y="890" font-size="11.5"'
  + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Zhipu</text><circle'
  + ' cx="83" cy="908" r="4.5" fill="var(--st-semantic-text-secondary, #475569)"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="93" y="912" font-size="11.5"'
  + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">circle: mistral-small-4,'
  + ' zai-glm-5.3</text><text x="78" y="934" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">Estimateur : Échantillon non pondéré · Partition : pilot'
  + '</text>';

describe("BD-10 tree-32: Case H PR panel for 1500x1125 unweighted FR overview", () => {
  it("renders Case H PR panel with empty isoCurves", () => {
    const { results } = makeOvCaseH();
    const pr = renderPrecisionRecallChart({ results, field: "office.city", fontSize: 11.5, language: "fr" });
    expect([pr.isoCurves, pr.bounds, pr.width, pr.height]).toEqual([
      [], { xMin: 0, xMax: 0.08, yMin: -0.015, yMax: 0.05, explicit: false }, 1440, 960,
    ]);
  });
});

const OV_H_COST_BODY = '<rect width="1440" height="960" fill="var(--st-semantic-surface-default, #ffffff)"/>'
  + '<text x="720" y="24" font-size="16" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary,'
  + ' #0f172a)">municipalité — F1 et coût</text><text x="720" y="44" font-size="12" font-weight="400"'
  + ' text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">Échantillon non pondéré · pilot ·'
  + ' ov-1500 · CAD</text><line x1="231.69" y1="58" x2="231.69" y2="818" stroke="var(--st-semantic-border-subtle,'
  + ' #e2e8f0)" stroke-width="1"/><text x="231.69" y="836" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.01</text><line x1="540.13" y1="58" x2="540.13" y2="818"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="540.13" y="836" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.02</text><line'
  + ' x1="947.87" y1="58" x2="947.87" y2="818" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/>'
  + '<text x="947.87" y="836" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.05</text><line x1="1256.31" y1="58" x2="1256.31" y2="818"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="1256.31" y="836" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.1</text><line'
  + ' x1="78" y1="731.64" x2="1410" y2="731.64" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/>'
  + '<text x="70" y="735.64" font-size="11" font-weight="400" text-anchor="end"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.00</text><line x1="78" y1="606.89" x2="1410" y2="606.89"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="610.89" font-size="11"'
  + ' font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.01</text><line x1="78"'
  + ' y1="482.14" x2="1410" y2="482.14" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text'
  + ' x="70" y="486.14" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">0.02</text><line x1="78" y1="357.39" x2="1410" y2="357.39" stroke="var(--st-semantic-border-subtle,'
  + ' #e2e8f0)" stroke-width="1"/><text x="70" y="361.39" font-size="11" font-weight="400" text-anchor="end"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.03</text><line x1="78" y1="232.65" x2="1410" y2="232.65"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="70" y="236.65" font-size="11"'
  + ' font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary, #475569)">0.04</text><line x1="78"'
  + ' y1="107.9" x2="1410" y2="107.9" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text'
  + ' x="70" y="111.9" font-size="11" font-weight="400" text-anchor="end" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">0.05</text><rect x="78" y="58" width="1332" height="760" fill="none"'
  + ' stroke="var(--st-semantic-border-strong, #94a3b8)" stroke-width="1"/><text x="744" y="862" font-size="13"'
  + ' font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary, #0f172a)">Coût par identifiant'
  + ' fourni, CAD (échelle log)</text><text x="20" y="438" font-size="13" font-weight="700" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)" transform="rotate(-90 20 438)">F1 (Échantillon non pondéré'
  + ' · pilot)</text><path d="M720.56 432.24 L540.13 432.24" fill="none" stroke="var(--st-semantic-data-category7,'
  + ' #B07AA1)" stroke-width="1.5" opacity="0.75"/><circle cx="720.56" cy="432.24" r="5"'
  + ' fill="var(--st-semantic-surface-default, #ffffff)" stroke="var(--st-semantic-data-category7, #B07AA1)"'
  + ' stroke-width="1.9" stroke-dasharray="2 2"/><circle cx="540.13" cy="432.24" r="5"'
  + ' fill="var(--st-semantic-data-category7, #B07AA1)" stroke="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke-width="1"/><circle cx="231.69" cy="443.76" r="5" fill="var(--st-semantic-data-category8, #FF9DA7)"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><path d="M546.03 436.88 L549.66 439.74"'
  + ' fill="none" stroke="var(--st-semantic-data-category7, #B07AA1)" stroke-width="1"/><text x="551.66" y="449.52"'
  + ' font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-data-category7, #B07AA1)">MisEst'
  + '</text><path d="M239.19 443.76 L242.69 443.76" fill="none" stroke="var(--st-semantic-data-category8, #FF9DA7)"'
  + ' stroke-width="1"/><text x="244.69" y="447.78" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-data-category8, #FF9DA7)">GlmOk</text><circle cx="83" cy="886" r="5"'
  + ' fill="var(--st-semantic-data-category7, #B07AA1)" stroke="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke-width="1"/><text x="93" y="890" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">Mistral</text><circle cx="160.91" cy="886" r="5"'
  + ' fill="var(--st-semantic-data-category8, #FF9DA7)" stroke="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke-width="1"/><text x="170.91" y="890" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">Zhipu</text><circle cx="83" cy="908" r="4.5"'
  + ' fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke-width="1"/><text x="93" y="912" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">circle: mistral-small-4, zai-glm-5.3</text><circle cx="323.52"'
  + ' cy="908" r="4.5" fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary,'
  + ' #0f172a)" stroke-width="1"/><text x="333.52" y="912" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">Coût API (plein)</text><circle cx="450.87" cy="908" r="4.5"'
  + ' fill="var(--st-semantic-surface-default, #ffffff)" stroke="var(--st-semantic-text-secondary, #475569)"'
  + ' stroke-width="1.9" stroke-dasharray="2 2"/><text x="460.87" y="912" font-size="11.5" font-weight="400"'
  + ' text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Siège estimé (creux pointillé)</text>'
  + '<path d="M650.74 908 L662.74 908" fill="none" stroke="var(--st-semantic-text-secondary, #475569)"'
  + ' stroke-width="1.5" opacity="0.75"/><text x="665.74" y="912" font-size="11.5" font-weight="400"'
  + ' text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Lien siège → API</text><text x="78"'
  + ' y="934" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">Estimateur : Échantillon non pondéré · Partition : pilot · Devise : CAD</text>';

const OV_H_REC_BODY = '<rect width="1300" height="238" fill="var(--st-semantic-surface-default, #ffffff)"/>'
  + '<text x="650" y="24" font-size="16" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary,'
  + ' #0f172a)">municipalité — Rappel trié et F1</text><text x="650" y="44" font-size="12" font-weight="400"'
  + ' text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">Échantillon non pondéré · pilot ·'
  + ' ov-1500</text><line x1="250" y1="58" x2="250" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
  + ' stroke-width="1"/><text x="250" y="118" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.0</text><line x1="330" y1="58" x2="330" y2="102"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="330" y="118" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.1</text><line'
  + ' x1="410" y1="58" x2="410" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text'
  + ' x="410" y="118" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">0.2</text><line x1="490" y1="58" x2="490" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
  + ' stroke-width="1"/><text x="490" y="118" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.3</text><line x1="570" y1="58" x2="570" y2="102"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="570" y="118" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.4</text><line'
  + ' x1="650" y1="58" x2="650" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text'
  + ' x="650" y="118" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">0.5</text><line x1="730" y1="58" x2="730" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
  + ' stroke-width="1"/><text x="730" y="118" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.6</text><line x1="810" y1="58" x2="810" y2="102"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="810" y="118" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">0.7</text><line'
  + ' x1="890" y1="58" x2="890" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text'
  + ' x="890" y="118" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">0.8</text><line x1="970" y1="58" x2="970" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
  + ' stroke-width="1"/><text x="970" y="118" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0.9</text><line x1="1050" y1="58" x2="1050" y2="102"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="1050" y="118" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">1.0</text><rect'
  + ' x="250" y="58" width="800" height="44" fill="none" stroke="var(--st-semantic-border-strong, #94a3b8)"'
  + ' stroke-width="1"/><text x="650" y="142" font-size="13" font-weight="700" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">Rappel (Échantillon non pondéré · pilot)</text><circle'
  + ' cx="238" cy="69" r="5" fill="var(--st-semantic-data-category8, #FF9DA7)"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="228" y="73" font-size="11.5"'
  + ' font-weight="400" text-anchor="end" fill="var(--st-semantic-text-primary, #0f172a)">GlmOk</text><rect x="250"'
  + ' y="61" width="40" height="16" fill="var(--st-semantic-data-category8, #FF9DA7)" fill-opacity="0.78"/><path'
  + ' d="M266 65 V73 M266 69 H426 M426 65 V73" fill="none" stroke="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke-width="1.5"/><circle cx="268.46" cy="69" r="3.8" fill="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke="var(--st-semantic-surface-default, #ffffff)" stroke-width="1.2"/><text x="1060" y="73" font-size="11"'
  + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">R 0.050 · F1 0.023'
  + '</text><circle cx="238" cy="91" r="5" fill="var(--st-semantic-data-category7, #B07AA1)"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="228" y="95" font-size="11.5"'
  + ' font-weight="400" text-anchor="end" fill="var(--st-semantic-text-primary, #0f172a)">MisEst</text><rect x="250"'
  + ' y="83" width="24" height="16" fill="var(--st-semantic-data-category7, #B07AA1)" fill-opacity="0.78"/><path'
  + ' d="M258 87 V95 M258 91 H394 M394 87 V95" fill="none" stroke="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke-width="1.5"/><circle cx="269.2" cy="91" r="3.8" fill="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke="var(--st-semantic-surface-default, #ffffff)" stroke-width="1.2"/><text x="1060" y="95" font-size="11"'
  + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">R 0.030 · F1 0.024'
  + '</text><circle cx="255" cy="164" r="5" fill="var(--st-semantic-data-category7, #B07AA1)"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="265" y="168" font-size="11.5"'
  + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Mistral</text><circle'
  + ' cx="332.9" cy="164" r="5" fill="var(--st-semantic-data-category8, #FF9DA7)"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="342.9" y="168" font-size="11.5"'
  + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Zhipu</text><circle'
  + ' cx="255" cy="186" r="4.5" fill="var(--st-semantic-text-secondary, #475569)"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="265" y="190" font-size="11.5"'
  + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">circle: mistral-small-4,'
  + ' zai-glm-5.3</text><circle cx="495.52" cy="186" r="3.8" fill="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke="var(--st-semantic-surface-default, #ffffff)" stroke-width="1.2"/><text x="505.52" y="190"'
  + ' font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">F1'
  + '</text><path d="M539.56 183 V189 M539.56 186 H551.56 M551.56 183 V189" fill="none"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1.5"/><text x="554.56" y="190" font-size="11.5"'
  + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Wilson 95 % descriptif,'
  + ' niveau site</text><text x="250" y="212" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">Estimateur : Échantillon non pondéré · Partition : pilot'
  + '</text>';

describe("BD-10 tree-33: Case H Cost (supplied_id/estimated) and Recall (Wilson) panels", () => {
  it("renders Case H Cost and Wilson Recall panels in French", () => {
    const { results } = makeOvCaseH();
    const cost = renderF1CostChart({ results, field: "office.city", fontSize: 11.5, language: "fr" });
    const rec = renderRecallSortedChart({ results, field: "office.city", fontSize: 11.5, language: "fr" });
    expect([cost.costBasisLabel, rec.whiskerCount, rec.legendNotes]).toEqual([
      "supplied_id", 2, ["Estimateur : Échantillon non pondéré · Partition : pilot"],
    ]);
  });
});

function makeOvHAccBody(hatchId: string): string {
  return '<rect width="1300" height="292" fill="var(--st-semantic-surface-default, #ffffff)"/><text x="650" y="24"'
  + ' font-size="16" font-weight="700" text-anchor="middle" fill="var(--st-semantic-text-primary,'
  + ' #0f172a)">municipalité — Acceptation et rejets</text><text x="650" y="44" font-size="12" font-weight="400"'
  + ' text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">Échantillon non pondéré · pilot ·'
  + ' ov-1500</text><line x1="250" y1="58" x2="250" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
  + ' stroke-width="1"/><text x="250" y="118" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">0%</text><line x1="330" y1="58" x2="330" y2="102"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="330" y="118" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">10%</text><line'
  + ' x1="410" y1="58" x2="410" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text'
  + ' x="410" y="118" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">20%</text><line x1="490" y1="58" x2="490" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
  + ' stroke-width="1"/><text x="490" y="118" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">30%</text><line x1="570" y1="58" x2="570" y2="102"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="570" y="118" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">40%</text><line'
  + ' x1="650" y1="58" x2="650" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text'
  + ' x="650" y="118" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">50%</text><line x1="730" y1="58" x2="730" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
  + ' stroke-width="1"/><text x="730" y="118" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">60%</text><line x1="810" y1="58" x2="810" y2="102"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="810" y="118" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">70%</text><line'
  + ' x1="890" y1="58" x2="890" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text'
  + ' x="890" y="118" font-size="11" font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">80%</text><line x1="970" y1="58" x2="970" y2="102" stroke="var(--st-semantic-border-subtle, #e2e8f0)"'
  + ' stroke-width="1"/><text x="970" y="118" font-size="11" font-weight="400" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">90%</text><line x1="1050" y1="58" x2="1050" y2="102"'
  + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><text x="1050" y="118" font-size="11"'
  + ' font-weight="400" text-anchor="middle" fill="var(--st-semantic-text-secondary, #475569)">100%</text><rect'
  + ' x="250" y="58" width="800" height="44" fill="none" stroke="var(--st-semantic-border-strong, #94a3b8)"'
  + ' stroke-width="1"/><text x="650" y="142" font-size="13" font-weight="700" text-anchor="middle"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">Taux d&#39;acceptation (Échantillon non pondéré · pilot)'
  + `</text><defs><pattern id="${hatchId}" width="6" height="6"`
  + ' patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6"'
  + ' fill="var(--st-semantic-feedback-error, #dc2626)" fill-opacity="0.18"/><line x1="0" y1="0" x2="0" y2="6"'
  + ' stroke="var(--st-semantic-feedback-error, #dc2626)" stroke-width="2"/></pattern></defs><circle cx="238" cy="69"'
  + ' r="5" fill="var(--st-semantic-data-category8, #FF9DA7)" stroke="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke-width="1"/><text x="228" y="73" font-size="11.5" font-weight="400" text-anchor="end"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">GlmOk</text><rect x="250" y="61" width="800" height="16"'
  + ' fill="var(--st-semantic-data-category8, #FF9DA7)" fill-opacity="0.82"/><text x="1060" y="73" font-size="11"'
  + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">20/20 · nulled:0'
  + '</text><circle cx="238" cy="91" r="5" fill="var(--st-semantic-data-category7, #B07AA1)"'
  + ' stroke="var(--st-semantic-text-primary, #0f172a)" stroke-width="1"/><text x="228" y="95" font-size="11.5"'
  + ' font-weight="400" text-anchor="end" fill="var(--st-semantic-text-primary, #0f172a)">MisEst</text><rect x="250"'
  + ' y="83" width="680" height="16" fill="var(--st-semantic-data-category7, #B07AA1)" fill-opacity="0.82"/><rect'
  + ` x="930" y="83" width="120" height="16" fill="url(#${hatchId})"`
  + ' stroke="var(--st-semantic-feedback-error, #dc2626)" stroke-width="0.75"/><text x="1060" y="95" font-size="11"'
  + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">17/20 · nulled:1 ·'
  + ' gold-insuff:1</text><line x1="1010" y1="58" x2="1010" y2="102" stroke="var(--st-semantic-feedback-error,'
  + ' #dc2626)" stroke-width="1.4" stroke-dasharray="4 3"/><circle cx="255" cy="164" r="5"'
  + ' fill="var(--st-semantic-data-category7, #B07AA1)" stroke="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke-width="1"/><text x="265" y="168" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">Mistral</text><circle cx="332.9" cy="164" r="5"'
  + ' fill="var(--st-semantic-data-category8, #FF9DA7)" stroke="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke-width="1"/><text x="342.9" y="168" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">Zhipu</text><circle cx="255" cy="186" r="4.5"'
  + ' fill="var(--st-semantic-text-secondary, #475569)" stroke="var(--st-semantic-text-primary, #0f172a)"'
  + ' stroke-width="1"/><text x="265" y="190" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">circle: mistral-small-4, zai-glm-5.3</text><rect x="490.52"'
  + ' y="181" width="12" height="9" fill="var(--st-semantic-text-secondary, #475569)" fill-opacity="0.82"/><text'
  + ' x="505.52" y="190" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary,'
  + ' #0f172a)">Accepté</text><rect x="572.33" y="181" width="12" height="9"'
  + ` fill="url(#${hatchId})" stroke="var(--st-semantic-feedback-error, #dc2626)"`
  + ' stroke-width="0.75"/><text x="587.33" y="190" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-primary, #0f172a)">Échecs</text><path d="M655.66 181 V190" fill="none"'
  + ' stroke="var(--st-semantic-feedback-error, #dc2626)" stroke-width="1.4" stroke-dasharray="4 3"/><text x="664.66"'
  + ' y="190" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary,'
  + ' #0f172a)">Plafond d&#39;acceptation (95 %)</text><text x="250" y="212" font-size="11.5" font-weight="400"'
  + ' text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">Estimateur : Échantillon non pondéré'
  + ' · Partition : pilot</text><text x="250" y="230" font-size="11.5" font-weight="400" text-anchor="start"'
  + ' fill="var(--st-semantic-text-secondary, #475569)">Au-dessus du plafond (5 %) : MisEst</text><text x="250"'
  + ' y="248" font-size="11.5" font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary,'
  + ' #475569)">Unités #509 insuffisantes : MisEst (1)</text><text x="250" y="266" font-size="11.5"'
  + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">Rejets de citation : 1'
  + ' annulées</text>';
}

function buildOvHRecallExpected(r1: BenchResultRecord, r2: BenchResultRecord) {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1300 238" width="1300" height="238"'
    + ' role="img" aria-labelledby="fig-office-city-recall-title" aria-describedby="fig-office-city-recall-desc"'
    + ' font-family="var(--st-font-sans, Inter, system-ui, -apple-system, BlinkMacSystemFont, \'Segoe UI\', \'DejaVu'
    + ' Sans\', sans-serif)"><title id="fig-office-city-recall-title">municipalité — Rappel trié et F1</title>'
    + '<desc id="fig-office-city-recall-desc">municipalité — Rappel trié et F1'
    + ' (Échantillon non pondéré, pilot) : 2 bras, 2 intervalles, 0 rappels nuls.</desc>'
    + `<style>${SVG_THEME_CSS}</style>${OV_H_REC_BODY}</svg>`;
  return {
    svg, slug: "office-city", field: "office.city", estimator: "unweighted" as const, width: 1300, height: 238,
    layout: { ml: 250, mt: 58, iw: 800, mr: 250, totalWidth: 1300, plotHeight: 44 },
    plottedArms: [
      { record: r2, recall: 0.05, precision: 0.015, f1: 0.023076923076923078,
        whisker: { low: 0.02, high: 0.22, oneSided: false, method: "wilson_95_unweighted" as const },
        barWidth: 40, f1X: 268.46153846153845, whiskerLowX: 266, whiskerHighX: 426, y: 58, rowCenterY: 69,
        color: "var(--st-semantic-data-category8, #FF9DA7)", shape: "circle" as const, state: "api_filled" as const,
        effort: "low" as const, rightText: "R 0.050 · F1 0.023" },
      { record: r1, recall: 0.03, precision: 0.02, f1: 0.023999999999999997,
        whisker: { low: 0.01, high: 0.18, oneSided: false, method: "wilson_95_unweighted" as const },
        barWidth: 24, f1X: 269.2, whiskerLowX: 258, whiskerHighX: 394, y: 80, rowCenterY: 91,
        color: "var(--st-semantic-data-category7, #B07AA1)", shape: "circle" as const, state: "api_filled" as const,
        effort: "low" as const, rightText: "R 0.030 · F1 0.024" },
    ],
    nullRecallArms: [], whiskerCount: 2,
    legendNotes: ["Estimateur : Échantillon non pondéré · Partition : pilot"],
  };
}

function buildOvHAccExpected(r1: BenchResultRecord, r2: BenchResultRecord) {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1300 292" width="1300" height="292"'
    + ' role="img" aria-labelledby="fig-office-city-acceptance-title"'
    + ' aria-describedby="fig-office-city-acceptance-desc" font-family="var(--st-font-sans, Inter, system-ui,'
    + ' -apple-system, BlinkMacSystemFont, \'Segoe UI\', \'DejaVu Sans\', sans-serif)"><title'
    + ' id="fig-office-city-acceptance-title">municipalité — Acceptation et rejets</title><desc'
    + ' id="fig-office-city-acceptance-desc">municipalité — Acceptation et rejets (Échantillon non pondéré,'
    + ' pilot) : 2 bras, 1 citations annulées, 1 unités insuffisantes.</desc>'
    + `<style>${SVG_THEME_CSS}</style>${makeOvHAccBody("fig-office-city-acceptance-fail-hatch")}</svg>`;
  return {
    svg, slug: "office-city", field: "office.city", estimator: "unweighted" as const, failureCeiling: 0.05,
    width: 1300, height: 292, layout: { ml: 250, mt: 58, iw: 800, mr: 250, totalWidth: 1300, plotHeight: 44 },
    plottedArms: [
      { record: r2, accepted: 20, attempted: 20, failed: 0, acceptanceRate: 1, acceptedWidth: 800, failedWidth: 0,
        y: 58, rowCenterY: 69, color: "var(--st-semantic-data-category8, #FF9DA7)", shape: "circle" as const,
        state: "api_filled" as const, unverifiedQuotesNulled: 0, unverifiedWholeRecordsDropped: null,
        insufficient: 0, rightText: "20/20 · nulled:0" },
      { record: r1, accepted: 17, attempted: 20, failed: 3, acceptanceRate: 0.85, acceptedWidth: 680,
        failedWidth: 120, y: 80, rowCenterY: 91, color: "var(--st-semantic-data-category7, #B07AA1)",
        shape: "circle" as const, state: "api_filled" as const, unverifiedQuotesNulled: 1,
        unverifiedWholeRecordsDropped: null, insufficient: 1, rightText: "17/20 · nulled:1 · gold-insuff:1" },
    ],
    legendNotes: ["Estimateur : Échantillon non pondéré · Partition : pilot",
      "Au-dessus du plafond (5 %) : MisEst", "Unités #509 insuffisantes : MisEst (1)",
      "Rejets de citation : 1 annulées"],
  };
}

describe("BD-10 tree-34: 2x2 overview 1500x1125 unweighted scalar FR full SVG & result", () => {
  it("renders complete 1500x1125 FR overview SVG with Wilson whiskers and hatch scoping", () => {
    const { r1, r2, results } = makeOvCaseH();
    const out = renderFieldOverviewSheet({
      results, field: "office.city", sheetSize: "1500x1125", viewport: undefined, language: "fr",
    });
    const EXP_OV_H = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1500 1125" width="1500" height="1125"'
      + ' role="img" aria-labelledby="fig-office-city-overview-title"'
      + ' aria-describedby="fig-office-city-overview-desc" font-family="var(--st-font-sans, Inter, system-ui,'
      + ' -apple-system, BlinkMacSystemFont, \'Segoe UI\', \'DejaVu Sans\', sans-serif)"><title'
      + ' id="fig-office-city-overview-title">municipalité — Vue d&#39;ensemble 2×2</title><desc'
      + ' id="fig-office-city-overview-desc">municipalité — Vue d&#39;ensemble 2×2'
      + ' (Échantillon non pondéré, pilot) : 4 graphiques (1500x1125).</desc><style>'
      + `${SVG_THEME_CSS}`
      + '</style><rect width="1500" height="1125" fill="var(--st-semantic-surface-default, #ffffff)"/><text x="16"'
      + ' y="28" font-size="18" font-weight="700" text-anchor="start" fill="var(--st-semantic-text-primary,'
      + ' #0f172a)">municipalité — Vue d&#39;ensemble 2×2</text>'
      + '<text x="16" y="46" font-size="12" font-weight="400"'
      + ' text-anchor="start" fill="var(--st-semantic-text-secondary, #475569)">Échantillon non pondéré · pilot ·'
      + ' ov-1500 · 1500x1125</text><line x1="16" y1="54" x2="1484" y2="54" stroke="var(--st-semantic-border-subtle,'
      + ' #e2e8f0)" stroke-width="1"/><g transform="translate(16,84.08) scale(0.51)">'
      + `${OV_H_PR_BODY}</g><rect x="16" y="70" width="728" height="513.5" fill="none"`
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><g transform="translate(756,84.08)'
      + ` scale(0.51)">${OV_H_COST_BODY}</g><rect x="756" y="70" width="728" height="513.5" fill="none"`
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><g transform="translate(16,785.61)'
      + ` scale(0.56)">${OV_H_REC_BODY}</g><rect x="16" y="595.5" width="728" height="513.5" fill="none"`
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/><g transform="translate(756,770.49)'
      + ` scale(0.56)">${makeOvHAccBody("fig-office-city-overview-sub-acceptance-fail-hatch")}</g>`
      + '<rect x="756" y="595.5" width="728" height="513.5" fill="none"'
      + ' stroke="var(--st-semantic-border-subtle, #e2e8f0)" stroke-width="1"/></svg>';
    expect(out.svg).toBe(EXP_OV_H);
    expect(out).toEqual({
      svg: EXP_OV_H, slug: "office-city", field: "office.city", estimator: "unweighted", sheetSize: "1500x1125",
      width: 1500, height: 1125, panels: {
        pr: renderPrecisionRecallChart({ results, field: "office.city", fontSize: 11.5, language: "fr" }),
        cost: renderF1CostChart({ results, field: "office.city", fontSize: 11.5, language: "fr" }),
        recall: buildOvHRecallExpected(r1, r2),
        acceptance: buildOvHAccExpected(r1, r2),
      },
    });
  });
});

describe("BD-10 tree-35: overview error propagation and bar boundary/sort/whisker hardening", () => {
  it("propagates Cost, PR and Bar errors through renderFieldOverviewSheet and pins boundaries", () => {
    const ok0 = makeBarRecord({ armId: "a0" });
    const ok1: BenchResultRecord = { ...ok0, armId: "a1", cost: { ...ok0.cost, currency: "USD" } };
    const badCcy = makeBarResults([ok0, ok1]);
    const badCnt = makeBarResults([ok0, makeBarRecord({ armId: "a1", accepted: 19, failed: 0 })]);
    const badEst = makeBarResults([ok0, { ...ok0, armId: "a1", recall: 0.99 }]);
    const okRes = makeBarResults([ok0]);
    expect([
      catchBar(() => renderFieldOverviewSheet({ results: badCcy, field: "office.city" })),
      catchBar(() => renderFieldOverviewSheet({ results: okRes, field: "office.city", viewport: "0.8,0.2,0,1" })),
      catchBar(() => renderFieldOverviewSheet({ results: badCnt, field: "office.city" })),
      catchBar(() => renderFieldOverviewSheet({ results: badEst, field: "office.city" })),
      catchBar(() => renderFieldOverviewSheet({ results: okRes, field: "office.city", title: "" })),
      catchBar(() => renderFieldOverviewSheet({ results: okRes, field: "office.city", sheetSize: "bad" as never })),
    ]).toEqual([
      ["F1CostChartError", "CURRENCY_MISMATCH", "$.records[1].cost.currency",
        "CURRENCY_MISMATCH at $.records[1].cost.currency: expected CAD"],
      ["PrecisionRecallChartError", "VIEWPORT_ORDER", "$.viewport.rMin",
        "VIEWPORT_ORDER at $.viewport.rMin: rMin must be < rMax"],
      ["BarChartError", "COUNT_IDENTITY", "$.records[1].accepted", "COUNT_IDENTITY at $.records[1].accepted"],
      ["BarChartError", "ESTIMATOR_MISMATCH", "$.records[1].recall", "ESTIMATOR_MISMATCH at $.records[1].recall"],
      ["SvgPrimitiveError", "EMPTY_STRING", "$.title", "EMPTY_STRING at $.title"],
      ["SvgPrimitiveError", "BAD_ENUM", "$.sheetSize", "BAD_ENUM at $.sheetSize"],
    ]);
    const lowNullIv: BenchInterval = { ...UNWEIGHTED_WILSON_IV, low: null };
    const wilsonHiNull: BenchInterval = { ...UNWEIGHTED_WILSON_IV, high: null };
    const cpClosed: BenchInterval = {
      estimator: "unweighted", method: "clopper_pearson_95_one_sided", clustering: "independent_site",
      valid: true, low: 0.3, high: 0.9,
    };
    expect([
      resolveRecallWhisker(makeBarRecord({ recallInterval: lowNullIv }), "unweighted"),
      resolveRecallWhisker(makeBarRecord({ recallInterval: wilsonHiNull }), "unweighted"),
      resolveRecallWhisker(makeBarRecord({ recallInterval: cpClosed }), "unweighted"),
    ]).toEqual([null, null, { low: 0.3, high: 0.9, oneSided: true, method: "clopper_pearson_95_one_sided" }]);
    const dropOnlyArm: PlottedAcceptanceArm = {
      record: ok0, accepted: 20, attempted: 20, failed: 0, acceptanceRate: 1, acceptedWidth: 800, failedWidth: 0,
      y: 58, rowCenterY: 69, color: "var(--st-semantic-data-category1, #4E79A7)", shape: "circle",
      state: "api_filled", unverifiedQuotesNulled: 0, unverifiedWholeRecordsDropped: 2, insufficient: 0,
      rightText: "20/20 · nulled:0 · dropped:2",
    };
    expect([
      collectAcceptanceLegendItems([dropOnlyArm], "office-city", "acceptance", 0.05, "U", "eval", "en").legendNotes,
      collectAcceptanceLegendItems([dropOnlyArm], "office-city", "acceptance", 0.05, "U", "eval", "fr").legendNotes,
    ]).toEqual([
      ["Estimator: U · Partition: eval", "Quote drops: 0 nulled, 2 whole records dropped"],
      ["Estimateur : U · Partition : eval", "Rejets de citation : 0 annulées, 2 enregistrements rejetés"],
    ]);
    const sF2 = makeBarRecord({ armId: "f2", accepted: 15, attempted: 20, failed: 4, unverifiedQuotesNulled: 0 });
    const sF1N2 = makeBarRecord({ armId: "n2", accepted: 15, attempted: 20, failed: 2, unverifiedQuotesNulled: 2 });
    const sF1N1 = makeBarRecord({ armId: "n1", accepted: 15, attempted: 20, failed: 2, unverifiedQuotesNulled: 1 });
    const sF1N1b = makeBarRecord({ armId: "n1b", accepted: 15, attempted: 20, failed: 2, unverifiedQuotesNulled: 1 });
    expect(sortAcceptanceRecords([sF2, sF1N2, sF1N1, sF1N1b]).map((r) => r.armId)).toEqual(["n1", "n1b", "n2", "f2"]);
  });
});

describe("BD-10 tree-36: kill sort-rate, tie-order, legend-first-wrap and acceptance requireCounts", () => {
  it("kills primary acceptance rate vs count, recall index tie, wide first swatch and renderAcceptanceChart counts",
    () => {
      const rHiRate = makeBarRecord({ armId: "hi100", attempted: 10, accepted: 10, failed: 0 });
      const rLoRate = makeBarRecord({ armId: "lo90", attempted: 20, accepted: 18, failed: 2 });
      const t1 = makeBarRecord({ armId: "t1", recall: 0.5, f1: 0.5, precision: 0.5 });
      const t2 = makeBarRecord({ armId: "t2", recall: 0.5, f1: 0.5, precision: 0.5 });
      const badCnt = makeBarResults([
        makeBarRecord({ armId: "a0" }), makeBarRecord({ armId: "a1", accepted: 19, failed: 0 }),
      ]);
      const wideLeg = renderBarLegendShell({
        ml: 250, totalWidth: 300, legendTop: 120, primaryRecords: [], legendNotes: [], extraSwatches: [
          { label: "WideFirstSwatch", draw: () => "" }, { label: "Second", draw: () => "" },
        ],
      });
      expect([
        sortAcceptanceRecords([rLoRate, rHiRate]).map((r) => r.armId),
        sortRecallRecords([t1, t2]).map((r) => r.armId),
        wideLeg.legendHeight,
        catchBar(() => renderAcceptanceChart({ results: badCnt, field: "office.city" })),
        catchBar(() => renderAcceptanceChart({
          results: makeBarResults([makeBarRecord({ armId: "a0", attempted: 19, accepted: 19, failed: 0 })]),
          field: "office.city",
        })),
      ]).toEqual([
        ["hi100", "lo90"],
        ["t1", "t2"],
        52,
        ["BarChartError", "COUNT_IDENTITY", "$.records[1].accepted", "COUNT_IDENTITY at $.records[1].accepted"],
        ["BarChartError", "ATTEMPTED_MISMATCH", "$.records[0].attempted",
          "ATTEMPTED_MISMATCH at $.records[0].attempted"],
      ]);
    });
});

describe("BD-10 tree-37: bold right-gutter margins, estimator tolerance and requireCounts-off inputs", () => {
  it("measures highlighted right entries exactly and keeps bold text inside the viewBox", () => {
    const cf = "16/20 · nulled:0 · dropped:1 · gold-insuff:2";
    const cen = "1650/1705 · nulled:120 · dropped:45 · gold-insuff:12";
    const laid = (text: string, bold: boolean) => computeBarMargins(
      [{ text: "Casc", highlighted: false }], [{ text, highlighted: bold }], 11.5);
    const [cfPlain, cfBold, cenBold] = [laid(cf, false), laid(cf, true), laid(cen, true)];
    expect([cfPlain, cfBold, cenBold]).toEqual([
      { ml: 250, mt: 58, iw: 800, mr: 256, totalWidth: 1306, plotHeight: 22 },
      { ml: 250, mt: 58, iw: 800, mr: 270, totalWidth: 1320, plotHeight: 22 },
      { ml: 250, mt: 58, iw: 800, mr: 317, totalWidth: 1367, plotHeight: 22 },
    ]);
    const fitPad = (l: ReturnType<typeof computeBarMargins>, text: string) =>
      l.totalWidth - (l.ml + l.iw + 10) - estimateTextWidthPx(text, 11, true);
    expect([fitPad(cfBold, cf), fitPad(cenBold, cen)]).toEqual([10.790199999999885, 10.916999999999803]);
  });
  it("pins sameNum tolerance, requireCounts-off counts and 0/0 acceptance rate fallbacks", () => {
    const base = makeBarRecord({ armId: "tol" });
    const tol = { ...base, recall: base.recall! + 5e-13 };
    const tooFar = { ...base, recall: base.recall! + 5e-9 };
    const offCount = makeBarRecord({ armId: "off", attempted: 19, accepted: 19, failed: 0 });
    const q25 = makeBarRecord({ armId: "q25", attempted: 20, accepted: 5, failed: 15 });
    const z0 = makeBarRecord({ armId: "z0", attempted: 0, accepted: 0, failed: 0 });
    expect([
      extractBarFieldRecords(makeBarResults([tol]), "office.city"),
      catchBar(() => extractBarFieldRecords(makeBarResults([tooFar]), "office.city")),
      extractBarFieldRecords(makeBarResults([offCount]), "office.city"),
      parseBarChartInput({ results: makeBarResults([offCount]), field: "office.city" }).primaryRecords.length,
      renderRecallSortedChart({ results: makeBarResults([offCount]), field: "office.city" }).plottedArms.length,
      catchBar(() => parseBarChartInput(
        { results: makeBarResults([offCount]), field: "office.city" }, { requireCounts: true })),
      [sortAcceptanceRecords([z0, q25]).map((r) => r.armId), sortAcceptanceRecords([q25, z0]).map((r) => r.armId)],
    ]).toEqual([
      [tol],
      ["BarChartError", "ESTIMATOR_MISMATCH", "$.records[0].recall", "ESTIMATOR_MISMATCH at $.records[0].recall"],
      [offCount], 1, 1,
      ["BarChartError", "ATTEMPTED_MISMATCH", "$.records[0].attempted",
        "ATTEMPTED_MISMATCH at $.records[0].attempted"],
      [["q25", "z0"], ["q25", "z0"]],
    ]);
  });
  it("centres the 35-arm recall and acceptance panels horizontally inside its taller cells", () => {
    const recs = Array.from({ length: 35 }, (_, i) => makeBarRecord({
      armId: `t${i}`, recall: Math.min(0.99, 0.2 + i * 0.01), precision: 0.5,
    }));
    const out = renderFieldOverviewSheet({ results: makeBarResults(recs), field: "office.city" });
    const transforms = [...out.svg.matchAll(/<g transform="([^"]+)">/g)].map((m) => m[1]);
    expect([out.width, out.height, out.panels.recall.width, out.panels.recall.height,
      out.panels.acceptance.width, out.panels.acceptance.height, transforms]).toEqual([
      2000, 1500, 1300, 964, 1300, 964,
      ["translate(16,94.5) scale(0.68)", "translate(1006,94.5) scale(0.68)",
        "translate(32.33,783) scale(0.73)", "translate(1022.33,783) scale(0.73)"],
    ]);
  });
});

describe("BD-10 tree-38: F1 swatches, quote-drop fields and zero failure ceilings", () => {
  it("omits F1 swatches for all-null F1, spans zero dropped counts and skips zero ceilings", () => {
    const nilF1 = [makeBarRecord({ armId: "n1", f1: null }),
      makeBarRecord({ armId: "n2", f1: null, provider: "Zhipu", model: "zai-glm-5-3", modelLabel: "GlmNil" })];
    const oneF1 = [makeBarRecord({ armId: "y1", recall: 0.6 })];
    const nilScene = buildRecallPlotScene(nilF1, 11.5, "unweighted");
    const bothScene = buildRecallPlotScene([...nilF1, ...oneF1], 11.5, "unweighted");
    const labels = (arms: typeof nilScene.plottedArms) => collectRecallLegendItems(arms, "U", "eval", "en")
      .swatches.map((s) => s.label);
    const zeroDropped = [makeBarRecord({ armId: "d1", unverifiedQuotesNulled: 2, unverifiedWholeRecordsDropped: 0 }),
      makeBarRecord({ armId: "d2", unverifiedQuotesNulled: 0, unverifiedWholeRecordsDropped: 0 })];
    const dz = buildAcceptancePlotScene(zeroDropped, "office-city", "acceptance", 0, 11.5);
    const ceilScene = buildAcceptancePlotScene([makeBarRecord({ armId: "c0" })], "office-city", "acceptance", 0, 11.5);
    const ceilOn = buildAcceptancePlotScene([makeBarRecord({ armId: "c1" })], "office-city", "acceptance", 0.05, 11.5);
    expect([
      labels(nilScene.plottedArms).includes("F1"), labels(bothScene.plottedArms).includes("F1"),
      collectAcceptanceLegendItems(dz.plottedArms, "office-city", "acceptance", 0, "U", "eval", "en").legendNotes,
      ceilScene.barsXml.includes('stroke-dasharray="4 3"'), ceilOn.barsXml.includes('stroke-dasharray="4 3"'),
    ]).toEqual([
      false, true,
      ["Estimator: U · Partition: eval", "Quote drops: 2 nulled, 0 whole records dropped"],
      false, true,
    ]);
  });
  it("pins zero-attempt rate, hatch conjuncts, invalid whiskers, panel scopes and overview counts", () => {
    const zeroAttempt = buildAcceptancePlotScene(
      [makeBarRecord({ armId: "za", attempted: 0, accepted: 0, failed: 0 })], "office-city", "acceptance", 0, 11.5);
    const fullFailed = buildAcceptancePlotScene(
      [makeBarRecord({ armId: "fw", attempted: 20, accepted: 20, failed: 5 })], "office-city", "acceptance", 0, 11.5);
    const partNoFail = buildAcceptancePlotScene(
      [makeBarRecord({ armId: "pf", attempted: 20, accepted: 10, failed: 0 })], "office-city", "acceptance", 0, 11.5);
    const hatchHit = buildAcceptancePlotScene(
      [makeBarRecord({ armId: "hh", attempted: 20, accepted: 15, failed: 5 })], "office-city", "acceptance", 0, 11.5);
    const needle = 'fill="url(#fig-office-city-acceptance-fail-hatch)"';
    const multi = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" width="10" height="10">'
      + '<title id="fig-office-city-recall-title">T</title><desc id="fig-office-city-recall-desc">D</desc>'
      + '<style>:root{}</style><defs><pattern id="fig-office-city-acceptance-fail-hatch"></pattern>'
      + '<pattern id="fig-office-city-recall-fill"></pattern></defs>'
      + '<rect fill="url(#fig-office-city-acceptance-fail-hatch)"/></svg>';
    const badCnt = makeBarResults([
      makeBarRecord({ armId: "a0" }), makeBarRecord({ armId: "a1", accepted: 19, failed: 0 }),
    ]);
    const invalidIv: BenchInterval = { ...UNWEIGHTED_WILSON_IV, valid: false };
    const siteBad = buildRecallPlotScene(
      [makeBarRecord({ armId: "si", recallInterval: invalidIv })], 11.5, "unweighted");
    const clusValid = buildRecallPlotScene([makeBarRecord({
      armId: "cv", recallInterval: { ...UNWEIGHTED_WILSON_IV, clustering: "clustered_record_invalid" },
    })], 11.5, "unweighted");
    expect([
      zeroAttempt.plottedArms.map((a) => [a.acceptanceRate, a.acceptedWidth, a.failedWidth]),
      fullFailed.barsXml.includes(needle), partNoFail.barsXml.includes(needle),
      hatchHit.barsXml.includes(needle),
      extractOverviewPanelBody(multi, "office-city"),
      catchBar(() => parseOverviewSheetInput({ results: badCnt, field: "office.city" })),
      parseOverviewSheetInput({ results: makeBarResults([makeBarRecord()]), field: "office.city" }).sheetSize,
      [resolveRecallWhisker(makeBarRecord({ recallInterval: invalidIv }), "unweighted"),
        resolveRecallWhisker(makeBarRecord(), "unweighted")],
      collectRecallLegendItems(siteBad.plottedArms, "U", "eval", "en").legendNotes,
      collectRecallLegendItems(clusValid.plottedArms, "U", "eval", "en").legendNotes,
    ]).toEqual([
      [[0, 0, 800]], false, false, true,
      '<defs><pattern id="fig-office-city-overview-sub-acceptance-fail-hatch"></pattern>'
      + '<pattern id="fig-office-city-overview-sub-recall-fill"></pattern></defs>'
      + '<rect fill="url(#fig-office-city-overview-sub-acceptance-fail-hatch)"/>',
      ["BarChartError", "COUNT_IDENTITY", "$.records[1].accepted", "COUNT_IDENTITY at $.records[1].accepted"],
      "2000x1500",
      [null, { low: 0.28, high: 0.72, oneSided: false, method: "wilson_95_unweighted" }],
      ["Estimator: U · Partition: eval", "CI omitted (zero-support/invalid): Astra low"],
      ["Estimator: U · Partition: eval"],
    ]);
  });
  it("pins the exact legend wrap boundary and the conditional max insufficient total", () => {
    const wA = 22 + estimateTextWidthPx("OpenAI", 11.5, false) + 12;
    const wB = 22 + estimateTextWidthPx("Zhipu", 11.5, false) + 12;
    const bound = renderBarLegendShell({
      ml: 250, totalWidth: 250 + wA + wB + 30, legendTop: 120, primaryRecords: [], legendNotes: [],
      extraSwatches: [{ label: "OpenAI", draw: () => "" }, { label: "Zhipu", draw: () => "" }],
    });
    const twoInsuff = [
      makeBarRecord({ armId: "i5", modelLabel: "Ins5", insufficient: 5, accepted: 18, failed: 2 }),
      makeBarRecord({ armId: "i2", modelLabel: "Ins2", insufficient: 2, accepted: 19, failed: 1 }),
    ];
    const out = renderAcceptanceChart({ results: makeBarResults(twoInsuff), field: "office.city" });
    const descNeedle = "2 arms, 0 nulled quotes, 5 insufficient units.";
    expect([
      bound.legendHeight, bound.legendXml,
      out.svg.includes(descNeedle), out.svg.includes("7 insufficient units."),
    ]).toEqual([30,
      '<text x="265" y="120" font-size="11.5" font-weight="400" text-anchor="start"'
      + ' fill="var(--st-semantic-text-primary, #0f172a)">OpenAI</text><text x="341.29" y="120" font-size="11.5"'
      + ' font-weight="400" text-anchor="start" fill="var(--st-semantic-text-primary, #0f172a)">Zhipu</text>',
      true, false]);
  });
});
