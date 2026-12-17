import { invalid, refuse } from "../check-internal.js";
import { PLACEMENT_CODE_KINDS, type PlacementRefusal } from "../placement-codes.js";
import type { CodecDiagnostic, Refused } from "../port.js";
import type { XmlElement } from "../xml-read.js";
import { attach } from "./carriers.js";
import type { Bindings, Diagram, Part, Plan, SectionRecord, Slide, Slot, Style, TextBox } from "./contracts.js";
import { render } from "./shapes.js";
import { textShape } from "./text.js";

// Placement-only codes cannot cross the port boundary. Retain the original path and code in the diagnostic.
function portDiagnostic(d: CodecDiagnostic | PlacementRefusal): CodecDiagnostic {
  return isPlacementRefusal(d) ? invalid(d.path, d.code + ": " + d.message) : d;
}

function isPlacementRefusal(d: CodecDiagnostic | PlacementRefusal): d is PlacementRefusal {
  return Object.hasOwn(PLACEMENT_CODE_KINDS, d.code);
}

/** Ranges address original runs. Table rows are already selected by the plan. */
export function* fragments(page: Plan[number]): Generator<TextBox | Slot> {
  if (page.title) yield page.title;
  for (const fragment of page.fragments) {
    if (fragment.kind === "table") {
      yield* fragment.headers;
      for (const row of fragment.rows) yield* row;
    } else {
      if (fragment.kind === "list-item" && fragment.marker && fragment.range[0] === 0) yield fragment.marker;
      yield fragment;
    }
  }
}

export type SlideItem = Slot | Readonly<{ text: TextBox; id: number }>;
export type SlidePlan = Readonly<{ slideId: number; items: readonly SlideItem[] }>;

export function drawSlide(
  page: SlidePlan, bindings: ReadonlyMap<string, Bindings>, diagrams: ReadonlyMap<string, Diagram>, style: Style,
): { readonly status: "ok"; readonly slide: Slide; readonly records: readonly SectionRecord[] } | Refused {
  const objects: XmlElement[] = [], tagParts: Part[] = [], records: SectionRecord[] = [];
  for (const item of page.items) {
    if ("text" in item) {
      const { text, id } = item;
      const result = textShape(text, { ...text.metrics, boxEMU: text.boxEMU }, id, `deck-${id}`);
      if (result.status !== "ok") return result;
      objects.push(result.object);
      continue;
    }
    const binding = bindings.get(item.sectionId)!;
    const diagram = diagrams.get(item.sectionId)!;
    const drawing = render(item, diagram, binding.ids, style);
    if ("status" in drawing) return refuse(drawing.diagnostics.map(portDiagnostic));
    const tagged = attach(drawing, binding, diagram);
    if ("status" in tagged) return tagged;
    for (const object of tagged.objects) objects.push(object);
    for (const part of tagged.tagParts) tagParts.push(part);
    records.push(tagged.record);
  }
  return { status: "ok", slide: { id: page.slideId, objects, tagParts }, records };
}
