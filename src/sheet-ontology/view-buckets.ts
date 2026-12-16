// A3 (NOTE §6 row A3, §3 rows): under `view:<viewId>` every child bucket spells `<bucket>:<N>:<viewId>:<id>` (A2 `view-key`),
// so assembly is by type and full key and never by position: rows split across the tab, reordered or carried in `part`s land in
// the scope their own key names, and the `summaryLabels: {}` marker lifts into its own view only. Closed codes; no throw.
import { isRecord } from "./metamodel-rows.js";
import { decodeViewKey } from "./view-key.js";

/** §1.3 view bucket ranks in emission order (`group` 10 … `summary` 14). */
export const VIEW_BUCKET_ORDER = ["group", "occ", "pocc", "rocc", "summary"] as const;
export type ViewBucket = (typeof VIEW_BUCKET_ORDER)[number];
/** Closed refusals: an undecodable key or inner id, a scope with no header, a binding into another view, a second
 * header or duplicate child row, and an inline summary map that is neither absent nor `{}`. A present inner
 * identifier that is not the expected string (including `null`) is a mismatch, never coerced. A4/B1 map these
 * onto `sheet-dangling-reference`, `sheet-invalid-key`, `sheet-duplicate-key`, `sheet-semantic-shape-invalid`. */
export type ViewBucketRefusal = "invalid-view-key" | "orphan-view-row" | "cross-view-binding" | "duplicate-view-header" | "duplicate-view-row" | "inline-summary-labels";
/** The stage-5 identity assembly needs; `DecodedRow` is assignable and the cells stay upstream. */
export interface ViewRow { readonly type: string; readonly key: string; readonly row: number; readonly value: Readonly<Record<string, unknown>> }
export interface ViewSlice { readonly id: string; readonly row: ViewRow }
export interface ViewScope { readonly viewId: string; readonly header: ViewRow; readonly summaryMarker: boolean; readonly buckets: Readonly<Record<ViewBucket, readonly ViewSlice[]>> }
export type ViewBucketAssembly = { readonly ok: true; readonly views: readonly ViewScope[] } | { readonly ok: false; readonly code: ViewBucketRefusal; readonly subjectRef: string; readonly row: number };
const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0), isBucket = (b: string): b is ViewBucket => (VIEW_BUCKET_ORDER as readonly string[]).includes(b);
const refuse = (code: ViewBucketRefusal, subjectRef: string, row: number): ViewBucketAssembly => Object.freeze({ ok: false, code, subjectRef, row });
/** §1.3 key identity: an inner `viewId`/`id` naming another view is a cross-view binding, never a lift; only an own property is read (M-12).
 * `foreign` yields `undefined` when absent or matching, the mismatching string itself, or `null` for any other
 * present value (`null`, number, object): callers test `!== undefined` explicitly (never `??`, which discards
 * `null`) and never `String(...)` a non-string, so `{ toString: null }` refuses closed instead of throwing. */
const own = (value: unknown, field: string): unknown => { try { return isRecord(value) && Object.hasOwn(value, field) ? value[field] : undefined; } catch { return null; } };
const foreign = (value: unknown, field: "viewId" | "id", expected: string): string | null | undefined => { const inner = own(value, field); if (inner === undefined || inner === expected) return undefined; return typeof inner === "string" ? inner : null; };
/** §3 rows: one sorted scope per `view:<viewId>`, in `viewId` order. Pass 1 reads every header, so a child listed above
 * its header is never an orphan; pass 2 binds each child to the scope its key names; pass 3 lifts each scoped `{}` marker. */
export function assembleViewBuckets(rows: readonly ViewRow[]): ViewBucketAssembly {
  if (!Array.isArray(rows)) return refuse("invalid-view-key", "", 0);
  const headers = new Map<string, ViewRow>(), buckets = new Map<string, Record<ViewBucket, ViewSlice[]>>(), seenChildKeys = new Set<string>();
  for (const row of rows) {
    if (typeof row?.key !== "string") return refuse("invalid-view-key", "", 0);
    if (row.type !== "view" || !row.key.startsWith("view:")) continue;
    // The header stays unscoped: `view:<viewId>` names the view every `<bucket>:<N>:<viewId>:*` row below joins.
    const viewId = row.key.slice(5), byView = foreign(row.value, "viewId", viewId), bound = byView !== undefined ? byView : foreign(row.value, "id", viewId);
    if (viewId === "") return refuse("invalid-view-key", row.key, row.row);
    if (bound !== undefined) return refuse("cross-view-binding", bound ?? row.key, row.row);
    if (headers.has(viewId)) return refuse("duplicate-view-header", viewId, row.row);
    headers.set(viewId, row);
    buckets.set(viewId, { group: [], occ: [], pocc: [], rocc: [], summary: [] });
  }
  for (const row of rows) {
    if (row.type !== "view" || row.key.startsWith("view:")) continue;
    const read = decodeViewKey(row.key);
    if (!read.ok || !isBucket(read.parts.bucket)) return refuse("invalid-view-key", row.key, row.row);
    const { bucket, viewId, id } = read.parts, otherView = foreign(row.value, "viewId", viewId), otherId = foreign(row.value, "id", id);
    if (otherView !== undefined) return refuse("cross-view-binding", otherView ?? row.key, row.row);
    if (otherId !== undefined) return refuse("invalid-view-key", otherId ?? row.key, row.row);
    const scope = buckets.get(viewId);
    if (scope === undefined) return refuse("orphan-view-row", row.key, row.row);
    // Equal child keys refuse instead of preserving input order, so reordering a tab stays deterministic
    // even when upstream `(type, key)` uniqueness (groupRows/checkKeys) was not enforced by the caller.
    if (seenChildKeys.has(row.key)) return refuse("duplicate-view-row", row.key, row.row);
    seenChildKeys.add(row.key);
    scope[bucket].push({ id, row });
  }
  const views: ViewScope[] = [];
  for (const viewId of [...headers.keys()].sort(cmp)) {
    const header = headers.get(viewId)!, scope = buckets.get(viewId)!, marker = own(header.value, "summaryLabels"), lifted = isRecord(marker) && Object.keys(marker).length === 0;
    // §1.3: the marker is `{}` or absent, so neither a non-empty inline map nor a marker beside a summary row admits.
    if (marker !== undefined && !lifted) return refuse("inline-summary-labels", viewId, header.row);
    if (lifted && scope.summary.length > 0) return refuse("inline-summary-labels", viewId, header.row);
    for (const bucket of VIEW_BUCKET_ORDER) scope[bucket].sort((a, b) => cmp(a.row.key, b.row.key));
    views.push(Object.freeze({ viewId, header, summaryMarker: lifted, buckets: scope }));
  }
  return { ok: true, views: Object.freeze(views) };
}
