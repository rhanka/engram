import { fmtSvgNum, renderChartSvg, toFieldSlug } from "./svg-primitives.js";
import {
  PR_DEFAULT_LAYOUT, type PrecisionRecallChartInput, type PrecisionRecallChartResult,
} from "./chart-pr-types.js";
import { parsePrecisionRecallInput } from "./chart-pr-input.js";
import { renderPrAxesAndIso } from "./chart-pr-axes.js";
import { renderPrLegend } from "./chart-pr-legend.js";
import { buildPrCopy } from "./chart-pr-copy.js";
import { buildPrPlotScene } from "./chart-pr-scene.js";

export * from "./chart-pr-scene.js";

/** Render deterministic Sentropic DS-token SVG for Chart 1 (precision-recall with clipped iso-F1 curves). */
export function renderPrecisionRecallChart(input: PrecisionRecallChartInput): PrecisionRecallChartResult {
  const parsed = parsePrecisionRecallInput(input);
  const { results, field, bounds, primaryRecords, inViewportArms, nullMetricArms, outOfViewportArms } = parsed;
  const scene = buildPrPlotScene(primaryRecords, inViewportArms, bounds, parsed.fontSize);
  const copy = buildPrCopy({
    fieldDisplay: results.corpus.fieldLabels?.[field]?.[parsed.language] ?? field,
    estimator: results.corpus.primaryEstimator, partition: results.corpus.partition,
    goldenLabel: results.corpus.goldenLabel, campaignId: results.campaignId, bounds,
    customTitle: parsed.title, language: parsed.language,
    plottedCount: scene.plottedArms.length, nullCount: nullMetricArms.length, outCount: outOfViewportArms.length,
  });
  const totalWidth = scene.labelResult.totalWidth;
  const plotHeight = scene.labelResult.plotHeight;
  const legendTop = PR_DEFAULT_LAYOUT.mt + plotHeight + 72;
  const { legendXml, legendHeight, legendNotes } = renderPrLegend({
    ml: PR_DEFAULT_LAYOUT.ml, totalWidth, legendTop, primaryRecords, plottedArms: scene.plottedArms,
    nullMetricArms, outOfViewportArms, bounds, tieFootnotes: scene.labelResult.tieFootnotes,
    estimatorLabel: copy.estimatorLabel, partitionTag: copy.partitionTag,
    hasEffortPaths: scene.hasEffortPaths, isoCount: scene.isoCurves.length, language: parsed.language,
  });
  const height = legendTop + legendHeight;
  const axesXml = renderPrAxesAndIso({
    bounds, layout: PR_DEFAULT_LAYOUT, plotHeight, totalWidth, isoCurves: scene.isoCurves,
    title: copy.title, subtitle: copy.subtitle, xTitle: copy.xTitle, yTitle: copy.yTitle,
  });
  const slug = toFieldSlug(field);
  const svg = renderChartSvg({
    slug, chartKind: "pr", width: totalWidth, height, title: copy.title, description: copy.description,
    body: axesXml + scene.effortPathsXml + scene.markersXml + scene.labelResult.svg + legendXml,
  });
  return {
    svg, slug, field, estimator: results.corpus.primaryEstimator,
    width: Number(fmtSvgNum(totalWidth)), height: Number(fmtSvgNum(height)), plotHeight, bounds,
    isoCurves: scene.isoCurves, plottedArms: scene.plottedArms, nullMetricArms, outOfViewportArms,
    labelResult: scene.labelResult, legendFootnotes: scene.labelResult.tieFootnotes, legendNotes,
  };
}
