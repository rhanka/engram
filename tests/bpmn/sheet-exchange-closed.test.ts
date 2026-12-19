// E5b: mutant fixed-point failures (dropped waypoint / label), hostile inputs, split refusals,
// shared inverse re-import count, and browser entry parity.
import { afterEach, assert, expect, it, vi } from "vitest";
import * as diWrite from "../../src/bpmn-profile/di-xml-write.js";
import { BpmnExchangeRefusal, exchangeBpmnSheet, exportBpmnSheet, importBpmnSheet, projectBpmnXml } from "../../src/bpmn-profile/index.js";
import * as semanticSheet from "../../src/bpmn-profile/semantic-sheet.js";
import { LinkedRefusal } from "../../src/retrieval/linked/refusal.js";
import * as sheetExportV2 from "../../src/sheet-ontology/sheet-export-v2.js";
import { SheetV2Refusal } from "../../src/sheet-ontology/sheet-rows-v2.js";
import { NODE_SHEET_CRYPTO_PORT as crypto } from "../../src/sheet-ontology/node-crypto.js";
import { createSheetOntologyBrowser } from "../../src/sheet-ontology-browser.js";
import type { SheetTab } from "../../src/sheet-ontology/types.js";
import { DI_MINIMAL_XML, DI_PROCESS_XML, DI_TWO_DIAGRAMS_XML } from "./di-xml-fixture.js";
import { bytes, XML } from "./xml-fixture.js";

afterEach(() => { vi.restoreAllMocks(); });

function refused(result: unknown, reason: BpmnExchangeRefusal["reason"]) {
  expect(result).toBeInstanceOf(BpmnExchangeRefusal);
  expect(result).toBeInstanceOf(diWrite.DiWriteRefusal);
  expect(result).toBeInstanceOf(LinkedRefusal);
  expect(result).toMatchObject({ ok: false, code: "invalid_input", reason });
}

function splitTabs(rows: string[][], sourceName = "Sem"): SheetTab[] {
  const head = rows[0]!, marker = rows[1]!, ids = rows.filter(r => r[0] === "view" && r[1]!.startsWith("view:")).map(r => r[1]!.slice(5));
  return [{ name: sourceName, rows: [head, ...rows.slice(1).filter(r => r[0] !== "view")] }, ...ids.map(id => ({
    name: `V_${id}`, rows: [head, [marker[0]!, marker[1]!, `${marker[2]}\nsemanticSourceTab: ${sourceName}`], ...rows.slice(1).filter(r => r[0] === "view" && (r[1] === `view:${id}` || r[1]!.includes(`:${id}:`)))],
  }))];
}

it("fails the fixed point when a mutant drops one waypoint or one label on export", () => {
  const good = exchangeBpmnSheet(bytes(DI_PROCESS_XML), { crypto }); assert(good.ok);
  const droppedWaypoint = good.xml.replace('        <di:waypoint x="335" y="230" />\n', "");
  expect(droppedWaypoint).not.toBe(good.xml);
  vi.spyOn(diWrite, "writeBpmnDiXml").mockReturnValueOnce({ ok: true, xml: droppedWaypoint });
  refused(exchangeBpmnSheet(bytes(DI_PROCESS_XML), { crypto }), "missing-inverse");

  const droppedShapeLabel = good.xml.replace(/        <bpmndi:BPMNLabel id="Lbl_Start">[\s\S]*?<\/bpmndi:BPMNLabel>\n/, "");
  expect(droppedShapeLabel).not.toBe(good.xml);
  vi.spyOn(diWrite, "writeBpmnDiXml").mockReturnValueOnce({ ok: true, xml: droppedShapeLabel });
  refused(exchangeBpmnSheet(bytes(DI_PROCESS_XML), { crypto }), "missing-inverse");

  const droppedEdgeLabel = good.xml.replace(/        <bpmndi:BPMNLabel>\n          <dc:Bounds x="490"[\s\S]*?<\/bpmndi:BPMNLabel>\n/, "");
  expect(droppedEdgeLabel).not.toBe(good.xml);
  vi.spyOn(diWrite, "writeBpmnDiXml").mockReturnValueOnce({ ok: true, xml: droppedEdgeLabel });
  refused(exchangeBpmnSheet(bytes(DI_PROCESS_XML), { crypto }), "missing-inverse");

  const minGood = exchangeBpmnSheet(bytes(DI_MINIMAL_XML), { crypto }); assert(minGood.ok);
  const minDropWp = minGood.xml.replace('        <di:waypoint x="2" y="-5" />\n', "");
  vi.spyOn(diWrite, "writeBpmnDiXml").mockReturnValueOnce({ ok: true, xml: minDropWp });
  refused(exchangeBpmnSheet(bytes(DI_MINIMAL_XML), { crypto }), "missing-inverse");

  const drift = vi.spyOn(diWrite, "writeBpmnDiXml");
  drift.mockClear();
  drift.mockReturnValueOnce({ ok: true, xml: minGood.xml }).mockReturnValueOnce({ ok: true, xml: minGood.xml + "\n" });
  refused(exchangeBpmnSheet(bytes(DI_MINIMAL_XML), { crypto }), "missing-inverse");
  expect(drift).toHaveBeenCalledTimes(2);
});

it("fails P(X) = P(E(I(X))) when a mutant drops a waypoint or label during import I(X)", () => {
  const real = semanticSheet.importSemanticSheet(bytes(DI_MINIMAL_XML), { crypto }); assert(real.ok);
  const withoutWp = JSON.parse(JSON.stringify(real.bundle));
  withoutWp.views.Diag_M.layout.relations.Edge_F.waypoints.splice(1, 1);
  vi.spyOn(semanticSheet, "importSemanticSheet").mockReturnValueOnce({ ok: true, bundle: withoutWp, rows: real.rows });
  refused(exchangeBpmnSheet(bytes(DI_MINIMAL_XML), { crypto }), "missing-inverse");

  const proc = semanticSheet.importSemanticSheet(bytes(DI_PROCESS_XML), { crypto }); assert(proc.ok);
  const withoutLbl = JSON.parse(JSON.stringify(proc.bundle));
  delete withoutLbl.views.Diag_1.layout.entities.S_Start.bpmnDi.label;
  vi.spyOn(semanticSheet, "importSemanticSheet").mockReturnValueOnce({ ok: true, bundle: withoutLbl, rows: proc.rows });
  refused(exchangeBpmnSheet(bytes(DI_PROCESS_XML), { crypto }), "missing-inverse");
});

it("refuses hostile inputs, missing crypto without Node fallback, and throwing getters/proxies", () => {
  const imp = importBpmnSheet(bytes(DI_MINIMAL_XML), { crypto }); assert(imp.ok);
  const tab: SheetTab = { name: "BPMN", rows: imp.rows };
  const nodeSpy = vi.spyOn(crypto, "sha256Hex");
  for (const badOpts of [undefined, {}, { crypto: undefined }, { crypto: {} }] as never[]) {
    refused(importBpmnSheet(bytes(DI_MINIMAL_XML), badOpts), "invalid-sheet-import-v2");
    refused(exportBpmnSheet(tab, badOpts), "invalid-sheet-import-v2");
    refused(exportBpmnSheet([tab], badOpts), "invalid-sheet-import-v2");
    refused(exportBpmnSheet(imp.bundle, badOpts), "invalid-sheet-import-v2");
    refused(exchangeBpmnSheet(bytes(DI_MINIMAL_XML), badOpts), "invalid-sheet-import-v2");
  }
  expect(nodeSpy).not.toHaveBeenCalled();

  for (const bad of [null, undefined, "", 42, {}, [], { rows: [], document: {}, views: {} }] as never[]) {
    refused(exportBpmnSheet(bad, { crypto }), "invalid-sheet-import-v2");
    refused(exchangeBpmnSheet(bad, { crypto }), "invalid-sheet-import-v2");
  }
  refused(importBpmnSheet(null as never, { crypto }), "malformed-xml");
  refused(projectBpmnXml(null as never), "malformed-xml");
  refused(exchangeBpmnSheet(bytes("<!DOCTYPE d [<!ENTITY x SYSTEM 'file:///x'>]><d/>"), { crypto }), "external-entity");

  const boomOpts = { get crypto(): never { throw new Error("boom"); } };
  refused(importBpmnSheet(bytes(DI_MINIMAL_XML), boomOpts), "internal-error");
  refused(exportBpmnSheet(tab, boomOpts), "internal-error");
  refused(exchangeBpmnSheet(bytes(DI_MINIMAL_XML), boomOpts), "internal-error");
  const hostileProxy = new Proxy({}, { has() { throw new Error("trap"); }, get() { throw new Error("trap"); } });
  refused(exportBpmnSheet(hostileProxy as never, { crypto }), "internal-error");
  refused(exchangeBpmnSheet(hostileProxy as never, { crypto }), "internal-error");
  class Foreign extends LinkedRefusal { constructor(readonly reason: string) { super("invalid_input"); } }
  refused(exportBpmnSheet({ name: "X", get rows(): never { throw new Foreign("escape"); } }, { crypto }), "invalid-sheet-import-v2");
  const badReason = Object.create(LinkedRefusal.prototype, { reason: { get() { throw new Error("r"); } } });
  refused(exportBpmnSheet({ name: "X", get rows(): never { throw badReason; } }, { crypto }), "invalid-sheet-import-v2");
});

it("refuses invalid split/linked tab combinations and extra non-XML bundle fields", () => {
  const proc = importBpmnSheet(bytes(DI_PROCESS_XML), { crypto }); assert(proc.ok);
  const [sem, view] = splitTabs(proc.rows);
  refused(exportBpmnSheet([view!], { crypto }), "dangling-link");
  const chained: SheetTab = { name: "Chain", rows: [view!.rows[0]!, [view!.rows[1]![0]!, view!.rows[1]![1]!, view!.rows[1]![2]!.replace("Sem", "V_Diag_1")], ...view!.rows.slice(2)] };
  refused(exportBpmnSheet([sem!, view!, chained], { crypto }), "chained-link");
  refused(exportBpmnSheet([sem!, { ...view!, rows: [...view!.rows, sem!.rows[2]!] }], { crypto }), "local-semantic-beside-link");
  refused(exportBpmnSheet([sem!, { name: "Empty", rows: view!.rows.slice(0, 2) }], { crypto }), "linked-without-view");
  refused(exportBpmnSheet([sem!, view!, { ...view!, name: "Dup" }], { crypto }), "duplicate-slot");
  const other = importBpmnSheet(bytes(DI_MINIMAL_XML), { crypto }); assert(other.ok);
  refused(exportBpmnSheet([{ name: "A", rows: proc.rows }, { name: "B", rows: other.rows }], { crypto }), "invalid-sheet-import-v2");
  const withHints = { ...proc.bundle, layoutHints: { a: 1 } };
  refused(exportBpmnSheet(withHints, { crypto }), "missing-inverse");
});

it("shares the single inverse re-import on exportBpmnSheet without adding a second re-import", () => {
  const imp = importBpmnSheet(bytes(DI_MINIMAL_XML), { crypto }); assert(imp.ok);
  const tabs = splitTabs(imp.rows);
  const directSpy = vi.spyOn(semanticSheet, "importSemanticSheet");
  const w = diWrite.writeBpmnDiXml(imp.bundle, { crypto }); assert(w.ok);
  const baselineCalls = directSpy.mock.calls.length;
  directSpy.mockClear();
  const ex = exportBpmnSheet(tabs, { crypto }); assert(ex.ok);
  expect(ex.xml).toBe(w.xml);
  expect(directSpy.mock.calls.length).toBe(baselineCalls);
});

it("exposes bound BPMN exchange operations on the browser entry with closed hostile options", () => {
  const api = createSheetOntologyBrowser(crypto);
  const two = api.exchangeBpmnSheet(bytes(DI_TWO_DIAGRAMS_XML)); assert(two.ok);
  expect(two.projection.views.map(v => v.viewId)).toStrictEqual(["Diag_a", "Diag_z"]);
  const tabs = splitTabs(two.rows);
  const fromSplit = api.exportBpmnSheet(tabs, { crypto: { sha256Hex: () => "" } } as never); assert(fromSplit.ok);
  expect(fromSplit.xml).toBe(two.xml);
  const noDi = api.exchangeBpmnSheet(bytes(XML)); assert(noDi.ok);
  expect(noDi.xml).not.toContain("bpmndi");
  refused(api.exchangeBpmnSheet(bytes(DI_MINIMAL_XML), { get maxRows(): never { throw new Error("boom"); } } as never), "internal-error");
});

it("collapses a forged non-member refusal reason and refuses a multi-bundle spelling mismatch", () => {
  const imp = importBpmnSheet(bytes(DI_TWO_DIAGRAMS_XML), { crypto }); assert(imp.ok);
  const tabs = splitTabs(imp.rows);
  const lift = vi.spyOn(sheetExportV2, "importSheetTabsV2");
  lift.mockReturnValueOnce(new SheetV2Refusal("bogus-reason" as never, "Sem"));
  refused(exportBpmnSheet(tabs, { crypto }), "invalid-sheet-import-v2");
  lift.mockReturnValueOnce(new SheetV2Refusal("dangling-link", "Sem"));
  refused(exportBpmnSheet(tabs, { crypto }), "dangling-link");
  const { views, ...base } = imp.bundle, [a, b] = Object.keys(views);
  assert(a !== undefined && b !== undefined);
  const part = (viewId: string, spelling: string) => ({ ...base, meta: { ...base.meta, spelling }, views: { [viewId]: views[viewId]! } });
  lift.mockReturnValueOnce({ ok: true, bundles: [part(a, base.meta.spelling), part(b, base.meta.spelling)] });
  const merged = exchangeBpmnSheet(tabs, { crypto }); assert(merged.ok);
  lift.mockReturnValueOnce({ ok: true, bundles: [part(a, base.meta.spelling), part(b, `${base.meta.spelling}-x`)] });
  refused(exportBpmnSheet(tabs, { crypto }), "invalid-sheet-import-v2");
});
