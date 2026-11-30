import type { BenchResultRecord } from "./results-types.js";
import {
  DS_VARS, GLYPH_SHAPES, normalizeModelFamilyKey, renderGlyph, renderSvgText, type GlyphShape,
} from "./svg-primitives.js";
import { estimateTextWidthPx } from "./label-placer.js";
import { collectProviderSwatches, wrapLegendLine, type LegendSwatchItem } from "./chart-pr-swatches.js";
import type { BarChartLanguage } from "./charts-bars-types.js";

/** Collect model-family glyph swatches shared across Charts 3 and 4. */
export function collectBarFamilySwatches(
  arms: readonly { readonly record: BenchResultRecord; readonly shape: GlyphShape }[],
): LegendSwatchItem[] {
  const byShape = new Map<GlyphShape, Set<string>>();
  for (const arm of arms) {
    const family = arm.shape === "star" ? "Cascade" : normalizeModelFamilyKey(arm.record.model);
    byShape.set(arm.shape, (byShape.get(arm.shape) ?? new Set<string>()).add(family));
  }
  return GLYPH_SHAPES.filter((shape) => byShape.has(shape)).map((shape) => ({
    label: `${shape}: ${[...byShape.get(shape)!].sort().join(", ")}`,
    draw: (ix, iy) =>
      renderGlyph({ shape, state: "api_filled", color: DS_VARS.textSecondary, cx: ix + 5, cy: iy - 4, size: 9 }),
  }));
}

/** Collect shared Incomplete and Highlighted swatches present in bar arms. */
export function collectSharedStateSwatches(
  arms: readonly { readonly record: BenchResultRecord }[], language: BarChartLanguage,
): LegendSwatchItem[] {
  const fr = language === "fr";
  const items: LegendSwatchItem[] = [];
  if (arms.some((arm) => arm.record.incomplete)) {
    items.push({ label: fr ? "Incomplet" : "Incomplete", draw: (ix, iy) => renderGlyph({
      shape: "circle", state: "incomplete_hollow_dashed", color: DS_VARS.textSecondary, cx: ix + 5, cy: iy - 4, size: 9,
    }) });
  }
  if (arms.some((arm) => arm.record.isHighlighted)) {
    items.push({ label: fr ? "Mis en avant" : "Highlighted", draw: (ix, iy) => renderGlyph({
      shape: "circle", state: "highlighted", color: DS_VARS.textSecondary, cx: ix + 5, cy: iy - 4, size: 9,
    }) });
  }
  return items;
}

/** Render provider swatches, chart swatches and wrapped notes at totalWidth - 30 boundary. */
export function renderBarLegendShell(opts: {
  readonly ml: number; readonly totalWidth: number; readonly legendTop: number;
  readonly primaryRecords: readonly BenchResultRecord[];
  readonly extraSwatches: readonly LegendSwatchItem[]; readonly legendNotes: readonly string[];
}) {
  const maxX = opts.totalWidth - 30;
  const maxLineWidth = Math.max(200, maxX - opts.ml);
  const parts: string[] = [];
  let y = opts.legendTop;
  const placeRow = (items: readonly LegendSwatchItem[]) => {
    let x = opts.ml;
    for (const item of items) {
      const width = 22 + estimateTextWidthPx(item.label, 11.5, false) + 12;
      if (x > opts.ml && x + width > maxX) {
        x = opts.ml;
        y += 22;
      }
      parts.push(item.draw(x, y) + renderSvgText({ x: x + 15, y, text: item.label, fontSize: 11.5 }));
      x += width;
    }
    y += 22;
  };
  const providers = collectProviderSwatches(opts.primaryRecords);
  if (providers.length > 0) placeRow(providers);
  if (opts.extraSwatches.length > 0) placeRow(opts.extraSwatches);
  for (const note of opts.legendNotes) {
    for (const line of wrapLegendLine(note, maxLineWidth)) {
      parts.push(renderSvgText({ x: opts.ml, y, text: line, fontSize: 11.5, fill: DS_VARS.textSecondary }));
      y += 18;
    }
  }
  return { legendXml: parts.join(""), legendHeight: y - opts.legendTop + 8, legendNotes: opts.legendNotes } as const;
}
