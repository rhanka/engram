// B6 §3. Manual layout uses stored geometry in the (0,0) frame before applying the camera.
import { isRecord } from "./metamodel-rows.js"; import type { Box, LayoutEntityRefusal } from "./layout-entity.js"; import type { LayoutKeyAssembly, LayoutKeyEntry, LayoutKeyRefusal } from "./layout-key.js";
import type { LayoutAnchor, LayoutEdge, LayoutEdgeAssembly, LayoutEdgeLabel, LayoutEdgeRefusal, LayoutPoint } from "./layout-edge.js"; import type { LayoutNestedEntry, LayoutNestingAssembly, LayoutNestingRefusal } from "./layout-nesting.js";
export type LayoutManualRefusal = "invalid-manual-mode" | "invalid-manual-frame" | "invalid-manual-route" | "manual-missing-box" | "manual-terminal-mismatch" | "manual-legend-incomplete";
export type LayoutManualCode = LayoutManualRefusal | LayoutNestingRefusal | LayoutEntityRefusal | LayoutEdgeRefusal | LayoutKeyRefusal;
export interface ManualFrame { readonly width: number; readonly height: number } export interface ManualCamera { readonly x: number; readonly y: number; readonly zoom: number }
export interface ManualEntityDraw { readonly kind: "entity"; readonly key: string; readonly id: string; readonly box: Box } export interface ManualEdgeDraw { readonly kind: "edge"; readonly key: string; readonly route: readonly LayoutPoint[]; readonly labels?: readonly LayoutEdgeLabel[] }
export type ManualDraw = ManualEntityDraw | ManualEdgeDraw;
export interface ManualSource { readonly keys: LayoutKeyAssembly; readonly edges: LayoutEdgeAssembly; readonly nesting: LayoutNestingAssembly }
export interface ManualRequest { readonly presentation?: unknown; readonly di?: boolean; readonly frozen?: boolean; readonly auto?: (source: ManualSource) => unknown }
export type ManualAssembly = { readonly ok: true; readonly mode: "manual"; readonly frame?: ManualFrame; readonly camera?: ManualCamera; readonly draws: readonly ManualDraw[] } | { readonly ok: true; readonly mode: "auto"; readonly draws: readonly ManualDraw[]; readonly auto: unknown } | { readonly ok: false; readonly code: LayoutManualCode; readonly subjectRef: string; readonly row: number };
const own = (value: unknown, field: string): unknown => (isRecord(value) && Object.hasOwn(value, field) ? value[field] : undefined);
const num = (value: unknown): number | undefined => (typeof value === "number" && Number.isFinite(value) ? (value === 0 ? 0 : value) : undefined), fail = (code: LayoutManualCode, subjectRef: string, row: number): ManualAssembly => Object.freeze({ ok: false, code, subjectRef, row });
const boxOf = (value: unknown): Box | undefined => { const x = num(own(value, "x")), y = num(own(value, "y")), width = num(own(value, "width")), height = num(own(value, "height")); return x === undefined || y === undefined || width === undefined || height === undefined || width <= 0 || height <= 0 ? undefined : Object.freeze({ x, y, width, height }); };
const frameOf = (raw: unknown): ManualFrame | false | undefined => { if (raw === undefined) return undefined; const width = num(own(raw, "width")), height = num(own(raw, "height")); return width === undefined || height === undefined || width <= 0 || height <= 0 ? false : Object.freeze({ width, height }); }; const cameraOf = (raw: unknown): ManualCamera | false | undefined => { if (raw === undefined) return undefined; const x = num(own(raw, "x")), y = num(own(raw, "y")), zoom = num(own(raw, "zoom")); return x === undefined || y === undefined || zoom === undefined ? false : Object.freeze({ x, y, zoom }); };
const same = (a: LayoutPoint, b: LayoutPoint): boolean => a.x === b.x && a.y === b.y, centre = (box: Box): LayoutPoint => Object.freeze({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
const inside = (point: LayoutPoint, box: Box): boolean => point.x >= box.x && point.x <= box.x + box.width && point.y >= box.y && point.y <= box.y + box.height;
function readable(route: unknown): route is LayoutPoint[] {
  if (!Array.isArray(route) || route.length < 2) return false;
  for (let i = 0; i < route.length; i++) if (!Object.hasOwn(route, i) || num(own(route[i], "x")) === undefined || num(own(route[i], "y")) === undefined || (i > 0 && same(route[i], route[i - 1]))) return false;
  return true;
}
/** §3: a pre-camera frame starts at (0,0) and stops at the canvas, so a negative origin or an overflow refuses unless DI. */ const framed = (x: number, y: number, width: number, height: number, frame: ManualFrame | undefined, di: boolean): boolean => di || (x >= 0 && y >= 0 && (frame === undefined || (x + width <= frame.width && y + height <= frame.height)));
/** §3: the exact point an anchor names on a box edge — north/south run left-to-right, east/west top-to-bottom. */ const terminalOf = (box: Box, anchor: LayoutAnchor): LayoutPoint => Object.freeze(anchor.side === "north" ? { x: box.x + anchor.position * box.width, y: box.y } : anchor.side === "south" ? { x: box.x + anchor.position * box.width, y: box.y + box.height } : anchor.side === "east" ? { x: box.x + box.width, y: box.y + anchor.position * box.height } : { x: box.x, y: box.y + anchor.position * box.height });
const upstream = { "invalid-layout-key": true, "duplicate-layout-key": true, "ambiguous-layout-key": true, "orphan-layout-binding": true, "invalid-layout-edge": true, "unaligned-layout-endpoints": true,
  "invalid-nesting-value": true, "foreign-parent": true, "cyclic-parent": true, "invalid-entity-box": true, "invalid-entity-value": true, "invalid-entity-text": true, "unknown-legend-slot": true, "unpopulated-legend-slot": true, } satisfies Record<Exclude<LayoutManualCode, LayoutManualRefusal>, true>;
export function assembleManualLayout(source: ManualSource, request: ManualRequest = {}): ManualAssembly { try { return assemble(source, request); } catch { return fail("invalid-manual-mode", "", 0); } }
function assemble(source: ManualSource, request: ManualRequest): ManualAssembly {
  const presentation = request?.presentation, rawMode = own(presentation, "layoutMode"), mode = rawMode === undefined ? "auto" : rawMode, di = request?.di === true, frozen = request?.frozen === true;
  if (mode !== "auto" && mode !== "manual") return fail("invalid-manual-mode", "layoutMode", 0);
  if (mode === "auto") try { const auto = request?.auto; return { ok: true, mode, draws: Object.freeze([]), auto: typeof auto === "function" ? auto(source) : undefined }; } catch { return fail("invalid-manual-mode", "auto", 0); }
  const frame = frameOf(own(presentation, "canvas")), camera = cameraOf(own(presentation, "camera")), keys = source?.keys, edges = source?.edges, nesting = source?.nesting;
  if (frame === false || camera === false) return fail("invalid-manual-frame", frame === false ? "canvas" : "camera", 0);
  for (const part of [keys, edges, nesting]) if (part?.ok === false) {
    const { code, subjectRef, row } = part;
    return fail(typeof code === "string" && Object.hasOwn(upstream, code) ? code : "invalid-manual-mode", typeof subjectRef === "string" ? subjectRef : "", Number.isSafeInteger(row) && row >= 0 ? row : 0);
  }
  if (!isRecord(keys) || keys.ok !== true || typeof keys.viewId !== "string" || !Array.isArray(keys.relations) || !isRecord(edges) || edges.ok !== true || edges.viewId !== keys.viewId || !(edges.edges instanceof Map) || !isRecord(nesting) || nesting.ok !== true || !Array.isArray(nesting.entities) || !(nesting.byId instanceof Map)) return fail("invalid-manual-mode", "", 0);
  const draws: ManualDraw[] = [], byId = nesting.byId as ReadonlyMap<string, LayoutNestedEntry>, routes = edges.edges as ReadonlyMap<string, LayoutEdge>;
  for (const entry of nesting.entities as readonly LayoutNestedEntry[]) {
    const id = typeof entry?.id === "string" ? entry.id : "", key = typeof entry?.key === "string" ? entry.key : "", box = boxOf(entry?.value?.resolvedBox), text = own(entry?.value?.presentation, "text"), legend = own(entry?.value, "legendText");
    if (id === "" || key === "" || box === undefined) return fail("manual-missing-box", id, 0);
    if (isRecord(text) && Object.keys(text).some((slot) => typeof text[slot] === "string" && (text[slot] as string).trim() !== "" && own(legend, slot) === undefined)) return fail("manual-legend-incomplete", id, 0);
    if (!framed(box.x, box.y, box.width, box.height, frame, di)) return fail("invalid-manual-frame", id, 0);
    draws.push(Object.freeze({ kind: "entity", key, id, box }));
  }
  for (const entry of keys.relations as readonly LayoutKeyEntry[]) {
    const at = typeof entry?.slice?.row?.row === "number" ? entry.slice.row.row : 0, id = typeof entry?.id === "string" ? entry.id : "", ends = own(entry?.slice?.row?.value, "endpoints");
    if (!Array.isArray(ends) || ends.length < 2) return fail("invalid-manual-route", id, at);
    const start = own(ends[0], "occurrence"), end = own(ends[1], "occurrence"), from = boxOf(typeof start === "string" ? byId.get(start)?.value?.resolvedBox : undefined), to = boxOf(typeof end === "string" ? byId.get(end)?.value?.resolvedBox : undefined), edge = typeof entry?.key === "string" ? routes.get(entry.key) : undefined;
    if (from === undefined || to === undefined) return fail("manual-missing-box", id, at);
    if (!isRecord(edge)) return fail("invalid-manual-route", id, at);
    const anchors = own(edge, "anchors"), labels = own(edge, "labels"), wire = own(edge, "waypoints"), anchored = Array.isArray(anchors), labelled = Array.isArray(labels);
    let route: readonly LayoutPoint[];
    if (wire === undefined) { if (anchored || labelled || frozen) return fail("invalid-manual-route", id, at); route = Object.freeze([centre(from), centre(to)]); }
    else { if (!readable(wire) || !inside(wire[0]!, from) || !inside(wire[wire.length - 1]!, to)) return fail("invalid-manual-route", id, at); route = wire; }
    const head = Array.isArray(anchors) ? anchors[0] : undefined, tail = Array.isArray(anchors) ? anchors[1] : undefined;
    if (isRecord(head) && !same(route[0]!, terminalOf(from, head as unknown as LayoutAnchor))) return fail("manual-terminal-mismatch", id, at);
    if (isRecord(tail) && !same(route[route.length - 1]!, terminalOf(to, tail as unknown as LayoutAnchor))) return fail("manual-terminal-mismatch", id, at);
    if (!route.every((point) => framed(point.x, point.y, 0, 0, frame, di))) return fail("invalid-manual-frame", id, at);
    draws.push(Object.freeze({ kind: "edge", key: entry.key, route, ...(labelled ? { labels: labels as readonly LayoutEdgeLabel[] } : {}) }));
  }
  return { ok: true, mode: "manual", draws: Object.freeze(draws), ...(frame === undefined ? {} : { frame }), ...(camera === undefined ? {} : { camera }) };
}
