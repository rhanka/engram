import { eaDiagrams } from "./xmi-ea-admit.js";
import { projectEaViews } from "./xmi-ea-views.js";
// M3 — ArchiMate diagrams of an admitted XMI 2.5.1 file, keyed by occurrence.
import type { CodecDiagnostic } from "../port.js";
import type { XmlElement } from "../xml-read.js";
import type { Placement } from "../port-change.js";
import type { PivotView, PivotViewEdge, PivotViewNode } from "../contract-fields.js";
import { invalid } from "../check-internal.js";
import { SPARX_GEOM_FRAME, sealViewPlacements, type SparxViewPlacements } from "../sparx-geom.js";
import {
  parseXmiGeometry, pickOccurrence, resolveNestingParents, viewAttr, viewKids,
  type DrawnNode, type ViewRelationRef,
} from "./xmi-map-archi-views-helpers.js";

export type XmiViewRelationFact = ViewRelationRef;
export interface XmiViewInput {
  readonly root: XmlElement; readonly entityOf: ReadonlyMap<string, string>; readonly relationOf: ReadonlyMap<string, string>;
  readonly relations: readonly XmiViewRelationFact[];
}
export interface XmiViewDiagram { readonly view: string; readonly element: XmlElement; readonly ref: string }
export interface XmiViewProjection {
  readonly views: readonly PivotView[]; readonly placements: readonly SparxViewPlacements[];
  readonly diagrams: readonly XmiViewDiagram[]; readonly routing: Readonly<Record<string, string>>;
}

export function projectXmiViews(input: XmiViewInput, diagnostics: CodecDiagnostic[]): XmiViewProjection {
  if (eaDiagrams(input.root).length) return projectEaViews(input, diagnostics);
  const views: PivotView[] = [], placements: SparxViewPlacements[] = [], diagrams: XmiViewDiagram[] = [], routing: Record<string, string> = {};
  let index = 0;
  for (const extension of viewKids(input.root, "Extension")) for (const container of viewKids(extension, "diagrams")) for (const diagram of viewKids(container, "diagram")) {
    const view = `view/${index}`, ref = `extension/diagrams/diagram[${index}]`; index += 1;
    diagrams.push({ view, element: diagram, ref });
    const items: { el: XmlElement; path: string; subject: string }[] = [];
    viewKids(diagram, "elements").forEach((elements) => viewKids(elements, "element").forEach((el, position) => {
      const path = `${ref}/elements/element[${position}]`, subject = (viewAttr(el, "subject") ?? "").trim();
      if (subject === "") diagnostics.push(invalid(path, "diagram occurrence requires a non-blank subject"));
      else items.push({ el, path, subject });
    }));
    const nodes: { occurrence: string; entity: string }[] = [], drawn = new Map<string, DrawnNode[]>(), geometry = new Map<string, Placement>();
    const place = (item: { el: XmlElement; path: string }, occurrence: string, expectKind: "box" | "waypoints"): Placement | undefined => {
      const parsed = parseXmiGeometry(viewAttr(item.el, "geometry"));
      if (parsed === null) { diagnostics.push(invalid(item.path, "geometry is neither a Left/Top/Right/Bottom box nor an EDGE= route")); return undefined }
      if (parsed === undefined) return undefined;
      if (expectKind === "box" && !("box" in parsed.placement)) { diagnostics.push(invalid(item.path, "node occurrence requires box geometry")); return undefined }
      if (expectKind === "waypoints" && !("waypoints" in parsed.placement)) { diagnostics.push(invalid(item.path, "connector occurrence requires EDGE= route geometry")); return undefined }
      geometry.set(occurrence, parsed.placement);
      if (parsed.routingStyle !== undefined) routing[occurrence] = parsed.routingStyle;
      return parsed.placement;
    };
    let count = 0;
    const occurrence = (): string => `occ/${view}/${count++}`;
    for (const item of items) {
      const entity = input.entityOf.get(item.subject); if (entity === undefined) continue;
      const key = occurrence(), placed = place(item, key, "box"), list = drawn.get(entity) ?? [];
      list.push({ occurrence: key, ...(placed && "box" in placed ? { box: placed.box } : {}) });
      drawn.set(entity, list); nodes.push({ occurrence: key, entity });
    }
    const edges: PivotViewEdge[] = [];
    for (const item of items) {
      const relation = input.relationOf.get(item.subject); if (relation === undefined) continue;
      const fact = input.relations.find((one) => one.key === relation), key = occurrence(), placed = place(item, key, "waypoints");
      const pts = placed && "waypoints" in placed ? placed.waypoints : undefined;
      const srcCands = fact ? drawn.get(fact.ends[0]) ?? [] : [], tgtCands = fact ? drawn.get(fact.ends[1]) ?? [] : [];
      if (fact === undefined || srcCands.length === 0 || tgtCands.length === 0) { diagnostics.push(invalid(item.path, "connector occurrence is not drawn between occurrences of both ends")); continue }
      const source = pickOccurrence(srcCands, pts?.[0]), target = pickOccurrence(tgtCands, pts?.[pts.length - 1]);
      if (source === undefined || target === undefined) { diagnostics.push(invalid(item.path, "connector occurrence endpoint is ambiguous across repeated placements")); continue }
      edges.push({ occurrence: key, relation, ends: [{ role: "source", occurrence: source }, { role: "target", occurrence: target }] });
    }
    for (const item of items) if (!input.entityOf.has(item.subject) && !input.relationOf.has(item.subject)) diagnostics.push(invalid(item.path, `diagram occurrence names no admitted subject: ${item.subject}`));
    const parents = resolveNestingParents(input.relations, drawn, edges, ref, diagnostics);
    const rows = nodes.map((one) => Object.freeze({ ...one, ...(parents.get(one.occurrence) ?? {}) }) as PivotViewNode);
    views.push(Object.freeze({ view, name: viewAttr(diagram, "name") ?? "", kind: viewAttr(diagram, "type") ?? "ArchiMate", nodes: Object.freeze(rows), edges: Object.freeze(edges) }));
    if (geometry.size > 0) {
      const sealed = sealViewPlacements({ view, frame: SPARX_GEOM_FRAME, placements: Object.fromEntries(geometry) });
      if (sealed.status === "ok") placements.push(sealed.viewPlacements); else diagnostics.push(...sealed.diagnostics);
    }
  }
  return { views, placements, diagrams, routing: Object.freeze(routing) };
}
