// Lot SC5: confidence formula evaluation tests — G/C semantics, pinning, zero case, never throws (§SC5, §0).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Result, ScDiagCode } from "../src/status-confidence/diagnostics.js";
import { parseFormula, type FormulaDoc, type FormulaPin } from "../src/status-confidence/confidence-parse.js";
import { computeConfidence, type ConfidenceComponent } from "../src/status-confidence/confidence.js";

interface GoldenCase {
  readonly values: Readonly<Record<string, string>>;
  readonly score: number;
  readonly components: readonly ConfidenceComponent[];
}

interface FormulaFixture {
  readonly docG: FormulaDoc;
  readonly pinG: FormulaPin;
  readonly goldenG: GoldenCase;
  readonly zeroG: GoldenCase;
  readonly docC: FormulaDoc;
  readonly pinC: FormulaPin;
  readonly goldenC: GoldenCase;
}

const f = JSON.parse(readFileSync(new URL("./fixtures/status-confidence/F-formula.json", import.meta.url), "utf8")) as FormulaFixture;
const codes = (r: Result<unknown>): readonly ScDiagCode[] => (r.ok ? [] : r.diagnostics.map((d) => d.code));
const load = (doc: FormulaDoc, pin: FormulaPin): FormulaDoc => {
  const parsed = parseFormula(doc, pin);
  if (!parsed.ok) throw new Error(`fixture refused: ${codes(parsed).join(",")}`);
  return parsed.value;
};

describe("computeConfidence", () => {
  it("pin-mismatch-at-compute", () => {
    const docG = load(f.docG, f.pinG);
    expect(codes(computeConfidence(docG, f.goldenG.values, { id: "wrong", version: f.pinG.version }))).toEqual([
      "SC_FORMULA_PIN_MISMATCH",
    ]);
    expect(codes(computeConfidence(docG, f.goldenG.values, { id: f.pinG.id, version: "9.9.9" }))).toEqual([
      "SC_FORMULA_PIN_MISMATCH",
    ]);
    expect(codes(computeConfidence(docG, f.goldenG.values, undefined as unknown as FormulaPin))).toEqual([
      "SC_FORMULA_UNPINNED",
    ]);
  });

  it("computes-G-golden", () => {
    const docG = load(f.docG, f.pinG);
    const out = computeConfidence(docG, f.goldenG.values, f.pinG);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.value.score).toBe(f.goldenG.score);
    expect(out.value.score).not.toBe(Math.round(out.value.score));
  });

  it("computes-C-golden", () => {
    const docC = load(f.docC, f.pinC);
    const out = computeConfidence(docC, f.goldenC.values, f.pinC);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.value.score).toBe(f.goldenC.score);
    expect(out.value.score).not.toBe(Math.round(out.value.score));
  });

  it("r2_C-preserves-representable-subnormal-contribution", () => {
    const doc = { ...f.docC, components: ["a", "b"], weights: { a: 2, b: Number.MIN_VALUE }, points: { a: { zero: 0 }, b: { max: 100 } } };
    expect(computeConfidence(doc, { a: "zero", b: "max" }, f.pinC)).toMatchObject({ ok: true, value: { score: 50 * Number.MIN_VALUE } });
  });

  it("computes-G-zero", () => {
    const docG = load(f.docG, f.pinG);
    const out = computeConfidence(docG, f.zeroG.values, f.pinG);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.value.score).toBe(0);
    expect(out.value.components).toEqual(f.zeroG.components);
  });

  it("r1_zero-points-survives-rescaled-underflow", () => {
    const pin: FormulaPin = { id: "underflow", version: "1.0.0" };
    const doc: FormulaDoc = {
      format: "engram.confidence-formula/v1", id: pin.id, version: pin.version, expression: "G",
      components: ["a", "b"], weights: { a: 1000, b: Number.MIN_VALUE },
      points: { a: { max: 100 }, b: { zero: 0 } },
    };
    const out = computeConfidence(doc, { a: "max", b: "zero" }, pin);
    expect(out.ok && out.value.score).toBe(0);
  });

  it("missing-value-no-default", () => {
    const docG = load(f.docG, f.pinG);
    expect(codes(computeConfidence(docG, { alpha: "hi", beta: "mid" }, f.pinG))).toEqual([
      "SC_FORMULA_COMPONENT_MISMATCH",
    ]);
    expect(codes(computeConfidence(docG, { ...f.goldenG.values, extra: "hi" }, f.pinG))).toEqual([
      "SC_FORMULA_COMPONENT_MISMATCH",
    ]);
  });

  it("unknown-code-refused", () => {
    const docG = load(f.docG, f.pinG);
    expect(codes(computeConfidence(docG, { ...f.goldenG.values, beta: "unknown-code" }, f.pinG))).toEqual([
      "SC_FORMULA_UNKNOWN_CODE",
    ]);
    expect(codes(computeConfidence(docG, { ...f.goldenG.values, beta: "toString" }, f.pinG))).toEqual([
      "SC_FORMULA_UNKNOWN_CODE",
    ]);
  });

  it("returns-components", () => {
    const docG = load(f.docG, f.pinG);
    const gOut = computeConfidence(docG, { gamma: "hi", alpha: "hi", beta: "mid" }, f.pinG);
    expect(gOut.ok).toBe(true);
    if (gOut.ok) {
      expect(gOut.value.components).toEqual(f.goldenG.components);
      expect(Object.isFrozen(gOut.value)).toBe(true);
      expect(Object.isFrozen(gOut.value.components)).toBe(true);
    }
    const docC = load(f.docC, f.pinC);
    const cOut = computeConfidence(docC, f.goldenC.values, f.pinC);
    expect(cOut.ok).toBe(true);
    if (cOut.ok) expect(cOut.value.components).toEqual(f.goldenC.components);
  });

  it("computes-all-100-without-ulp-refusal", () => {
    const pin: FormulaPin = { id: "max-check", version: "1.0.0" };
    const mk = (expression: "G" | "C", w: number): FormulaDoc => ({
      format: "engram.confidence-formula/v1", id: pin.id, version: pin.version, expression,
      components: ["a", "b", "c"], weights: { a: w, b: w, c: w },
      points: { a: { max: 100 }, b: { max: 100 }, c: { max: 100 } },
    });
    const g = computeConfidence(mk("G", 1), { a: "max", b: "max", c: "max" }, pin);
    const c = computeConfidence(mk("C", 0.3), { a: "max", b: "max", c: "max" }, pin);
    expect(g.ok && g.value.score).toBe(100);
    expect(c.ok && c.value.score).toBe(100);
  });

  it("r1_subnormal-weights-are-scale-invariant", () => {
    const pin: FormulaPin = { id: "subnormal", version: "1.0.0" };
    const mk = (expression: "G" | "C", pts: number): FormulaDoc => ({
      format: "engram.confidence-formula/v1", id: pin.id, version: pin.version, expression,
      components: ["a"], weights: { a: Number.MIN_VALUE }, points: { a: { p: pts } },
    });
    const cHalf = computeConfidence(mk("C", 0.5), { a: "p" }, pin);
    const gHalf = computeConfidence(mk("G", 0.5), { a: "p" }, pin);
    const gMax = computeConfidence(mk("G", 100), { a: "p" }, pin);
    expect(cHalf.ok && cHalf.value.score).toBe(0.5);
    expect(gHalf.ok && gHalf.value.score).toBe(0.5);
    expect(gMax.ok && gMax.value.score).toBe(100);
  });

  it("sc5-never-throws-malformed", () => {
    const cyclic: { self?: unknown } = {};
    cyclic.self = cyclic;
    const validDoc = load(f.docG, f.pinG);
    for (const bad of [null, undefined, 42, "x", [], cyclic]) {
      expect(codes(computeConfidence(bad as FormulaDoc, f.goldenG.values, f.pinG))).toEqual(["SC_FORMULA_MALFORMED"]);
      expect(codes(computeConfidence(validDoc, bad as Record<string, string>, f.pinG))).toEqual(["SC_FORMULA_MALFORMED"]);
    }
    for (const badPin of [42, "x", [], cyclic]) {
      expect(codes(computeConfidence(validDoc, f.goldenG.values, badPin as FormulaPin))).toEqual(["SC_FORMULA_MALFORMED"]);
    }
    expect(codes(computeConfidence(validDoc, { alpha: 42 as unknown as string, beta: "mid", gamma: "hi" }, f.pinG))).toEqual([
      "SC_FORMULA_MALFORMED",
    ]);
  });
});
