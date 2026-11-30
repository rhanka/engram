import { fmtSvgNum, renderChartSvg, toFieldSlug } from "./svg-primitives.js";
import type { AcceptanceChartResult, BarChartInput } from "./charts-bars-types.js";
import { parseBarChartInput } from "./charts-bars-input.js";
import { buildAcceptanceCopy } from "./charts-bars-copy.js";
import { renderBarAxes } from "./charts-bars-axes.js";
import { renderBarLegendShell } from "./charts-bars-legend.js";
import { collectAcceptanceLegendItems } from "./charts-bars-acc-legend.js";
import { buildAcceptancePlotScene } from "./charts-bars-acceptance-scene.js";

/** Render deterministic Sentropic DS-token SVG for Chart 4 (acceptance with #509 and quote-drop gutter). */
export function renderAcceptanceChart(input: BarChartInput): AcceptanceChartResult {
  const parsed = parseBarChartInput(input, { requireCounts: true });
  const slug = toFieldSlug(parsed.field);
  const est = parsed.results.corpus.primaryEstimator;
  const ceiling = parsed.results.supportFloors.failureCeiling;
  const scene = buildAcceptancePlotScene(parsed.primaryRecords, slug, "acceptance", ceiling, parsed.fontSize);
  const copy = buildAcceptanceCopy({
    fieldDisplay: parsed.results.corpus.fieldLabels?.[parsed.field]?.[parsed.language] ?? parsed.field,
    estimator: est, partition: parsed.results.corpus.partition, goldenLabel: parsed.results.corpus.goldenLabel,
    campaignId: parsed.results.campaignId, customTitle: parsed.title, language: parsed.language,
    armCount: scene.plottedArms.length,
    insufficientTotal: Math.max(0, ...scene.plottedArms.map((arm) => arm.insufficient)),
    nulledTotal: scene.plottedArms.reduce((sum, arm) => sum + arm.unverifiedQuotesNulled, 0),
  });
  const items = collectAcceptanceLegendItems(
    scene.plottedArms, slug, "acceptance", ceiling, copy.estimatorLabel, copy.partitionTag, parsed.language,
  );
  const legendTop = scene.layout.mt + scene.layout.plotHeight + 66;
  const legend = renderBarLegendShell({
    ml: scene.layout.ml, totalWidth: scene.layout.totalWidth, legendTop,
    primaryRecords: parsed.primaryRecords, extraSwatches: items.swatches, legendNotes: items.legendNotes,
  });
  const height = legendTop + legend.legendHeight;
  const axesXml = renderBarAxes({
    layout: scene.layout, tickMode: "percent", title: copy.title, subtitle: copy.subtitle, xTitle: copy.xTitle,
  });
  const svg = renderChartSvg({
    slug, chartKind: "acceptance", width: scene.layout.totalWidth, height, title: copy.title,
    description: copy.description, body: axesXml + scene.barsXml + legend.legendXml,
  });
  return {
    svg, slug, field: parsed.field, estimator: est, failureCeiling: ceiling,
    width: Number(fmtSvgNum(scene.layout.totalWidth)), height: Number(fmtSvgNum(height)),
    layout: scene.layout, plottedArms: scene.plottedArms, legendNotes: legend.legendNotes,
  };
}
