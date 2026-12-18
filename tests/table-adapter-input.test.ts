import { expect, it } from "vitest";
import { LinkedRefusal } from "../src/retrieval/linked/refusal.js";
import { adaptTables, type TableMapping, type WorkbookSnapshot } from "../src/table-adapter/index.js";
import { book, mapping, row, service, services } from "./helpers/table-adapter.js";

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
  }
});
