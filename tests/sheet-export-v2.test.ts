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
