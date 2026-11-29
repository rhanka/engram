import { describe, expect, it } from "vitest";
import { BenchResultsValidationError } from "../src/bench-dossier/results-guards.js";
import { SvgPrimitiveError } from "../src/bench-dossier/svg-primitives.js";
import {
  COST_DECADE_PAD, COST_DEFAULT_LAYOUT, COST_EMPTY_LOG_MAX, COST_EMPTY_LOG_MIN, COST_LANGUAGES,
  COST_LABEL_FONT_SIZE, COST_MARKER_SIZE, COST_TICK_MULTIPLIERS, COST_Y_AUTO_PADDING, COST_Y_MAX, COST_Y_MIN,
  F1CostChartError, failCost,
} from "../src/bench-dossier/chart-cost-types.js";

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
