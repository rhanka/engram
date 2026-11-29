import { parseBenchResultsFile } from "./results-contract.js";
import { validateClosedObject } from "./results-guards.js";
import { requireEnum, requireNonEmptyText, requirePositiveNum } from "./svg-primitives.js";
import {
  COST_LANGUAGES, COST_LABEL_FONT_SIZE, type CostChartLanguage, type F1CostChartInput,
} from "./chart-cost-types.js";
import { computeF1CostBounds, extractCostFieldRecords } from "./chart-cost-bounds.js";

const LANGUAGE_SET = new Set<string>(COST_LANGUAGES);
const INPUT_REQUIRED = { results: () => {}, field: () => {} };
const INPUT_OPTIONAL = { fontSize: () => {}, language: () => {}, title: () => {} };

/** Validate and resolve all Chart 2 inputs, field records, single-currency checks, and log/F1 bounds. */
export function parseF1CostInput(raw: F1CostChartInput) {
  validateClosedObject(raw, "$", INPUT_REQUIRED, INPUT_OPTIONAL);
  const results = parseBenchResultsFile(raw.results);
  const field = requireNonEmptyText(raw.field, "$.field");
  const fontSize = raw.fontSize === undefined
    ? COST_LABEL_FONT_SIZE
    : requirePositiveNum(raw.fontSize, "$.fontSize");
  const language: CostChartLanguage = raw.language === undefined
    ? "en"
    : requireEnum<CostChartLanguage>(raw.language, LANGUAGE_SET, "$.language");
  const title = raw.title === undefined ? null : requireNonEmptyText(raw.title, "$.title");
  const extracted = extractCostFieldRecords(results, field);
  const bounds = computeF1CostBounds(extracted.plottableArms);
  return { results, field, fontSize, language, title, ...extracted, bounds } as const;
}
