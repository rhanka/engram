import type { BenchResultRecord } from "./results-types.js";
import {
  buildShapeRegistry, renderGlyph, resolveArmColor, resolveRecordGlyphState, type GlyphShape, type GlyphState,
} from "./svg-primitives.js";
import { placeChartLabels, type LabelLayout, type LabelObstacleInput, type PlaceLabelsResult } from "./label-placer.js";
import { COST_DEFAULT_LAYOUT, COST_MARKER_SIZE, type F1CostBounds, type PlottedCostArm } from "./chart-cost-types.js";
import { createCostCoordinateMappers } from "./chart-cost-axes.js";
import { renderCostEffortSeries, renderSeatApiLinks } from "./chart-cost-series.js";
import { costLayerRank } from "./chart-cost-copy.js";

export interface CostPlotScene {
  readonly plottedArms: readonly PlottedCostArm[];
  readonly linkPathsXml: string;
  readonly effortPathsXml: string;
  readonly hasEffortPaths: boolean;
  readonly labelResult: PlaceLabelsResult;
  readonly markersXml: string;
}

/** Return marker clearance radius from COST_MARKER_SIZE (9 for outerRing, 7.5 for star, 6 otherwise). */
export const costMarkerClearanceRadius = (shape: GlyphShape, hasOuterRing: boolean): number =>
  (hasOuterRing ? 0.9 * COST_MARKER_SIZE : shape === "star" ? 0.75 * COST_MARKER_SIZE : 0.6 * COST_MARKER_SIZE);

function projectCostScene(
  registry: ReturnType<typeof buildShapeRegistry>, plottableArms: readonly BenchResultRecord[],
  bounds: F1CostBounds, fontSize: number, layout: LabelLayout,
) {
  const { mapX, mapY } = createCostCoordinateMappers(bounds, layout);
  const plottedArms: PlottedCostArm[] = plottableArms.map((record) => {
    const api = record.cost.apiEquivalentPerItem;
    const seat = record.cost.seatCostPerItem;
    const apiCost = typeof api === "number" && api > 0 ? api : null;
    const seatCost = typeof seat === "number" && seat > 0 ? seat : null;
    const apiX = apiCost !== null ? mapX(apiCost) : null;
    const seatX = seatCost !== null ? mapX(seatCost) : null;
    return {
      record, f1: record.f1!, apiCost, seatCost, anchor: apiX !== null ? "api" : "seat",
      apiX, seatX, x: apiX !== null ? apiX : seatX!, y: mapY(record.f1!),
      color: resolveArmColor(record.provider, record.isCascade), shape: registry.shapeFor(record),
      apiState: apiCost !== null ? resolveRecordGlyphState(record, { costMode: "api" }) : null,
      seatState: seatCost !== null
        ? resolveRecordGlyphState(record, { costMode: "seat", seatStatus: record.cost.seatStatus }) : null,
      effort: record.effort,
    };
  });
  const { linkPathsXml, linkSegments } = renderSeatApiLinks(plottedArms);
  const { effortPathsXml, effortSegments } = renderCostEffortSeries(plottedArms);
  const obstacles: LabelObstacleInput[] = plottedArms
    .filter((arm) => arm.anchor === "api" && arm.seatX !== null && arm.seatX !== arm.apiX)
    .map((arm) => ({
      x: arm.seatX!, y: arm.y, radius: costMarkerClearanceRadius(arm.shape, arm.record.isHighlighted),
    }));
  const labelResult = placeChartLabels({
    layout, fontSize, obstacles, segments: [...linkSegments, ...effortSegments],
    points: plottedArms.map((arm) => ({
      x: arm.x, y: arm.y, text: arm.record.modelLabel, color: arm.color, highlighted: arm.record.isHighlighted,
      radius: costMarkerClearanceRadius(
        arm.shape,
        arm.record.isHighlighted && (arm.anchor !== "api" || arm.record.incomplete || arm.seatX === arm.apiX),
      ),
      priority: arm.record.isHighlighted ? 2 : arm.record.isCascade ? 1 : 0,
    })),
  });
  return { plottedArms, linkPathsXml, effortPathsXml, hasEffortPaths: effortSegments.length > 0, labelResult };
}

/** Project arms, seat->API links, effort lines, markers and labels, scaling Y on column overflow. */
export function buildCostPlotScene(
  primaryRecords: readonly BenchResultRecord[],
  plottableArms: readonly BenchResultRecord[],
  bounds: F1CostBounds,
  fontSize: number,
): CostPlotScene {
  const registry = buildShapeRegistry(primaryRecords);
  let layout = COST_DEFAULT_LAYOUT;
  let projected = projectCostScene(registry, plottableArms, bounds, fontSize, layout);
  while (projected.labelResult.plotHeight > layout.baseIh) {
    layout = { ...layout, baseIh: projected.labelResult.plotHeight };
    projected = projectCostScene(registry, plottableArms, bounds, fontSize, layout);
  }
  type Drawable = { readonly rank: number; readonly kindRank: number; readonly idx: number; readonly svg: string };
  const drawables: Drawable[] = [];
  const pushMarker = (arm: PlottedCostArm, idx: number, cx: number, state: GlyphState, kr: number, outer: boolean) =>
    drawables.push({
      rank: costLayerRank(arm.record), kindRank: kr, idx,
      svg: renderGlyph({
        shape: arm.shape, state, color: arm.color, cx, cy: arm.y, size: COST_MARKER_SIZE, outerRing: outer,
      }),
    });
  projected.plottedArms.forEach((arm, idx) => {
    if (arm.seatX !== null) pushMarker(arm, idx, arm.seatX, arm.seatState!, 0, arm.record.isHighlighted);
    if (arm.apiX !== null) {
      pushMarker(arm, idx, arm.apiX, arm.apiState!, 1, arm.record.incomplete && arm.record.isHighlighted);
    }
  });
  drawables.sort((a, b) => (a.rank - b.rank) || (a.kindRank - b.kindRank) || (a.idx - b.idx));
  return { ...projected, markersXml: drawables.map((item) => item.svg).join("") };
}
