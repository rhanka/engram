import type { EstimatorKind } from "./results-types.js";
import { validateClosedObject } from "./results-guards.js";
import { requireEnum } from "./svg-primitives.js";
import {
  parsePrecisionRecallViewport, type PrecisionRecallChartResult, type PrecisionRecallViewport,
} from "./chart-pr.js";
import type { F1CostChartResult } from "./chart-cost.js";
import {
  failBar, type AcceptanceChartResult, type BarChartInput, type RecallSortedChartResult,
} from "./charts-bars-types.js";
import { parseBarChartInput } from "./charts-bars-input.js";

export const OVERVIEW_SHEET_SIZES = ["2000x1500", "1600x1200", "1500x1125"] as const;
export type OverviewSheetSize = (typeof OVERVIEW_SHEET_SIZES)[number];
export const OVERVIEW_SHEET_PRESETS: Readonly<Record<OverviewSheetSize, {
  readonly width: number; readonly height: number;
}>> = Object.freeze({
  "2000x1500": { width: 2000, height: 1500 },
  "1600x1200": { width: 1600, height: 1200 },
  "1500x1125": { width: 1500, height: 1125 },
});

export interface FieldOverviewSheetInput extends BarChartInput {
  readonly sheetSize?: OverviewSheetSize;
  readonly viewport?: PrecisionRecallViewport | string;
}

export interface FieldOverviewSheetResult {
  readonly svg: string; readonly slug: string; readonly field: string; readonly estimator: EstimatorKind;
  readonly sheetSize: OverviewSheetSize; readonly width: number; readonly height: number;
  readonly panels: {
    readonly pr: PrecisionRecallChartResult; readonly cost: F1CostChartResult;
    readonly recall: RecallSortedChartResult; readonly acceptance: AcceptanceChartResult;
  };
}

const SHEET_SIZE_SET = new Set<string>(OVERVIEW_SHEET_SIZES);
const OVERVIEW_REQUIRED = { results: () => {}, field: () => {} };
const OVERVIEW_OPTIONAL = {
  sheetSize: () => {}, viewport: () => {}, fontSize: () => {}, language: () => {}, title: () => {},
};
const PANEL_SHELL_RE = new RegExp(
  "^<svg\\b[^>]*><title\\b[^>]*>[\\s\\S]*?</title><desc\\b[^>]*>[\\s\\S]*?</desc>"
  + "<style>[\\s\\S]*?</style>([\\s\\S]*)</svg>$",
);

/** Strip outer <svg>/<title>/<desc>/<style> shell and scope panel-local IDs for 2x2 embedding. */
export function extractOverviewPanelBody(panelSvg: string, slug: string): string {
  const match = PANEL_SHELL_RE.exec(panelSvg);
  if (!match) failBar("INVALID_PANEL_SVG", "$.panelSvg");
  return match[1]!
    .replaceAll(`id="fig-${slug}-`, `id="fig-${slug}-overview-sub-`)
    .replaceAll(`url(#fig-${slug}-`, `url(#fig-${slug}-overview-sub-`);
}

/** Validate closed 2x2 overview sheet inputs, preset sheetSize, optional viewport and field records. */
export function parseOverviewSheetInput(raw: FieldOverviewSheetInput) {
  validateClosedObject(raw, "$", OVERVIEW_REQUIRED, OVERVIEW_OPTIONAL);
  const sheetSize: OverviewSheetSize = raw.sheetSize === undefined
    ? "2000x1500" : requireEnum<OverviewSheetSize>(raw.sheetSize, SHEET_SIZE_SET, "$.sheetSize");
  const viewport = parsePrecisionRecallViewport(raw.viewport);
  const barInput: BarChartInput = {
    results: raw.results, field: raw.field,
    ...(raw.fontSize !== undefined ? { fontSize: raw.fontSize } : {}),
    ...(raw.language !== undefined ? { language: raw.language } : {}),
    ...(raw.title !== undefined ? { title: raw.title } : {}),
  };
  const parsed = parseBarChartInput(barInput, { requireCounts: true });
  return { ...parsed, sheetSize, viewport } as const;
}
