import { expect, it } from "vitest";
import { adaptTables, type TableRow } from "../src/table-adapter/index.js";
import { B1, R3, mapping, pin, row, service, links, components, services } from "./helpers/table-adapter.js";

function withLinks(...rows: TableRow[]) {
  return adaptTables(mapping, { ...pin, tabs: [components, services, { ...links, rows }] });
}

it("accounts for excluded, undeclared, missing and changed tabs, including duplicate headers", () => {
  const sheets = [
    { ...services, name: "Notes" }, { ...services, name: "constructor" },
    { ...services, headers: ["Code", "Code"] }, { ...links, headers: ["Claim", "Provider", "Offer"] },
  ];
  const config = { ...mapping, tabs: { ...mapping.tabs, Notes: "excluded" as const } };
  const out = adaptTables(config, { ...pin, tabs: sheets });
  // Compare entries because the tab named constructor shadows the object's constructor.
  expect(Object.entries(out.inventory)).toStrictEqual(Object.entries({
    Components: { state: "missing", rows: 0, accepted: 0 },
    Notes: { state: "excluded", rows: 2, accepted: 0 },
    Realizations: { state: "unresolved", rows: 2, accepted: 0 },
    Services: { state: "unresolved", rows: 2, accepted: 0 },
    constructor: { state: "unresolved", rows: 2, accepted: 0 },
  }));
  expect(out.diagnostics).toStrictEqual([
    { code: "missing-tab", tab: "Components" },
    { code: "skipped-tab", tab: "Notes", reason: "excluded" },
    { code: "changed-header", tab: "Realizations", column: "Rating" },
    { code: "changed-header", tab: "Services", column: "Code" },
    { code: "skipped-tab", tab: "constructor", reason: "unmapped" },
  ]);
  expect(out.entities).toStrictEqual({});
  expect(out.relations).toStrictEqual({});
});

it("quarantines every colliding row before decoding attributes or joining across tabs", () => {
  const config = { ...mapping, tabs: { ...mapping.tabs, More: service } };
  const more = { ...services, name: "More", rows: [row(10, "B1")] };
  const claims = [row(4, "R3", "B1", "S1", null), row(2, "R8", "B1", "S1"), row(6, "R8", "B1", "S1", 1)];
  const tabs = [more, components, services, { ...links, rows: claims }];
  const out = adaptTables(config, { ...pin, tabs });
  expect(out.diagnostics).toStrictEqual([
    { code: "duplicate-key", tab: "Components", cell: "C3", nativeId: "B1" },
    { code: "duplicate-key", tab: "More", cell: "A10", nativeId: "B1" },
    { code: "duplicate-key", tab: "Realizations", cell: "A2", nativeId: "R8" },
    { code: "ambiguous-end", tab: "Realizations", cell: "B4", nativeId: "R3", reference: "B1" },
    { code: "duplicate-key", tab: "Realizations", cell: "A6", nativeId: "R8" },
  ]);
  expect(out.entities[B1]).toBeUndefined();
  expect(out.observations[R3]).toBeUndefined();
  expect(out.relations).toStrictEqual({});
  expect(out.inventory.Components).toStrictEqual({ state: "mapped", rows: 3, accepted: 2 });
  const shuffled = tabs.reverse().map(t => ({ ...t, rows: [...t.rows].reverse() }));
  expect(JSON.stringify(adaptTables(config, { ...pin, tabs: shuffled }))).toBe(JSON.stringify(out));
});

it("reports reversed ends only for a valid swapped pair and never repairs or draws them", () => {
  const out = withLinks(row(2, "R1", "S1", "B1", null), row(3, "R2", "S1", "S2", null),
    row(4, "R3", "B1", "B1", null), row(5, "R4", "I1", "D1", null),
    row(6, "R5", "S1", "I1", null), row(7, "R6", "D1", "B1", null));
  const tab = "Realizations";
  expect(out.diagnostics).toStrictEqual([
    { code: "reversed-ends", tab, nativeId: "R1", cells: ["B2", "C2"] },
    { code: "wrong-end-type", tab, cell: "B3", nativeId: "R2", reference: "S1" },
    { code: "wrong-end-type", tab, cell: "C4", nativeId: "R3", reference: "B1" },
    { code: "dangling-end", tab, cell: "B5", nativeId: "R4", reference: "I1" },
    { code: "dangling-end", tab, cell: "C5", nativeId: "R4", reference: "D1" },
    { code: "wrong-end-type", tab, cell: "B6", nativeId: "R5", reference: "S1" },
    { code: "dangling-end", tab, cell: "C6", nativeId: "R5", reference: "I1" },
    { code: "dangling-end", tab, cell: "B7", nativeId: "R6", reference: "D1" },
    { code: "wrong-end-type", tab, cell: "C7", nativeId: "R6", reference: "B1" },
  ]);
  expect(out.relations).toStrictEqual({});
});

it("does not infer text keys from numbers, or accept uncached, blank and mistyped fields", () => {
  const out = withLinks(row(2, null), row(3, 1), row(4, "  "), row(5, "R1", "B1"),
    row(6, "R2", 1, "S1", null), row(7, "R3", "B1", "", null), row(8, "R4", "B1", "S1", Infinity),
    row(9, "R5", "B1", "S1", "1"), row(10), row(11, false));
  const tab = "Realizations";
  expect(out.diagnostics).toStrictEqual([
    { code: "missing-key", tab, cell: "A2" }, { code: "lossy-key", tab, cell: "A3" },
    { code: "missing-key", tab, cell: "A4" }, { code: "missing-cache", tab, cell: "C5" },
    { code: "lossy-key", tab, cell: "B6" }, { code: "missing-key", tab, cell: "C7" },
    { code: "invalid-field", tab, cell: "D8" }, { code: "invalid-field", tab, cell: "D9" },
    { code: "missing-cache", tab, cell: "A10" }, { code: "lossy-key", tab, cell: "A11" },
  ]);
  expect(out.relations).toStrictEqual({});
});

it("quarantines mistyped attributes and recognizes declared null tokens", () => {
  const rows = [row(2, "yes", "Store", "B1"), row(3, true, 1, "B2"), row(4, false, "Store", "n/a"), row(5, true, false, "B3")];
  const out = adaptTables(mapping, { ...pin, tabs: [services, { ...components, rows }, { ...links, rows: [] }] });
  expect(out.diagnostics).toStrictEqual([
    { code: "invalid-field", tab: "Components", cell: "A2" },
    { code: "invalid-field", tab: "Components", cell: "B3" },
    { code: "missing-key", tab: "Components", cell: "C4" },
    { code: "invalid-field", tab: "Components", cell: "B5" },
  ]);
  expect(out.inventory.Components?.accepted).toBe(0);
});

it("distinguishes an absent cache from an explicit null in optional fields", () => {
  const out = adaptTables(mapping, { ...pin, tabs: [
    { ...links, rows: [row(3, "R1", "B1", "S1")] }, services,
    { ...components, rows: [...components.rows, row(7, true, undefined, "B2")] },
  ] });
  expect(out.diagnostics).toStrictEqual([
    { code: "missing-cache", tab: "Components", cell: "B7" },
    { code: "missing-cache", tab: "Realizations", cell: "D3" },
  ]);
  expect(out.inventory.Components?.accepted).toBe(3);
  expect(out.relations).toStrictEqual({});
});

it("requires each endpoint and attribute header even when a tab has no rows", () => {
  const out = adaptTables(mapping, { ...pin, tabs: [
    { ...links, headers: ["Claim", "Provider", "Rating"], rows: [] },
    { ...components, headers: ["Asset #", "Live?"], rows: [] }, services,
  ] });
  expect(out.diagnostics).toStrictEqual([
    { code: "changed-header", tab: "Components", column: "Display name" },
    { code: "changed-header", tab: "Realizations", column: "Offer" },
  ]);
});
