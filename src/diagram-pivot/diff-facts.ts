// Read the verified semantic and view texts into facts indexed by occurrence key.
import type { CodecDiagnostic } from "./port.js";
import { mismatch } from "./carrier-types.js";
import type { PivotCarrier } from "./carrier-types.js";
import type { CarrierSemanticSubgraph, CarrierViewDocument } from "./carrier-projection.js";
import { isRecord } from "./check-internal.js";
import type { PivotViewEdgeEnd, PivotZone } from "./contract-fields.js";
import { OCCURRENCE_KEY_PATTERN, occurrenceKey } from "./keys.js";
import type { KeyedTuple } from "./keys.js";
import type { LedgerEntry } from "./ledger.js";
import { NESTING_PROFILE_ID, nestingRuleFor } from "./nesting-codes.js";
export interface Drawn { readonly ref: string; readonly n: number; readonly name?: string; readonly ends: readonly PivotViewEdgeEnd[]; }
/** The nesting fact of one drawn node occurrence (r1 §4, §6): never a model key. */
export interface NestingFact { readonly parentKey?: string; readonly relation?: string; readonly collapsed: boolean; }
export interface BaselineFacts {
  readonly records: ReadonlySet<string>; readonly drawn: ReadonlyMap<string, Drawn>; readonly keyOfId: ReadonlyMap<string, string>;
  readonly bound: ReadonlyMap<string, string>; readonly keyOfForeign: ReadonlyMap<string, string>;
  readonly nesting: ReadonlyMap<string, NestingFact>; readonly zones: readonly PivotZone[];
}
type FactsRead = { readonly status: "ok"; readonly facts: BaselineFacts } | { readonly status: "refused" | "unverified"; readonly diagnostics: readonly CodecDiagnostic[] };
export function rankZeroKey(viewId: string, recordRef: string): string | undefined {
  const derived = occurrenceKey({ viewId, recordRef });
  return derived.status === "ok" ? derived.key : undefined;
}
function tupleOf(tuples: ReadonlyMap<string, KeyedTuple>, viewId: string, id: string, ref?: string): KeyedTuple | undefined {
  const address = id.startsWith("occurrence:") ? id.slice("occurrence:".length) : id;
  // A node string can carry a key or identify a rank-zero record directly.
  const key = OCCURRENCE_KEY_PATTERN.test(address) ? address : rankZeroKey(viewId, ref ?? id);
  const tuple = key === undefined ? undefined : tuples.get(key);
  return ref === undefined || tuple?.recordRef === ref ? tuple : undefined;
}
function missingBinding(path: string, message: string, key?: string): FactsRead {
  return { status: "unverified", diagnostics: [{ kind: "unverified", code: "codec-binding-missing", path, message, ...(key === undefined ? {} : { key }) }] };
}
const badRead = (path: string, message: string): FactsRead => ({ status: "unverified", diagnostics: [mismatch(path, message)] });
type RelRow = CarrierSemanticSubgraph["relations"][number];
function readNesting(view: CarrierViewDocument, drawn: ReadonlyMap<string, Drawn>, keyOfId: ReadonlyMap<string, string>, relationRows: ReadonlyMap<string, RelRow>): { readonly nesting: Map<string, NestingFact>; readonly zones: PivotZone[] } | FactsRead {
  const nesting = new Map<string, NestingFact>(); const rowIndex = new Map<string, number>(); const isNode = (key: string): boolean => drawn.get(key)?.ends.length === 0;
  const rows = Array.isArray(view.nesting) ? view.nesting : [];
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i] as unknown; const path = `view.nesting[${i}]`;
    if (!isRecord(row) || typeof row.occurrence !== "string") return badRead(path, "a nesting entry needs an occurrence address");
    const childKey = keyOfId.get(row.occurrence);
    if (childKey === undefined || !isNode(childKey)) return badRead(`${path}.occurrence`, `nesting occurrence ${row.occurrence} is not a drawn node of the baseline view`);
    if (nesting.has(childKey)) return { status: "refused", diagnostics: [{ kind: "refused", code: "codec-occurrence-repeated", path, message: `the baseline repeats the nesting fact of ${row.occurrence}`, key: childKey }] };
    let parentKey: string | undefined;
    if (row.parent !== undefined) {
      if (typeof row.parent !== "string") return badRead(`${path}.parent`, "a nesting parent is an occurrence address");
      parentKey = keyOfId.get(row.parent);
      if (parentKey === undefined || parentKey === childKey || !isNode(parentKey)) return badRead(`${path}.parent`, `nesting parent ${row.parent} is not another drawn node of the baseline view`);
    }
    let relation: string | undefined;
    if (row.nestedBy !== undefined) {
      if (typeof row.nestedBy !== "string") return badRead(`${path}.nestedBy`, "a nesting relation is a semantic relation id");
      relation = row.nestedBy; const relRow = relationRows.get(relation);
      if (relRow === undefined) return missingBinding(`${path}.nestedBy`, `nesting relation ${relation} has no semantic relation in the baseline`, childKey);
      if (parentKey === undefined) return badRead(`${path}.nestedBy`, `nesting relation ${relation} has no parent occurrence`);
      const parentEnt = drawn.get(parentKey)!.ref; const childEnt = drawn.get(childKey)!.ref; const badTo = (m: string) => badRead(`${path}.nestedBy`, m);
      if (relRow.profile !== NESTING_PROFILE_ID) return badTo(`nesting relation ${relation} profile ${String(relRow.profile)} cannot carry formal nesting`);
      const rule = relRow.type === undefined ? undefined : nestingRuleFor(relRow.type);
      if (rule === undefined) return badTo(`nesting relation ${relation} has type ${String(relRow.type)}, which cannot carry formal nesting`);
      if (relRow.ends[rule.containerEnd]?.entity !== parentEnt || relRow.ends[1 - rule.containerEnd]?.entity !== childEnt) return badTo(`nesting relation ${relation} runs ${relRow.ends[0]?.entity} to ${relRow.ends[1]?.entity}, so its container end is not ${parentEnt}`);
    }
    if (row.collapsed !== undefined && row.collapsed !== true) return badRead(`${path}.collapsed`, "collapsed is true when present");
    nesting.set(childKey, { ...(parentKey === undefined ? {} : { parentKey }), ...(relation === undefined ? {} : { relation }), collapsed: row.collapsed === true }); rowIndex.set(childKey, i);
  }
  for (const start of nesting.keys()) {
    const seenAt = new Map<string, number>(); const chain: string[] = []; let cur: string | undefined = start;
    while (cur !== undefined && nesting.has(cur)) { if (seenAt.has(cur)) return badRead(`view.nesting[${rowIndex.get(cur)}].parent`, `nesting parent forest contains a cycle through ${chain.slice(seenAt.get(cur)).join(" to ")}`); seenAt.set(cur, chain.length); chain.push(cur); cur = nesting.get(cur)?.parentKey; }
  }
  const parentKeys = new Set<string>(); for (const fact of nesting.values()) if (fact.parentKey !== undefined) parentKeys.add(fact.parentKey);
  for (const [childKey, fact] of nesting) if (fact.collapsed && !parentKeys.has(childKey)) return badRead(`view.nesting[${rowIndex.get(childKey)}].collapsed`, `nesting occurrence ${childKey} is folded but contains no child in the baseline view`);
  const zones: PivotZone[] = []; const seenZones = new Set<string>(); const zoneRows = view.zones === undefined ? [] : view.zones;
  if (!Array.isArray(zoneRows)) return badRead("view.zones", "zones is an array");
  for (let i = 0; i < zoneRows.length; i += 1) {
    const zone = zoneRows[i] as unknown; const path = `view.zones[${i}]`;
    if (!isRecord(zone) || typeof zone.zone !== "string" || zone.zone === "") return badRead(path, "a zone needs a zone id");
    if (keyOfId.has(zone.zone)) return badRead(`${path}.zone`, `zone id ${zone.zone} collides with an occurrence of the baseline view`);
    if (seenZones.has(zone.zone)) return badRead(`${path}.zone`, `duplicate zone id ${zone.zone}`);
    seenZones.add(zone.zone);
    if (zone.label !== undefined && typeof zone.label !== "string") return badRead(`${path}.label`, "a zone label is a string");
    if (!Array.isArray(zone.members)) return badRead(`${path}.members`, "zone members is an array");
    for (const member of zone.members) { const mk = typeof member === "string" ? keyOfId.get(member) : undefined; if (mk === undefined || !isNode(mk)) return badRead(`${path}.members`, `zone ${zone.zone as string} member ${String(member)} is not a drawn node of the baseline view`); }
    zones.push({ zone: zone.zone, ...(zone.label === undefined ? {} : { label: zone.label as string }), members: [...zone.members] });
  }
  return { nesting, zones };
}
function readFactsInner(carrier: PivotCarrier, ledger: readonly LedgerEntry[]): FactsRead {
  // Both texts have already passed the P1 facet checks.
  const semantic = JSON.parse(carrier.semantic) as CarrierSemanticSubgraph;
  const view = JSON.parse(carrier.view) as CarrierViewDocument;
  if (view.viewId !== carrier.viewId) return { status: "unverified", diagnostics: [mismatch("view.viewId", "view id disagrees with the carrier")] };
  const entities = new Map(semantic.entities.map(({ id, name }) => [id, name]));
  const relations = new Map(semantic.relations.map(({ id, name }) => [id, name]));
  const relationRows = new Map(semantic.relations.map((r) => [r.id, r]));
  const records = new Set([...entities.keys(), ...relations.keys()]);
  if (records.size !== semantic.entities.length + semantic.relations.length) return { status: "unverified", diagnostics: [mismatch("semantic", "record ids must be distinct")] };
  const drawn = new Map<string, Drawn>(); const keyOfId = new Map<string, string>();
  const tuples = new Map(carrier.tuples.filter((row) => row.viewId === carrier.viewId).map((row) => [row.key, row]));
  const occurrences = [...view.nodes.map((id, index) => ({ id, path: `view.nodes[${index}]`, edge: undefined })), ...(view.edges ?? []).map((edge, index) => ({ id: edge.occurrence, path: `view.edges[${index}]`, edge }))];
  for (const { id, path, edge } of occurrences) {
    const tuple = tupleOf(tuples, carrier.viewId, id, edge?.relation); const names = edge === undefined ? entities : relations;
    if (tuple === undefined || !names.has(tuple.recordRef)) return missingBinding(path, `the occurrence ${id} has no tuple for a baseline record`);
    if (drawn.has(tuple.key) || keyOfId.has(id)) return { status: "refused", diagnostics: [{ kind: "refused", code: "codec-occurrence-repeated", path, message: `the baseline repeats the occurrence ${id}`, key: tuple.key }] };
    drawn.set(tuple.key, { ref: tuple.recordRef, n: tuple.n ?? 0, name: names.get(tuple.recordRef), ends: edge?.ends ?? [] });
    keyOfId.set(id, tuple.key);
  }
  for (const key of tuples.keys()) if (!drawn.has(key)) return missingBinding("tuples", "the tuple has no drawn occurrence in the baseline view", key);
  const nestingRead = readNesting(view, drawn, keyOfId, relationRows);
  if (!("nesting" in nestingRead)) return nestingRead;
  const bound = new Map<string, string>(); const keyOfForeign = new Map<string, string>();
  for (const entry of ledger) {
    if (entry.retired || entry.viewId !== carrier.viewId || !drawn.has(entry.key)) continue;
    bound.set(entry.key, entry.foreignId); keyOfForeign.set(entry.foreignId, entry.key);
  }
  for (const [key, occurrence] of drawn) if (occurrence.n > 0 && !bound.has(key)) return missingBinding("ledger", "the ranked baseline occurrence has no live foreign id", key);
  return { status: "ok", facts: { records, drawn, keyOfId, bound, keyOfForeign, nesting: nestingRead.nesting, zones: nestingRead.zones } };
}
/** Reads carrier facts; malformed carriers are unverified, never a throw. */
export function readFacts(carrier: PivotCarrier, ledger: readonly LedgerEntry[]): FactsRead {
  try { return readFactsInner(carrier, ledger); } catch { return { status: "unverified", diagnostics: [mismatch("carrier", "carrier facts could not be read")] }; }
}
