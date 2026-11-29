import { parseBenchResultsFile } from "./results-contract.js";
import { finiteNumber, validateClosedObject } from "./results-guards.js";
import { requireEnum, requireNonEmptyText, requirePositiveNum } from "./svg-primitives.js";
import {
  PR_BOUNDS_MAX, PR_BOUNDS_MIN, PR_LANGUAGES, PR_LABEL_FONT_SIZE, failPr,
  type PrecisionRecallChartInput, type PrecisionRecallLanguage, type PrecisionRecallViewport,
} from "./chart-pr-types.js";
import { computePrecisionRecallBounds, extractFieldRecords } from "./chart-pr-bounds.js";

const LANGUAGE_SET = new Set<string>(PR_LANGUAGES);
const VIEWPORT_KEYS = ["rMin", "rMax", "pMin", "pMax"] as const;
const VIEWPORT_SCHEMA = { rMin: finiteNumber, rMax: finiteNumber, pMin: finiteNumber, pMax: finiteNumber };
const INPUT_REQUIRED = { results: () => {}, field: () => {} };
const INPUT_OPTIONAL = { viewport: () => {}, fontSize: () => {}, language: () => {}, title: () => {} };

/** Parse and symmetrically validate an optional --viewport (rMin,rMax,pMin,pMax) string or object. */
export function parsePrecisionRecallViewport(raw: unknown): PrecisionRecallViewport | null {
  if (raw === undefined) return null;
  let vp: PrecisionRecallViewport;
  if (typeof raw === "string") {
    const parts = raw.split(",").map((part) => part.trim());
    if (parts.length !== 4 || parts.some((part) => !part || !Number.isFinite(Number(part)))) {
      failPr("BAD_VIEWPORT", "$.viewport", "expected rMin,rMax,pMin,pMax");
    }
    vp = { rMin: Number(parts[0]), rMax: Number(parts[1]), pMin: Number(parts[2]), pMax: Number(parts[3]) };
  } else {
    vp = validateClosedObject(raw, "$.viewport", VIEWPORT_SCHEMA) as unknown as PrecisionRecallViewport;
  }
  for (const key of VIEWPORT_KEYS) {
    if (vp[key] < PR_BOUNDS_MIN || vp[key] > PR_BOUNDS_MAX) {
      failPr("VIEWPORT_RANGE", `$.viewport.${key}`, `outside [${PR_BOUNDS_MIN}, ${PR_BOUNDS_MAX}]`);
    }
  }
  if (vp.rMin >= vp.rMax) failPr("VIEWPORT_ORDER", "$.viewport.rMin", "rMin must be < rMax");
  if (vp.pMin >= vp.pMax) failPr("VIEWPORT_ORDER", "$.viewport.pMin", "pMin must be < pMax");
  return vp;
}

/** Validate and resolve all Chart 1 inputs, field records, estimator pairing, and viewport bounds. */
export function parsePrecisionRecallInput(raw: PrecisionRecallChartInput) {
  validateClosedObject(raw, "$", INPUT_REQUIRED, INPUT_OPTIONAL);
  const results = parseBenchResultsFile(raw.results);
  const field = requireNonEmptyText(raw.field, "$.field");
  const viewport = parsePrecisionRecallViewport(raw.viewport);
  const fontSize = raw.fontSize === undefined ? PR_LABEL_FONT_SIZE : requirePositiveNum(raw.fontSize, "$.fontSize");
  const language: PrecisionRecallLanguage = raw.language === undefined
    ? "en" : requireEnum<PrecisionRecallLanguage>(raw.language, LANGUAGE_SET, "$.language");
  const title = raw.title === undefined ? null : requireNonEmptyText(raw.title, "$.title");
  const extracted = extractFieldRecords(results, field);
  const ranged = computePrecisionRecallBounds(extracted.numericArms, viewport);
  return { results, field, fontSize, language, title, ...extracted, ...ranged } as const;
}
