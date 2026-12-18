import { refuse } from "../check-internal.js";
import type { CheckedComposition } from "../composition-read.js";
import { compareCodePoints } from "../order.js";
import type { Refused } from "../port.js";
import type { CheckedRequest } from "../request-deck.js";
import type { Diagram, Pptx } from "./contracts.js";
import { isNarrativeFrame, layout, sizeEMU } from "./layout.js";
import { plan } from "./plan-composition.js";
import type { Project } from "./read-custom.js";
import type { ThemeRegistry } from "./theme-profile.js";
import { makeDeckAdapter, type ReadVariantShapes } from "./variant.js";

type CheckedDeck = Extract<CheckedRequest, { composition: CheckedComposition }>;

function sectionFailure(id: string, failure: Refused): Refused {
  const prefix = "diagrams." + id;
  return refuse(failure.diagnostics.map(d => ({
    ...d, path: d.path ? prefix + "." + d.path : prefix,
  })));
}

/** The dispatcher supplies the detached request and E5 result from the same checkRequest walk. */
export function makeDeckRequest(
  project: Project, readVariantShapes: ReadVariantShapes, registry: ThemeRegistry, encode: Pptx["encode"],
) {
  return function exportDeck({ request, composition }: CheckedDeck): ReturnType<Pptx["encode"]> {
    const { themePin, locale, diagrams } = request;
    const { style, variant } = makeDeckAdapter(project, readVariantShapes, registry, themePin, sizeEMU, locale);
    if ("status" in style) return style;

    const ids = Object.keys(diagrams).sort(compareCodePoints);
    for (const id of ids) {
      if (isNarrativeFrame(diagrams[id]!.frame)) return refuse([{
        kind: "refused", code: "codec-frame-unsupported", path: `diagrams.${id}.frame`,
        message: "diagram frame collides with a narrative block kind",
      }]);
    }
    const slides = plan(composition, layout(style));
    if ("status" in slides) return slides;

    const prepared = new Map<string, Diagram>();
    for (const id of ids) {
      const diagram = variant(diagrams[id]!);
      if ("status" in diagram) return sectionFailure(id, diagram);
      prepared.set(id, diagram);
    }
    return encode(slides, prepared, style, request.strict ?? false, request.state);
  };
}
