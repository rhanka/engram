import type { PointMetrics } from "./metrics-unweighted.js";
import type { BenchResultRecord, BenchResultsFile, EffortLevel, EstimatorKind } from "./results-types.js";
import type { GlyphShape, GlyphState } from "./svg-primitives.js";
import type { LabelLayout, LabelTieFootnote, PlaceLabelsResult } from "./label-placer.js";
import type { IsoF1Curve } from "./chart-pr-iso.js";

export const ISO_F1_LEVELS = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9] as const;
export const ISO_F1_STEP = 0.001;
export const ISO_F1_ASYMPTOTE_EPS = 0.002;
export const PR_AUTO_PADDING = 0.03;
export const PR_BOUNDS_MIN = -0.02;
export const PR_BOUNDS_MAX = 1.02;
export const PR_LABEL_FONT_SIZE = 11.5;
export const PR_MARKER_SIZE = 10;
export const PR_LANGUAGES = ["en", "fr"] as const;
export type PrecisionRecallLanguage = (typeof PR_LANGUAGES)[number];

export const PR_DEFAULT_LAYOUT: LabelLayout = Object.freeze({
  ml: 78,
  mt: 58,
  baseIw: 1332,
  baseIh: 760,
  baseMr: 30,
});

export type PrecisionRecallErrorCode =
  | "UNKNOWN_FIELD"
  | "BAD_VIEWPORT"
  | "VIEWPORT_RANGE"
  | "VIEWPORT_ORDER"
  | "PRIMARY_COMPARATOR"
  | "ESTIMATOR_MISMATCH";

/** Typed refusal error for Chart 1 (precision-recall) validation and estimator invariants. */
export class PrecisionRecallChartError extends Error {
  constructor(
    readonly code: PrecisionRecallErrorCode,
    readonly path: string,
    detail?: string,
  ) {
    super(detail ? `${code} at ${path}: ${detail}` : `${code} at ${path}`);
    this.name = "PrecisionRecallChartError";
  }
}

export const failPr = (code: PrecisionRecallErrorCode, path: string, detail?: string): never => {
  throw new PrecisionRecallChartError(code, path, detail);
};

export interface PrecisionRecallViewport {
  readonly rMin: number;
  readonly rMax: number;
  readonly pMin: number;
  readonly pMax: number;
}

export interface PrecisionRecallBounds {
  readonly xMin: number;
  readonly xMax: number;
  readonly yMin: number;
  readonly yMax: number;
  readonly explicit: boolean;
}

export interface PlottedPrArm extends PointMetrics {
  readonly record: BenchResultRecord;
  readonly recall: number;
  readonly precision: number;
  readonly x: number;
  readonly y: number;
  readonly color: string;
  readonly shape: GlyphShape;
  readonly state: GlyphState;
  readonly effort: EffortLevel;
}

export interface PrecisionRecallChartInput {
  readonly results: BenchResultsFile;
  readonly field: string;
  readonly viewport?: PrecisionRecallViewport | string;
  readonly fontSize?: number;
  readonly language?: PrecisionRecallLanguage;
  readonly title?: string;
}

export interface PrecisionRecallChartResult {
  readonly svg: string;
  readonly slug: string;
  readonly field: string;
  readonly estimator: EstimatorKind;
  readonly width: number;
  readonly height: number;
  readonly plotHeight: number;
  readonly bounds: PrecisionRecallBounds;
  readonly isoCurves: readonly IsoF1Curve[];
  readonly plottedArms: readonly PlottedPrArm[];
  readonly nullMetricArms: readonly BenchResultRecord[];
  readonly outOfViewportArms: readonly BenchResultRecord[];
  readonly labelResult: PlaceLabelsResult;
  readonly legendFootnotes: readonly LabelTieFootnote[];
  readonly legendNotes: readonly string[];
}
