// M3 — ArchiMate diagrams of an admitted XMI 2.5.1 file, keyed by occurrence.
// A diagram element is an occurrence of the model subject it names: a node
// occurrence for an element, a connector occurrence for a relation, so one
// element drawn twice gives one pivot element and two occurrences. Geometry is
// parsed from the frozen EA spelling (`Left=…;Top=…;Right=…;Bottom=…;` for a
// box, `EDGE=<style>$x:y$x:y…` for a routed connector) and sealed by SH3 as an
// occurrence-keyed `Placement`: the pivot placement projection belongs to IP3,
// so this module never writes a pivot geometry facet. A containment relation of
// the frozen nesting table gives the child occurrence its parent and its
// `nestedBy` row, in the table's direction; ends and parent rows bind to the
// first occurrence that draws a subject, so one subject keeps one tree. A
// connector drawn between two ends that the view does not draw refuses rather
// than inventing an end.
import type { CodecDiagnostic } from "../port.js";
import type { XmlElement } from "../xml-read.js";
import type { Placement } from "../port-change.js";
import type { PivotView, PivotViewEdge, PivotViewNode } from "../contract-fields.js";
import { invalid } from "../check-internal.js";
import { nestingRuleFor } from "../nesting-codes.js";
import { SPARX_GEOM_FRAME, sealViewPlacements, type SparxViewPlacements } from "../sparx-geom.js";
import { attrKey, localNameOf } from "./xmi-admit-metadata.js";

export interface XmiViewRelationFact { readonly key: string; readonly type: string; readonly ends: readonly [string, string] }
export interface XmiViewInput {
  readonly root: XmlElement; readonly entityOf: ReadonlyMap<string, string>; readonly relationOf: ReadonlyMap<string, string>;
  readonly relations: readonly XmiViewRelationFact[];
}
/** A diagram the projection consumed, with the path its metadata ref names. */
export interface XmiViewDiagram { readonly view: string; readonly element: XmlElement; readonly ref: string }
export interface XmiViewProjection {
  readonly views: readonly PivotView[]; readonly placements: readonly SparxViewPlacements[]; readonly diagrams: readonly XmiViewDiagram[];
}

const NUMBER = /^-?\d+(?:\.\d+)?$/;
const attr = (el: XmlElement | undefined, key: string): string | undefined => el?.attributes.find((one) => attrKey(one) === key)?.value;
const kids = (el: XmlElement, local: string): XmlElement[] => el.children.filter((one): one is XmlElement => typeof one !== "string" && localNameOf(one.name) === local);
const point = (token: string): readonly [number, number] | undefined => {
  const [x = "", y = ""] = token.split(":");
  return NUMBER.test(x.trim()) && NUMBER.test(y.trim()) ? [Number(x), Number(y)] as const : undefined;
};
/** `null` is a malformed geometry; `undefined` is no geometry at all. */
function parseGeometry(value: string | undefined): Placement | null | undefined {
  const text = (value ?? "").trim();
  if (text === "") return undefined;
  if (text.startsWith("EDGE=")) {
    const points = text.slice(5).split("$").slice(1).map(point);
    if (points.some((one) => one === undefined)) return null;
    return points.length < 2 ? null : { waypoints: points as readonly (readonly [number, number])[] };
  }
  const box: Record<string, number> = {};
  for (const pair of text.split(";")) { const [name, number] = pair.split("="); if (name === undefined || number === undefined || !NUMBER.test(number.trim())) continue; box[name.trim().toLowerCase()] = Number(number) }
  const left = box.left, top = box.top, right = box.right, bottom = box.bottom;
  return left === undefined || top === undefined || right === undefined || bottom === undefined ? null : { box: [left, top, right - left, bottom - top] as const };
}

export function projectXmiViews(input: XmiViewInput, diagnostics: CodecDiagnostic[]): XmiViewProjection {
  const views: PivotView[] = [], placements: SparxViewPlacements[] = [], diagrams: XmiViewDiagram[] = [];
  let index = 0;
  for (const extension of kids(input.root, "Extension")) for (const container of kids(extension, "diagrams")) for (const diagram of kids(container, "diagram")) {
    const view = `view/${index}`, ref = `extension/diagrams/diagram[${index}]`; index += 1;
    diagrams.push({ view, element: diagram, ref });
    const items: { el: XmlElement; path: string; subject: string }[] = [];
    kids(diagram, "elements").forEach((elements) => kids(elements, "element").forEach((el, position) => {
      const subject = (attr(el, "subject") ?? "").trim();
      if (subject !== "") items.push({ el, path: `${ref}/elements/element[${position}]`, subject });
    }));
    const nodes: { occurrence: string; entity: string }[] = [], drawn = new Map<string, string>(), geometry = new Map<string, Placement>();
    const place = (item: { el: XmlElement; path: string }, occurrence: string): void => {
      const placement = parseGeometry(attr(item.el, "geometry"));
      if (placement === null) diagnostics.push(invalid(item.path, "geometry is neither a Left/Top/Right/Bottom box nor an EDGE= route"));
      else if (placement !== undefined) geometry.set(occurrence, placement);
    };
    let count = 0;
    const occurrence = (): string => `occ/${view}/${count++}`;
    for (const item of items) {
      const entity = input.entityOf.get(item.subject); if (entity === undefined) continue;
      const key = occurrence(); nodes.push({ occurrence: key, entity }); if (!drawn.has(entity)) drawn.set(entity, key); place(item, key);
    }
    const edges: PivotViewEdge[] = [];
    for (const item of items) {
      const relation = input.relationOf.get(item.subject); if (relation === undefined) continue;
      const fact = input.relations.find((one) => one.key === relation);
      const source = fact === undefined ? undefined : drawn.get(fact.ends[0]), target = fact === undefined ? undefined : drawn.get(fact.ends[1]);
      if (fact === undefined || source === undefined || target === undefined) { diagnostics.push(invalid(item.path, "connector occurrence is not drawn between occurrences of both ends")); continue }
      const key = occurrence(); edges.push({ occurrence: key, relation, ends: [{ role: "source", occurrence: source }, { role: "target", occurrence: target }] }); place(item, key);
    }
    for (const item of items) if (!input.entityOf.has(item.subject) && !input.relationOf.has(item.subject)) diagnostics.push(invalid(item.path, `diagram occurrence names no admitted subject: ${item.subject}`));
    const parents = new Map<string, { parent: string; nestedBy: string }>();
    for (const fact of input.relations) {
      const rule = nestingRuleFor(fact.type); if (rule === undefined) continue;
      const container = drawn.get(fact.ends[rule.containerEnd]); if (container === undefined) continue;
      const child = drawn.get(fact.ends[rule.containerEnd === 0 ? 1 : 0]); if (child === undefined || parents.has(child)) continue;
      parents.set(child, { parent: container, nestedBy: fact.key });
    }
    const rows = nodes.map((one) => Object.freeze({ ...one, ...(parents.get(one.occurrence) ?? {}) }) as PivotViewNode);
    views.push(Object.freeze({ view, name: attr(diagram, "name") ?? "", kind: attr(diagram, "type") ?? "ArchiMate", nodes: Object.freeze(rows), edges: Object.freeze(edges) }));
    if (geometry.size > 0) {
      const sealed = sealViewPlacements({ view, frame: SPARX_GEOM_FRAME, placements: Object.fromEntries(geometry) });
      if (sealed.status === "ok") placements.push(sealed.viewPlacements); else diagnostics.push(...sealed.diagnostics);
    }
  }
  return { views, placements, diagrams };
}
