// B4 (NOTE §6 row B4, amendment §2): the /2 view layout slice and its inverse — camera-first `presentation`, `pocc` side/
// order/anchor into `ports` (port and owner refs stay in the view), labelled `groups`, `summary.label,strokeStyle?`, and
// scoped `layout.hints|folds:<viewId>`. An explicit `{}` stays explicit, nothing absent is invented, and a lift of the
// emission is the lift. Closed shapes and codes, no throw; `canvas`/`layoutMode`/`via`/`bpmnDi` refuse as later-lot fields
// (B6/B8/E1), and a port's owner binding stays with B8, which holds the occurrences.
import { isRecord } from "./metamodel-rows.js";
import { encodeViewKey, VIEW_KEY_MAX_UNITS } from "./view-key.js";
import type { ViewRow, ViewScope } from "./view-buckets.js";
export type LayoutViewRefusal = "invalid-layout-view" | "invalid-layout-camera" | "unsupported-layout-field" | "invalid-layout-port" | "invalid-layout-group" | "invalid-layout-summary" | "invalid-layout-fold";
export type LayoutViewFailure = { readonly ok: false; readonly code: LayoutViewRefusal; readonly subjectRef: string; readonly row: number };
export const LAYOUT_SIDES = ["north", "east", "south", "west"] as const, LAYOUT_STROKES = ["solid", "dashed"] as const;
export type LayoutSide = (typeof LAYOUT_SIDES)[number]; export type LayoutStroke = (typeof LAYOUT_STROKES)[number];
export interface LayoutPort { readonly side: LayoutSide; readonly order: number; readonly anchor: number } export interface LayoutPortBinding { readonly port: string; readonly ownerOccurrence: string }
export interface LayoutGroup { readonly label?: string; readonly collapsed?: boolean; readonly occurrence?: string } export interface LayoutSummary { readonly label: string; readonly strokeStyle?: LayoutStroke; readonly sourceOccurrence?: string; readonly targetOccurrence?: string; readonly relationIds?: readonly string[]; readonly relationOccurrences?: readonly string[] }
export interface LayoutView {
  readonly current?: true;
  readonly viewId: string; readonly presentation: Readonly<Record<string, unknown>>; readonly summaryMarker: boolean;
  readonly ports: Readonly<Record<string, LayoutPort>>; readonly portBindings: Readonly<Record<string, LayoutPortBinding>>;
  readonly groups: Readonly<Record<string, LayoutGroup>>; readonly summaries: Readonly<Record<string, LayoutSummary>>;
  readonly hints?: Readonly<Record<string, unknown>>; readonly folds?: Readonly<Record<string, unknown>>; }
export type LayoutViewLift = { readonly ok: true; readonly view: LayoutView } | LayoutViewFailure;
export type LayoutViewEmit = { readonly ok: true; readonly rows: readonly ViewRow[] } | LayoutViewFailure;
const fail = (code: LayoutViewRefusal, subjectRef: string, row: number): LayoutViewFailure => Object.freeze({ ok: false, code, subjectRef, row });
const own = (value: unknown, field: string): unknown => (isRecord(value) && Object.hasOwn(value, field) ? value[field] : undefined);
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const unit = (value: number): number => (value === 0 ? 0 : value), cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const lineOf = (value: unknown): number => (finite(own(value, "row")) ? (own(value, "row") as number) : finite(own(own(value, "row"), "row")) ? (own(own(value, "row"), "row") as number) : 0);
const closed = (value: unknown, allowed: readonly string[]): string | undefined => (isRecord(value) ? Object.keys(value).find((key) => !allowed.includes(key)) : undefined);
const stray = (value: unknown, allowed: readonly string[]): string | undefined => (isRecord(value) ? Object.keys(value).find((k) => k !== "id" && !allowed.includes(k)) : undefined);
const sides: readonly unknown[] = LAYOUT_SIDES, strokes: readonly unknown[] = LAYOUT_STROKES, SECTIONS = ["layout.hints", "layout.folds"], PRESENTATION = ["camera", "grid", "theme", "diagram"], CAMERA = ["x", "y", "zoom"], DEFERRED = ["canvas", "layoutMode", "via", "bpmnDi"];
const LAYOUT_FIELDS = ["current", "viewId", "presentation", "summaryMarker", "ports", "portBindings", "groups", "summaries", "hints", "folds"];
/** §2 native presentation state: `camera` required and first, `grid`/`theme`/`diagram` presence preserved. */
function presentationOf(raw: unknown, viewId: string, row: number): LayoutViewFailure | { readonly ok: true; readonly value: Readonly<Record<string, unknown>> } {
  if (!isRecord(raw)) return fail("invalid-layout-view", viewId, row);
  const extra = Object.keys(raw).find((k) => !PRESENTATION.includes(k)), camera = own(raw, "camera"), grid = own(raw, "grid"), theme = own(raw, "theme"), diagram = own(raw, "diagram");
  if (extra !== undefined) return fail(DEFERRED.includes(extra) ? "unsupported-layout-field" : "invalid-layout-view", extra, row);
  const bad = isRecord(camera) ? Object.keys(camera).find((k) => !CAMERA.includes(k)) : "camera";
  if (bad !== undefined || !finite(own(camera, "x")) || !finite(own(camera, "y")) || !finite(own(camera, "zoom"))) return fail("invalid-layout-camera", bad ?? "camera", row);
  const badGrid = grid !== undefined && (!isRecord(grid) || closed(grid, ["size", "snap"]) !== undefined || !finite(own(grid, "size")) || typeof own(grid, "snap") !== "boolean"), badTheme = theme !== undefined && typeof theme !== "string", badDiagram = diagram !== undefined && !isRecord(diagram);
  if (badGrid || badTheme || badDiagram) return fail("invalid-layout-view", badGrid ? "grid" : badTheme ? "theme" : "diagram", row);
  return { ok: true, value: { camera: { x: unit(own(camera, "x") as number), y: unit(own(camera, "y") as number), zoom: unit(own(camera, "zoom") as number) }, ...(grid === undefined ? {} : { grid: { size: own(grid, "size"), snap: own(grid, "snap") } }), ...(theme === undefined ? {} : { theme }), ...(diagram === undefined ? {} : { diagram }) } };
}
/** §2: one A3 scope plus the tab's rows (a scoped constraint carrier is not a view row) into the layout slice. */
export function liftViewLayout(scope: ViewScope, rows: readonly ViewRow[] = [], current = false): LayoutViewLift {
  if (!isRecord(scope) || typeof scope.viewId !== "string" || scope.viewId === "" || !isRecord(scope.header) || !isRecord(scope.buckets) || ![scope.buckets["pocc"], scope.buckets["group"], scope.buckets["summary"]].every((bucket) => Array.isArray(bucket))) return fail("invalid-layout-view", "", 0);
  const { viewId, header, buckets } = scope, presentation = presentationOf(own(header.value, "presentation"), viewId, lineOf(header)); if (!presentation.ok) return presentation;
  // Every slice is read for `id` and `row`, so a slice or row that is not a record refuses here instead of throwing below.
  if (![buckets["pocc"], buckets["group"], buckets["summary"]].every((bucket) => bucket.every((slice) => isRecord(slice) && isRecord(slice.row)))) return fail("invalid-layout-view", "", 0);
  const ports: Record<string, LayoutPort> = {}, portBindings: Record<string, LayoutPortBinding> = {}, groups: Record<string, LayoutGroup> = {}, summaries: Record<string, LayoutSummary> = {}, scoped: Record<string, Readonly<Record<string, unknown>>> = {};
  for (const slice of buckets["pocc"]) {
    const value = slice.row.value, port = own(value, "port"), owner = own(value, "ownerOccurrence"), side = own(value, "side"), order = own(value, "order"), anchor = own(value, "anchor"), extra = stray(value, ["port", "ownerOccurrence", "side", "order", "anchor"]);
    if (slice.id === "" || extra !== undefined || !sides.includes(side) || !finite(order) || !finite(anchor) || anchor < 0 || anchor > 1 || typeof port !== "string" || port === "" || typeof owner !== "string" || owner === "") return fail("invalid-layout-port", extra ?? slice.id, lineOf(slice));
    ports[slice.id] = Object.freeze({ side: side as LayoutSide, order: unit(order), anchor: unit(anchor) }); portBindings[slice.id] = Object.freeze({ port, ownerOccurrence: owner }); }
  if (current) {
    for (const slice of buckets["group"]) {
      const { id, ...group } = slice.row.value;
      if (slice.id === "" || (id !== undefined && id !== slice.id) || stray(group, ["label", "collapsed", "occurrence"]) !== undefined)
        return fail("invalid-layout-group", slice.id, lineOf(slice));
      Object.defineProperty(groups, slice.id, { value: Object.freeze(group), enumerable: true });
    }
    for (const slice of buckets["summary"]) {
      const { id, ...summary } = slice.row.value;
      if (slice.id === "" || (id !== undefined && id !== slice.id) || stray(summary, ["label", "strokeStyle", "sourceOccurrence", "targetOccurrence", "relationIds", "relationOccurrences"]) !== undefined)
        return fail("invalid-layout-summary", slice.id, lineOf(slice));
      Object.defineProperty(summaries, slice.id, { value: Object.freeze(summary), enumerable: true });
    }
  } else {
    for (const slice of buckets["group"]) { const label = own(slice.row.value, "label"), extra = stray(slice.row.value, ["label"]); if (slice.id === "" || extra !== undefined || typeof label !== "string") return fail("invalid-layout-group", extra ?? slice.id, lineOf(slice)); groups[slice.id] = Object.freeze({ label }); }
    for (const slice of buckets["summary"]) { const label = own(slice.row.value, "label"), stroke = own(slice.row.value, "strokeStyle"), extra = stray(slice.row.value, ["label", "strokeStyle"]); if (slice.id === "" || extra !== undefined || typeof label !== "string" || (stroke !== undefined && !strokes.includes(stroke))) return fail("invalid-layout-summary", extra ?? slice.id, lineOf(slice)); summaries[slice.id] = Object.freeze({ label, ...(stroke === undefined ? {} : { strokeStyle: stroke as LayoutStroke }) }); }
  }
  for (const row of Array.isArray(rows) ? rows : []) { const section = row?.type === "constraint" && typeof row.key === "string" ? SECTIONS.find((name) => row.key === `${name}:${viewId}`) : undefined; if (section === undefined) continue; if (!isRecord(row.value) || scoped[section] !== undefined) return fail("invalid-layout-fold", row.key, lineOf(row)); scoped[section] = Object.freeze({ ...row.value }); }
  return { ok: true, view: Object.freeze({ ...(current ? { current: true as const } : {}), viewId, presentation: Object.freeze(presentation.value), ports: Object.freeze(ports), portBindings: Object.freeze(portBindings), groups: Object.freeze(groups), summaries: Object.freeze(summaries), summaryMarker: scope.summaryMarker === true, ...(scoped["layout.hints"] === undefined ? {} : { hints: scoped["layout.hints"] }), ...(scoped["layout.folds"] === undefined ? {} : { folds: scoped["layout.folds"] }) }) };
}
/** §2 inverse, nested: each record is revalidated with the lift's own sets and bounds, so the emission never writes a row its own lift would refuse. */
const portIssue = (port: unknown, binding: unknown): boolean => {
  if (!isRecord(port) || !isRecord(binding)) return true;
  const side = port["side"], order = port["order"], anchor = port["anchor"], name = binding["port"], owner = binding["ownerOccurrence"];
  return closed(port, ["side", "order", "anchor"]) !== undefined || closed(binding, ["port", "ownerOccurrence"]) !== undefined
    || !sides.includes(side) || !finite(order) || !finite(anchor) || anchor < 0 || anchor > 1 || typeof name !== "string" || name === "" || typeof owner !== "string" || owner === "";
};
const groupIssue = (group: unknown): boolean => !isRecord(group) || closed(group, ["label"]) !== undefined || typeof group["label"] !== "string";
const summaryIssue = (summary: unknown): boolean => !isRecord(summary) || closed(summary, ["label", "strokeStyle"]) !== undefined || typeof summary["label"] !== "string" || (summary["strokeStyle"] !== undefined && !strokes.includes(summary["strokeStyle"]));
/** §2 inverse: the carriers of one lifted slice in bucket-rank order (`constraint` 8, `view` 9, `group` 10, `pocc` 12,
 * `summary` 14), `row` 0 for the writer. It owns no other header field, so the caller merges those. */
export function layoutViewRows(view: LayoutView): LayoutViewEmit {
  if (!isRecord(view)) return fail("invalid-layout-view", "", 0);
  const current = view.current === true;
  const viewId = typeof view["viewId"] === "string" ? view["viewId"] : "", extra = closed(view, LAYOUT_FIELDS), raw = view["presentation"];
  const ports = view["ports"], bindings = view["portBindings"], groups = view["groups"], summaries = view["summaries"], scoped = [view["hints"], view["folds"]];
  if (extra !== undefined || (view.current !== undefined && !current)) return fail("invalid-layout-view", extra ?? "current", 0);
  if (viewId === "" || typeof view["summaryMarker"] !== "boolean" || !isRecord(raw) || !isRecord(ports) || !isRecord(bindings) || !isRecord(groups) || !isRecord(summaries) || scoped.some((map) => map !== undefined && !isRecord(map))) return fail("invalid-layout-view", viewId, 0);
  const presentation = presentationOf(raw, viewId, 0); if (!presentation.ok) return presentation;
  const portIds = Object.keys(ports).sort(cmp), badGroup = Object.keys(groups).find((id) => id === "" || (current ? !isRecord(groups[id]) || closed(groups[id], ["label", "collapsed", "occurrence"]) !== undefined : groupIssue(groups[id]))), badSummary = Object.keys(summaries).find((id) => id === "" || (current ? !isRecord(summaries[id]) || closed(summaries[id], ["label", "strokeStyle", "sourceOccurrence", "targetOccurrence", "relationIds", "relationOccurrences"]) !== undefined : summaryIssue(summaries[id])));
  // Both directions of the port map: an unbound port and a binding with no port are refused, never silently dropped.
  if (portIds.length !== Object.keys(bindings).length || Object.keys(bindings).some((id) => !Object.hasOwn(ports, id))) return fail("invalid-layout-view", viewId, 0);
  const badPort = portIds.find((id) => portIssue(ports[id], bindings[id]));
  if (badPort !== undefined) return fail("invalid-layout-port", badPort, 0); if (badGroup !== undefined) return fail("invalid-layout-group", badGroup, 0); if (badSummary !== undefined) return fail("invalid-layout-summary", badSummary, 0);
  const made: { readonly type: string; readonly key: string; readonly value: Readonly<Record<string, unknown>>; readonly subject: string }[] = [], push = (type: string, bucket: string, id: string, value: Readonly<Record<string, unknown>>): void => { const key = encodeViewKey({ bucket, viewId, id }); made.push({ type, key: key.ok ? key.key : "", value, subject: id }); };
  if (view.hints !== undefined) made.push({ type: "constraint", key: `layout.hints:${viewId}`, value: view.hints, subject: "layout.hints" }); if (view.folds !== undefined) made.push({ type: "constraint", key: `layout.folds:${viewId}`, value: view.folds, subject: "layout.folds" });
  made.push({ type: "view", key: `view:${viewId}`, value: { presentation: presentation.value, ...(view.summaryMarker ? { summaryLabels: {} } : {}) }, subject: viewId });
  for (const id of Object.keys(groups).sort(cmp)) push("view", "group", id, { ...groups[id] });
  for (const id of portIds) { const binding = bindings[id]!, port = ports[id]!; push("view", "pocc", id, { port: binding["port"], ownerOccurrence: binding["ownerOccurrence"], side: port["side"], order: port["order"], anchor: port["anchor"] }); }
  for (const id of Object.keys(summaries).sort(cmp)) { const summary = summaries[id]!; push("view", "summary", id, current ? { ...summary } : { label: summary["label"], ...(summary["strokeStyle"] === undefined ? {} : { strokeStyle: summary["strokeStyle"] }) }); }
  const broken = made.find((entry) => entry.key === "" || entry.key.length > VIEW_KEY_MAX_UNITS);
  return broken === undefined ? { ok: true, rows: made.map((entry) => ({ type: entry.type, key: entry.key, row: 0, value: entry.value })) } : fail("invalid-layout-view", broken.subject, 0); }
