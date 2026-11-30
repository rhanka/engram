import { DS_VARS, fmtSvgNum, renderSvgText } from "./svg-primitives.js";
import { estimateTextWidthPx } from "./label-placer.js";
import { buildPrTicks } from "./chart-pr-axes.js";
import {
  BAR_CHART_INNER_WIDTH, BAR_CHART_LEFT_MARGIN, BAR_CHART_RIGHT_MARGIN, BAR_CHART_ROW_HEIGHT,
  BAR_CHART_TOP_MARGIN, BAR_GUTTER_FONT_SIZE, type BarLayoutMetrics,
} from "./charts-bars-types.js";

/** Compute horizontal bar margins, expanding ml/mr if labels overflow default 1300px shell. */
export function computeBarMargins(
  leftEntries: readonly { readonly text: string; readonly highlighted: boolean }[],
  rightEntries: readonly { readonly text: string; readonly highlighted: boolean }[],
  fontSize: number,
): BarLayoutMetrics {
  const maxLeftW = leftEntries.length === 0 ? 0
    : Math.max(...leftEntries.map((entry) => estimateTextWidthPx(entry.text, fontSize, entry.highlighted)));
  const maxRightW = rightEntries.length === 0 ? 0 : Math.max(
    ...rightEntries.map((entry) => estimateTextWidthPx(entry.text, BAR_GUTTER_FONT_SIZE, entry.highlighted)));
  const ml = Math.max(BAR_CHART_LEFT_MARGIN, Math.ceil(maxLeftW + 30));
  const mr = Math.max(BAR_CHART_RIGHT_MARGIN, Math.ceil(maxRightW + 20));
  const iw = BAR_CHART_INNER_WIDTH;
  const mt = BAR_CHART_TOP_MARGIN;
  const totalWidth = ml + iw + mr;
  const plotHeight = Math.max(BAR_CHART_ROW_HEIGHT, leftEntries.length * BAR_CHART_ROW_HEIGHT);
  return { ml, mt, iw, mr, totalWidth, plotHeight };
}

/** Map normalized [0, 1] value to horizontal SVG coordinate within [ml, ml + iw]. */
export const createBarXMapper = (ml: number, iw: number) =>
  (value: number): number => ml + value * iw;

export interface BarAxesRenderInput {
  readonly layout: BarLayoutMetrics; readonly tickMode: "decimal" | "percent";
  readonly title: string; readonly subtitle: string; readonly xTitle: string;
}

/** Render bar-chart title, subtitle, vertical [0, 1] gridlines, frame, ticks and X title. */
export function renderBarAxes(opts: BarAxesRenderInput): string {
  const { ml, mt, iw, totalWidth, plotHeight } = opts.layout;
  const mapX = createBarXMapper(ml, iw);
  const plotBottom = mt + plotHeight;
  const ticks = buildPrTicks(0, 1);
  const parts: string[] = [
    renderSvgText({ x: totalWidth / 2, y: 24, text: opts.title, fontSize: 16, anchor: "middle", highlighted: true }),
    renderSvgText({
      x: totalWidth / 2, y: 44, text: opts.subtitle, fontSize: 12, anchor: "middle", fill: DS_VARS.textSecondary,
    }),
  ];
  for (const tick of ticks) {
    const px = fmtSvgNum(mapX(tick.value));
    const label = opts.tickMode === "percent" ? `${Math.round(tick.value * 100)}%` : tick.label;
    parts.push(`<line x1="${px}" y1="${fmtSvgNum(mt)}" x2="${px}" y2="${fmtSvgNum(plotBottom)}"`
      + ` stroke="${DS_VARS.borderSubtle}" stroke-width="1"/>`);
    parts.push(renderSvgText({
      x: Number(px), y: plotBottom + 16, text: label, fontSize: 11, anchor: "middle", fill: DS_VARS.textSecondary,
    }));
  }
  parts.push(`<rect x="${fmtSvgNum(ml)}" y="${fmtSvgNum(mt)}" width="${fmtSvgNum(iw)}"`
    + ` height="${fmtSvgNum(plotHeight)}" fill="none" stroke="${DS_VARS.borderStrong}" stroke-width="1"/>`);
  parts.push(renderSvgText({
    x: ml + iw / 2, y: plotBottom + 40, text: opts.xTitle, fontSize: 13, anchor: "middle", highlighted: true,
  }));
  return parts.join("");
}
