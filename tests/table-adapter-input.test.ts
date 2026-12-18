import { expect, it, vi } from "vitest";
import { LinkedRefusal } from "../src/retrieval/linked/refusal.js";
import { adaptTables, type TableMapping, type WorkbookSnapshot } from "../src/table-adapter/index.js";
import { book, component, mapping, realization, row, service, services } from "./helpers/table-adapter.js";

function refuses(config: TableMapping, snapshot: WorkbookSnapshot, code = "invalid_input") {
  let error: unknown;
  try { adaptTables(config, snapshot); } catch (caught) { error = caught; }
  expect(error).toBeInstanceOf(LinkedRefusal);
  expect(error).toMatchObject({ code });
}

it("refuses unsupported versions and missing scope or source pins", () => {
  refuses({ ...mapping, version: 2 } as unknown as TableMapping, book, "unsupported_version");
  refuses({ ...mapping, namespace: " " }, book);
  refuses({ ...mapping, profile: "" }, book);
  refuses({ ...mapping, tabs: { Services: { ...service, domain: "" } } }, book);
  refuses(mapping, { ...book, revision: " " });
  refuses(mapping, { ...book, digest: "bad" });
});

it("refuses duplicate tabs or coordinates and invalid spreadsheet row numbers", () => {
  refuses(mapping, { ...book, tabs: [services, services] });
  for (const rows of [[row(2, "S1"), row(2, "S2")], [row(0)], [row(1.5)], [row(1048577)]]) {
    refuses(mapping, { ...book, tabs: [{ ...services, rows }] });
  }
});

it("refuses blank roles and references in the descriptor", () => {
  const links = mapping.tabs.Realizations;
  for (const changes of [{ role: " " }, { type: "" }, { domain: "" }, { column: "" }]) {
    const target = { ...links.target, ...changes };
    refuses({ ...mapping, tabs: { Realizations: { ...links, target } } }, book);
    refuses({ ...mapping, tabs: { ...mapping.tabs, Realizations: { ...links, target } } }, book);
  }
});

it.each([
  ["unknown rule kind", { ...service, kind: "other" }],
  ["unknown attribute kind", { ...component, attributes: { name: { column: "Label", kind: "date" } } }],
  ["source domain without entities", { ...realization, source: { ...realization.source, domain: "links" } }],
  ["target type without entities in its domain", { ...realization, target: { ...realization.target, type: "Group" } }],
] as const)("refuses %s even on a missing tab before reading rows", (_, rule) => {
  const readRows = vi.fn(() => services.rows);
  const sheet = { ...services, get rows() { return readRows(); } };
  const config = { ...mapping, tabs: { ...mapping.tabs, Z: rule } };
  refuses(config as TableMapping, { ...book, tabs: [sheet] });
  expect(readRows).not.toHaveBeenCalled();
});

it.each([
  ["null mapping", null],
  ["non-string namespace", { ...mapping, namespace: 5 }],
  ["array of rules", { ...mapping, tabs: [] }],
  ["string rule", { ...mapping, tabs: { Services: "foo" } }],
  ["null rule", { ...mapping, tabs: { Services: null } }],
  ["non-array null tokens", { ...mapping, tabs: { Services: { ...service, nulls: "none" } } }],
  ["null attribute", { ...mapping, tabs: { Services: { ...service, attributes: { name: null } } } }],
  ["missing endpoint", { ...mapping, tabs: { ...mapping.tabs, Realizations: { ...realization, source: null } } }],
] as const)("returns invalid_input for %s", (_, config) => {
  refuses(config as unknown as TableMapping, book);
});

it.each([
  ["null snapshot", null],
  ["non-array tabs", { ...book, tabs: {} }],
  ["null tab", { ...book, tabs: [null] }],
  ["non-array headers", { ...book, tabs: [{ ...services, headers: "Code" }] }],
  ["non-array rows", { ...book, tabs: [{ ...services, rows: {} }] }],
  ["null row among valid rows", { ...book, tabs: [{ ...services, rows: [row(2, "S"), null] }] }],
  ["non-object row", { ...book, tabs: [{ ...services, rows: [5] }] }],
  ["non-array values", { ...book, tabs: [{ ...services, rows: [{ row: 2, values: "S1" }] }] }],
] as const)("returns invalid_input for %s", (_, snapshot) => {
  refuses(mapping, snapshot as unknown as WorkbookSnapshot);
});

it("refuses the whole workbook for a bad mapped coordinate but skips excluded rows", () => {
  const invalid = { ...services, rows: [row(0, "S3")] };
  const snapshot = { ...book, tabs: [...book.tabs, { ...invalid, name: "More" }] };
  refuses({ ...mapping, tabs: { ...mapping.tabs, More: service } }, snapshot);
  const out = adaptTables({ ...mapping, tabs: { ...mapping.tabs, More: "excluded" } }, snapshot);
  expect(out.diagnostics).toStrictEqual([{ tab: "More", code: "skipped-tab", reason: "excluded" }]);
  expect(out.inventory.Services?.accepted).toBe(2);
});
