// Lot SC5: confidence score evaluator — G and C normative semantics, pin re-verification, never throws (§SC5, §0).
import { deepFreeze } from "../ontology-profile.js";
import { isRecord } from "../profile-validate.js";
import { ok, refusal, refuse, type Result } from "./diagnostics.js";
import { FORMULA_FORMAT, parseFormula, type FormulaDoc, type FormulaExpression, type FormulaPin } from "./confidence-parse.js";

export { FORMULA_FORMAT, type FormulaDoc, type FormulaExpression, type FormulaPin };

export interface ConfidenceComponent {
  readonly component: string;
  readonly code: string;
  readonly points: number;
}

export interface ConfidenceResult {
  readonly score: number;
  readonly components: readonly ConfidenceComponent[];
}

const BOUNDARY_ULP_TOLERANCE = 1e-11;
const malformed = (path: string, detail: string): Result<never> => refusal("SC_FORMULA_MALFORMED", path, detail);

function readValues(raw: unknown, components: readonly string[]): Result<Readonly<Record<string, string>>> {
  if (!isRecord(raw) || Object.getOwnPropertySymbols(raw).length > 0) {
    return malformed("values", "component values must be a plain object mapping component names to code strings");
  }
  const names = Object.getOwnPropertyNames(raw);
  for (const key of names) {
    const desc = Object.getOwnPropertyDescriptor(raw, key);
    if (!desc || !desc.enumerable || !("value" in desc) || typeof desc.value !== "string") {
      return malformed("values", "every component value must be a string code");
    }
  }
  const compSet = new Set(components);
  if (components.some((comp) => !Object.hasOwn(raw, comp)) || names.some((key) => !compSet.has(key))) {
    return refusal("SC_FORMULA_COMPONENT_MISMATCH", "values", "input values must match formula components exactly");
  }
  return ok(raw as Readonly<Record<string, string>>);
}

// Both formulas are invariant under a common power-of-two weight scale.
function exactScale(top: number): number {
  let scale = 1;
  while (top / scale >= 2) scale *= 2;
  while (top / scale < 1) scale /= 2;
  return scale;
}

function weightScale(doc: FormulaDoc, entries: readonly ConfidenceComponent[]): number {
  let top = 0;
  for (const entry of entries) {
    const weight = doc.weights[entry.component]!;
    if (weight > top) top = weight;
  }
  return exactScale(top);
}

function evaluateScore(doc: FormulaDoc, entries: readonly ConfidenceComponent[]): Result<number> {
  const scale = weightScale(doc, entries);
  const weights = entries.map((entry) => doc.weights[entry.component]! / scale);
  const sumW = weights.reduce((sum, weight) => sum + weight, 0);
  let score: number;
  if (doc.expression === "C") {
    // Scale the numerator up by 2^64 to preserve tiny products through accumulation. With weights
    // bounded by 1000, the effective weight scale is always upward. Undo it in the final division.
    const boost = 2 ** 64;
    const numerator = entries.reduce((sum, entry) => {
      const weight = doc.weights[entry.component]!;
      const boostedWeight = scale > 1 ? weight / (scale / boost) : (weight / scale) * boost;
      return sum + boostedWeight * entry.points;
    }, 0);
    score = numerator / (sumW * boost);
  } else if (entries.some((entry) => entry.points === 0)) {
    score = 0;
  } else {
    score = Math.exp(entries.reduce((sum, entry, index) => sum + weights[index]! * Math.log(entry.points), 0) / sumW);
  }
  if (score > 100 && score <= 100 + BOUNDARY_ULP_TOLERANCE) score = 100;
  if (score < 0 && score >= -BOUNDARY_ULP_TOLERANCE) score = 0;
  if (Object.is(score, -0)) score = 0;
  if (!Number.isFinite(score) || score < 0 || score > 100) {
    return refusal("SC_FORMULA_INVALID_RESULT", "score", "computed score must be a finite number in [0, 100]");
  }
  return ok(score);
}

function compute(f: unknown, v: unknown, pin: unknown): Result<ConfidenceResult> {
  const parsed = parseFormula(f, pin as FormulaPin);
  if (!parsed.ok) return refuse<ConfidenceResult>(...parsed.diagnostics);
  const doc = parsed.value;
  const values = readValues(v, doc.components);
  if (!values.ok) return refuse<ConfidenceResult>(...values.diagnostics);
  const entries: ConfidenceComponent[] = [];
  for (const component of doc.components) {
    const code = values.value[component]!;
    const table = doc.points[component]!;
    if (!Object.hasOwn(table, code)) {
      return refusal("SC_FORMULA_UNKNOWN_CODE", "values", "input code is not declared in the formula points table");
    }
    entries.push({ component, code, points: table[code]! });
  }
  const score = evaluateScore(doc, entries);
  if (!score.ok) return refuse<ConfidenceResult>(...score.diagnostics);
  return ok(deepFreeze({ score: score.value, components: entries }));
}

/** §SC5: computes full-precision G or C confidence score with component breakdown after verifying formula and pin. */
export function computeConfidence(
  f: FormulaDoc,
  v: Readonly<Record<string, string>>,
  pin: FormulaPin,
): Result<ConfidenceResult> {
  try { return compute(f, v, pin); } catch { return malformed("confidence", "formula evaluation inputs must be readable"); }
}
