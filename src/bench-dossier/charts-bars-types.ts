import type {
  BenchInterval, BenchResultRecord, BenchResultsFile, EffortLevel, EstimatorKind,
} from "./results-types.js";
import type { GlyphShape, GlyphState } from "./svg-primitives.js";

export const BAR_CHART_WIDTH = 1300;
export const BAR_CHART_ROW_HEIGHT = 22;
export const BAR_CHART_LEFT_MARGIN = 250;
export const BAR_CHART_INNER_WIDTH = 800;
export const BAR_CHART_RIGHT_MARGIN = 250;
export const BAR_CHART_TOP_MARGIN = 58;
export const BAR_LABEL_FONT_SIZE = 11.5;
export const BAR_GUTTER_FONT_SIZE = 11;
export const BAR_GLYPH_SIZE = 10;
export const RECALL_DOT_RADIUS = 3.8;
export const BAR_LANGUAGES = ["en", "fr"] as const;
export type BarChartLanguage = (typeof BAR_LANGUAGES)[number];

export type BarChartErrorCode =
  | "UNKNOWN_FIELD" | "PRIMARY_COMPARATOR" | "ESTIMATOR_MISMATCH"
  | "COUNT_IDENTITY" | "ATTEMPTED_MISMATCH" | "INVALID_PANEL_SVG";

/** Typed refusal error for Charts 3 & 4 and 2x2 overview validation and invariants. */
export class BarChartError extends Error {
  constructor(readonly code: BarChartErrorCode, readonly path: string, detail?: string) {
    super(detail ? `${code} at ${path}: ${detail}` : `${code} at ${path}`);
    this.name = "BarChartError";
  }
}

export function failBar(code: BarChartErrorCode, path: string, detail?: string): never {
  throw new BarChartError(code, path, detail);
}

export interface BarChartInput {
  readonly results: BenchResultsFile;
  readonly field: string;
  readonly fontSize?: number;
  readonly language?: BarChartLanguage;
  readonly title?: string;
}

export interface BarLayoutMetrics {
  readonly ml: number; readonly mt: number; readonly iw: number;
  readonly mr: number; readonly totalWidth: number; readonly plotHeight: number;
}

export interface RecallWhisker {
  readonly low: number; readonly high: number;
  readonly oneSided: boolean; readonly method: BenchInterval["method"];
}

export interface PlottedRecallBarArm {
  readonly record: BenchResultRecord;
  readonly recall: number | null; readonly precision: number | null; readonly f1: number | null;
  readonly whisker: RecallWhisker | null; readonly barWidth: number;
  readonly f1X: number | null; readonly whiskerLowX: number | null; readonly whiskerHighX: number | null;
  readonly y: number; readonly rowCenterY: number; readonly color: string;
  readonly shape: GlyphShape; readonly state: GlyphState; readonly effort: EffortLevel;
  readonly rightText: string;
}

export interface PlottedAcceptanceArm {
  readonly record: BenchResultRecord;
  readonly accepted: number; readonly attempted: number; readonly failed: number;
  readonly acceptanceRate: number; readonly acceptedWidth: number; readonly failedWidth: number;
  readonly y: number; readonly rowCenterY: number; readonly color: string;
  readonly shape: GlyphShape; readonly state: GlyphState;
  readonly unverifiedQuotesNulled: number; readonly unverifiedWholeRecordsDropped: number | null;
  readonly insufficient: number; readonly rightText: string;
}

export interface RecallSortedChartResult {
  readonly svg: string; readonly slug: string; readonly field: string; readonly estimator: EstimatorKind;
  readonly width: number; readonly height: number; readonly layout: BarLayoutMetrics;
  readonly plottedArms: readonly PlottedRecallBarArm[];
  readonly nullRecallArms: readonly BenchResultRecord[];
  readonly whiskerCount: number; readonly legendNotes: readonly string[];
}

export interface AcceptanceChartResult {
  readonly svg: string; readonly slug: string; readonly field: string; readonly estimator: EstimatorKind;
  readonly failureCeiling: number; readonly width: number; readonly height: number;
  readonly layout: BarLayoutMetrics; readonly plottedArms: readonly PlottedAcceptanceArm[];
  readonly legendNotes: readonly string[];
}
