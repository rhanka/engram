import { afterEach, assert, expect, it, vi } from "vitest";
import { readDiPaint } from "../../src/bpmn-profile/di-paint.js";
import { appendDiViewRows } from "../../src/bpmn-profile/di-sheet-rows.js";
import { readBpmnDiXml } from "../../src/bpmn-profile/di-xml-read.js";
import { importSemanticSheet, SemanticSheetRefusal } from "../../src/bpmn-profile/semantic-sheet.js";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { LinkedRefusal } from "../../src/retrieval/linked/refusal.js";
import * as writer from "../../src/sheet-ontology/diagram-export.js";
import { NODE_SHEET_CRYPTO_PORT as crypto } from "../../src/sheet-ontology/node-crypto.js";
import { exportSheetTabsV2, importSheetTabsV2, validateSheetTabsV2 } from "../../src/sheet-ontology/sheet-export-v2.js";
import { decodeTab } from "../../src/sheet-ontology/sheet-rows-v2.js";
import { assembleViewBuckets } from "../../src/sheet-ontology/view-buckets.js";
import { DI_MINIMAL_XML, DI_PROCESS_XML, DI_TWO_DIAGRAMS_XML } from "./di-xml-fixture.js";
import { bytes, XML } from "./xml-fixture.js";

function refused(result: unknown, reason: SemanticSheetRefusal["reason"]) {
  expect(result).toBeInstanceOf(SemanticSheetRefusal);
  expect(result).toBeInstanceOf(LinkedRefusal);
  expect(result).toMatchObject({ ok: false, code: "invalid_input", reason });
}

it("emits 0.2.0 view rows for DI XML that round-trip through importSheetTabsV2 and validateSheetTabsV2", () => {
  const imported = importSemanticSheet(bytes(DI_PROCESS_XML), { crypto }); assert(imported.ok);
  const viewKeys = imported.rows.filter(r => r[0] === "view").map(r => r[1]);
  expect(viewKeys).toStrictEqual([
    "view:Diag_1",
    "occ:6:Diag_1:S_End", "occ:6:Diag_1:S_Gw", "occ:6:Diag_1:S_LaneA", "occ:6:Diag_1:S_LaneB", "occ:6:Diag_1:S_Start", "occ:6:Diag_1:S_Sub", "occ:6:Diag_1:S_Task",
    "rocc:6:Diag_1:E_F1", "rocc:6:Diag_1:E_F2", "rocc:6:Diag_1:E_F3", "rocc:6:Diag_1:E_F4", "rocc:6:Diag_1:E_F5",
  ]);
  const tab = { name: "BPMN", rows: imported.rows };
  const lifted = importSheetTabsV2([tab], crypto); assert(lifted.ok);
  expect(Object.keys(lifted.bundles[0]!.views)).toStrictEqual(["Diag_1"]);
  const layout = lifted.bundles[0]!.views.Diag_1!.layout;
  expect(layout.presentation).toStrictEqual({
    camera: { x: 0, y: 0, zoom: 1 }, layoutMode: "manual",
    bpmnDi: { planeId: "Plane_1", planeElement: "entity:Proc_1", elementOrder: ["S_LaneA", "S_LaneB", "S_Start", "S_Task", "S_Gw", "S_Sub", "S_End", "E_F1", "E_F2", "E_F3", "E_F4", "E_F5"] },
  });
  expect(layout.entities.S_Gw).toStrictEqual({ box: { x: 310, y: 53, width: 50, height: 50 }, bpmnDi: { id: "S_Gw", isMarkerVisible: true } });
  expect(layout.entities.S_Sub).toStrictEqual({ box: { x: 430, y: 190, width: 100, height: 80 }, bpmnDi: { id: "S_Sub", isExpanded: false } });
  expect(layout.entities.S_Start).toStrictEqual({ box: { x: 40, y: 60, width: 36, height: 36 }, bpmnDi: { id: "S_Start", label: { id: "Lbl_Start", bounds: { x: 38.5, y: 100.25, width: 40, height: 14 } } } });
  expect(layout.relations.E_F3).toStrictEqual({ waypoints: [{ x: 335, y: 103 }, { x: 335, y: 230 }, { x: 430, y: 230 }], bpmnDi: { id: "E_F3", label: { id: "Lbl_F3", bounds: { x: 342, y: 160.5, width: 24, height: 14 } } } });
  const validated = validateSheetTabsV2([tab], crypto); assert(validated.ok);
  expect(validated.slots.map(s => [s.documentId, s.viewId])).toStrictEqual([["document:Defs_E5a", "Diag_1"]]);
  const exported = exportSheetTabsV2([tab], crypto); assert(exported.ok);
  expect(exported.tabs[0]!.rows).toStrictEqual(imported.rows);
});

it("sorts multiple diagrams by UTF-16 viewId and paints omitted isMarkerVisible as false", () => {
  const two = importSemanticSheet(bytes(DI_TWO_DIAGRAMS_XML), { crypto }); assert(two.ok);
  expect(two.rows.filter(r => r[0] === "view").map(r => r[1])).toStrictEqual(["view:Diag_a", "view:Diag_z", "occ:6:Diag_a:Shape_a", "occ:6:Diag_z:Shape_z"]);
  const validated = validateSheetTabsV2([{ name: "BPMN", rows: two.rows }], crypto); assert(validated.ok);
  expect(validated.slots.map(s => s.viewId)).toStrictEqual(["Diag_a", "Diag_z"]);
  const unflagged = importSemanticSheet(bytes(DI_PROCESS_XML.replace(' isMarkerVisible="true"', "")), { crypto }); assert(unflagged.ok);
  expect(unflagged.bundle.views.Diag_1!.layout.entities.S_Gw).toStrictEqual({ box: { x: 310, y: 53, width: 50, height: 50 }, bpmnDi: { id: "S_Gw" } });
  const decoded = decodeTab({ name: "BPMN", rows: unflagged.rows }, crypto), v = assembleViewBuckets(decoded.rows); assert(v.ok);
  const painted = readDiPaint([{ tab: decoded, document: decoded.document, views: v.views }]); assert(painted.ok);
  expect(painted.planes.get(v.views[0]!)!.draws.find(d => d.id === "S_Gw")).toMatchObject({ id: "S_Gw", isMarkerVisible: false });
});

it("keeps DI-free import byte-identical to 0.33.0", () => {
  const plain = importSemanticSheet(bytes(XML), { crypto }); assert(plain.ok);
  expect(plain.bundle.views).toEqual({});
  expect(plain.rows.some(r => r[0] === "view")).toBe(false);
  expect(plain.rows[0]).toStrictEqual(["type", "key", "value"]);
  expect(crypto.sha256Hex(JSON.stringify(plain.rows))).toBe("3859c9a412abb8094e5039e14b1e73f67b8727dc20361f9bcc6b929eab444b83");
  expect(crypto.sha256Hex(canonicalBytes(plain.bundle))).toBe("83f7a098ea63e00370c9a1d7d29e1454a4e3a93c012423307b133863ff014b84");
});

it("splits wide view cells into part rows and refuses key and row-limit overflows", () => {
  const longView = DI_MINIMAL_XML.replace("Diag_M", "D".repeat(196)).replace(/<bpmndi:BPMNShape[\s\S]*<\/bpmndi:BPMNEdge>/, "");
  refused(importSemanticSheet(bytes(longView), { crypto }), "sheet-invalid-key");
  const longOcc = DI_MINIMAL_XML.replace("Shape_T", "S".repeat(190));
  refused(importSemanticSheet(bytes(longOcc), { crypto }), "sheet-invalid-key");
  const longRocc = DI_MINIMAL_XML.replace("Edge_F", "E".repeat(190));
  refused(importSemanticSheet(bytes(longRocc), { crypto }), "sheet-invalid-key");
  refused(importSemanticSheet(bytes(DI_MINIMAL_XML), { crypto, maxRows: 12 }), "sheet-cell-limit-exceeded");
  const bends = Array.from({ length: 150 }, (_, i) => `<di:waypoint x="${i + 1}" y="${i % 2 ? 1 : 2}"/>`).join("");
  const splitXml = DI_MINIMAL_XML.replace('<di:waypoint x="2" y="-5"/>', bends);
  const split = importSemanticSheet(bytes(splitXml), { crypto }); assert(split.ok);
  expect(split.rows[0]).toStrictEqual(["type", "key", "value", "part"]);
  expect(split.rows.filter(r => r[1] === "rocc:6:Diag_M:Edge_F").map(r => r[3])).toStrictEqual(["1", "2"]);
  const lifted = importSheetTabsV2([{ name: "BPMN", rows: split.rows }], crypto); assert(lifted.ok);
  expect(lifted.bundles[0]!.views.Diag_M!.layout.relations.Edge_F!.waypoints).toHaveLength(152);
  const wideSem = importSemanticSheet(bytes(DI_MINIMAL_XML.replace("x &gt; 1", Array.from({ length: 260 }, () => "a").join("\n"))), { crypto }); assert(wideSem.ok);
  expect(wideSem.rows[0]).toStrictEqual(["type", "key", "value", "part"]);
  expect(wideSem.rows.find(r => r[1] === "view:Diag_M")![3]).toBe("");
  expect(importSheetTabsV2([{ name: "BPMN", rows: wideSem.rows }], crypto).ok).toBe(true);
  const parsedSplit = readBpmnDiXml(bytes(splitXml)); assert(parsedSplit.ok);
  expect(appendDiViewRows([["type", "key", "value"]], parsedSplit.views, split.bundle.document, 1)).toStrictEqual({ ok: false, reason: "sheet-cell-limit-exceeded" });
});

afterEach(() => { vi.restoreAllMocks(); });

it("propagates DI XML refusals, paint refusals and throwing crypto as SemanticSheetRefusal", () => {
  refused(importSemanticSheet(bytes(DI_MINIMAL_XML.replace('bpmnElement="Task_1"', 'bpmnElement="Missing"')), { crypto }), "invalid-member");
  refused(importSemanticSheet(bytes(DI_MINIMAL_XML.replace("</bpmndi:BPMNDiagram>", '<bpmndi:BPMNLabelStyle id="LS"/></bpmndi:BPMNDiagram>')), { crypto }), "invalid-view");
  refused(importSemanticSheet(bytes(DI_MINIMAL_XML), { crypto: { sha256Hex() { throw new Error("boom"); } } }), "internal-error");
  const base = importSemanticSheet(bytes(XML), { crypto }); assert(base.ok);
  const damaged = base.rows.map(r => [...r]);
  damaged.find(r => r[1] === "entity:Task_1")![2] = "type: bpmn:Task";
  vi.spyOn(writer, "exportDiagramToSheetRows").mockReturnValueOnce({ ok: true, rows: damaged, stats: { rowCount: damaged.length - 1, splitKeyCount: 0, maxCellChars: 100, maxCellLineFeeds: 5, partColumnEmitted: false }, diagnostics: [] });
  refused(importSemanticSheet(bytes(DI_MINIMAL_XML), { crypto }), "invalid-model");
});
