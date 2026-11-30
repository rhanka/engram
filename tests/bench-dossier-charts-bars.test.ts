import { describe, expect, it } from "vitest";
import {
  BAR_CHART_INNER_WIDTH, BAR_CHART_LEFT_MARGIN, BAR_CHART_RIGHT_MARGIN, BAR_CHART_ROW_HEIGHT,
  BAR_CHART_TOP_MARGIN, BAR_CHART_WIDTH, BAR_GLYPH_SIZE, BAR_GUTTER_FONT_SIZE, BAR_LANGUAGES,
  BAR_LABEL_FONT_SIZE, BarChartError, RECALL_DOT_RADIUS, failBar,
} from "../src/bench-dossier/charts-bars-types.js";

function catchBar(fn: () => unknown): readonly [string, string, string, string] {
  try { fn(); } catch (err) {
    if (err instanceof BarChartError) return [err.name, err.code, err.path, err.message] as const;
    throw err;
  }
  throw new Error("expected BarChartError");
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
