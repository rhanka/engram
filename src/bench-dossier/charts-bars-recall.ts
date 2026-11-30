import { fmtSvgNum, renderChartSvg, toFieldSlug } from "./svg-primitives.js";
import type { BarChartInput, RecallSortedChartResult } from "./charts-bars-types.js";
import { parseBarChartInput } from "./charts-bars-input.js";
import { buildRecallCopy } from "./charts-bars-copy.js";
import { renderBarAxes } from "./charts-bars-axes.js";
import { renderBarLegendShell } from "./charts-bars-legend.js";
import { collectRecallLegendItems } from "./charts-bars-swatches.js";
import { buildRecallPlotScene } from "./charts-bars-recall-scene.js";

/** Render deterministic Sentropic DS-token SVG for Chart 3 (recall-sorted with conditional whiskers). */
export function renderRecallSortedChart(input: BarChartInput): RecallSortedChartResult {
  const parsed = parseBarChartInput(input);
  const est = parsed.results.corpus.primaryEstimator;
  const scene = buildRecallPlotScene(parsed.primaryRecords, parsed.fontSize, est);
  const copy = buildRecallCopy({
    fieldDisplay: parsed.results.corpus.fieldLabels?.[parsed.field]?.[parsed.language] ?? parsed.field,
    estimator: est, partition: parsed.results.corpus.partition, goldenLabel: parsed.results.corpus.goldenLabel,
    campaignId: parsed.results.campaignId, customTitle: parsed.title, language: parsed.language,
    armCount: scene.plottedArms.length, whiskerCount: scene.whiskerCount,
    nullRecallCount: scene.nullRecallArms.length,
  });
  const items = collectRecallLegendItems(scene.plottedArms, copy.estimatorLabel, copy.partitionTag, parsed.language);
  const legendTop = scene.layout.mt + scene.layout.plotHeight + 66;
  const legend = renderBarLegendShell({
    ml: scene.layout.ml, totalWidth: scene.layout.totalWidth, legendTop,
    primaryRecords: parsed.primaryRecords, extraSwatches: items.swatches, legendNotes: items.legendNotes,
  });
  const height = legendTop + legend.legendHeight;
  const axesXml = renderBarAxes({
    layout: scene.layout, tickMode: "decimal", title: copy.title, subtitle: copy.subtitle, xTitle: copy.xTitle,
  });
  const slug = toFieldSlug(parsed.field);
  const svg = renderChartSvg({
    slug, chartKind: "recall", width: scene.layout.totalWidth, height, title: copy.title,
    description: copy.description, body: axesXml + scene.barsXml + legend.legendXml,
  });
  return {
    svg, slug, field: parsed.field, estimator: est, width: Number(fmtSvgNum(scene.layout.totalWidth)),
    height: Number(fmtSvgNum(height)), layout: scene.layout, plottedArms: scene.plottedArms,
    nullRecallArms: scene.nullRecallArms, whiskerCount: scene.whiskerCount, legendNotes: legend.legendNotes,
  };
}
