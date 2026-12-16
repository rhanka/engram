// Geometry/routing inverse checks, occurrence endpoint validation, and owned-section stripping for M5.
import type { CodecDiagnostic } from "../port.js";
import type { Placement } from "../port-change.js";
import { invalid, isRecord } from "../check-internal.js";
import type { PivotRelation, PivotView, PivotViewEdge, PivotViewNode } from "../contract-fields.js";
import type { XmlElement } from "../xml-read.js";
import { parseXmiGeometry, pickOccurrence, type DrawnNode } from "./xmi-map-archi-views-helpers.js";
import { fmtNum } from "./xmi-write-helpers.js";

const OCC_CODE = "codec-occurrence-unresolved" as const;
const OWNED_CHILD: Readonly<Record<string, string>> = { elements: "element", connectors: "connector", diagrams: "diagram" };
const localOf = (name: string): string => name.slice(name.indexOf(":") + 1);
const isOwned = (el: XmlElement): boolean => {
  const child = OWNED_CHILD[localOf(el.name)];
  return child !== undefined && el.children.every((c) => (typeof c === "string" ? c.trim() === "" : localOf(c.name) === child));
};
const badStyle = (style: unknown): boolean => typeof style !== "string" || style.trim() === "" || style.trim() !== style || style.includes("$");

export function stripOwnedSections(root: XmlElement): XmlElement {
  const coalesced: (XmlElement | string)[] = [];
  for (const c of root.children) {
    if (typeof c === "string") {
      if (c.trim() === "") continue;
      if (typeof coalesced[coalesced.length - 1] === "string") coalesced[coalesced.length - 1] += c;
      else coalesced.push(c);
    } else if (!isOwned(c)) coalesced.push(c);
  }
  return { ...root, children: coalesced };
}

export function rawDiagramIds(root: XmlElement, exclude: (v: string) => boolean): string[] {
  const out: string[] = [];
  for (const c of root.children) if (typeof c !== "string" && localOf(c.name) === "diagrams") {
    for (const d of c.children) if (typeof d !== "string" && localOf(d.name) === "diagram") {
      const id = d.attributes.find((a) => a.name === "xmi:id" || localOf(a.name) === "id")?.value.trim();
      if (id && !exclude(id)) out.push(id);
    }
  }
  return out;
}

export function boxGeometry(pl: Placement, path: string, diags: CodecDiagnostic[]): string | undefined {
  if (!("box" in pl)) { diags.push(invalid(path, "node occurrence placement must be a box")); return undefined; }
  const [x, y, w, h] = pl.box;
  const nums = [fmtNum(x, `${path}.box`, diags), fmtNum(y, `${path}.box`, diags), fmtNum(x + w, `${path}.box`, diags), fmtNum(y + h, `${path}.box`, diags)];
  if (nums.some((n) => n === undefined)) return undefined;
  const geo = `Left=${nums[0]};Top=${nums[1]};Right=${nums[2]};Bottom=${nums[3]}`, parsed = parseXmiGeometry(geo);
  if (!parsed || !("box" in parsed.placement) || parsed.placement.box.some((v, i) => v !== pl.box[i])) {
    diags.push(invalid(`${path}.box`, "box geometry does not round-trip exactly in XMI")); return undefined;
  }
  return geo;
}

export function edgeGeometry(pl: Placement | undefined, styleRaw: string | undefined, path: string, diags: CodecDiagnostic[]): string | undefined {
  if (pl === undefined) { if (styleRaw !== undefined) diags.push(invalid(path, "connector routing requires waypoint placement")); return undefined; }
  if (!("waypoints" in pl)) { diags.push(invalid(path, "connector occurrence placement must be waypoints")); return undefined; }
  const style = styleRaw ?? "1";
  if (badStyle(style)) { diags.push(invalid(path, `routing style cannot be represented: ${String(style)}`)); return undefined; }
  const pts: string[] = [];
  for (const [x, y] of pl.waypoints) { const sx = fmtNum(x, `${path}.waypoints`, diags), sy = fmtNum(y, `${path}.waypoints`, diags); if (sx === undefined || sy === undefined) return undefined; pts.push(`${sx}:${sy}`); }
  const geo = `EDGE=${style}$${pts.join("$")}`, parsed = parseXmiGeometry(geo);
  if (!parsed || !("waypoints" in parsed.placement) || parsed.routingStyle !== style || parsed.placement.waypoints.length !== pl.waypoints.length ||
      parsed.placement.waypoints.some(([px, py], i) => px !== pl.waypoints[i]![0] || py !== pl.waypoints[i]![1])) {
    diags.push(invalid(`${path}.waypoints`, "edge geometry does not round-trip exactly in XMI")); return undefined;
  }
  return geo;
}

export function validateRouting(routing: unknown, views: readonly PivotView[], placed: ReadonlyMap<string, Readonly<Record<string, Placement>>>, diags: CodecDiagnostic[]): void {
  if (routing === undefined) return;
  if (!isRecord(routing)) { diags.push(invalid("routing", "routing must be a record keyed by edge occurrence")); return; }
  const edgeView = new Map<string, string>();
  for (const v of views) for (const e of v.edges) edgeView.set(e.occurrence, v.view);
  for (const [occ, style] of Object.entries(routing)) {
    if (badStyle(style)) { diags.push(invalid(`routing.${occ}`, `routing style cannot be represented: ${String(style)}`)); continue; }
    const viewKey = edgeView.get(occ);
    if (viewKey === undefined) diags.push(invalid(`routing.${occ}`, `routing names no edge occurrence: ${occ}`));
    else if (placed.get(viewKey)?.[occ] === undefined) diags.push(invalid(`routing.${occ}`, `connector routing requires waypoint placement: ${occ}`));
  }
}

export function checkEdgeOccurrence(
  edge: PivotViewEdge, occs: ReadonlyMap<string, PivotViewNode>, relByKey: ReadonlyMap<string, PivotRelation>,
  drawn: ReadonlyMap<string, readonly DrawnNode[]>, edgePl: Placement | undefined, diags: CodecDiagnostic[],
): void {
  const p = `view.edges.${edge.occurrence}`, rel = relByKey.get(edge.relation);
  if (rel === undefined) { diags.push({ kind: "refused", code: OCC_CODE, path: p, message: `connector occurrence names absent relation: ${edge.relation}` }); return; }
  if (edge.ends.length !== 2 || !edge.ends.every((e) => occs.has(e.occurrence))) {
    diags.push({ kind: "refused", code: OCC_CODE, path: p, message: "connector occurrence end names no node occurrence of the view" }); return;
  }
  const sOcc = edge.ends[0]!.occurrence, tOcc = edge.ends[1]!.occurrence;
  if (occs.get(sOcc)!.entity !== rel.ends[0].entity || occs.get(tOcc)!.entity !== rel.ends[1].entity) {
    diags.push({ kind: "refused", code: OCC_CODE, path: p, message: "connector occurrence end entity disagrees with relation ends" }); return;
  }
  const pts = edgePl && "waypoints" in edgePl ? edgePl.waypoints : undefined;
  const rSrc = pickOccurrence(drawn.get(rel.ends[0].entity) ?? [], pts?.[0]), rTgt = pickOccurrence(drawn.get(rel.ends[1].entity) ?? [], pts?.[pts.length - 1]);
  if (rSrc !== sOcc || rTgt !== tOcc) diags.push({ kind: "refused", code: OCC_CODE, path: p, message: "connector occurrence endpoints do not match import resolution" });
}
