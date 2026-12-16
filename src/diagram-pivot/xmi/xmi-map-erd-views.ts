// M4 — ERD diagrams of an admitted XMI 2.5.1 file, reusing M3 occurrence,
// geometry, and routing projection without duplicating its rules.
import type { CodecDiagnostic } from "../port.js";
import type { PivotView } from "../contract-fields.js";
import { invalid, isRecord } from "../check-internal.js";
import { viewAttr } from "./xmi-map-archi-views-helpers.js";
import { projectXmiViews, type XmiViewInput, type XmiViewProjection } from "./xmi-map-archi-views.js";

export type { XmiViewDiagram, XmiViewInput, XmiViewProjection, XmiViewRelationFact } from "./xmi-map-archi-views.js";

export function projectXmiErdViews(input: XmiViewInput, diagnostics: CodecDiagnostic[]): XmiViewProjection {
  if (!isRecord(input) || !isRecord(input.root) || !Array.isArray(input.root.children)) {
    diagnostics.push(invalid("views", "ERD view input requires a valid XML root"));
    return { views: [], placements: [], diagrams: [], routing: Object.freeze({}) };
  }
  const projected = projectXmiViews(input, diagnostics);
  const views: PivotView[] = projected.views.map((view, idx) => {
    const diagram = projected.diagrams[idx];
    const explicitType = diagram ? viewAttr(diagram.element, "type") : undefined;
    if (explicitType !== undefined) return view;
    return Object.freeze({ ...view, kind: "ERD" });
  });
  return { views, placements: projected.placements, diagrams: projected.diagrams, routing: projected.routing };
}
