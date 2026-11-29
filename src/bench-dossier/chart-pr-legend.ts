import type { BenchResultRecord } from "./results-types.js";
import { DS_VARS, renderSvgText } from "./svg-primitives.js";
import { estimateTextWidthPx, type LabelTieFootnote } from "./label-placer.js";
import type { PlottedPrArm, PrecisionRecallBounds, PrecisionRecallLanguage } from "./chart-pr-types.js";
import {
  collectProviderSwatches, collectShapeAndStateSwatches, wrapLegendLine, type LegendSwatchItem,
} from "./chart-pr-swatches.js";

export interface PrLegendInput {
  readonly ml: number;
  readonly totalWidth: number;
  readonly legendTop: number;
  readonly primaryRecords: readonly BenchResultRecord[];
  readonly plottedArms: readonly PlottedPrArm[];
  readonly nullMetricArms: readonly BenchResultRecord[];
  readonly outOfViewportArms: readonly BenchResultRecord[];
  readonly bounds: PrecisionRecallBounds;
  readonly tieFootnotes: readonly LabelTieFootnote[];
  readonly estimatorLabel: string;
  readonly partitionTag: string;
  readonly hasEffortPaths: boolean;
  readonly isoCount: number;
  readonly language: PrecisionRecallLanguage;
}

const fmtMetric = (value: number): string => String(Number(value.toFixed(3)));

/** Render provider colour, model shape/state swatches, tie footnotes and omitted/null notes. */
export function renderPrLegend(opts: PrLegendInput) {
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
  const shapeItems = collectShapeAndStateSwatches(
    opts.plottedArms, opts.hasEffortPaths, opts.isoCount, opts.language,
  );
  if (shapeItems.length > 0) placeRow(shapeItems);
  const fr = opts.language === "fr";
  const legendNotes: string[] = [
    fr ? `Estimateur : ${opts.estimatorLabel} · Partition : ${opts.partitionTag}`
      : `Estimator: ${opts.estimatorLabel} · Partition: ${opts.partitionTag}`,
    ...opts.tieFootnotes.map((fn) => fn.text),
  ];
  if (opts.nullMetricArms.length > 0) {
    const names = opts.nullMetricArms.map((rec) => rec.modelLabel).join(", ");
    legendNotes.push(fr ? `Omis (précision/rappel nul) : ${names}` : `Omitted (null precision/recall): ${names}`);
  }
  if (opts.bounds.explicit && opts.outOfViewportArms.length > 0) {
    const items = opts.outOfViewportArms
      .map((rec) => `${rec.modelLabel} (R ${fmtMetric(rec.recall!)}, P ${fmtMetric(rec.precision!)})`).join(", ");
    legendNotes.push(fr ? `Hors cadre : ${items}` : `Out of viewport: ${items}`);
  }
  if (opts.plottedArms.length === 0) {
    legendNotes.push(fr ? "Aucun bras numérique dans le cadre." : "No numeric primary records in viewport.");
  }
  for (const note of legendNotes) {
    for (const line of wrapLegendLine(note, maxLineWidth)) {
      parts.push(renderSvgText({ x: opts.ml, y, text: line, fontSize: 11.5, fill: DS_VARS.textSecondary }));
      y += 18;
    }
  }
  return { legendXml: parts.join(""), legendHeight: y - opts.legendTop + 8, legendNotes } as const;
}
