import type { EstimatorKind } from "./results-types.js";
import { validateClosedObject } from "./results-guards.js";
import { DS_VARS, fmtSvgNum, renderChartSvg, renderSvgText, requireEnum, toFieldSlug } from "./svg-primitives.js";
import {
  parsePrecisionRecallViewport, renderPrecisionRecallChart, type PrecisionRecallChartResult,
  type PrecisionRecallViewport,
} from "./chart-pr.js";
import { renderF1CostChart, type F1CostChartResult } from "./chart-cost.js";
import {
  failBar, type AcceptanceChartResult, type BarChartInput, type RecallSortedChartResult,
} from "./charts-bars-types.js";
import { parseBarChartInput } from "./charts-bars-input.js";
import { resolveBarHeaderLabels, resolveBarTitle } from "./charts-bars-copy.js";
import { renderRecallSortedChart } from "./charts-bars-recall.js";
import { renderAcceptanceChart } from "./charts-bars-acceptance.js";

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
  if (!match) return failBar("INVALID_PANEL_SVG", "$.panelSvg");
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

/** Compose Charts 1-4 into a preset 2x2 per-field overview sheet with collision-free IDs. */
export function renderFieldOverviewSheet(input: FieldOverviewSheetInput): FieldOverviewSheetResult {
  const parsed = parseOverviewSheetInput(input);
  const shared = {
    results: parsed.results, field: parsed.field, fontSize: parsed.fontSize, language: parsed.language,
  };
  const pr = renderPrecisionRecallChart({
    ...shared, ...(parsed.viewport !== null ? { viewport: parsed.viewport } : {}),
  });
  const cost = renderF1CostChart(shared);
  const recall = renderRecallSortedChart(shared);
  const acceptance = renderAcceptanceChart(shared);
  const { width, height } = OVERVIEW_SHEET_PRESETS[parsed.sheetSize];
  const pad = 16;
  const headerH = 54;
  const gap = 12;
  const cellW = (width - pad * 2 - gap) / 2;
  const cellH = (height - headerH - pad * 2 - gap) / 2;
  const slug = toFieldSlug(parsed.field);
  const est = parsed.results.corpus.primaryEstimator;
  const fieldDisplay = parsed.results.corpus.fieldLabels?.[parsed.field]?.[parsed.language] ?? parsed.field;
  const { fr, estimatorLabel, partitionTag } = resolveBarHeaderLabels(
    est, parsed.results.corpus.partition, parsed.language, parsed.results.corpus.goldenLabel,
  );
  const title = resolveBarTitle(
    parsed.title, fr ? `${fieldDisplay} — Vue d'ensemble 2×2` : `${fieldDisplay} — 2×2 Overview`,
  );
  const subtitle = `${estimatorLabel} · ${partitionTag} · ${parsed.results.campaignId} · ${parsed.sheetSize}`;
  const description = fr
    ? `${title} (${estimatorLabel}, ${partitionTag}) : 4 graphiques (${parsed.sheetSize}).`
    : `${title} (${estimatorLabel}, ${partitionTag}): 4 charts (${parsed.sheetSize}).`;
  const headerXml = renderSvgText({ x: pad, y: 28, text: title, fontSize: 18, highlighted: true })
    + renderSvgText({ x: pad, y: 46, text: subtitle, fontSize: 12, fill: DS_VARS.textSecondary })
    + `<line x1="${pad}" y1="${headerH}" x2="${width - pad}" y2="${headerH}"`
    + ` stroke="${DS_VARS.borderSubtle}" stroke-width="1"/>`;
  const quads = [
    [0, 0, pr], [1, 0, cost], [0, 1, recall], [1, 1, acceptance],
  ] as const;
  const quadsXml = quads.map(([col, row, panel]) => {
    const qx = pad + col * (cellW + gap);
    const qy = headerH + pad + row * (cellH + gap);
    const scale = Math.min(cellW / panel.width, cellH / panel.height);
    const tx = qx + (cellW - panel.width * scale) / 2;
    const ty = qy + (cellH - panel.height * scale) / 2;
    return `<g transform="translate(${fmtSvgNum(tx)},${fmtSvgNum(ty)}) scale(${fmtSvgNum(scale)})">`
      + `${extractOverviewPanelBody(panel.svg, slug)}</g><rect x="${fmtSvgNum(qx)}" y="${fmtSvgNum(qy)}"`
      + ` width="${fmtSvgNum(cellW)}" height="${fmtSvgNum(cellH)}" fill="none"`
      + ` stroke="${DS_VARS.borderSubtle}" stroke-width="1"/>`;
  }).join("");
  const svg = renderChartSvg({
    slug, chartKind: "overview", width, height, title, description, body: headerXml + quadsXml,
  });
  return {
    svg, slug, field: parsed.field, estimator: est, sheetSize: parsed.sheetSize, width, height,
    panels: { pr, cost, recall, acceptance },
  };
}
