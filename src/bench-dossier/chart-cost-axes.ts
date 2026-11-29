import { DS_VARS, escapeXml, fmtSvgNum, renderSvgText } from "./svg-primitives.js";
import type { LabelLayout } from "./label-placer.js";
import { buildPrTicks } from "./chart-pr-axes.js";
import { COST_TICK_MULTIPLIERS, type CostLogTick, type F1CostBounds } from "./chart-cost-types.js";

/** Create log10 Cost->X and linear F1->Y coordinate mappers within the base plot area. */
export function createCostCoordinateMappers(bounds: F1CostBounds, layout: LabelLayout) {
  const xSpan = bounds.logXMax - bounds.logXMin;
  const ySpan = bounds.yMax - bounds.yMin;
  const mapX = (cost: number): number => layout.ml + ((Math.log10(cost) - bounds.logXMin) / xSpan) * layout.baseIw;
  const mapY = (f1: number): number => layout.mt + layout.baseIh - ((f1 - bounds.yMin) / ySpan) * layout.baseIh;
  return { mapX, mapY } as const;
}

/** Generate readable 1-2-5 decade ticks inside [logXMin, logXMax]. */
export function buildLogCostTicks(logXMin: number, logXMax: number): CostLogTick[] {
  const minDecade = Math.floor(logXMin);
  const maxDecade = Math.ceil(logXMax);
  const ticks: CostLogTick[] = [];
  for (let decade = minDecade; decade <= maxDecade; decade++) {
    for (const mult of COST_TICK_MULTIPLIERS) {
      const value = Number(`${mult}e${decade}`);
      const logValue = Math.log10(value);
      if (logValue >= logXMin - 1e-12 && logValue <= logXMax + 1e-12) {
        ticks.push({ value, logValue, label: String(value) });
      }
    }
  }
  return ticks;
}

export interface CostAxesRenderInput {
  readonly bounds: F1CostBounds;
  readonly layout: LabelLayout;
  readonly plotHeight: number;
  readonly totalWidth: number;
  readonly xTicks: readonly CostLogTick[];
  readonly title: string;
  readonly subtitle: string;
  readonly xTitle: string;
  readonly yTitle: string;
}

/** Render title, subtitle, 1-2-5 log X gridlines, linear Y gridlines, frame, ticks and axis labels. */
export function renderCostAxes(opts: CostAxesRenderInput): string {
  const { bounds, layout, plotHeight, totalWidth, xTicks } = opts;
  const yLayout = plotHeight === layout.baseIh ? layout : { ...layout, baseIh: plotHeight };
  const { mapX, mapY } = createCostCoordinateMappers(bounds, yLayout);
  const plotBottom = layout.mt + plotHeight;
  const yTicks = buildPrTicks(bounds.yMin, bounds.yMax);
  const parts: string[] = [
    renderSvgText({ x: totalWidth / 2, y: 24, text: opts.title, fontSize: 16, anchor: "middle", highlighted: true }),
    renderSvgText({
      x: totalWidth / 2, y: 44, text: opts.subtitle, fontSize: 12, anchor: "middle", fill: DS_VARS.textSecondary,
    }),
  ];
  for (const tick of xTicks) {
    const px = fmtSvgNum(mapX(tick.value));
    parts.push(`<line x1="${px}" y1="${fmtSvgNum(layout.mt)}" x2="${px}" y2="${fmtSvgNum(plotBottom)}"`
      + ` stroke="${DS_VARS.borderSubtle}" stroke-width="1"/>`);
    parts.push(renderSvgText({
      x: Number(px), y: plotBottom + 18, text: tick.label, fontSize: 11, anchor: "middle", fill: DS_VARS.textSecondary,
    }));
  }
  for (const tick of yTicks) {
    const py = fmtSvgNum(mapY(tick.value));
    parts.push(`<line x1="${fmtSvgNum(layout.ml)}" y1="${py}" x2="${fmtSvgNum(layout.ml + layout.baseIw)}"`
      + ` y2="${py}" stroke="${DS_VARS.borderSubtle}" stroke-width="1"/>`);
    parts.push(renderSvgText({
      x: layout.ml - 8, y: Number(py) + 4, text: tick.label, fontSize: 11, anchor: "end", fill: DS_VARS.textSecondary,
    }));
  }
  parts.push(`<rect x="${fmtSvgNum(layout.ml)}" y="${fmtSvgNum(layout.mt)}" width="${fmtSvgNum(layout.baseIw)}"`
    + ` height="${fmtSvgNum(plotHeight)}" fill="none" stroke="${DS_VARS.borderStrong}" stroke-width="1"/>`);
  parts.push(renderSvgText({
    x: layout.ml + layout.baseIw / 2, y: plotBottom + 44, text: opts.xTitle,
    fontSize: 13, anchor: "middle", highlighted: true,
  }));
  const yMid = fmtSvgNum(layout.mt + plotHeight / 2);
  parts.push(`<text x="20" y="${yMid}" font-size="13" font-weight="700" text-anchor="middle"`
    + ` fill="${DS_VARS.textPrimary}" transform="rotate(-90 20 ${yMid})">${escapeXml(opts.yTitle)}</text>`);
  return parts.join("");
}
