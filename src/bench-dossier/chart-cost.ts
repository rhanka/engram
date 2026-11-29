import { fmtSvgNum, renderChartSvg, toFieldSlug } from "./svg-primitives.js";
import { COST_DEFAULT_LAYOUT, type F1CostChartInput, type F1CostChartResult } from "./chart-cost-types.js";
import { parseF1CostInput } from "./chart-cost-input.js";
import { buildLogCostTicks, renderCostAxes } from "./chart-cost-axes.js";
import { renderCostLegend } from "./chart-cost-legend.js";
import { buildCostCopy } from "./chart-cost-copy.js";
import { buildCostPlotScene } from "./chart-cost-scene.js";

export * from "./chart-cost-types.js";
export * from "./chart-cost-bounds.js";
export * from "./chart-cost-input.js";
export * from "./chart-cost-axes.js";
export * from "./chart-cost-series.js";
export * from "./chart-cost-swatches.js";
export * from "./chart-cost-legend.js";
export * from "./chart-cost-copy.js";
export * from "./chart-cost-scene.js";

/** Render deterministic Sentropic DS-token SVG for Chart 2 (F1 against cost on log10 scale). */
export function renderF1CostChart(input: F1CostChartInput): F1CostChartResult {
  const parsed = parseF1CostInput(input);
  const {
    results, field, bounds, primaryRecords, plottableArms, nullMetricArms, zeroCashArms, missingSourceArms,
  } = parsed;
  const xTicks = buildLogCostTicks(bounds.logXMin, bounds.logXMax);
  const scene = buildCostPlotScene(primaryRecords, plottableArms, bounds, parsed.fontSize);
  const copy = buildCostCopy({
    fieldDisplay: results.corpus.fieldLabels?.[field]?.[parsed.language] ?? field,
    estimator: results.corpus.primaryEstimator, partition: results.corpus.partition,
    goldenLabel: results.corpus.goldenLabel, campaignId: results.campaignId,
    currency: results.corpus.currency, costBasisLabel: results.corpus.costBasisLabel,
    customTitle: parsed.title, language: parsed.language, plottedCount: scene.plottedArms.length,
    nullCount: nullMetricArms.length, zeroCashCount: zeroCashArms.length,
    missingSourceCount: missingSourceArms.length,
  });
  const totalWidth = scene.labelResult.totalWidth;
  const plotHeight = scene.labelResult.plotHeight;
  const legendTop = COST_DEFAULT_LAYOUT.mt + plotHeight + 72;
  const { legendXml, legendHeight, legendNotes } = renderCostLegend({
    ml: COST_DEFAULT_LAYOUT.ml, totalWidth, legendTop, primaryRecords, plottedArms: scene.plottedArms,
    nullMetricArms, zeroCashArms, missingSourceArms, tieFootnotes: scene.labelResult.tieFootnotes,
    estimatorLabel: copy.estimatorLabel, partitionTag: copy.partitionTag,
    currency: results.corpus.currency, hasEffortPaths: scene.hasEffortPaths, language: parsed.language,
  });
  const height = legendTop + legendHeight;
  const axesXml = renderCostAxes({
    bounds, layout: COST_DEFAULT_LAYOUT, plotHeight, totalWidth, xTicks,
    title: copy.title, subtitle: copy.subtitle, xTitle: copy.xTitle, yTitle: copy.yTitle,
  });
  const slug = toFieldSlug(field);
  const svg = renderChartSvg({
    slug, chartKind: "cost", width: totalWidth, height, title: copy.title, description: copy.description,
    body: axesXml + scene.linkPathsXml + scene.effortPathsXml + scene.markersXml + scene.labelResult.svg + legendXml,
  });
  return {
    svg, slug, field, estimator: results.corpus.primaryEstimator, currency: results.corpus.currency,
    costBasisLabel: results.corpus.costBasisLabel, width: Number(fmtSvgNum(totalWidth)),
    height: Number(fmtSvgNum(height)), plotHeight, bounds, xTicks, plottedArms: scene.plottedArms,
    nullMetricArms, zeroCashArms, missingSourceArms, labelResult: scene.labelResult,
    legendFootnotes: scene.labelResult.tieFootnotes, legendNotes,
  };
}
