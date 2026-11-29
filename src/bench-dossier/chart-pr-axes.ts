import {
  DS_VARS, effortProgressionRank, escapeXml, fmtSvgNum, normalizeModelFamilyKey, normalizeProviderKey,
  renderEffortPath, renderSvgText,
} from "./svg-primitives.js";
import type { LabelLayout, LabelSegmentInput } from "./label-placer.js";
import type { PlottedPrArm, PrecisionRecallBounds } from "./chart-pr-types.js";
import { createPrCoordinateMappers, type IsoF1Curve } from "./chart-pr-iso.js";

const TICK_STEPS = [0.01, 0.02, 0.05, 0.1, 0.2] as const;

/** Generate readable unit-interval axis ticks inside [max(0, min), min(1, max)]. */
export function buildPrTicks(min: number, max: number): { readonly value: number; readonly label: string }[] {
  const step = TICK_STEPS.find((candidate) => Math.floor((max - min) / candidate) <= 10) ?? 0.25;
  const decimals = step < 0.1 || step === 0.25 ? 2 : 1;
  const lo = Math.max(0, min);
  const hi = Math.min(1, max);
  if (lo > hi + 1e-9) return [];
  const start = Math.ceil((lo - 1e-9) / step);
  const end = Math.floor((hi + 1e-9) / step);
  const ticks: { readonly value: number; readonly label: string }[] = [];
  for (let index = start; index <= end; index++) {
    const raw = index * step;
    const value = Math.abs(raw) < 1e-9 ? 0 : Number(raw.toFixed(4));
    ticks.push({ value, label: value.toFixed(decimals) });
  }
  return ticks;
}

export interface PrAxesRenderInput {
  readonly bounds: PrecisionRecallBounds;
  readonly layout: LabelLayout;
  readonly plotHeight: number;
  readonly totalWidth: number;
  readonly isoCurves: readonly IsoF1Curve[];
  readonly title: string;
  readonly subtitle: string;
  readonly xTitle: string;
  readonly yTitle: string;
}

/** Render title, subtitle, gridlines, frame, ticks, axis labels and clipped iso-F1 curves. */
export function renderPrAxesAndIso(opts: PrAxesRenderInput): string {
  const { bounds, layout, plotHeight, totalWidth, isoCurves } = opts;
  const yLayout = plotHeight === layout.baseIh ? layout : { ...layout, baseIh: plotHeight };
  const { mapX, mapY } = createPrCoordinateMappers(bounds, yLayout);
  const plotBottom = layout.mt + plotHeight;
  const xTicks = buildPrTicks(bounds.xMin, bounds.xMax);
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
  parts.push(renderSvgText({ x: layout.ml + layout.baseIw / 2, y: plotBottom + 44, text: opts.xTitle,
    fontSize: 13, anchor: "middle", highlighted: true }));
  const yMid = fmtSvgNum(layout.mt + plotHeight / 2);
  parts.push(`<text x="20" y="${yMid}" font-size="13" font-weight="700" text-anchor="middle"`
    + ` fill="${DS_VARS.textPrimary}" transform="rotate(-90 20 ${yMid})">${escapeXml(opts.yTitle)}</text>`);
  for (const curve of isoCurves) {
    parts.push(`<path d="${curve.pathData}" fill="none" stroke="${DS_VARS.textMuted}" stroke-width="1"`
      + ` stroke-dasharray="4 3" opacity="0.65"/>`);
    if (curve.labelPos) {
      parts.push(renderSvgText({ ...curve.labelPos, fontSize: 10, fill: DS_VARS.textMuted }));
    }
  }
  return parts.join("");
}

/** Render dashed effort polylines and obstacle segments for completed non-cascade model families. */
export function renderEffortSeries(plottedArms: readonly PlottedPrArm[]) {
  const groups = new Map<string, PlottedPrArm[]>();
  for (const arm of plottedArms) {
    if (arm.record.incomplete || arm.record.isCascade || arm.effort === "cascade") continue;
    const key = `${normalizeProviderKey(arm.record.provider)}\0${normalizeModelFamilyKey(arm.record.model)}`;
    groups.set(key, [...(groups.get(key) ?? []), arm]);
  }
  const effortPaths: string[] = [];
  const effortSegments: LabelSegmentInput[] = [];
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const sorted = [...group].sort(
      (left, right) => effortProgressionRank(left.effort) - effortProgressionRank(right.effort),
    );
    effortPaths.push(renderEffortPath(sorted.map(({ x, y, effort }) => ({ x, y, effort })), sorted[0]!.color));
    for (let index = 1; index < sorted.length; index++) {
      const prev = sorted[index - 1]!;
      const curr = sorted[index]!;
      effortSegments.push({ x1: prev.x, y1: prev.y, x2: curr.x, y2: curr.y });
    }
  }
  return { effortPathsXml: effortPaths.join(""), effortSegments } as const;
}
