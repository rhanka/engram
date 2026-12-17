import { invalid, missing, refuse } from "../check-internal.js";
import type { PivotRelation, PivotViewEdge } from "../contract-fields.js";
import { NOTATION_TABLE } from "../notation-table.js";
import type { ApproximationKind, Refused } from "../port.js";
import type { XmlElement } from "../xml-read.js";
import type { By, Pair } from "./contracts.js";
import { erdAnchors, type RowSites } from "./erd-rows.js";
import { edgeLabel, type DrawingContext } from "./labels.js";
import { own } from "./own.js";
import { outOfScope, resolveSlot } from "./presets.js";
import { connectionSite, type Preset } from "./sites.js";
import { toEMU } from "./transform.js";
import { element as el } from "./xml.js";

export type NodeAnchor = Readonly<{
  entity: string; profile: string; id: number; preset: Preset; rows?: RowSites;
}>;
type Connector = {
  object: XmlElement; helpers: XmlElement[];
  waypoints: readonly Pair[]; style: string; approximations: ApproximationKind[];
};

const strokes: By<string> = { solid: "solid", dashed: "dash", dotted: "sysDot" };
const tips: By<string> = {
  none: "none", "dot-filled": "oval", "diamond-filled": "diamond", "diamond-hollow": "diamond",
  arrow: "triangle", "triangle-hollow": "triangle", "arrow-open": "arrow", "arrow-open-sm": "arrow",
  "arrow-half-open": "arrow", cardinality: "none",
};
// At the pinned vocabulary these fallbacks coincide with composition, flow/triggering or serving.
const collisions = new Set(["diamond-hollow", "triangle-hollow", "arrow-half-open"]);
function tip(value: string): By<string> {
  const type = tips[value]!;
  return value === "arrow-open-sm" ? { type, w: "sm", len: "sm" } : { type };
}

function transform([x, y]: Pair, [tx, ty]: Pair): XmlElement {
  return el("a:xfrm", { flipH: Number(tx < x), flipV: Number(ty < y) }, [
    el("a:off", { x: Math.min(x, tx), y: Math.min(y, ty) }),
    el("a:ext", { cx: Math.abs(tx - x), cy: Math.abs(ty - y) }),
  ]);
}

export function connector(
  ctx: DrawingContext, edge: PivotViewEdge, key: string, relation: PivotRelation, nodes: ReadonlyMap<string, NodeAnchor>,
): Connector | Refused {
  const { page, ids, style } = ctx;
  const { occurrence } = edge;
  const row = NOTATION_TABLE.rows.find(r => r.profile === relation.profile && r.type === relation.type);
  if (!row || !("encoding" in row) || row.encoding !== "arrow") {
    return outOfScope(occurrence, "explicit edge has no drawable arrow");
  }
  const id = own(ids.primary, key);
  if (!ctx.reserve(id)) return refuse([invalid(occurrence, "expected a unique connector ID")]);

  // The map contains only shapes already emitted on this slide. Binding IDs alone cannot prove locality.
  const sides = own(page.sides, occurrence);
  function endpoint(role: "source" | "target") {
    const view = edge.ends.find(e => e.role === role);
    const model = relation.ends.find(e => e.role === role);
    const node = view && nodes.get(view.occurrence);
    const side = own(sides, role);
    if (!node || !model || model.entity !== node.entity || relation.profile !== node.profile || !side) return;
    if (model.part !== undefined && !node.rows) return;
    const idx = connectionSite(node.preset, side);
    if (!Number.isInteger(idx)) return;
    return { id: node.id, idx, side, rows: node.rows };
  }
  const source = endpoint("source"), target = endpoint("target");
  if (!source || !target) return outOfScope(occurrence, "edge needs two matching local roles and sides");
  const start = resolveSlot(row.startEnd, relation.attributes);
  const end = resolveSlot(row.endEnd, relation.attributes);
  const dash = strokes[row.strokeStyle];
  if (!dash || !tips[start] || !tips[end]) return outOfScope(occurrence, "unsupported line notation");
  const anchors = start === "cardinality" && end === "cardinality"
    ? erdAnchors(ctx, occurrence, key, relation, source, target)
    : { source, target, markers: [] };
  if ("status" in anchors) return anchors;

  const route = own(page.geometry.routes, occurrence);
  if (!Array.isArray(route)) return refuse([missing(`routes.${occurrence}`, "connector needs a route")]);
  const converted = toEMU(ctx.forward, { edge: { waypoints: route.map(({ x, y }): Pair => [x, y]) } });
  if (converted.status !== "ok") return converted;
  const path = converted.writtenEMU.edge!;
  if (!("waypoints" in path)) return refuse([invalid(occurrence, "expected connector waypoints")]);
  const first = path.waypoints[0]!, last = path.waypoints.at(-1)!;
  if (first[0] === last[0] && first[1] === last[1]) return outOfScope(occurrence, "straight connector has no extent");

  const approximations: ApproximationKind[] = [];
  const compensate = collisions.has(start) || collisions.has(end);
  if (compensate) approximations.push("end-approximated", "notation-collision");
  if (route.length > 2) approximations.push("route-approximated");
  const label = edgeLabel(ctx, occurrence, key, relation.name, compensate ? row.label[style.locale] : undefined);
  if ("status" in label) return label;

  const head = tip(start), tail = tip(end);
  const object = el("p:cxnSp", {}, [
    el("p:nvCxnSpPr", {}, [
      el("p:cNvPr", { id, name: `engram-${key}`, descr: `[engram:${key}]` }),
      el("p:cNvCxnSpPr", {}, [
        el("a:stCxn", { id: anchors.source.id, idx: anchors.source.idx }),
        el("a:endCxn", { id: anchors.target.id, idx: anchors.target.idx }),
      ]), el("p:nvPr"),
    ]),
    el("p:spPr", {}, [
      transform(first, last), el("a:prstGeom", { prst: "straightConnector1" }, [el("a:avLst")]),
      el("a:ln", { w: 12700 }, [
        el("a:solidFill", {}, [el("a:schemeClr", { val: "dk2" })]),
        el("a:prstDash", { val: dash }), el("a:headEnd", head), el("a:tailEnd", tail),
      ]),
    ]),
  ]);
  return {
    object, helpers: [...anchors.markers, ...label], waypoints: [first, last],
    style: JSON.stringify([dash, head, tail]), approximations,
  };
}
