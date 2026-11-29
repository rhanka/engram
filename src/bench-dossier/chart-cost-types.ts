import type {
  BenchResultRecord, BenchResultsFile, CostBasisKind, CurrencyCode, EffortLevel, EstimatorKind,
} from "./results-types.js";
import type { GlyphShape, GlyphState } from "./svg-primitives.js";
import type { LabelLayout, LabelTieFootnote, PlaceLabelsResult } from "./label-placer.js";

export const COST_DECADE_PAD = 0.15;
export const COST_EMPTY_LOG_MIN = -4;
export const COST_EMPTY_LOG_MAX = 0;
export const COST_TICK_MULTIPLIERS = [1, 2, 5] as const;
export const COST_Y_AUTO_PADDING = 0.03;
export const COST_Y_MIN = -0.02;
export const COST_Y_MAX = 1.02;
export const COST_LABEL_FONT_SIZE = 11.5;
export const COST_MARKER_SIZE = 10;
export const COST_LANGUAGES = ["en", "fr"] as const;
export type CostChartLanguage = (typeof COST_LANGUAGES)[number];

export const COST_DEFAULT_LAYOUT: LabelLayout = Object.freeze({
  ml: 78, mt: 58, baseIw: 1332, baseIh: 760, baseMr: 30,
});

export type CostChartErrorCode =
  | "UNKNOWN_FIELD"
  | "PRIMARY_COMPARATOR"
  | "ESTIMATOR_MISMATCH"
  | "CURRENCY_MISMATCH"
  | "COST_CONSISTENCY"
  | "SEAT_CONSISTENCY";

/** Typed refusal error for Chart 2 (F1 vs log cost) validation and estimator/currency invariants. */
export class F1CostChartError extends Error {
  constructor(readonly code: CostChartErrorCode, readonly path: string, detail?: string) {
    super(detail ? `${code} at ${path}: ${detail}` : `${code} at ${path}`);
    this.name = "F1CostChartError";
  }
}

export const failCost = (code: CostChartErrorCode, path: string, detail?: string): never => {
  throw new F1CostChartError(code, path, detail);
};

export interface F1CostBounds {
  readonly logXMin: number;
  readonly logXMax: number;
  readonly yMin: number;
  readonly yMax: number;
  readonly hasPositiveCosts: boolean;
}

export interface CostLogTick {
  readonly value: number;
  readonly logValue: number;
  readonly label: string;
}

export interface PlottedCostArm {
  readonly record: BenchResultRecord;
  readonly f1: number;
  readonly apiCost: number | null;
  readonly seatCost: number | null;
  readonly anchor: "api" | "seat";
  readonly apiX: number | null;
  readonly seatX: number | null;
  readonly x: number;
  readonly y: number;
  readonly color: string;
  readonly shape: GlyphShape;
  readonly apiState: GlyphState | null;
  readonly seatState: GlyphState | null;
  readonly effort: EffortLevel;
}

export interface F1CostChartInput {
  readonly results: BenchResultsFile;
  readonly field: string;
  readonly fontSize?: number;
  readonly language?: CostChartLanguage;
  readonly title?: string;
}

export interface F1CostChartResult {
  readonly svg: string;
  readonly slug: string;
  readonly field: string;
  readonly estimator: EstimatorKind;
  readonly currency: CurrencyCode;
  readonly costBasisLabel: CostBasisKind;
  readonly width: number;
  readonly height: number;
  readonly plotHeight: number;
  readonly bounds: F1CostBounds;
  readonly xTicks: readonly CostLogTick[];
  readonly plottedArms: readonly PlottedCostArm[];
  readonly nullMetricArms: readonly BenchResultRecord[];
  readonly zeroCashArms: readonly BenchResultRecord[];
  readonly missingSourceArms: readonly BenchResultRecord[];
  readonly labelResult: PlaceLabelsResult;
  readonly legendFootnotes: readonly LabelTieFootnote[];
  readonly legendNotes: readonly string[];
}
