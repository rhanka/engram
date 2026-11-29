import { fmtSvgNum } from "./svg-primitives.js";
import type { LabelLayout } from "./label-placer.js";
import {
  ISO_F1_ASYMPTOTE_EPS, ISO_F1_LEVELS, ISO_F1_STEP, PR_DEFAULT_LAYOUT,
  type PrecisionRecallBounds,
} from "./chart-pr-types.js";

export interface IsoF1Sample {
  readonly r: number;
  readonly p: number;
  readonly x: number;
  readonly y: number;
}

export interface IsoF1LabelPos {
  readonly x: number;
  readonly y: number;
  readonly text: string;
  readonly anchor: "start" | "end";
}

export interface IsoF1Curve {
  readonly f1: number;
  readonly rStart: number;
  readonly rEnd: number;
  readonly segments: readonly (readonly IsoF1Sample[])[];
  readonly labelPos: IsoF1LabelPos | null;
  readonly pathData: string;
}

/** Create linear Recall->X and Precision->Y mappers within the base plot area. */
export function createPrCoordinateMappers(bounds: PrecisionRecallBounds, layout: LabelLayout) {
  const xSpan = bounds.xMax - bounds.xMin;
  const ySpan = bounds.yMax - bounds.yMin;
  const mapX = (recall: number): number => layout.ml + ((recall - bounds.xMin) / xSpan) * layout.baseIw;
  const mapY = (precision: number): number =>
    layout.mt + layout.baseIh - ((precision - bounds.yMin) / ySpan) * layout.baseIh;
  return { mapX, mapY } as const;
}

/** Clip (r, p) samples to [max(0, yMin), yMax], splitting SVG sub-segments across clipped gaps. */
export function clipCurveSamples(
  samples: readonly { readonly r: number; readonly p: number }[],
  bounds: PrecisionRecallBounds,
  mapX: (recall: number) => number,
  mapY: (precision: number) => number,
) {
  const yClipMin = Math.max(0, bounds.yMin);
  const segments: IsoF1Sample[][] = [];
  let current: IsoF1Sample[] = [];
  const flush = () => {
    if (current.length >= 2) segments.push(current);
    current = [];
  };
  for (const sample of samples) {
    if (!Number.isFinite(sample.p) || sample.p > bounds.yMax + 1e-12 || sample.p < yClipMin - 1e-12) {
      flush();
      continue;
    }
    const clampedP = Math.min(bounds.yMax, Math.max(yClipMin, sample.p));
    current.push({ r: sample.r, p: clampedP, x: mapX(sample.r), y: mapY(clampedP) });
  }
  flush();
  const pathData = segments
    .map((segment) => segment
      .map((pt, idx) => `${idx === 0 ? "M" : "L"}${fmtSvgNum(pt.x)} ${fmtSvgNum(pt.y)}`)
      .join(" "))
    .join(" ");
  return { segments, pathData } as const;
}

/** Sample iso-F1 curves (0.1..0.9) from exact top-edge r_start to min(1, xMax) with [yMin, yMax] clipping. */
export function buildIsoF1Curves(
  bounds: PrecisionRecallBounds,
  layout: LabelLayout = PR_DEFAULT_LAYOUT,
): IsoF1Curve[] {
  const { mapX, mapY } = createPrCoordinateMappers(bounds, layout);
  const rEnd = Math.min(1, bounds.xMax);
  const curves: IsoF1Curve[] = [];
  for (const f1 of ISO_F1_LEVELS) {
    if (bounds.yMax <= f1 / 2) continue;
    const rTop = (f1 * bounds.yMax) / (2 * bounds.yMax - f1);
    const rStart = Math.max(bounds.xMin, f1 / 2 + ISO_F1_ASYMPTOTE_EPS, rTop);
    if (rStart >= rEnd - 1e-9) continue;
    const stepCount = Math.floor((rEnd - rStart) / ISO_F1_STEP);
    const rGrid = Array.from({ length: stepCount + 1 }, (_, stepIdx) =>
      Math.min(rEnd, rStart + stepIdx * ISO_F1_STEP));
    if (rGrid[rGrid.length - 1]! < rEnd - 1e-9) rGrid.push(rEnd);
    const rawSamples = rGrid.map((r) => ({ r, p: 2 * r - f1 > 0 ? (f1 * r) / (2 * r - f1) : Number.NaN }));
    const { segments, pathData } = clipCurveSamples(rawSamples, bounds, mapX, mapY);
    if (segments.length === 0) continue;
    const lastSeg = segments[segments.length - 1]!;
    const lastPt = lastSeg[lastSeg.length - 1]!;
    const nearRight = lastPt.x >= layout.ml + layout.baseIw - 44;
    const labelPos: IsoF1LabelPos = {
      x: nearRight ? lastPt.x - 4 : lastPt.x + 4,
      y: Math.max(layout.mt + 12, Math.min(layout.mt + layout.baseIh - 4, lastPt.y - 3)),
      text: `F1=${f1.toFixed(1)}`,
      anchor: nearRight ? "end" : "start",
    };
    curves.push({ f1, rStart, rEnd, segments, labelPos, pathData });
  }
  return curves;
}
