// B1 (NOTE §6 row B1, amendment §2): entity/relation layout keys are recomputed pivot-r5 `occurrenceKey(viewId, recordRef, 0)` tuples, never the sheet-local id — the owning occurrence supplies the semantic ref (`entity`/`relation`), the local id only binds references to it.
/** Closed refusals: an unreadable view/slice, a duplicate tuple under one key, a key or local id that no longer decides one binding, and a semantic ref or endpoint occurrence with nothing in this view to bind. */
import { deriveOccurrenceKey } from "../diagram-pivot/keys-base32.js";
import type { SheetCryptoPort } from "./types.js";
import { isRecord } from "./metamodel-rows.js";
import type { ViewScope, ViewSlice } from "./view-buckets.js";
export type LayoutKeyRefusal = "invalid-layout-key" | "duplicate-layout-key" | "ambiguous-layout-key" | "orphan-layout-binding";
export type LayoutKeyKind = "entity" | "relation";
export interface LayoutKeyEntry { readonly kind: LayoutKeyKind; readonly id: string; readonly recordRef: string; readonly key: string; readonly slice: ViewSlice }
export type LayoutKeyFor = { readonly ok: true; readonly key: string } | { readonly ok: false; readonly code: LayoutKeyRefusal };
export type LayoutKeyAssembly =
  | { readonly ok: true; readonly viewId: string; readonly entities: readonly LayoutKeyEntry[]; readonly relations: readonly LayoutKeyEntry[]; readonly byKey: ReadonlyMap<string, LayoutKeyEntry> }
  | { readonly ok: false; readonly code: LayoutKeyRefusal; readonly subjectRef: string; readonly row: number };
const refuse = (code: LayoutKeyRefusal, subjectRef: string, row: number): LayoutKeyAssembly => Object.freeze({ ok: false, code, subjectRef, row });
const own = (value: unknown, field: string): unknown => (isRecord(value) && Object.hasOwn(value, field) ? value[field] : undefined);
/** The recomputed tuple key of one semantic ref in one view: a missing ref binds nothing (orphan), an unreadable view is invalid. */
export function layoutKeyFor(viewId: unknown, recordRef: unknown, crypto?: SheetCryptoPort): LayoutKeyFor {
  if (typeof recordRef !== "string" || recordRef.trim() === "") return { ok: false, code: "orphan-layout-binding" };
  if (typeof viewId !== "string" || viewId.trim() === "") return { ok: false, code: "invalid-layout-key" };
  const derived = deriveOccurrenceKey(viewId, recordRef, 0, crypto?.sha256Hex.bind(crypto)); return derived.status === "ok" ? { ok: true, key: derived.key } : { ok: false, code: "invalid-layout-key" };
}
/** Indexes one A3 scope by recomputed key in bucket order. Endpoint `occurrence`s must name an occ local id of this view; endpoint shapes, ports, parents, groups and document-level refs are B2–B5/B8 layers. Closed codes; no throw. */
export function assembleLayoutKeys(scope: ViewScope, crypto?: SheetCryptoPort): LayoutKeyAssembly {
  if (typeof scope?.viewId !== "string" || scope.viewId.trim() === "" || !Array.isArray(scope.buckets?.occ) || !Array.isArray(scope.buckets?.rocc)) return refuse("invalid-layout-key", "", 0);
  const viewId = scope.viewId, entities: LayoutKeyEntry[] = [], relations: LayoutKeyEntry[] = [], byKey = new Map<string, LayoutKeyEntry>(), occLocal = new Set<string>();
  const build = (kind: LayoutKeyKind, slices: readonly ViewSlice[], field: string, seen: Set<string>, out: LayoutKeyEntry[]): LayoutKeyAssembly | null => {
    for (const slice of slices) {
      const at = typeof slice?.row?.row === "number" ? slice.row.row : 0, id = typeof slice?.id === "string" ? slice.id : "", recordRef = own(slice?.row?.value, field), derived = layoutKeyFor(viewId, recordRef, crypto);
      if (!derived.ok) return refuse(derived.code, id, at);
      if (id === "") return refuse("invalid-layout-key", id, at);
      if (seen.has(id)) return refuse("ambiguous-layout-key", id, at);
      const prior = byKey.get(derived.key);
      if (prior !== undefined) return refuse(prior.kind === kind ? "duplicate-layout-key" : "ambiguous-layout-key", derived.key, at);
      seen.add(id); const entry = Object.freeze({ kind, id, recordRef: recordRef as string, key: derived.key, slice }); byKey.set(derived.key, entry); out.push(entry);
    }
    return null;
  };
  const bad = build("entity", scope.buckets.occ, "entity", occLocal, entities) ?? build("relation", scope.buckets.rocc, "relation", new Set(), relations);
  if (bad !== null) return bad;
  for (const entry of relations) {
    const ends = own(entry.slice.row.value, "endpoints"); if (!Array.isArray(ends)) continue;
    for (const end of ends) { const occurrence = own(end, "occurrence"); if (typeof occurrence !== "string" || !occLocal.has(occurrence)) return refuse("orphan-layout-binding", typeof occurrence === "string" ? occurrence : entry.id, entry.slice.row.row); }
  }
  return { ok: true, viewId, entities: Object.freeze(entities), relations: Object.freeze(relations), byKey };
}
