import {
  DS_VARS, fmtSvgNum, GLYPH_SHAPES, normalizeModelFamilyKey, renderGlyph, type GlyphShape, type GlyphState,
} from "./svg-primitives.js";
import type { LegendSwatchItem } from "./chart-pr-swatches.js";
import type { CostChartLanguage, PlottedCostArm } from "./chart-cost-types.js";

const glyphSwatch = (label: string, state: GlyphState, shape: GlyphShape = "circle"): LegendSwatchItem => ({
  label,
  draw: (ix, iy) =>
    renderGlyph({ shape, state, color: DS_VARS.textSecondary, cx: ix + 5, cy: iy - 4, size: 9 }),
});

const lineSwatch = (label: string, attrs: string): LegendSwatchItem => ({
  label,
  draw: (ix, iy) => `<path d="M${fmtSvgNum(ix)} ${fmtSvgNum(iy - 4)} L${fmtSvgNum(ix + 12)} ${fmtSvgNum(iy - 4)}"`
    + ` fill="none" stroke="${DS_VARS.textSecondary}" ${attrs}/>`,
});

/** Collect model-family shape, cost-mode, highlight, link and effort legend swatches present on Chart 2. */
export function collectCostShapeAndStateSwatches(
  arms: readonly PlottedCostArm[],
  hasEffortPaths: boolean,
  language: CostChartLanguage,
): LegendSwatchItem[] {
  const byShape = new Map<GlyphShape, Set<string>>();
  for (const arm of arms) {
    const family = arm.shape === "star" ? "Cascade" : normalizeModelFamilyKey(arm.record.model);
    byShape.set(arm.shape, (byShape.get(arm.shape) ?? new Set<string>()).add(family));
  }
  const items: LegendSwatchItem[] = GLYPH_SHAPES.filter((shape) => byShape.has(shape))
    .map((shape) => glyphSwatch(`${shape}: ${[...byShape.get(shape)!].sort().join(", ")}`, "api_filled", shape));
  const fr = language === "fr";
  if (arms.some((arm) => arm.apiState === "api_filled" || arm.apiState === "highlighted")) {
    items.push(glyphSwatch(fr ? "Coût API (plein)" : "API cost (filled)", "api_filled"));
  }
  if (arms.some((arm) => arm.seatState === "seat_measured_hollow")) {
    items.push(glyphSwatch(
      fr ? "Siège mesuré (creux plein)" : "Seat measured (solid hollow)", "seat_measured_hollow",
    ));
  }
  if (arms.some((arm) => arm.seatState === "seat_estimated_hollow_dotted")) {
    items.push(glyphSwatch(
      fr ? "Siège estimé (creux pointillé)" : "Seat estimated (dotted hollow)", "seat_estimated_hollow_dotted",
    ));
  }
  if (arms.some((arm) => arm.apiX !== null && arm.seatX !== null && arm.apiX !== arm.seatX)) {
    items.push(lineSwatch(fr ? "Lien siège → API" : "Seat → API link", 'stroke-width="1.5" opacity="0.75"'));
  }
  if (arms.some((arm) => arm.record.incomplete)) {
    items.push(glyphSwatch(fr ? "Incomplet" : "Incomplete", "incomplete_hollow_dashed"));
  }
  if (arms.some((arm) => arm.record.isHighlighted)) {
    items.push(glyphSwatch(fr ? "Mis en avant" : "Highlighted", "highlighted"));
  }
  if (hasEffortPaths) {
    items.push(lineSwatch(
      fr ? "Progression d'effort" : "Effort progression", 'stroke-width="1.3" stroke-dasharray="4 2"',
    ));
  }
  return items;
}
