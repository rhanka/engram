// FS-1 (L24, AMEND R53-2 §3 SR-1): accessory-field sufficiency, worst-case Wilson half-width.
import { describe, expect, it } from "vitest";
import { WILSON_Z_95 } from "../src/bench-dossier/metrics-intervals.js";
import {
  SR1_RULE, checkSufficiencyRule, classifyFieldCells, nMinFromHalfWidth, wilsonHalfWidthWorstCase,
  type FieldSufficiencyRule,
} from "../src/eval/field-support.js";

const rule = (over: Record<string, unknown> = {}): FieldSufficiencyRule =>
  ({ ...SR1_RULE, ...over }) as FieldSufficiencyRule;

describe("field-support (FS-1, SR-1)", () => {
  it("nmin_is_93_for_h_0_10", () => {
    expect(nMinFromHalfWidth(WILSON_Z_95, 0.1)).toBe(93);
    expect(wilsonHalfWidthWorstCase(93, WILSON_Z_95)).toBeLessThanOrEqual(0.1);
    expect(wilsonHalfWidthWorstCase(92, WILSON_Z_95)).toBeGreaterThan(0.1);
    expect(SR1_RULE).toEqual({
      method: "wilson95_worst_case_half_width", z: WILSON_Z_95, planningRate: 0.5,
      halfWidthTarget: 0.1, minCitedSupport: 93,
      supportCountedOn: "dev_reference_at_S1_extractor_blind", statusFrozenAt: "S1",
    });
    expect(Object.isFrozen(SR1_RULE)).toBe(true);
    expect(() => { (SR1_RULE as unknown as { minCitedSupport: number }).minCitedSupport = 50; }).toThrow();
    expect(SR1_RULE.minCitedSupport).toBe(93);
    expect(() => nMinFromHalfWidth(WILSON_Z_95, 0)).toThrow();
    expect(() => nMinFromHalfWidth(WILSON_Z_95, 0.5)).toThrow();
    expect(() => nMinFromHalfWidth(0, 0.1)).toThrow();
    expect(() => wilsonHalfWidthWorstCase(-1, WILSON_Z_95)).toThrow();
    expect(() => wilsonHalfWidthWorstCase(1.5, WILSON_Z_95)).toThrow();
    expect(() => wilsonHalfWidthWorstCase(93, 0)).toThrow();
  });

  it("nmin_table_39_58_93_167_381", () => {
    const table: Array<[number, number]> = [[0.15, 39], [0.125, 58], [0.1, 93], [0.075, 167], [0.05, 381]];
    for (const [h, nMin] of table) expect(nMinFromHalfWidth(WILSON_Z_95, h)).toBe(nMin);
  });

  it("rule_refuses_inconsistent_constants", () => {
    expect(checkSufficiencyRule(SR1_RULE)).toBe(SR1_RULE);
    expect(checkSufficiencyRule(rule({ halfWidthTarget: 0.125, minCitedSupport: 58 }))).toBeDefined();
    const bad: FieldSufficiencyRule[] = [
      rule({ minCitedSupport: 92 }), rule({ minCitedSupport: 94 }), rule({ minCitedSupport: 93.5 }),
      rule({ halfWidthTarget: 0.5 }), rule({ halfWidthTarget: 0 }), rule({ halfWidthTarget: -0.1 }),
      rule({ halfWidthTarget: 0.6 }), rule({ planningRate: 0.49 }), rule({ planningRate: 0 }),
      rule({ z: 0 }), rule({ z: -1 }), rule({ z: Number.NaN }), rule({ z: Number.POSITIVE_INFINITY }),
      rule({ z: 1, minCitedSupport: 24 }), rule({ z: 1e-6, minCitedSupport: 0 }), rule({ halfWidthTarget: Number.NaN }),
      rule({ method: "wilson95" }), rule({ supportCountedOn: "test_reference" }), rule({ statusFrozenAt: "S4" }),
      null as unknown as FieldSufficiencyRule,
    ];
    for (const r of bad) expect(() => checkSufficiencyRule(r)).toThrow();
    let caught: unknown;
    try { checkSufficiencyRule(rule({ minCitedSupport: 92 })); } catch (e) { caught = e; }
    expect(caught).toBeInstanceOf(RangeError);
    expect((caught as { code?: unknown }).code).toBe("SUFFICIENCY_RULE_INCONSISTENT");
    expect(() => classifyFieldCells([], rule({ minCitedSupport: 92 }))).toThrow();
  });

  it("cells_at_92_and_93_split_diagnostic_and_scored", () => {
    const out = classifyFieldCells([
      { eventType: "fundraising", field: "raised_amount", nCited: 93 },
      { eventType: "acquisition", field: "buyer", nCited: 60 },
      { eventType: "fundraising", field: "round", nCited: 92 },
    ], SR1_RULE);
    expect(out).toEqual([
      { eventType: "acquisition", field: "buyer", nCited: 60, status: "diagnostic_insufficient_support" },
      { eventType: "fundraising", field: "raised_amount", nCited: 93, status: "scored" },
      { eventType: "fundraising", field: "round", nCited: 92, status: "diagnostic_insufficient_support" },
    ]);
  });

  it("zero_support_cell_is_diagnostic", () => {
    expect(classifyFieldCells([{ eventType: "liquidation", field: "buyer", nCited: 0 }], SR1_RULE))
      .toEqual([{ eventType: "liquidation", field: "buyer", nCited: 0, status: "diagnostic_insufficient_support" }]);
    for (const nCited of [-1, 1.5, Number.NaN]) {
      expect(() => classifyFieldCells([{ eventType: "fundraising", field: "round", nCited }], SR1_RULE)).toThrow();
    }
    expect(() => classifyFieldCells([{ eventType: " ", field: "round", nCited: 93 }], SR1_RULE)).toThrow();
    expect(() => classifyFieldCells([{ eventType: "fundraising", field: "", nCited: 93 }], SR1_RULE)).toThrow();
    expect(() => classifyFieldCells([{ eventType: "fundraising ", field: "round", nCited: 93 }], SR1_RULE)).toThrow();
    expect(() => classifyFieldCells(null as unknown as Parameters<typeof classifyFieldCells>[0], SR1_RULE)).toThrow();
  });

  it("classification_order_is_canonical", () => {
    const input = [
      { eventType: "liquidation", field: "buyer", nCited: 6 },
      { eventType: "fundraising", field: "round", nCited: 300 },
      { eventType: "fundraising", field: "buyer", nCited: 10 },
      { eventType: "acquisition", field: "buyer", nCited: 60 },
      { eventType: "fundraising", field: "event_month", nCited: 93 },
      { eventType: "Deal", field: "buyer", nCited: 1 },
    ];
    const out = classifyFieldCells(input, SR1_RULE);
    expect(out.map((c) => `${c.eventType}/${c.field}`)).toEqual([
      "Deal/buyer", "acquisition/buyer", "fundraising/buyer", "fundraising/event_month", "fundraising/round", "liquidation/buyer",
    ]);
    expect(input.map((c) => `${c.eventType}/${c.field}`)).toEqual([
      "liquidation/buyer", "fundraising/round", "fundraising/buyer", "acquisition/buyer", "fundraising/event_month", "Deal/buyer",
    ]);
    expect(() => classifyFieldCells([
      { eventType: "fundraising", field: "round", nCited: 93 },
      { eventType: "fundraising", field: "round", nCited: 94 },
    ], SR1_RULE)).toThrow();
  });
});
