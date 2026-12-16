// Geometry parsing, occurrence endpoint resolution and nesting integrity helpers for M3 views.
import type { CodecDiagnostic } from "../port.js";
import type { XmlElement } from "../xml-read.js";
import type { Placement } from "../port-change.js";
import type { PivotViewEdge } from "../contract-fields.js";
import { nestingRuleFor } from "../nesting-codes.js";
import type { BoxTuple, WaypointTuple } from "../sparx-geom.js";
import { attrKey, localNameOf } from "./xmi-admit-metadata.js";

export interface DrawnNode { readonly occurrence: string; readonly box?: BoxTuple }
export interface ParsedGeom { readonly placement: Placement; readonly routingStyle?: string }
export interface ViewRelationRef { readonly key: string; readonly type: string; readonly ends: readonly [string, string] }

const NUMBER = /^-?\d+(?:\.\d+)?$/;
const BOX_KEYS = new Set(["left", "top", "right", "bottom"]);
export const viewAttr = (el: XmlElement | undefined, key: string): string | undefined => el?.attributes.find((one) => attrKey(one) === key)?.value;
export const viewKids = (el: XmlElement, local: string): XmlElement[] => el.children.filter((one): one is XmlElement => typeof one !== "string" && localNameOf(one.name) === local);
export const nestDiag = (code: "codec-nesting-invalid-tree" | "codec-nesting-ambiguous-relation", path: string, message: string): CodecDiagnostic =>
  ({ kind: "refused", code, path, message });

const point = (token: string): WaypointTuple | undefined => {
  const parts = token.split(":");
  return parts.length === 2 && NUMBER.test(parts[0]!.trim()) && NUMBER.test(parts[1]!.trim()) ? [Number(parts[0]), Number(parts[1])] as const : undefined;
};
export function parseXmiGeometry(value: string | undefined): ParsedGeom | null | undefined {
  const text = (value ?? "").trim();
  if (text === "") return undefined;
  if (text.startsWith("EDGE=")) {
    const segs = text.slice(5).split("$"), style = (segs[0] ?? "").trim();
    if (style === "" || segs.length < 3) return null;
    const points = segs.slice(1).map(point);
    return points.some((one) => one === undefined) ? null : { placement: { waypoints: points as readonly WaypointTuple[] }, routingStyle: style };
  }
  const box: Record<string, number> = {};
  for (const rawPair of text.split(";")) {
    if (rawPair.trim() === "") continue;
    const kv = rawPair.split("=");
    if (kv.length !== 2) return null;
    const name = kv[0]!.trim().toLowerCase(), num = kv[1]!.trim();
    if (!BOX_KEYS.has(name) || Object.hasOwn(box, name) || !NUMBER.test(num)) return null;
    box[name] = Number(num);
  }
  const { left, top, right, bottom } = box;
  if (left === undefined || top === undefined || right === undefined || bottom === undefined || right < left || bottom < top) return null;
  return { placement: { box: [left, top, right - left, bottom - top] as const } };
}
export function pickOccurrence(cands: readonly DrawnNode[], pt: WaypointTuple | undefined): string | undefined {
  if (cands.length === 1) return cands[0]!.occurrence;
  if (pt === undefined || cands.some((c) => c.box === undefined)) return undefined;
  const hits = cands.filter((c) => c.box !== undefined && pt[0] >= c.box[0] && pt[0] <= c.box[0] + c.box[2] && pt[1] >= c.box[1] && pt[1] <= c.box[1] + c.box[3]);
  return hits.length === 1 ? hits[0]!.occurrence : undefined;
}
export function resolveNestingParents(
  relations: readonly ViewRelationRef[],
  drawn: ReadonlyMap<string, readonly DrawnNode[]>,
  edges: readonly PivotViewEdge[],
  ref: string,
  diags: CodecDiagnostic[],
): Map<string, { parent: string; nestedBy: string }> {
  const parents = new Map<string, { parent: string; nestedBy: string }>();
  for (const fact of relations) {
    const rule = nestingRuleFor(fact.type); if (rule === undefined) continue;
    const childIdx = rule.containerEnd === 0 ? 1 : 0;
    const contEntity = fact.ends[rule.containerEnd], childEntity = fact.ends[childIdx];
    const contCands = drawn.get(contEntity) ?? [], childCands = drawn.get(childEntity) ?? [];
    if (contCands.length === 0 || childCands.length === 0) continue;
    const drawnEdges = edges.filter((e) => e.relation === fact.key);
    const pairs: readonly [string, string][] = drawnEdges.length > 0
      ? drawnEdges.map((e) => [e.ends[rule.containerEnd]!.occurrence, e.ends[childIdx]!.occurrence] as const)
      : contCands.length === 1 ? childCands.map((c) => [contCands[0]!.occurrence, c.occurrence] as const) : [];
    if (drawnEdges.length === 0 && contCands.length > 1) { diags.push(nestDiag("codec-nesting-ambiguous-relation", ref, `nesting relation ${fact.key} is ambiguous across repeated container placements`)); continue }
    for (const [container, child] of pairs) {
      if (container === child || contEntity === childEntity) { diags.push(nestDiag("codec-nesting-invalid-tree", ref, `occurrence ${child} cannot parent itself`)); continue }
      if (parents.has(child)) { diags.push(nestDiag("codec-nesting-ambiguous-relation", ref, `occurrence ${child} has multiple nesting parents`)); continue }
      parents.set(child, { parent: container, nestedBy: fact.key });
    }
  }
  const done = new Set<string>();
  for (const start of parents.keys()) {
    const seen = new Set<string>(); let cur: string | undefined = start;
    while (cur !== undefined && parents.has(cur) && !done.has(cur)) {
      if (seen.has(cur)) { diags.push(nestDiag("codec-nesting-invalid-tree", ref, `nesting parent graph contains a cycle at ${cur}`)); return parents }
      seen.add(cur); cur = parents.get(cur)!.parent;
    }
    for (const k of seen) done.add(k);
  }
  return parents;
}
