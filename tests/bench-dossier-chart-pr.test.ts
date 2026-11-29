import { describe, expect, it } from "vitest";
import type { BenchInterval, BenchResultRecord, BenchResultsFile } from "../src/bench-dossier/results-types.js";
import { BenchResultsValidationError } from "../src/bench-dossier/results-guards.js";
import { SvgPrimitiveError } from "../src/bench-dossier/svg-primitives.js";
import {
  ISO_F1_ASYMPTOTE_EPS, ISO_F1_LEVELS, ISO_F1_STEP, PR_AUTO_PADDING, PR_BOUNDS_MAX, PR_BOUNDS_MIN,
  PR_DEFAULT_LAYOUT, PR_LANGUAGES, PR_LABEL_FONT_SIZE, PR_MARKER_SIZE, PrecisionRecallChartError, failPr,
} from "../src/bench-dossier/chart-pr-types.js";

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
