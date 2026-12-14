import { describe, expect, it } from "vitest";
import { assembleViewBuckets, VIEW_BUCKET_ORDER, type ViewRow, type ViewScope } from "../src/sheet-ontology/view-buckets.js";

// A3 (NOTE §6 row A3, §3 rows): under `view:<viewId>` a child bucket spells `<bucket>:<N>:<viewId>:<id>` (A2), so
// assembly is by type and full key and never by position: rows split across the tab or reordered keep their scope.
// The `summaryLabels: {}` marker lifts into its own view only; an orphan or a cross-view binding refuses.
const CODES = ["invalid-view-key", "orphan-view-row", "cross-view-binding", "duplicate-view-header", "duplicate-view-row", "inline-summary-labels"];
const row = (key: string, value: Record<string, unknown> = {}, at = 2, type = "view"): ViewRow => ({ type, key, row: at, value });
const code = (rows: unknown): string => { const a = assembleViewBuckets(rows as readonly ViewRow[]); return a.ok ? "admitted" : a.code; };
const scope = (rows: readonly ViewRow[], viewId: string): ViewScope | undefined => { const a = assembleViewBuckets(rows); return a.ok ? a.views.find((v) => v.viewId === viewId) : undefined; };
/** Every assembled row as `<bucket>:<id>`, in the canonical `(bucketRank, key)` order. */
const flat = (v: ViewScope | undefined): string[] => (v === undefined ? [] : VIEW_BUCKET_ORDER.flatMap((b) => v.buckets[b].map((s) => `${b}:${s.id}`)));
const SPLIT: readonly ViewRow[] = [row("occ:6:view-a:e2", {}, 3), row("view:view-b", {}, 4), row("group:6:view-a:g1", {}, 5), row("view:view-a", {}, 6),
  row("occ:6:view-b:f1", {}, 7), row("summary:6:view-a:s1", {}, 8), row("entity", { id: "e1" }, 9, "entity"), row("occ:6:view-a:e10", {}, 10), row("occ:6:view-a:e1", {}, 11)];

describe("A3 view-scoped bucket assembly (`view-buckets`)", () => {
  it("assembles rows split across the tab by type and full key, never by position", () => {
    const assembled = assembleViewBuckets(SPLIT);
    // The header may follow its children: a scope is decided by the key prefix, never by where the row sits.
    expect([assembled.ok, assembled.ok ? assembled.views.map((v) => v.viewId) : []]).toEqual([true, ["view-a", "view-b"]]);
    // Bucket rank then UTF-16 id order (`e1` < `e10` < `e2`), the document row staying out of every bucket.
    expect([flat(scope(SPLIT, "view-a")), flat(scope(SPLIT, "view-b"))])
      .toEqual([["group:g1", "occ:e1", "occ:e10", "occ:e2", "summary:s1"], ["occ:f1"]]);
    // Reordering the tab changes nothing: assembly, not adjacency, decides scope and order.
    expect(assembleViewBuckets([...SPLIT].reverse())).toEqual(assembled);
  });
  it("lifts a scoped `{}` summary marker into its own view only", () => {
    const rows = [row("view:view-a", { summaryLabels: {} }), row("view:view-b", {}, 3), row("summary:6:view-b:s1", {}, 4), row("group:6:view-a:g1", {}, 5)];
    // One marker, one scope: `view-a` declares an empty summary map while `view-b` keeps its own row.
    expect([scope(rows, "view-a")?.summaryMarker, scope(rows, "view-b")?.summaryMarker]).toEqual([true, false]);
    expect([flat(scope(rows, "view-a")), flat(scope(rows, "view-b"))]).toEqual([["group:g1"], ["summary:s1"]]);
    // A marker is `{}` or absent, and it never covers a sibling scope's summary row.
    expect([code([row("view:view-a", { summaryLabels: { s1: "x" } })]), code([row("view:view-a", { summaryLabels: {} }), row("summary:6:view-a:s1")]),
      code(rows)]).toEqual(["inline-summary-labels", "inline-summary-labels", "admitted"]);
  });
  it("refuses orphans, cross-view bindings and duplicate headers with closed codes", () => {
    const cases: readonly (readonly [string, readonly ViewRow[]])[] = [
      ["orphan-view-row", [row("occ:1:a:e1")]], ["orphan-view-row", [row("view:a"), row("occ:2:bb:e1")]],
      ["cross-view-binding", [row("view:a", { viewId: "b" })]], ["cross-view-binding", [row("view:a"), row("occ:1:a:e1", { viewId: "b" })]],
      ["duplicate-view-header", [row("view:a"), row("view:a", {}, 3)]], ["invalid-view-key", [row("view:a"), row("occ:0:a:e1")]],
      ["invalid-view-key", [row("view:")]], ["invalid-view-key", [row("view:a"), row("occ:1:a:e1", { id: "e2" })]],
    ];
    expect(cases.map(([, rows]) => code(rows))).toEqual(cases.map(([expected]) => expected));
    // The refusal names its own defect and row, and never a throw: any host value becomes a closed code.
    expect(assembleViewBuckets([row("occ:1:a:e1", {}, 7)])).toEqual({ ok: false, code: "orphan-view-row", subjectRef: "occ:1:a:e1", row: 7 });
    expect([null, {}, "view:a", [42]].map((v) => code(v)).every((c) => CODES.includes(c))).toBe(true);
  });
  it("refuses a null inner viewId on a header instead of discarding it as absent (MAJOR silent acceptance)", () => {
    expect([code([row("view:a", { viewId: null })]), code([row("view:a", { id: null })]),
      code([row("view:a", { viewId: null, id: "a" })]), code([row("view:a", { viewId: "a", id: null })])])
      .toEqual(["cross-view-binding", "cross-view-binding", "cross-view-binding", "cross-view-binding"]);
  });
  it("refuses malformed inner identifiers without throwing on String conversion (MAJOR unhandled throw)", () => {
    const bad = { toString: null }, boom = { toString: (): string => { throw new Error("boom"); } };
    const cases: readonly (readonly [string, readonly ViewRow[]])[] = [
      ["cross-view-binding", [row("view:a", { viewId: bad })]], ["cross-view-binding", [row("view:a", { id: bad })]],
      ["cross-view-binding", [row("view:a", { viewId: boom })]], ["cross-view-binding", [row("view:a", { viewId: 42 })]],
      ["cross-view-binding", [row("view:a"), row("occ:1:a:e1", { viewId: bad })]],
      ["invalid-view-key", [row("view:a"), row("occ:1:a:e1", { id: bad })]],
      ["invalid-view-key", [row("view:a"), row("occ:1:a:e1", { id: 42 })]],
    ];
    expect(cases.map(([, rows]) => code(rows))).toEqual(cases.map(([expected]) => expected));
  });
  it("refuses duplicate child rows instead of preserving input order for equal keys (MINOR determinism)", () => {
    const dup = [row("view:a"), row("occ:1:a:e1", {}, 3), row("occ:1:a:e1", { id: "e1" }, 4)];
    expect([code(dup), code([...dup].reverse())]).toEqual(["duplicate-view-row", "duplicate-view-row"]);
  });
});
