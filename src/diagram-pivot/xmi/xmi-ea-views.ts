import type { CodecDiagnostic } from "../port.js";
import { invalid } from "../check-internal.js";
import type { XmlElement } from "../xml-read.js";
import { sealViewPlacements, SPARX_GEOM_FRAME, type Placement, type SparxViewPlacements } from "../sparx-geom.js";
import type { PivotView, PivotViewEdge, PivotViewNode } from "../contract-fields.js";
import { eaDiagrams } from "./xmi-ea-admit.js";
import { isEaShape } from "./xmi-map-shared.js";
import { attr, kids } from "./xmi-map-metadata-helpers.js";
import type { XmiViewInput, XmiViewProjection, XmiViewDiagram } from "./xmi-map-archi-views.js";

const id = (el: XmlElement) => attr(el, "xmi:id")!;
const coord = (el: XmlElement, key: string) => Number(attr(el, key)?.trim() || NaN);
const box = (el: XmlElement): Placement => ({ box: [coord(el, "x"), coord(el, "y"), coord(el, "width"), coord(el, "height")] });
export const diagramSheets = (root: XmlElement) => kids(root, "Extension").flatMap(e => kids(e, "diagrams").flatMap(d => kids(d, "diagram")));
export const sheetFor = (sheets: XmlElement[], di: XmlElement) => sheets.find(s => id(s) === id(di)) ?? sheets.find(s => id(s) === attr(di, "modelElement"));
export const drawnItems = (sheet: XmlElement) => kids(sheet, "elements").flatMap(e => kids(e, "element"));
interface Drawing {
  el: XmlElement; item: XmlElement; subject: string; occurrence: string;
}
const styleValue = (item: XmlElement, key: string) =>
  attr(item, "style")?.split(";").find(pair => pair.startsWith(key + "="))?.slice(key.length + 1);

// Index the entire diagram before resolving any edges. A connector's model
// idref alone cannot distinguish two drawings of the same subject.
function edgeResolver(drawings: Drawing[], diags: CodecDiagnostic[]) {
  const shapes = new Map<string, Drawing>(), byModel = new Map<string, Drawing[]>();
  for (const d of drawings) {
    if (!isEaShape(d.el)) continue;
    shapes.set(id(d.el), d);
    const list = byModel.get(d.subject) ?? [];
    list.push(d);
    byModel.set(d.subject, list);
  }
  return (edge: Drawing, role: "source" | "target", connector: XmlElement | undefined, duid: string | undefined) => {
    const ref = attr(edge.el, role)!;
    const direct = shapes.get(ref);
    if (direct) return direct;
    const candidates = byModel.get(ref) ?? [];
    if (candidates.length === 1) return candidates[0]!;
    const hint = connector && attr(kids(connector, role)[0], "xmi:idref")?.trim();
    const matches = candidates.filter(d =>
      (!hint || hint === ref || hint === id(d.el)) &&
      (!duid || duid === (attr(d.item, "DUID") ?? styleValue(d.item, "DUID"))));
    if (matches.length === 1) return matches[0]!;
    const path = edge.occurrence + "/@" + role;
    diags.push(matches.length
      ? { kind: "refused", code: "codec-occurrence-repeated", path, message: "ambiguous UMLDI edge end in this diagram" }
      : { kind: "refused", code: "codec-occurrence-unresolved", path, message: "no matching UMLDI shape in this diagram" });
    return undefined;
  };
}

// UMLDI gives absolute points, including both endpoints. EA stores offsets
// and a separate path of manual bends. Keep distinct coordinate sets distinct.
export function projectEaViews(input: XmiViewInput, diags: CodecDiagnostic[]): XmiViewProjection {
  const views: PivotView[] = [], placements: SparxViewPlacements[] = [], diagrams: XmiViewDiagram[] = [], routing: Record<string, string> = {};
  const sheets = diagramSheets(input.root);
  const connectors = kids(input.root, "Extension").flatMap(e => kids(e, "connectors").flatMap(c => kids(c, "connector")));
  eaDiagrams(input.root).forEach((di, index) => {
    const view = "view/" + index, ref = "umldi:Diagram/" + index, geometry: Record<string, Placement> = {};
    const sheet = sheetFor(sheets, di);
    if (!sheet) { diags.push(invalid(ref, "UMLDI diagram has no EA diagram")); return; }
    const remaining = drawnItems(sheet), props = kids(sheet, "properties")[0];
    const nodes: PivotViewNode[] = [], edges: PivotViewEdge[] = [];
    const drawings: Drawing[] = [];
    for (const [i, el] of kids(di, "ownedElement").entries()) {
      const occurrence = "occ/" + view + "/" + i, subject = attr(el, "modelElement")!;
      const at = remaining.findIndex(e => attr(e, "subject") === subject);
      if (at < 0) { diags.push(invalid(occurrence, "missing EA occurrence for UMLDI subject")); continue; }
      drawings.push({ el, occurrence, subject, item: remaining.splice(at, 1)[0]! });
    }
    const resolve = edgeResolver(drawings, diags);
    for (const drawing of drawings) {
      const { el, occurrence, subject, item } = drawing, entity = input.entityOf.get(subject);
      const packed = new Map((attr(item, "geometry") ?? "").split(";").map(pair => [pair.split("=")[0]!, pair.slice(pair.indexOf("=") + 1)]));
      const field = (key: string) => attr(item, key) ?? packed.get(key);
      for (const [k, v] of packed) if (field(k) !== v) diags.push(invalid(occurrence, "contradictory EA geometry fields"));
      kids(el, "ownedElement").forEach((label, n) => {
        if (kids(label, "bounds").length > 1) diags.push(invalid(occurrence, "duplicate label bounds"));
        for (const bounds of kids(label, "bounds")) geometry[occurrence + "/label/" + n] = box(bounds);
      });
      if (entity) {
        nodes.push({ entity, occurrence });
        const bounds = kids(el, "bounds")[0];
        if (kids(el, "bounds").length !== 1 || kids(el, "waypoint").length) { diags.push(invalid(occurrence, "UMLDI shape needs bounds")); continue; }
        geometry[occurrence] = box(bounds!);
        const [l, t, r, b] = ["Left", "Top", "Right", "Bottom"].map(k => Number(field(k) || NaN)) as [number, number, number, number];
        const ea = { box: [l, t, r - l, b - t] as const };
        if (JSON.stringify(ea) !== JSON.stringify(geometry[occurrence])) geometry[occurrence + "/ea"] = ea;
      } else {
        const relation = input.relationOf.get(subject), fact = input.relations.find(r => r.key === relation);
        const connector = connectors.find(c => attr(c, "xmi:idref") === subject);
        const source = resolve(drawing, "source", connector, field("SOID") ?? styleValue(item, "SOID"));
        const target = resolve(drawing, "target", connector, field("EOID") ?? styleValue(item, "EOID"));
        if (!source || !target) continue;
        if (!fact || kids(el, "bounds").length || input.entityOf.get(source.subject) !== fact.ends[0] || input.entityOf.get(target.subject) !== fact.ends[1]) {
          diags.push(invalid(occurrence, "UMLDI edge does not connect the projected ends")); continue;
        }
        edges.push({ occurrence, relation: fact.key, ends: [
          { role: "source", occurrence: source.occurrence }, { role: "target", occurrence: target.occurrence },
        ] });
        const waypoints = kids(el, "waypoint").map(p => [coord(p, "x"), coord(p, "y")] as const);
        geometry[occurrence] = { waypoints };
        const mode = connector && attr(kids(connector, "appearance")[0], "linemode");
        const path = field("Path") ?? "";
        const bends = path.split(/[$|]/).filter(Boolean).map(pair => pair.split(/[:,]/).map(Number) as [number, number]);
        if (bends.length && JSON.stringify(bends) !== JSON.stringify(waypoints.slice(1, -1))) {
          geometry[occurrence + "/ea"] = { waypoints: [waypoints[0]!, ...bends, waypoints[waypoints.length - 1]!] };
        }
        routing[occurrence] = JSON.stringify({ mode, path, offsets: ["SX", "SY", "EX", "EY"].map(k => field(k)) });
      }
    }
    if (remaining.length) diags.push(invalid(ref, "EA diagram has unmatched occurrences"));
    diagrams.push({ element: sheet, view, ref });
    views.push({ view, name: attr(props, "name") ?? "", kind: attr(props, "type") ?? "", nodes, edges });
    const sealed = sealViewPlacements({ view, frame: SPARX_GEOM_FRAME, placements: geometry });
    if (sealed.status === "ok") placements.push(sealed.viewPlacements);
    else diags.push(...sealed.diagnostics);
  });
  return { views, placements, diagrams, routing };
}
