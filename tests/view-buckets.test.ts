import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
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
it("refuses invalid keys, orphans and cross-view bindings with closed codes", () => {
  const header = row("view:a");
  const child = (value: Record<string, unknown>) => [header, row("occ:1:a:e1", value)];
  const bad = { toString: null };
  const boom = { toString: (): never => { throw new Error("boom"); } };
  const bindings = [{ viewId: "b" }, { viewId: null }, { id: null }, { viewId: null, id: "a" }, { viewId: "a", id: null },
    { viewId: bad }, { id: bad }, { viewId: boom }, { viewId: 42 }];
  const dup = [header, row("occ:1:a:e1", {}, 3), row("occ:1:a:e1", { id: "e1" }, 4)];
  const cases = {
    "orphan-view-row": [[row("occ:1:a:e1")], [header, row("occ:2:bb:e1")]],
    "duplicate-view-header": [[header, row("view:a", {}, 3)]],
    "invalid-view-key": [[header, row("occ:0:a:e1")], [row("view:")], child({ id: "e2" }), child({ id: bad }), child({ id: 42 })],
    "cross-view-binding": [...bindings.map((value) => [row("view:a", value)]), child({ viewId: "b" }), child({ viewId: bad })],
    "duplicate-view-row": [dup, [...dup].reverse()],
  };
  for (const [expected, inputs] of Object.entries(cases)) expect(inputs.map(code)).toEqual(Array(inputs.length).fill(expected));
  expect(assembleViewBuckets([row("occ:1:a:e1", {}, 7)])).toEqual({ ok: false, code: "orphan-view-row", subjectRef: "occ:1:a:e1", row: 7 });
  expect([null, {}, "view:a", [42]].map(code).every((c) => CODES.includes(c))).toBe(true);
});

it("keeps the A3 tests within 48 counted lines", () => {
  const lines = readFileSync(new URL(import.meta.url), "utf8").split("\n");
  expect(lines.filter((line) => /\S/.test(line) && !/^\s*(?:\/\/|\/\*|\*)/.test(line)).length).toBeLessThanOrEqual(48);
});
