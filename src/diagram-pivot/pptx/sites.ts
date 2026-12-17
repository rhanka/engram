import type { Side } from "./contracts.js";

// DrawingML presetShapeDefinitions, zero-based a:cxnLst positions.
// The diagonal sites on eight-site presets separate successive cardinal sites.
const cardinal = { top: 0, left: 1, bottom: 2, right: 3 };
const withDiagonals = { top: 0, left: 2, bottom: 4, right: 6 };

const sites = {
  rect: cardinal,
  roundRect: cardinal,
  foldedCorner: cardinal,
  octagon: withDiagonals,
  flowChartDocument: cardinal,
  cube: cardinal,
  ellipse: withDiagonals,
} as const;

export type Preset = keyof typeof sites;

export function connectionSite(preset: Preset, side: Side): number {
  return sites[preset][side];
}
