import type { BenchResultRecord, EstimatorKind } from "./results-types.js";
import {
  buildShapeRegistry, DS_VARS, escapeXml, fmtSvgNum, renderGlyph, renderSvgText,
  resolveArmColor, resolveRecordGlyphState,
} from "./svg-primitives.js";
import {
  BAR_CHART_ROW_HEIGHT, BAR_GLYPH_SIZE, BAR_GUTTER_FONT_SIZE, RECALL_DOT_RADIUS,
  type PlottedRecallBarArm, type RecallWhisker,
} from "./charts-bars-types.js";
import { sortRecallRecords } from "./charts-bars-input.js";
import { formatRecallRightGutter } from "./charts-bars-copy.js";
import { computeBarMargins, createBarXMapper } from "./charts-bars-axes.js";

/** Resolve conditional recall whisker iff valid and paired with primaryEstimator (N3/M4/n10). */
export function resolveRecallWhisker(
  record: BenchResultRecord, estimator: EstimatorKind,
): RecallWhisker | null {
  const iv = record.recallInterval;
  if (record.recall === null || !iv.valid || iv.estimator !== estimator || iv.low === null) return null;
  if (iv.high === null) {
    return iv.method === "clopper_pearson_95_one_sided"
      ? { low: iv.low, high: 1, oneSided: true, method: iv.method } : null;
  }
  return { low: iv.low, high: iv.high, oneSided: iv.method === "clopper_pearson_95_one_sided", method: iv.method };
}

/** Build sorted Chart 3 bars, F1 dots, conditional whiskers, glyphs and row gutters. */
export function buildRecallPlotScene(
  primaryRecords: readonly BenchResultRecord[], fontSize: number, estimator: EstimatorKind,
) {
  const registry = buildShapeRegistry(primaryRecords);
  const sorted = sortRecallRecords(primaryRecords);
  const rightEntries = sorted.map((rec) => ({
    text: formatRecallRightGutter(rec), highlighted: rec.isHighlighted,
  }));
  const rightTexts = rightEntries.map((entry) => entry.text);
  const layout = computeBarMargins(
    sorted.map((rec) => ({ text: rec.modelLabel, highlighted: rec.isHighlighted })), rightEntries, fontSize,
  );
  const mapX = createBarXMapper(layout.ml, layout.iw);
  const parts: string[] = [];
  const plottedArms: PlottedRecallBarArm[] = sorted.map((record, idx) => {
    const y = layout.mt + idx * BAR_CHART_ROW_HEIGHT;
    const rowCenterY = y + BAR_CHART_ROW_HEIGHT / 2;
    const barWidth = record.recall !== null ? Math.max(0, mapX(record.recall) - layout.ml) : 0;
    const f1X = record.f1 !== null ? mapX(record.f1) : null;
    const whisker = resolveRecallWhisker(record, estimator);
    const whiskerLowX = whisker ? mapX(whisker.low) : null;
    const whiskerHighX = whisker ? mapX(whisker.high) : null;
    const color = resolveArmColor(record.provider, record.isCascade);
    const shape = registry.shapeFor(record);
    const state = resolveRecordGlyphState(record, { costMode: "api" });
    const rightText = rightTexts[idx]!;
    parts.push(renderGlyph({
      shape, state, color, cx: layout.ml - 12, cy: rowCenterY, size: BAR_GLYPH_SIZE,
      outerRing: record.incomplete && record.isHighlighted,
    }));
    parts.push(renderSvgText({
      x: layout.ml - 22, y: rowCenterY + 4, text: record.modelLabel, fontSize,
      anchor: "end", highlighted: record.isHighlighted,
    }));
    if (record.recall !== null && barWidth > 0) {
      const attrs = record.incomplete
        ? `fill="${DS_VARS.surfaceDefault}" stroke="${escapeXml(color)}" stroke-width="1.5" stroke-dasharray="3.5 2"`
        : `fill="${escapeXml(color)}" fill-opacity="0.78"`
          + (record.isHighlighted ? ` stroke="${DS_VARS.textPrimary}" stroke-width="1.4"` : "");
      parts.push(`<rect x="${fmtSvgNum(layout.ml)}" y="${fmtSvgNum(y + 3)}"`
        + ` width="${fmtSvgNum(barWidth)}" height="16" ${attrs}/>`);
    }
    if (whisker !== null && whiskerLowX !== null && whiskerHighX !== null) {
      const lo = fmtSvgNum(whiskerLowX), hi = fmtSvgNum(whiskerHighX);
      const cy = fmtSvgNum(rowCenterY), top = fmtSvgNum(rowCenterY - 4), bot = fmtSvgNum(rowCenterY + 4);
      const cap = whisker.oneSided ? "" : ` M${hi} ${top} V${bot}`;
      parts.push(`<path d="M${lo} ${top} V${bot} M${lo} ${cy} H${hi}${cap}" fill="none"`
        + ` stroke="${DS_VARS.textPrimary}" stroke-width="1.5"/>`);
    }
    if (f1X !== null) {
      parts.push(`<circle cx="${fmtSvgNum(f1X)}" cy="${fmtSvgNum(rowCenterY)}" r="${RECALL_DOT_RADIUS}"`
        + ` fill="${DS_VARS.textPrimary}" stroke="${DS_VARS.surfaceDefault}" stroke-width="1.2"/>`);
    }
    parts.push(renderSvgText({
      x: layout.ml + layout.iw + 10, y: rowCenterY + 4, text: rightText, fontSize: BAR_GUTTER_FONT_SIZE,
      fill: DS_VARS.textSecondary, highlighted: record.isHighlighted,
    }));
    return {
      record, recall: record.recall, precision: record.precision, f1: record.f1, whisker, barWidth,
      f1X, whiskerLowX, whiskerHighX, y, rowCenterY, color, shape, state, effort: record.effort, rightText,
    };
  });
  return {
    layout, plottedArms, nullRecallArms: plottedArms.filter((a) => a.recall === null).map((a) => a.record),
    whiskerCount: plottedArms.filter((a) => a.whisker !== null).length, barsXml: parts.join(""),
  } as const;
}
