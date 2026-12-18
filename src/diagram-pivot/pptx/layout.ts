import { deepFreeze } from "../check-internal.js";
import type { CompositionBlock, CompositionPage } from "../composition-read.js";
import type { By, Metrics, Style } from "./contracts.js";

const emu = 12700;
export const sizeEMU = Object.freeze({ width: 960 * emu, height: 540 * emu });

function box(x: number, y: number, width: number, height: number) {
  return { x: x * emu, y: y * emu, width: width * emu, height: height * emu };
}

type Narrative = Exclude<CompositionBlock["kind"], "diagram">;
const narrative = deepFreeze({
  heading: box(36, 18, 888, 60),
  paragraph: box(36, 90, 888, 100),
  list: box(36, 200, 888, 100),
  table: box(36, 310, 888, 120),
  references: box(36, 440, 888, 80),
} satisfies Record<Narrative, Metrics["boxEMU"]>);

// A diagram must never borrow the planner's key for a narrative block.
export function isNarrativeFrame(frame: string): boolean {
  return Object.hasOwn(narrative, frame);
}

export function layout({ theme }: Style): Record<CompositionPage["role"], By<Metrics>> {
  function body(boxEMU: Metrics["boxEMU"]): Metrics {
    return {
      boxEMU, typeface: theme.minorFont, knownFont: false, fontSizePt: 16, lineHeightPt: 20,
      maxLines: Math.floor(boxEMU.height / (20 * emu)),
    };
  }
  const heading: Metrics = {
    boxEMU: narrative.heading, typeface: theme.majorFont, knownFont: false,
    fontSizePt: 24, lineHeightPt: 30, maxLines: 2,
  };
  const text = {
    heading, paragraph: body(narrative.paragraph), list: body(narrative.list),
    table: body(narrative.table), references: body(narrative.references),
  };
  const diagram = {
    heading, paragraph: body(box(36, 90, 888, 48)),
    "slide-16:9": body(box(160, 150, 640, 360)),
  };
  return deepFreeze({
    title: text, stakes: text, question: text, diagram, outcome: text, trace: text, references: text,
  });
}
