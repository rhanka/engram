import { canonicalBytes, digestOfPreimage } from "../../ontology-guardian/canonical.js";
import type { PivotPoint, PivotView } from "../contract-fields.js";
import type { ThemePin } from "../port.js";
import type { By, Placed, Rect, Side } from "./contracts.js";
import contract from "./diagram-shapes.v1.json" with { type: "json" };

type Edge = { relation: string; source: string; target: string };
export interface ShapesBody {
  placement: Omit<Placed, "pivot" | "erd">;
  contentBounds: Rect;
  source: object;
  nodes: By<object>;
  edges: By<Edge>;
  themePin?: ThemePin;
}

export class InvalidShapes extends Error {}
export function check(ok: unknown, path: string): asserts ok {
  if (!ok) throw new InvalidShapes(path);
}

const place = "shapes.body.placement", geometry = place + ".geometry";
const { grid, padding } = contract.rules;
export const same = (a: unknown, b: unknown) => canonicalBytes(a) === canonicalBytes(b);

function frame({ x, y, width, height }: Rect) {
  check([x, y, width, height].every(v => Number.isSafeInteger(v * grid)), "shapes.body.contentBounds");
  const n = Math.ceil(grid * Math.max((width + 2 * padding) / 16, (height + 2 * padding) / 9));
  const w = n * 16 / grid, h = n * 9 / grid;
  const left = x + (width - w) / 2, top = y + (height - h) / 2;
  check([left, top, left + w, top + h].every(v => Number.isSafeInteger(v * 2 * grid)), place + ".scene");
  return { x: left, y: top, width: w, height: h };
}

function coverage(map: object, ids: string[], path: string) {
  check(Object.keys(map).length === ids.length && ids.every(id => Object.hasOwn(map, id)), path);
}
function inside(b: Rect, p: PivotPoint) {
  return p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height;
}
function contains(b: Rect, r: Rect) {
  const x = r.x + r.width, y = r.y + r.height;
  return x > r.x && y > r.y && inside(b, r) && inside(b, { x, y });
}
function dock(b: Rect, p: PivotPoint, side: Side) {
  const boundary = { top: b.y, bottom: b.y + b.height, left: b.x, right: b.x + b.width };
  return inside(b, p) && boundary[side] === (side === "top" || side === "bottom" ? p.y : p.x);
}

export function checkGeometry(body: ShapesBody, view: PivotView, labels: string[]) {
  const { placement, contentBounds: bounds, edges } = body;
  const { scene, geometry: g, sides, viewId } = placement;
  check(same(scene, frame(bounds)), place + ".scene");
  check(g.view === viewId, geometry + ".view");
  const { digest, ...preimage } = g;
  check(digest === digestOfPreimage(preimage), geometry + ".digest");

  const nodes = Object.keys(body.nodes), links = Object.keys(edges);
  const zones = (view.zones ?? []).map(z => z.zone);
  coverage(g.boxes, nodes, geometry + ".boxes");
  coverage(g.routes, links, geometry + ".routes");
  coverage(sides, links, place + ".sides");
  if (zones.length) coverage(g.zoneBoxes ?? {}, zones, geometry + ".zoneBoxes");
  else check(g.zoneBoxes === undefined, geometry + ".zoneBoxes");
  coverage(g.labels ?? {}, labels, geometry + ".labels");
  coverage(g.provenance!, [...nodes, ...links, ...zones], geometry + ".provenance");
  // Request 0.2 has no independent preserved-geometry receipt. Do not trust self-issued author claims.
  for (const [id, value] of Object.entries(g.provenance!)) {
    check(value === "approximate", geometry + ".provenance." + id);
  }
  check(g.origin === "scene", geometry + ".origin");

  for (const key of ["boxes", "labels", "zoneBoxes"] as const) {
    for (const [id, box] of Object.entries(g[key] ?? {})) {
      check(contains(bounds, box), geometry + "." + key + "." + id);
    }
  }
  for (const { parent, occurrence } of view.nodes) {
    if (parent) check(contains(g.boxes[parent]!, g.boxes[occurrence]!), geometry + ".boxes." + occurrence);
  }
  for (const { zone, members } of view.zones ?? []) {
    check(members.every(id => contains(g.zoneBoxes![zone]!, g.boxes[id]!)), geometry + ".zoneBoxes." + zone);
  }
  for (const [id, edge] of Object.entries(edges)) {
    const route = g.routes[id]!, start = route[0]!, end = route.at(-1)!;
    check(!same(start, end) && route.every(p => inside(bounds, p)), geometry + ".routes." + id);
    for (const role of ["source", "target"] as const) {
      const point = role === "source" ? start : end;
      check(dock(g.boxes[edge[role]]!, point, sides[id]![role]!), place + ".sides." + id + "." + role);
    }
  }
}
