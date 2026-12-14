// B3 (NOTE §6 row B3, amendment §2): the relation lift `relations[k]` from `rocc` rows over B1 recomputed keys — endpoint
// anchors aligned slot-for-slot (null for a slot without one, all-null omitted), labels on real bent-route segments, paint independent.
import { isRecord } from "./metamodel-rows.js";
import type { LayoutKeyAssembly, LayoutKeyEntry } from "./layout-key.js";
export type LayoutEdgeRefusal = "invalid-layout-edge" | "unaligned-layout-endpoints";
export type LayoutSide = "north" | "east" | "south" | "west";
export interface LayoutPoint { readonly x: number; readonly y: number }
export interface LayoutAnchor { readonly side: LayoutSide; readonly position: number }
export interface LayoutEdgeLabel { readonly text: string; readonly segmentIndex: number; readonly t: number }
export interface LayoutEdge { readonly waypoints?: readonly LayoutPoint[]; readonly strokeStyle?: "solid" | "dashed"; readonly strokeColor?: string; readonly labels?: readonly LayoutEdgeLabel[]; readonly anchors?: readonly (LayoutAnchor | null)[] }
export type LayoutEdgeFor = { readonly ok: true; readonly edge: LayoutEdge } | { readonly ok: false; readonly code: LayoutEdgeRefusal };
export type LayoutEdgeAssembly = { readonly ok: true; readonly viewId: string; readonly edges: ReadonlyMap<string, LayoutEdge> } | { readonly ok: false; readonly code: LayoutEdgeRefusal; readonly subjectRef: string; readonly row: number };
const SIDES = new Set<string>(["north", "east", "south", "west"]), COLOR = /^#[0-9a-f]{6}([0-9a-f]{2})?$/, refuse = (code: LayoutEdgeRefusal, subjectRef: string, row: number): LayoutEdgeAssembly => Object.freeze({ ok: false, code, subjectRef, row });
const bad = (code: LayoutEdgeRefusal = "invalid-layout-edge"): LayoutEdgeFor => ({ ok: false, code }), own = (value: unknown, field: string): unknown => (isRecord(value) && Object.hasOwn(value, field) ? value[field] : undefined);
const num = (value: unknown): number | undefined => (typeof value === "number" && Number.isFinite(value) ? (value === 0 ? 0 : value) : undefined), frac = (value: unknown): number | undefined => { const n = num(value); return n !== undefined && n >= 0 && n <= 1 ? n : undefined; };
const closed = (value: Record<string, unknown>, fields: readonly string[]): boolean => Object.keys(value).every((k) => fields.includes(k)) && fields.every((f) => Object.hasOwn(value, f));
/** The closed lift of one `rocc` value. Only B3 fields are read; `relation`/`endpoints` identity and `bpmnDi` belong to B1/E. Label text is carried verbatim, LF included. */
export function layoutEdgeFor(value: unknown): LayoutEdgeFor {
  if (!isRecord(value)) return bad();
  let points: LayoutPoint[] | undefined;
  if (own(value, "waypoints") !== undefined) {
    const wire = value["waypoints"]; if (!Array.isArray(wire) || wire.length < 2) return bad(); points = [];
    for (const point of wire) { if (!isRecord(point) || !closed(point, ["x", "y"])) return bad(); const x = num(point["x"]), y = num(point["y"]); if (x === undefined || y === undefined) return bad(); points.push(Object.freeze({ x, y })); }
  }
  const style = own(value, "strokeStyle"), color = own(value, "strokeColor");
  if (style !== undefined && style !== "solid" && style !== "dashed") return bad();
  if (color !== undefined && (typeof color !== "string" || !COLOR.test(color))) return bad();
  let labels: LayoutEdgeLabel[] | undefined;
  if (own(value, "labels") !== undefined) {
    const wire = value["labels"]; if (!Array.isArray(wire)) return bad(); labels = [];
    for (const label of wire) { if (!isRecord(label) || !closed(label, ["text", "segmentIndex", "t"])) return bad(); const text = label["text"], seg = label["segmentIndex"], t = frac(label["t"]); if (typeof text !== "string" || t === undefined || typeof seg !== "number" || !Number.isSafeInteger(seg) || seg < 0 || points === undefined || seg >= points.length - 1) return bad(); labels.push(Object.freeze({ text, segmentIndex: seg, t })); }
    if (labels.length === 0) labels = undefined;
  }
  let anchors: (LayoutAnchor | null)[] | undefined;
  if (own(value, "endpoints") !== undefined) {
    const ends = value["endpoints"]; if (!Array.isArray(ends)) return bad("unaligned-layout-endpoints"); anchors = [];
    for (const end of ends) { if (!isRecord(end)) return bad("unaligned-layout-endpoints"); const anchor = own(end, "anchor"); if (anchor === undefined || anchor === null) { anchors.push(null); continue; } if (!isRecord(anchor) || !closed(anchor, ["side", "position"])) return bad(); const side = anchor["side"], position = frac(anchor["position"]); if (typeof side !== "string" || !SIDES.has(side) || position === undefined) return bad(); anchors.push(Object.freeze({ side: side as LayoutSide, position })); }
    if (anchors.every((a) => a === null)) anchors = undefined;
  }
  const edge: LayoutEdge = Object.freeze({ ...(points !== undefined ? { waypoints: Object.freeze(points) } : {}), ...(style !== undefined ? { strokeStyle: style as "solid" | "dashed" } : {}), ...(color !== undefined ? { strokeColor: color as string } : {}), ...(labels !== undefined ? { labels: Object.freeze(labels) } : {}), ...(anchors !== undefined ? { anchors: Object.freeze(anchors) } : {}) });
  return { ok: true, edge };
}
/** Lifts every B1 relation entry under its recomputed key, in B1 order. An entry without a string key, or a failed B1 assembly, admits no edge (closed refusal, never a throw). */
export function assembleLayoutEdges(keys: LayoutKeyAssembly): LayoutEdgeAssembly {
  const src = keys as { readonly ok?: unknown; readonly viewId?: unknown; readonly relations?: unknown } | null;
  if (src?.ok !== true || typeof src.viewId !== "string" || !Array.isArray(src.relations)) return refuse("invalid-layout-edge", "", 0);
  const edges = new Map<string, LayoutEdge>();
  for (const entry of src.relations as readonly LayoutKeyEntry[]) {
    const id = typeof entry?.id === "string" ? entry.id : "", row = typeof entry?.slice?.row?.row === "number" ? entry.slice.row.row : 0;
    if (typeof entry?.key !== "string") return refuse("invalid-layout-edge", id, row);
    const got = layoutEdgeFor(entry?.slice?.row?.value);
    if (!got.ok) return refuse(got.code, id, row);
    edges.set(entry.key, got.edge);
  }
  return { ok: true, viewId: src.viewId, edges };
}
