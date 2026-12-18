import { expect, it } from "vitest";
import { diFixture } from "./helpers/sheet-v2-di.js";
import { DiPaintRefusal } from "../src/bpmn-profile/di-paint.js";
import { LinkedRefusal } from "../src/retrieval/linked/refusal.js";
import { exportDiagramToSheetRows, importSheetTabsV2, exportSheetTabsV2, NODE_SHEET_CRYPTO_PORT as crypto, type SheetTab } from "../src/sheet-ontology/index.js";
import { change, multi } from "./helpers/sheet-v2.js";
function refused(r: unknown, reason: string, fields = {}) {
  expect(r).toBeInstanceOf(LinkedRefusal);
  expect(r).toMatchObject({ ok: false, code: "invalid_input", reason, ...fields });
}
const append = (...extra: string[][]) => ({ ...multi, rows: [...multi.rows, ...extra] });
const source = { name: "Flat", rows: [["type","key","value"], ["meta","engram.diagram", multi.rows[1]![2] + "\n" + multi.rows[3]![2]!.split("\nsheetColumns")[0]], ["entity","entity:a","type: node\nattributes: {name: Alpha}"]] };
const occ = ["view","occ:1:a:o","id: o\nentity: entity:a\ngeometry: {x: 0, y: 0, width: 2, height: 3}"];
const linked = change("sheetColumns:", "semanticSourceTab: Flat\nsheetColumns:");
it("inherits only the source semantics and scopes empty overrides and child IDs", () => {
  const rows = [...linked.rows, occ, ["constraint","layout.hints","a: 1"], ["constraint","layout.hints:a","{}"]];
  const r = importSheetTabsV2([{ ...linked, rows },source]); if (!r.ok) throw r;
  expect(r.bundles).toMatchObject([{ layoutHints: { a: 1 }, views: { a: { layout: { hints: {}, entities: { o: { box: { width: 2 } } } } } } }, { views: {} }]);
  expect(r.bundles[0]!.document.entities["entity:a"]).toMatchObject({ id: "entity:a", attributes: { name: { kind: "text", value: "Alpha" } } });
  expect(exportSheetTabsV2([source])).toEqual({ ok: true, tabs: [source] });
});
it("retains fractional DI on a real BPMN graph and gates it on both paths", () => {
  const { tab, model, plane, shape } = diFixture();
  expect(importSheetTabsV2([tab])).toMatchObject({ ok: true, bundles: [{ views: { D: { layout: { entities: { o: { box: { x: -2.5 }, bpmnDi: { id: "S" } } } } } } }] });
  expect(exportSheetTabsV2([tab])).toEqual({ ok: true, tabs: [tab] });
  for (const op of [importSheetTabsV2,exportSheetTabsV2]) {
    const r = op([{ ...tab, rows: [...model.rows, plane, [...shape.slice(0,2),shape[2]+"\nz: 0"]] }]);
    expect(r).toBeInstanceOf(DiPaintRefusal);
    refused(r,"layout-conflict",{ subjectRef: "D", tab: "DI", row: model.rows.length + 1 });
  }
});
const withoutVia = change("view.via","view.route");
it.each<[SheetTab,string]>([
  [{ ...multi, rows: [multi.rows[0]!,...multi.rows.slice(2)] }, "sheet-marker-missing"],
  [{ ...multi, rows: [["type","type"]] }, "sheet-header-invalid"],
  [append(["view","view:"+"x".repeat(196),"{}"]), "sheet-invalid-key"],
  [append(["constraint","layout.hints:q","{}"]), "orphan-view-row"],
  [append(["constraint","layout.bad:a","{}"]), "sheet-invalid-key"],
  [append(["constraint","layout.hints","{}","","","1"]), "view-column-cell-mismatch"],
  [append(["constraint","layout.hints","a: 1","1"],["constraint","layout.hints","b: 2","2","[]"]), "view-column-cell-mismatch"],
  [change('"view.x"','"view.VIA"'), "duplicate-view-column"],
  [change("revision: 7","stray: 7"), "invalid-layout-view"],
  [change("revision: 7","semanticDocumentId: foreign"), "invalid-layout-view"],
  [change("revision: 7","filters: [bad]"), "native-shape-refused"],
  [change('viewSchemaVersion: "1"','viewSchemaVersion: "9"'), "missing-native-pin"],
  [change("height: 60","height: 60, z: 1"),"invalid-manual-frame"],
  [change("height: 60","height: -2"),"invalid-manual-frame"],
  [change("height: 60","height: bad"),"invalid-manual-frame"],
  [change("via: []","via: [1]"),"invalid-view-column-leaf"],
  [change("via: []","via: bad"),"invalid-view-column-leaf"],
  [{...withoutVia, rows: [multi.rows[0]!,...withoutVia.rows.slice(1)]},"sheet-column-value-conflict"],
  [append(occ),"orphan-layout-binding"],
  [append(["relation","relation:r","type: contains\nparent: entity:x\nchild: entity:y\nattributes: {}"]),"sheet-attribute-codec-error"],
  [linked,"dangling-link"],
])("rejects physical row violations %#", (tab, reason) => {
  for (const op of [importSheetTabsV2,exportSheetTabsV2]) refused(op([tab]),reason,{ tab: "Two" });
});
it("bounds derived cells after JSON escaping and refuses a forged host hash", () => {
  const large = change("via: []", "via: ['" + "\\".repeat(17000) + "']");
  expect(importSheetTabsV2([large]).ok).toBe(true);
  refused(exportSheetTabsV2([large]),"sheet-cell-limit-exceeded",{ tab: "Two", subjectRef: "view.via", row: 6 });
  refused(importSheetTabsV2([source],{ sha256Hex: () => "f".repeat(64) }),"digest-mismatch",{ subjectRef: "generic@2", tab: "Flat", row: 2 });
  refused(importSheetTabsV2(null as never),"invalid-sheet-import-v2",{ tab: "", subjectRef: "", row: 0 });
});
it("legacy renderer cannot silently drop multiple views or v2 metadata", () => {
  const r = importSheetTabsV2([multi]); if (!r.ok) throw r;
  const { document, meta, views } = r.bundles[0]!;
  for (const input of [{ document, views }, { document, meta }]) {
    const result = exportDiagramToSheetRows(input as never, {} as never);
    expect(result).toMatchObject({ ok: false, diagnostics: [{ code: "sheet-format-unsupported", nativeCode: "sheet-format-unsupported" }] });
  }
});
const header = ["view","view:a","presentation: {camera: {x: 0, y: 0, zoom: 1}}"];
const local = (...rows: string[][]) => ({ ...source, rows: [...source.rows,header,...rows] });
const port = ["meta","port:port:p","owner: entity:a\ndirection: in\nname: input\ntype: port\nattributes: {}"];
const pocc = ["view","pocc:1:a:p","ownerOccurrence: o\nport: port:p\nside: east\norder: 1\nanchor: 0.5"];
const rocc = ["view","rocc:1:a:r","relation: relation:r\nendpoints: [{role: source, occurrence: o}, {role: target, occurrence: o}]"];
const withPres = (extra: string) => ({...source, rows: [...source.rows,["view","view:a",header[2]!.slice(0,-1) + ", " + extra + "}"]]});
it.each<[SheetTab,string,string]>([
  [local(["view",occ[1]!,occ[2]+"\nextra: 1"]),"invalid-layout-view","occ:1:a:o"],
  [local(occ,["view",rocc[1]!,rocc[2]+"\nextra: 1"]),"invalid-layout-view","rocc:1:a:r"],
  [local(["view",occ[1]!,occ[2]!.replace("height: 3","height: 3, x2: 3")]),"invalid-entity-value","occ:1:a:o"],
  [local(["view",occ[1]!,occ[2]+"\npresentation: {unknown: 4}"]),"invalid-entity-value","occ:1:a:o"],
  [local(occ,rocc),"orphan-layout-binding","relation:r"],
  [local(occ,pocc),"orphan-layout-binding","port:p"],
  [local(port,pocc),"orphan-layout-binding","o"],
  [local(["view",occ[1]!,occ[2]+"\ngroup: gone"]),"orphan-layout-binding","gone"],
  [withPres("via: [1]"),"invalid-view-column-leaf","view:a"],
  [withPres("via: text"),"invalid-view-column-leaf","view:a"],
  [withPres("canvas: 1"),"invalid-manual-frame","view:a"],
  [withPres("canvas: {width: 3, height: '2'}"),"invalid-manual-frame","view:a"],
  [change("sheetColumns:",'viewSchemaVersion: "2"\nsheetColumns:'),"sheet-meta-field-invalid","viewSchemaVersion"],
  [change("profileRefs: [generic@2]","profileRefs: [generic@2, other@1]"),"sheet-metamodel-unresolved","other@1"],
  [local(["meta","resource:r","unknown: 1"]),"sheet-semantic-shape-invalid",""],
  [change("revision: 1","revision: -1"),"sheet-meta-field-invalid","document:fx01"],
  [local(["entity","entity:b","type: node\nattributes: bad"]),"sheet-attribute-codec-error","entity|entity:b"],
])("validates bindings and shapes independently of column declarations %#", (tab, reason, subjectRef) => {
  for (const op of [importSheetTabsV2,exportSheetTabsV2]) refused(op([tab]),reason,{ subjectRef });
});
it("checks strict host migration and mixed-version slots and links", async () => {
  const { validateSheetTabsV2 } = await import("../src/sheet-ontology/index.js");
  const baseline = { ...source, rows: source.rows.map(row => row.map(s => s.replace("diagram/0.2.0","diagram/1"))) };
  const legacy = change("diagram/0.2.0","diagram/1");
  const canonicalLegacy = { ...baseline, rows: [...baseline.rows,["view","view:main",'revision: 1\nsemanticDocumentId: document:fx01\nfilters: []\npresentation: {camera: {x: 0, y: 0, zoom: 1}}']] };
  expect(validateSheetTabsV2([canonicalLegacy])).toMatchObject({ ok: true, slots: [{viewId: "main"}] });
  refused(validateSheetTabsV2([{ ...canonicalLegacy, rows: [...canonicalLegacy.rows,["constraint","layout.hints:main","{}"]] }]),"sheet-invalid-key");
  refused(validateSheetTabsV2([{ ...baseline, rows: [...baseline.rows,["entity","entity:c","id: wrong\ntype: node\nattributes: {}"]] }]),"sheet-invalid-key");
  refused(validateSheetTabsV2([legacy]),"sheet-duplicate-key",{ tab: "Two" });
  expect(validateSheetTabsV2([multi])).toMatchObject({ ok: true, diagnostics: [] });
  const book = validateSheetTabsV2([linked,baseline]);
  expect(book).toMatchObject({ ok: true, diagnostics: [{ tab: "Flat", severity: "info", nativeCode: "sheet-format-deprecated" }] });
  if (book.ok) expect(book.slots.map(s => [s.tab,s.viewId])).toEqual([["Flat",undefined],["Two","a"],["Two","z"]]);
  refused(validateSheetTabsV2([baseline, multi]),"divergent-graph-bytes",{ tab: "Two" });
  refused(validateSheetTabsV2([baseline, { ...source, name: "Copy" }]),"duplicate-slot",{ tab: "Copy" });
  refused(validateSheetTabsV2([baseline, { ...multi, name: "Flat" }]),"invalid-link");
  refused(validateSheetTabsV2([baseline, change("via: []","bpmnDi: {}")]),"invalid-model");
  refused(validateSheetTabsV2(null as never),"invalid-sheet-import-v2");
  refused(validateSheetTabsV2([append(occ)]),"orphan-layout-binding");
  refused(validateSheetTabsV2([baseline,{ name: "Zero", rows: [source.rows[0]!,["meta","engram.diagram",source.rows[1]![2]+"\nsemanticSourceTab: Flat"]] }]),"linked-without-view");
  refused(validateSheetTabsV2([linked]),"dangling-link");
  refused(validateSheetTabsV2([baseline, { ...linked, rows: [...linked.rows,source.rows[2]!] }]),"local-semantic-beside-link");
  refused(validateSheetTabsV2([change("zoom: 1","zoom: bad")]),"invalid-layout-camera");
  refused(validateSheetTabsV2([baseline,change("diagram/0.2.0","diagram/2")]),"sheet-format-unsupported");
});
