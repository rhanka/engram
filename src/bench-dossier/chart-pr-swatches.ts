/** Legend swatch helpers; duplicate providers keep the first-seen trimmed label per normalized key. */
import type { BenchResultRecord } from "./results-types.js";
import {
  DS_VARS, fmtSvgNum, GLYPH_SHAPES, normalizeModelFamilyKey, normalizeProviderKey, renderGlyph, resolveArmColor,
  type GlyphShape,
} from "./svg-primitives.js";
import { estimateTextWidthPx } from "./label-placer.js";
import type { PlottedPrArm, PrecisionRecallLanguage } from "./chart-pr-types.js";

export interface LegendSwatchItem {
  readonly label: string;
  readonly draw: (x: number, y: number) => string;
}

/** Word-wrap a legend footer string within maxWidth using BD-7's exact text-width estimator. */
export function wrapLegendLine(text: string, maxWidth: number, fontSize = 11.5): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (current && estimateTextWidthPx(candidate, fontSize, false) > maxWidth) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/** Collect deterministic provider circle swatches with Cascades ordered last. */
export function collectProviderSwatches(records: readonly BenchResultRecord[]): LegendSwatchItem[] {
  const seen = new Map<string, { label: string; color: string; isCascade: boolean }>();
  for (const rec of records) {
    const key = rec.isCascade ? "cascades" : normalizeProviderKey(rec.provider);
    if (!seen.has(key)) {
      seen.set(key, {
        label: rec.isCascade ? "Cascades" : rec.provider.trim(),
        color: resolveArmColor(rec.provider, rec.isCascade),
        isCascade: rec.isCascade,
      });
    }
  }
  return [...seen.entries()]
    .sort(([ka, a], [kb, b]) => Number(a.isCascade) - Number(b.isCascade) || ka.localeCompare(kb))
    .map(([, val]) => ({
      label: val.label,
      draw: (ix: number, iy: number) =>
        renderGlyph({ shape: "circle", state: "api_filled", color: val.color, cx: ix + 5, cy: iy - 4, size: 10 }),
    }));
}

/** Collect model-family shape and state legend items present on the plot. */
export function collectShapeAndStateSwatches(
  arms: readonly PlottedPrArm[],
  hasEffortPaths: boolean,
  isoCount: number,
  language: PrecisionRecallLanguage,
): LegendSwatchItem[] {
  const byShape = new Map<GlyphShape, Set<string>>();
  for (const arm of arms) {
    const family = arm.shape === "star" ? "Cascade" : normalizeModelFamilyKey(arm.record.model);
    byShape.set(arm.shape, (byShape.get(arm.shape) ?? new Set<string>()).add(family));
  }
  const items: LegendSwatchItem[] = GLYPH_SHAPES.filter((shape) => byShape.has(shape)).map((shape) => ({
    label: `${shape}: ${[...byShape.get(shape)!].sort().join(", ")}`,
    draw: (ix, iy) =>
      renderGlyph({ shape, state: "api_filled", color: DS_VARS.textSecondary, cx: ix + 5, cy: iy - 4, size: 9 }),
  }));
  const fr = language === "fr";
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
  if (hasEffortPaths) {
    items.push({ label: fr ? "Progression d'effort" : "Effort progression", draw: (ix, iy) =>
      `<path d="M${fmtSvgNum(ix)} ${fmtSvgNum(iy - 4)} L${fmtSvgNum(ix + 12)} ${fmtSvgNum(iy - 4)}" fill="none"`
      + ` stroke="${DS_VARS.textSecondary}" stroke-width="1.3" stroke-dasharray="4 2"/>` });
  }
  if (isoCount > 0) {
    items.push({ label: fr ? "Courbes iso-F1 (0.1-0.9)" : "Iso-F1 (0.1-0.9)", draw: (ix, iy) =>
      `<path d="M${fmtSvgNum(ix)} ${fmtSvgNum(iy - 4)} L${fmtSvgNum(ix + 12)} ${fmtSvgNum(iy - 4)}" fill="none"`
      + ` stroke="${DS_VARS.textMuted}" stroke-width="1" stroke-dasharray="4 3"/>` });
  }
  return items;
}
