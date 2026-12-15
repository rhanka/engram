// Lot SC5: engram.confidence-formula/v1 object and JSON-text parser tests (§SC5, §0).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Result, ScDiagCode } from "../src/status-confidence/diagnostics.js";
import { parseFormula, parseFormulaText, type FormulaDoc, type FormulaPin } from "../src/status-confidence/confidence-parse.js";

interface FormulaFixture {
  readonly docG: FormulaDoc;
  readonly pinG: FormulaPin;
  readonly docC: FormulaDoc;
  readonly pinC: FormulaPin;
}

const f = JSON.parse(readFileSync(new URL("./fixtures/status-confidence/F-formula.json", import.meta.url), "utf8")) as FormulaFixture;
const codes = (r: Result<unknown>): readonly ScDiagCode[] => (r.ok ? [] : r.diagnostics.map((d) => d.code));
const clone = (doc: FormulaDoc): Record<string, unknown> => JSON.parse(JSON.stringify(doc)) as Record<string, unknown>;

describe("confidence-parse", () => {
  it("pinned-ok", () => {
    const gObj = parseFormula(f.docG, f.pinG);
    expect(gObj.ok).toBe(true);
    if (gObj.ok) {
      expect(gObj.value).toEqual(f.docG);
      expect(Object.isFrozen(gObj.value)).toBe(true);
      expect(Object.isFrozen(gObj.value.weights)).toBe(true);
    }
    const cText = parseFormulaText(JSON.stringify(f.docC), f.pinC);
    expect(cText.ok).toBe(true);
    if (cText.ok) expect(cText.value).toEqual(f.docC);
  });

  it("refused-unpinned", () => {
    const missingPins = [undefined, null, {}, { id: "", version: "1.0.0" }, { id: "synth-geo", version: "" }];
    for (const pin of missingPins) {
      expect(codes(parseFormula(f.docG, pin as FormulaPin))).toEqual(["SC_FORMULA_UNPINNED"]);
      expect(codes(parseFormulaText(JSON.stringify(f.docG), pin as FormulaPin))).toEqual(["SC_FORMULA_UNPINNED"]);
    }
  });

  it("pin-mismatch-at-parse", () => {
    const wrongId: FormulaPin = { id: "other-id", version: f.pinG.version };
    const wrongVer: FormulaPin = { id: f.pinG.id, version: "9.9.9" };
    for (const pin of [wrongId, wrongVer]) {
      expect(codes(parseFormula(f.docG, pin))).toEqual(["SC_FORMULA_PIN_MISMATCH"]);
      expect(codes(parseFormulaText(JSON.stringify(f.docG), pin))).toEqual(["SC_FORMULA_PIN_MISMATCH"]);
    }
  });

  it("weight-missing-no-default", () => {
    const noWeights = clone(f.docG);
    delete noWeights.weights;
    expect(codes(parseFormula(noWeights, f.pinG))).toEqual(["SC_FORMULA_WEIGHT_MISSING"]);

    const partial = clone(f.docG);
    const weights = partial.weights as Record<string, unknown>;
    delete weights.gamma;
    expect(codes(parseFormula(partial, f.pinG))).toEqual(["SC_FORMULA_WEIGHT_MISSING"]);
  });

  it("component-table-extra-refused", () => {
    const extraPoints = clone(f.docG);
    (extraPoints.points as Record<string, unknown>).delta = { hi: 50 };
    expect(codes(parseFormula(extraPoints, f.pinG))).toEqual(["SC_FORMULA_COMPONENT_MISMATCH"]);

    const extraWeight = clone(f.docG);
    (extraWeight.weights as Record<string, unknown>).delta = 1;
    expect(codes(parseFormula(extraWeight, f.pinG))).toEqual(["SC_FORMULA_COMPONENT_MISMATCH"]);
  });

  it("component-table-missing-refused", () => {
    const missingPoints = clone(f.docG);
    delete (missingPoints.points as Record<string, unknown>).beta;
    expect(codes(parseFormula(missingPoints, f.pinG))).toEqual(["SC_FORMULA_COMPONENT_MISMATCH"]);
  });

  it("points-out-of-domain-refused", () => {
    for (const badPoint of [-0.01, -1, 100.01, 101, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const doc = clone(f.docG);
      ((doc.points as Record<string, Record<string, unknown>>).alpha!).hi = badPoint;
      expect(codes(parseFormula(doc, f.pinG))).toEqual(["SC_FORMULA_NUMERIC_DOMAIN"]);
    }
    for (const badWeight of [0, -1, 1000.01, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const doc = clone(f.docG);
      (doc.weights as Record<string, unknown>).alpha = badWeight;
      expect(codes(parseFormula(doc, f.pinG))).toEqual(["SC_FORMULA_NUMERIC_DOMAIN"]);
    }
    const edgeDoc = clone(f.docG);
    (edgeDoc.weights as Record<string, unknown>).alpha = 1000;
    expect(parseFormula(edgeDoc, f.pinG).ok).toBe(true);
  });

  it("duplicate-key-in-text-refused", () => {
    const raw = JSON.stringify(f.docG);
    const dupRoot = raw.replace('"expression":"G"', '"expression":"G","expression":"C"');
    const dupWeight = raw.replace('"alpha":2', '"alpha":2,"\\u0061lpha":3');
    const dupPoints = raw.replace('"hi":80', '"hi":80,"hi":90');
    for (const text of [dupRoot, dupWeight, dupPoints]) {
      expect(codes(parseFormulaText(text, f.pinG))).toEqual(["SC_FORMULA_DUPLICATE_KEY"]);
    }
  });

  it("rejects-unsorted-or-duplicate-components", () => {
    const unsorted = { ...clone(f.docG), components: ["beta", "alpha", "gamma"] };
    const dup = { ...clone(f.docG), components: ["alpha", "alpha", "beta", "gamma"] };
    const empty = { ...clone(f.docG), components: [], points: {}, weights: {} };
    for (const doc of [unsorted, dup, empty]) {
      expect(codes(parseFormula(doc, f.pinG))).toEqual(["SC_FORMULA_MALFORMED"]);
    }
  });

  it("r1_supplementary-component-array-properties-refused", () => {
    const cyclic: string[] & { self?: unknown } = [...f.docG.components];
    cyclic.self = cyclic;
    const hidden: string[] = [...f.docG.components];
    Object.defineProperty(hidden, "extra", { value: 1, enumerable: false });
    for (const components of [cyclic, hidden]) {
      expect(codes(parseFormula({ ...clone(f.docG), components }, f.pinG))).toEqual(["SC_FORMULA_MALFORMED"]);
    }
  });

  it("r1_shifting-proxy-cannot-desync-pin", () => {
    const shifting = (after: number): Record<string, unknown> => {
      const target = clone(f.docG);
      let reads = 0;
      const next = (key: string, real: unknown): unknown => (key === "id" && (reads += 1) > after ? "other" : real);
      return new Proxy(target, {
        get: (t, key, receiver) => next(String(key), Reflect.get(t, key, receiver)),
        getOwnPropertyDescriptor: (t, key) => {
          const desc = Reflect.getOwnPropertyDescriptor(t, key);
          return desc === undefined ? undefined : { ...desc, value: next(String(key), desc.value) };
        },
      });
    };
    for (const after of [1, 2, 3, 4, 5]) {
      const parsed = parseFormula(shifting(after), f.pinG);
      if (parsed.ok) expect(parsed.value.id).toBe(f.pinG.id);
    }
    expect(parseFormula(shifting(6), f.pinG).ok).toBe(true);
  });

  it("rejects-unknown-expression-or-format", () => {
    expect(codes(parseFormula({ ...clone(f.docG), expression: "H" }, f.pinG))).toEqual(["SC_FORMULA_MALFORMED"]);
    expect(codes(parseFormula({ ...clone(f.docG), format: "engram.confidence-formula/v2" }, f.pinG))).toEqual(["SC_FORMULA_MALFORMED"]);
    expect(codes(parseFormula({ ...clone(f.docG), extra: 1 }, f.pinG))).toEqual(["SC_FORMULA_MALFORMED"]);
  });

  it("sc5-never-throws-malformed", () => {
    const cyclic: { self?: unknown } = {};
    cyclic.self = cyclic;
    for (const bad of [null, undefined, 42, "x", [], cyclic]) {
      expect(codes(parseFormula(bad, f.pinG))).toEqual(["SC_FORMULA_MALFORMED"]);
      expect(codes(parseFormulaText(bad as string, f.pinG))).toEqual(["SC_FORMULA_MALFORMED"]);
    }
    for (const badPin of [42, "x", [], cyclic, { id: 1, version: "1.0.0" }]) {
      expect(codes(parseFormula(f.docG, badPin as FormulaPin))).toEqual(["SC_FORMULA_MALFORMED"]);
      expect(codes(parseFormulaText(JSON.stringify(f.docG), badPin as FormulaPin))).toEqual(["SC_FORMULA_MALFORMED"]);
    }
    expect(codes(parseFormulaText("{not-json", f.pinG))).toEqual(["SC_FORMULA_MALFORMED"]);
    const sparse = clone(f.docG);
    sparse.components = Array(1);
    expect(codes(parseFormula(sparse, f.pinG))).toEqual(["SC_FORMULA_MALFORMED"]);
  });
});
