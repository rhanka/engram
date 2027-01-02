import { expect, it } from "vitest";
import { LinkedRefusal } from "../src/retrieval/linked/refusal.js";
import * as node from "../src/sheet-ontology/index.js";
import { createSheetOntologyBrowser, exportBaselineTab } from "../src/sheet-ontology-browser.js";
import { change, format, multi } from "./helpers/sheet-v2.js";
import fx from "./fixtures/sheet-ontology/fx-01-generic-minimal.json";
const browser = { ...createSheetOntologyBrowser(node.NODE_SHEET_CRYPTO_PORT), exportBaselineTab };
for (const api of [node, browser]) {
  it("lifts split, reordered headers and emits declared cells on part 1 in declaration order", () => {
    const read = api.importSheetTabsV2([multi]); if (!read.ok) throw read;
    const { views, meta } = read.bundles[0]!;
    expect([meta, Object.keys(views), views.z!.view.revision, views.z!.viewSchemaVersion, views.a!.viewSchemaVersion]).toEqual([
      { format: "0.2.0", spelling: format, documentId: "document:fx01" }, ["a","z"], 7, "1", "2"]);
    const out = api.exportSheetTabsV2([multi]); if (!out.ok) throw out;
    const rows = out.tabs[0]!.rows;
    expect(rows[0]).toEqual(["type","key","value","part","view.x","view.y","view.w","view.h","view.via"]);
    expect(rows[1]![2]).toBe("format: engram.sheet-diagram/0.2.0");
    expect(rows.slice(3).map(r => [r[1], ...r.slice(3)])).toEqual([
      ["view:a","","0","0","","","[]"], ["view:z","1","3","4","50","60",'["É,a","b"]'], ["view:z","2","","","","",""]]);
    expect(api.importSheetTabsV2(out.tabs)).toMatchObject({ ok: true, bundles: [{ views: { z: { layout: { presentation: { via: ["É,a","b"] } } } } }] });
    expect(api.exportBaselineTab(fx.tabs[0]!)).toMatchObject({ ok: true, rows: fx.tabs[0]!.rows.map(r => r.map(c => c.replace("diagram/1","diagram/0.1.0"))) });
  });
  it.each([
    [format, "engram.sheet-diagram/1", "sheet-format-unsupported"], [format,"engram.sheet-diagram/2","sheet-format-unsupported"],
    ["zoom: 1","zoom: bad","invalid-layout-camera"], ["via: []","bpmnDi: {}","invalid-model"],
    ["cb103606","ab103606","sheet-metamodel-digest-mismatch"], ["2.0.0","2.0.1","sheet-metamodel-unresolved"],
    ['["É,a","b"]','["b"]',"view-column-cell-mismatch"], ["view:z","view:a","sheet-part-sequence-invalid"],
  ])("closes both operations on %s → %s", (from,to,reason) => {
    for (const operation of [api.importSheetTabsV2, api.exportSheetTabsV2]) {
      const r = operation([change(from,to)]);
      expect(r).toBeInstanceOf(LinkedRefusal); expect(r).toMatchObject({ ok: false, code: "invalid_input", reason, tab: "Two" });
    }
  });
}
it.each([["z".repeat(64)], [["a".repeat(64)]]])("refuses a malformed runtime occurrence digest after startup %#", async bad => {
  const { diFixture } = await import("./helpers/sheet-v2-di.js");
  const { tab } = diFixture();
  const api = createSheetOntologyBrowser({ sha256Hex: text => text === '["D","entity:Task_1",0]' ? bad as string : node.NODE_SHEET_CRYPTO_PORT.sha256Hex(text) });
  for (const op of [api.importSheetTabsV2, api.exportSheetTabsV2, api.validateSheetTabsV2]) {
    const result = op([tab]);
    expect(result).toBeInstanceOf(LinkedRefusal);
    expect(result).toMatchObject({ ok: false, code: "invalid_input", reason: "invalid-layout-key", tab: "DI", subjectRef: "o", row: 13 });
  }
});

it("converts a linked baseline workbook and reopens it with the current archi pin", async () => {
  const { migrateSheetTabs } = await import("../src/versions-migrate/sheets.js");
  const legacyDigest = "81ed1a11925f9bb1d644a839cad788555ffeea876c8c09d2d0a34d6981e8b344";
  const currentDigest = "cc9a011c5a3f9186137ee7c838f2592b9131e8c98aef86fdbe4a0cc1f4104587";
  const tab = (name: string, source?: string) => ({ name, rows: [
    ["type", "key", "value"],
    ["meta", "engram.diagram", [
      "format: engram.sheet-diagram/1", "documentId: document:invented", "schemaVersion: {major: 1, minor: 1}",
      "revision: 4", "metamodel: archi", "ref: 1.0.0", "contentDigest: " + legacyDigest,
      "profileRefs: [archi@1]", ...(source ? ["semanticSourceTab: " + source] : []),
    ].join("\n")],
    ...(source ? [["view", "view:north", "semanticDocumentId: document:invented\nrevision: 6\nviewSchemaVersion: '2'\nfilters: []\npresentation: {camera: {x: 0, y: 0, zoom: 1}}"]] : []),
  ] });
  const converted = migrateSheetTabs([tab("Source"), tab("North", "Source")]);
  expect(converted[0]!.rows[1]![2]).toContain(currentDigest);
  for (const api of [node, browser]) {
    const withUserColumn = converted.map(tab => {
      const width = tab.rows[0]!.length;
      return { ...tab, rows: tab.rows.map((row, index) => [
        ...Array.from({ length: width }, (_, column) => row[column] ?? ""), index ? "Keep" : "Équipe Notes",
      ]) };
    });
    const encoded = api.exportSheetTabs0xy(withUserColumn);
    if (!encoded.ok) throw encoded;
    expect(encoded.tabs[0]!.rows[0]!.at(-1)).toBe("Équipe Notes");
    expect(encoded.tabs[0]!.rows[1]!.at(-1)).toBe("Keep");
    expect(api.importSheetTabs0xy(encoded.tabs)).toMatchObject({ ok: true, bundles: [
      { document: { schemaVersion: "0.2.0", profileRefs: ["archi@0.2.0"], revision: 4 } },
      { meta: { semanticSourceTab: "Source" }, views: { north: { viewSchemaVersion: "0.3.0", view: { revision: 6 } } } },
    ] });
  }
  expect(migrateSheetTabs(converted)).toEqual(converted);
  const stale = tab("Source");
  stale.rows[1]![2] = stale.rows[1]![2]!.replace(legacyDigest, "a".repeat(64));
  expect(() => migrateSheetTabs([stale, tab("North", "Source")])).toThrow();
  const draft = tab("Source");
  draft.rows[1]![2] = draft.rows[1]![2]!.replace("engram.sheet-diagram/1", "engram.sheet-diagram/2");
  expect(() => migrateSheetTabs([draft])).toThrow(/format/);
  expect(() => migrateSheetTabs([tab("Source"), tab("Source")])).toThrow(/Duplicate/);
  const metamodels = node.buildNativeMetamodelRows0xy();
  if (!metamodels.ok) throw metamodels.diagnostics;
  expect(browser.buildNativeMetamodelRows0xy()).toEqual(metamodels);
  expect(browser.importSheetTabs0xy([...converted, { name: "_engram_metamodels", rows: metamodels.rows }])).toMatchObject({ ok: true });
});

it("round trips BPMN DI with the explicit current Sheet profile", async () => {
  const { DI_MINIMAL_XML } = await import("./bpmn/di-xml-fixture.js");
  const bytes = new TextEncoder().encode(DI_MINIMAL_XML);
  const original = browser.exchangeBpmnSheet(bytes);
  if (!original.ok) throw new Error(original.reason);
  const current = browser.exchangeBpmnSheet(bytes, { current: true });
  if (!current.ok) throw new Error(current.reason);
  expect(current.xml).toBe(original.xml);
  const { migrateSheetTabs } = await import("../src/versions-migrate/sheets.js");
  const migrated = migrateSheetTabs([{ name: "BPMN", rows: original.rows }]);
  expect(browser.exportBpmnSheet(migrated, { current: true })).toMatchObject({ ok: true, xml: current.xml });
  expect(current.bundle.document).toMatchObject({ profileRefs: ["bpmn@0.3.0"], schemaVersion: "0.2.0" });
  expect(node.importSheetTabs0xy([{ name: "BPMN", rows: current.rows }])).toMatchObject({
    ok: true, bundles: [{ views: { Diag_M: { viewSchemaVersion: "0.3.0" } } }],
  });
});

it("reissues baseline cards, typedefs and the full native metamodel tab", async () => {
  const { migrateSheetTabs } = await import("../src/versions-migrate/sheets.js");
  const presentationDigest = "74dadb9c31fff7653ca31692d8db3cfea782baea8d9268a3c20982ea8ab0aeae";
  const tabs = structuredClone(fx.tabs);
  for (const tab of tabs) {
    for (const row of tab.rows) {
      if (row[1]?.startsWith("view:")) row[2] = row[2]!.replace("b".repeat(64), presentationDigest);
      if (row[1] === "typedef:typedef:fx") row[2] = row[2]!.replace("attributes:\n", "attributes:\n  - kind: text\n    name: type\n");
    }
    tab.rows.push(["entity", "entity:qualified", "type: generic@2:node\nattributes: {}"]);
    tab.rows.push(["entity", "entity:custom", 'type: typedef:fx\nattributes: { type: "ops@example.com:8080" }']);
  }
  const metamodels = node.buildNativeMetamodelRows();
  if (!metamodels.ok) throw metamodels.diagnostics;
  const notes = { name: "Notes", rows: [["Notes"], ["engram.diagram"]] };
  const converted = migrateSheetTabs([...tabs, { name: "_engram_metamodels", rows: metamodels.rows }, notes]);
  expect(converted.at(-1)).toEqual(notes);
  expect(JSON.stringify(converted[0])).toContain("profile: generic@0.3.0");
  expect(JSON.stringify(converted[0])).not.toContain("generic@2");
  expect(JSON.stringify(converted[0])).toContain("ops@example.com:8080");
  expect(JSON.stringify(converted.find(tab => tab.name === "_engram_metamodels"))).toContain("archimate-compact-0.1.0");
  expect(node.importSheetTabs0xy(converted)).toMatchObject({ ok: true });
});
