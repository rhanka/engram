// A4 (NOTE §6 row A4, §3 rows): a slot is `(documentId, viewId)` and never a marker version, so a `/1` tab and a `0.2.0`
// tab claim one slot, and every tab of one document must decode equal r3.2 canonical graph bytes. The document-only slot omits
// `viewId` and sorts first in its document. No derived index is read, so both refusals hold without `_workbook | index/1`.
// Closed codes; no throw. A4 lands this unwired: B1/A5 and C3 are its callers.
import { isRecord } from "./metamodel-rows.js";

/** Closed refusals: a second tab for one slot, unequal graph bytes across one document's slots, a malformed entry. */
export type BookSlotRefusal = "duplicate-slot" | "divergent-graph-bytes" | "invalid-slot";
/** One decoded diagram tab as the slot index reads it: its own identity, marker version and canonical graph bytes. */
export interface BookSlotTab { readonly tab: string; readonly documentId: string; readonly viewId?: string; readonly version: string; readonly graphBytes: string }
/** `viewId` stays omitted for the document-only slot; `tab` and `version` are the tab that claimed the slot. */
export interface BookSlot { readonly documentId: string; readonly viewId?: string; readonly tab: string; readonly version: string }
export type BookSlotIndex = { readonly ok: true; readonly slots: readonly BookSlot[] } | { readonly ok: false; readonly code: BookSlotRefusal; readonly subjectRef: string; readonly tab: string };
const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0), isText = (v: unknown): v is string => typeof v === "string" && v !== "";
const refuse = (code: BookSlotRefusal, subjectRef: string, tab: string): BookSlotIndex => Object.freeze({ ok: false, code, subjectRef, tab });
/** §3 rows: one slot per `(documentId, viewId)`, documents and their slots in UTF-16 order, the document-only slot first. */
export function assembleBookSlots(tabs: readonly BookSlotTab[]): BookSlotIndex {
  if (!Array.isArray(tabs)) return refuse("invalid-slot", "", "");
  const slots = new Map<string, BookSlot>(), graphs = new Map<string, string>();
  for (const entry of tabs) {
    const { tab, documentId, viewId, version, graphBytes } = isRecord(entry) ? entry : {};
    if (!isText(tab) || !isText(documentId) || !isText(version) || typeof graphBytes !== "string" || (viewId !== undefined && !isText(viewId)))
      return refuse("invalid-slot", isText(documentId) ? documentId : "", isText(tab) ? tab : "");
    // The version stays out of the key, so a `/1` tab and a `0.2.0` tab of one view are one slot and one duplicate.
    const key = JSON.stringify([documentId, viewId ?? null]), bytes = graphs.get(documentId);
    if (slots.has(key)) return refuse("duplicate-slot", documentId, tab);
    // §3 rows: slots sharing a document must agree on the r3.2 canonical graph bytes, whatever scope they name.
    if (bytes !== undefined && bytes !== graphBytes) return refuse("divergent-graph-bytes", documentId, tab);
    graphs.set(documentId, graphBytes);
    slots.set(key, Object.freeze({ documentId, ...(viewId === undefined ? {} : { viewId }), tab, version }));
  }
  const ordered = [...slots.values()].sort((a, b) => cmp(a.documentId, b.documentId) || cmp(a.viewId ?? "", b.viewId ?? ""));
  return { ok: true, slots: Object.freeze(ordered) };
}
