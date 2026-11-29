import {
  effortProgressionRank, escapeXml, fmtSvgNum, normalizeModelFamilyKey, normalizeProviderKey, renderEffortPath,
} from "./svg-primitives.js";
import type { LabelSegmentInput } from "./label-placer.js";
import type { PlottedCostArm } from "./chart-cost-types.js";

/** Render horizontal seat -> API connector paths and obstacle segments for dual-cost arms. */
export function renderSeatApiLinks(plottedArms: readonly PlottedCostArm[]) {
  const linkPaths: string[] = [];
  const linkSegments: LabelSegmentInput[] = [];
  for (const arm of plottedArms) {
    if (arm.apiX === null || arm.seatX === null || arm.apiX === arm.seatX) continue;
    linkPaths.push(`<path d="M${fmtSvgNum(arm.seatX)} ${fmtSvgNum(arm.y)} L${fmtSvgNum(arm.apiX)} ${fmtSvgNum(arm.y)}"`
      + ` fill="none" stroke="${escapeXml(arm.color)}" stroke-width="1.5" opacity="0.75"/>`);
    linkSegments.push({ x1: arm.seatX, y1: arm.y, x2: arm.apiX, y2: arm.y });
  }
  return { linkPathsXml: linkPaths.join(""), linkSegments } as const;
}

/** Render dashed effort polylines separately on API and seat cost series for completed non-cascade families. */
export function renderCostEffortSeries(plottedArms: readonly PlottedCostArm[]) {
  const effortPaths: string[] = [];
  const effortSegments: LabelSegmentInput[] = [];
  for (const kind of ["api", "seat"] as const) {
    const groups = new Map<string, { x: number; y: number; effort: PlottedCostArm["effort"]; color: string }[]>();
    for (const arm of plottedArms) {
      const px = kind === "api" ? arm.apiX : arm.seatX;
      if (px === null || arm.record.incomplete || arm.record.isCascade || arm.effort === "cascade") continue;
      const key = `${normalizeProviderKey(arm.record.provider)}\0${normalizeModelFamilyKey(arm.record.model)}`;
      groups.set(key, [...(groups.get(key) ?? []), { x: px, y: arm.y, effort: arm.effort, color: arm.color }]);
    }
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      const sorted = [...group].sort((a, b) => effortProgressionRank(a.effort) - effortProgressionRank(b.effort));
      effortPaths.push(renderEffortPath(sorted.map(({ x, y, effort }) => ({ x, y, effort })), sorted[0]!.color));
      for (let i = 1; i < sorted.length; i++) {
        effortSegments.push({ x1: sorted[i - 1]!.x, y1: sorted[i - 1]!.y, x2: sorted[i]!.x, y2: sorted[i]!.y });
      }
    }
  }
  return { effortPathsXml: effortPaths.join(""), effortSegments } as const;
}
