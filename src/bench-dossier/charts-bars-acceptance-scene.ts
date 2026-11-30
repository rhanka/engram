import type { BenchResultRecord } from "./results-types.js";
import {
  buildShapeRegistry, DS_VARS, escapeXml, fmtSvgNum, renderGlyph, renderSvgText,
  resolveArmColor, resolveRecordGlyphState,
} from "./svg-primitives.js";
import {
  BAR_CHART_ROW_HEIGHT, BAR_GLYPH_SIZE, BAR_GUTTER_FONT_SIZE, type PlottedAcceptanceArm,
} from "./charts-bars-types.js";
import { sortAcceptanceRecords } from "./charts-bars-input.js";
import { formatAcceptanceRightGutter } from "./charts-bars-copy.js";
import { computeBarMargins, createBarXMapper } from "./charts-bars-axes.js";

/** Build diagonal error-hatch SVG pattern so failure tails never match any bar fill (R3-m9). */
export function buildFailHatchDefs(slug: string, chartKind: "acceptance" | "overview"): string {
  const patId = `fig-${slug}-${chartKind}-fail-hatch`;
  return `<defs><pattern id="${patId}" width="6" height="6" patternUnits="userSpaceOnUse"`
    + ` patternTransform="rotate(45)"><rect width="6" height="6" fill="${DS_VARS.feedbackError}"`
    + ` fill-opacity="0.18"/><line x1="0" y1="0" x2="0" y2="6" stroke="${DS_VARS.feedbackError}"`
    + ` stroke-width="2"/></pattern></defs>`;
}

/** Build sorted Chart 4 stacked acceptance bars, error-hatched tails, ceiling line and gutters. */
export function buildAcceptancePlotScene(
  primaryRecords: readonly BenchResultRecord[], slug: string, chartKind: "acceptance" | "overview",
  failureCeiling: number, fontSize: number,
) {
  const registry = buildShapeRegistry(primaryRecords);
  const sorted = sortAcceptanceRecords(primaryRecords);
  const rightEntries = sorted.map((rec) => ({
    text: formatAcceptanceRightGutter(rec), highlighted: rec.isHighlighted,
  }));
  const rightTexts = rightEntries.map((entry) => entry.text);
  const layout = computeBarMargins(
    sorted.map((rec) => ({ text: rec.modelLabel, highlighted: rec.isHighlighted })), rightEntries, fontSize,
  );
  const mapX = createBarXMapper(layout.ml, layout.iw);
  const hasFailures = sorted.some((rec) => rec.failed > 0);
  const parts: string[] = hasFailures ? [buildFailHatchDefs(slug, chartKind)] : [];
  const patRef = `url(#fig-${slug}-${chartKind}-fail-hatch)`;
  const plottedArms: PlottedAcceptanceArm[] = sorted.map((record, idx) => {
    const y = layout.mt + idx * BAR_CHART_ROW_HEIGHT;
    const rowCenterY = y + BAR_CHART_ROW_HEIGHT / 2;
    const acceptanceRate = record.attempted > 0 ? record.accepted / record.attempted : 0;
    const acceptedWidth = Math.max(0, mapX(acceptanceRate) - layout.ml);
    const failedWidth = Math.max(0, layout.iw - acceptedWidth);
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
    if (acceptedWidth > 0) {
      const attrs = record.incomplete
        ? `fill="${DS_VARS.surfaceDefault}" stroke="${escapeXml(color)}" stroke-width="1.5" stroke-dasharray="3.5 2"`
        : `fill="${escapeXml(color)}" fill-opacity="0.82"`
          + (record.isHighlighted ? ` stroke="${DS_VARS.textPrimary}" stroke-width="1.4"` : "");
      parts.push(`<rect x="${fmtSvgNum(layout.ml)}" y="${fmtSvgNum(y + 3)}"`
        + ` width="${fmtSvgNum(acceptedWidth)}" height="16" ${attrs}/>`);
    }
    if (record.failed > 0 && failedWidth > 0) {
      parts.push(`<rect x="${fmtSvgNum(layout.ml + acceptedWidth)}" y="${fmtSvgNum(y + 3)}"`
        + ` width="${fmtSvgNum(failedWidth)}" height="16" fill="${patRef}"`
        + ` stroke="${DS_VARS.feedbackError}" stroke-width="0.75"/>`);
    }
    parts.push(renderSvgText({
      x: layout.ml + layout.iw + 10, y: rowCenterY + 4, text: rightText, fontSize: BAR_GUTTER_FONT_SIZE,
      fill: DS_VARS.textSecondary, highlighted: record.isHighlighted,
    }));
    return {
      record, accepted: record.accepted, attempted: record.attempted, failed: record.failed,
      acceptanceRate, acceptedWidth, failedWidth, y, rowCenterY, color, shape, state,
      unverifiedQuotesNulled: record.unverifiedQuotesNulled,
      unverifiedWholeRecordsDropped: record.unverifiedWholeRecordsDropped,
      insufficient: record.insufficient, rightText,
    };
  });
  if (failureCeiling > 0 && failureCeiling < 1) {
    const cx = fmtSvgNum(mapX(1 - failureCeiling));
    parts.push(`<line x1="${cx}" y1="${fmtSvgNum(layout.mt)}" x2="${cx}"`
      + ` y2="${fmtSvgNum(layout.mt + layout.plotHeight)}" stroke="${DS_VARS.feedbackError}"`
      + ` stroke-width="1.4" stroke-dasharray="4 3"/>`);
  }
  return { layout, plottedArms, barsXml: parts.join("") } as const;
}
