import type { BenchResultRecord } from "./results-types.js";
import {
  buildShapeRegistry, renderGlyph, resolveArmColor, resolveRecordGlyphState,
} from "./svg-primitives.js";
import { placeChartLabels, type LabelLayout, type PlaceLabelsResult } from "./label-placer.js";
import {
  PR_DEFAULT_LAYOUT, PR_MARKER_SIZE, type PlottedPrArm, type PrecisionRecallBounds,
} from "./chart-pr-types.js";
import { buildIsoF1Curves, createPrCoordinateMappers, type IsoF1Curve } from "./chart-pr-iso.js";
import { renderEffortSeries } from "./chart-pr-axes.js";
import { armLayerRank } from "./chart-pr-copy.js";

export * from "./chart-pr-copy.js";

export interface PrPlotScene {
  readonly isoCurves: readonly IsoF1Curve[];
  readonly plottedArms: readonly PlottedPrArm[];
  readonly effortPathsXml: string;
  readonly hasEffortPaths: boolean;
  readonly labelResult: PlaceLabelsResult;
  readonly markersXml: string;
}

/** Return per-arm clearance radius from PR_MARKER_SIZE (9 for outerRing, 7.5 for star, 6 otherwise). */
export const prArmClearanceRadius = (arm: PlottedPrArm): number =>
  (arm.record.incomplete && arm.record.isHighlighted ? 0.9 * PR_MARKER_SIZE
    : arm.shape === "star" ? 0.75 * PR_MARKER_SIZE : 0.6 * PR_MARKER_SIZE);

function projectPrScene(
  registry: ReturnType<typeof buildShapeRegistry>,
  inViewportArms: readonly BenchResultRecord[],
  bounds: PrecisionRecallBounds,
  fontSize: number,
  layout: LabelLayout,
) {
  const { mapX, mapY } = createPrCoordinateMappers(bounds, layout);
  const plottedArms: PlottedPrArm[] = inViewportArms.map((record) => ({
    record, recall: record.recall!, precision: record.precision!, f1: record.f1,
    x: mapX(record.recall!), y: mapY(record.precision!),
    color: resolveArmColor(record.provider, record.isCascade),
    shape: registry.shapeFor(record),
    state: resolveRecordGlyphState(record, { costMode: "api" }),
    effort: record.effort,
  }));
  const { effortPathsXml, effortSegments } = renderEffortSeries(plottedArms);
  const labelResult = placeChartLabels({
    layout, fontSize, segments: effortSegments,
    points: plottedArms.map((arm) => ({
      x: arm.x, y: arm.y, text: arm.record.modelLabel, color: arm.color, highlighted: arm.record.isHighlighted,
      radius: prArmClearanceRadius(arm), priority: arm.record.isHighlighted ? 2 : arm.record.isCascade ? 1 : 0,
    })),
  });
  return { plottedArms, effortPathsXml, hasEffortPaths: effortSegments.length > 0, labelResult };
}

/** Project arms, iso-F1 curves, effort polylines and labels, scaling Y when the label column grows plotHeight. */
export function buildPrPlotScene(
  primaryRecords: readonly BenchResultRecord[],
  inViewportArms: readonly BenchResultRecord[],
  bounds: PrecisionRecallBounds,
  fontSize: number,
): PrPlotScene {
  const registry = buildShapeRegistry(primaryRecords);
  let layout = PR_DEFAULT_LAYOUT;
  let projected = projectPrScene(registry, inViewportArms, bounds, fontSize, layout);
  while (projected.labelResult.plotHeight > layout.baseIh) {
    layout = { ...layout, baseIh: projected.labelResult.plotHeight };
    projected = projectPrScene(registry, inViewportArms, bounds, fontSize, layout);
  }
  const isoCurves = buildIsoF1Curves(bounds, layout);
  const { plottedArms, effortPathsXml, hasEffortPaths, labelResult } = projected;
  const markersXml = [...plottedArms]
    .map((arm, idx) => ({ arm, idx }))
    .sort((left, right) => armLayerRank(left.arm) - armLayerRank(right.arm) || left.idx - right.idx)
    .map(({ arm }) => renderGlyph({
      shape: arm.shape, state: arm.state, color: arm.color, cx: arm.x, cy: arm.y,
      size: PR_MARKER_SIZE, outerRing: arm.record.incomplete && arm.record.isHighlighted,
    })).join("");
  return { isoCurves, plottedArms, effortPathsXml, hasEffortPaths, labelResult, markersXml };
}
