import type { BenchResultRecord, CurrencyCode } from "./results-types.js";
import { DS_VARS, renderSvgText } from "./svg-primitives.js";
import { estimateTextWidthPx, type LabelTieFootnote } from "./label-placer.js";
import { collectProviderSwatches, wrapLegendLine, type LegendSwatchItem } from "./chart-pr-swatches.js";
import type { CostChartLanguage, PlottedCostArm } from "./chart-cost-types.js";
import { collectCostShapeAndStateSwatches } from "./chart-cost-swatches.js";

export interface CostLegendInput {
  readonly ml: number;
  readonly totalWidth: number;
  readonly legendTop: number;
  readonly primaryRecords: readonly BenchResultRecord[];
  readonly plottedArms: readonly PlottedCostArm[];
  readonly nullMetricArms: readonly BenchResultRecord[];
  readonly zeroCashArms: readonly BenchResultRecord[];
  readonly missingSourceArms: readonly BenchResultRecord[];
  readonly tieFootnotes: readonly LabelTieFootnote[];
  readonly estimatorLabel: string;
  readonly partitionTag: string;
  readonly currency: CurrencyCode;
  readonly hasEffortPaths: boolean;
  readonly language: CostChartLanguage;
}

/** Render provider colour, cost/seat/shape swatches, tie footnotes and separate omitted notes. */
export function renderCostLegend(opts: CostLegendInput) {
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
  const shapeItems = collectCostShapeAndStateSwatches(opts.plottedArms, opts.hasEffortPaths, opts.language);
  if (shapeItems.length > 0) placeRow(shapeItems);
  const fr = opts.language === "fr";
  const legendNotes: string[] = [
    fr
      ? `Estimateur : ${opts.estimatorLabel} · Partition : ${opts.partitionTag} · Devise : ${opts.currency}`
      : `Estimator: ${opts.estimatorLabel} · Partition: ${opts.partitionTag} · Currency: ${opts.currency}`,
    ...opts.tieFootnotes.map((fn) => fn.text),
  ];
  if (opts.nullMetricArms.length > 0) {
    const names = opts.nullMetricArms.map((rec) => rec.modelLabel).join(", ");
    legendNotes.push(fr ? `Omis (F1 nul) : ${names}` : `Omitted (null F1): ${names}`);
  }
  if (opts.zeroCashArms.length > 0) {
    const names = opts.zeroCashArms.map((rec) => rec.modelLabel).join(", ");
    legendNotes.push(fr ? `Omis (coût nul) : ${names}` : `Omitted (0-cash): ${names}`);
  }
  if (opts.missingSourceArms.length > 0) {
    const names = opts.missingSourceArms.map((rec) => rec.modelLabel).join(", ");
    legendNotes.push(fr ? `Omis (source manquante) : ${names}` : `Omitted (missing source): ${names}`);
  }
  if (opts.plottedArms.length === 0) {
    legendNotes.push(
      fr ? "Aucun bras à coût positif et F1 numérique." : "No primary records with positive cost and numeric F1.",
    );
  }
  for (const note of legendNotes) {
    for (const line of wrapLegendLine(note, maxLineWidth)) {
      parts.push(renderSvgText({ x: opts.ml, y, text: line, fontSize: 11.5, fill: DS_VARS.textSecondary }));
      y += 18;
    }
  }
  return { legendXml: parts.join(""), legendHeight: y - opts.legendTop + 8, legendNotes } as const;
}
