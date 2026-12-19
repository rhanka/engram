// E4 folds the three MINORs of the PR #1008 review: any-prefix DI root declarations, the no-DI internal-error
// path of importSemanticSheet, and isMarkerVisible pinned to ExclusiveGateway (BPMN DI: exclusive gateway marker).
import { afterEach, assert, expect, it, vi } from "vitest";
import { DiXmlRefusal, readBpmnDiXml } from "../../src/bpmn-profile/di-xml-read.js";
import { importSemanticSheet, SemanticSheetRefusal } from "../../src/bpmn-profile/semantic-sheet.js";
import { LinkedRefusal } from "../../src/retrieval/linked/refusal.js";
import { NODE_SHEET_CRYPTO_PORT as crypto } from "../../src/sheet-ontology/node-crypto.js";
import * as lifter from "../../src/sheet-ontology/sheet-import-v2.js";
import { DI_PROCESS_XML } from "./di-xml-fixture.js";
import { bytes, XML } from "./xml-fixture.js";

function refused(result: unknown, cls: typeof DiXmlRefusal | typeof SemanticSheetRefusal, reason: string) {
  expect(result).toBeInstanceOf(cls); expect(result).toBeInstanceOf(LinkedRefusal);
  expect(result).toMatchObject({ ok: false, code: "invalid_input", reason });
}
const renamed = DI_PROCESS_XML.replace(/xmlns:bpmndi=/g, "xmlns:q=").replace(/xmlns:dc=/g, "xmlns:w=").replace(/xmlns:di=/g, "xmlns:z=")
  .replace(/<(\/?)bpmndi:/g, "<$1q:").replace(/<(\/?)dc:/g, "<$1w:").replace(/<(\/?)di:/g, "<$1z:").replace('xsi:type="dc:Point"', 'xsi:type="w:Point"');

it("accepts URI-equal BPMNDI/DC/DI root declarations under any prefix", () => {
  expect(renamed).not.toMatch(/bpmndi:|dc:|di:/);
  const alt = readBpmnDiXml(bytes(renamed)), std = readBpmnDiXml(bytes(DI_PROCESS_XML)); assert(alt.ok && std.ok);
  expect(alt.views).toStrictEqual(std.views); expect(alt.tree).toStrictEqual(std.tree);
  expect(alt.views[0]!.edges[0]!.waypoints).toStrictEqual([{ x: 76, y: 78 }, { x: 140.5, y: 78 }]);
  const sheet = importSemanticSheet(bytes(renamed), { crypto }), base = importSemanticSheet(bytes(DI_PROCESS_XML), { crypto }); assert(sheet.ok && base.ok);
  expect(sheet.rows).toStrictEqual(base.rows);
  const target = readBpmnDiXml(bytes(renamed.replace('targetNamespace="urn:engram:e5a"', 'targetNamespace="http://www.omg.org/spec/DD/20100524/DC"'))); assert(target.ok);
  expect(target.tree.targetNamespace).toBe("http://www.omg.org/spec/DD/20100524/DC");
});

it("still refuses foreign root declarations, unbound xsi:type prefixes and DI declarations on a DI-free document", () => {
  refused(readBpmnDiXml(bytes(renamed.replace("xmlns:q=", 'xmlns:extra="urn:x" xmlns:q='))), DiXmlRefusal, "invalid-tree");
  refused(readBpmnDiXml(bytes(renamed.replace('xsi:type="w:Point"', 'xsi:type="q:Point"'))), DiXmlRefusal, "invalid-route");
  refused(readBpmnDiXml(bytes(XML.replace("xmlns:xsi", 'xmlns:q="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:xsi'))), DiXmlRefusal, "invalid-tree");
});

afterEach(() => { vi.restoreAllMocks(); });

it("reports internal-error, not the lift code, when the lift fails after the hash host threw on a DI-free import", () => {
  const lift = vi.spyOn(lifter, "liftSheetImportV2").mockImplementation((_tabs, { crypto: host }) => {
    host.sha256Hex("probe"); return { ok: false, code: "missing-document", subjectRef: "", row: 0, tab: "BPMN" }; });
  const throwing = { sha256Hex(): string { throw new Error("boom"); } };
  refused(importSemanticSheet(bytes(XML), { crypto: throwing }), SemanticSheetRefusal, "internal-error");
  refused(importSemanticSheet(bytes(XML), { crypto }), SemanticSheetRefusal, "missing-document");
  expect(lift).toHaveBeenCalledTimes(2);
});

it("pins isMarkerVisible to ExclusiveGateway and refuses it on an InclusiveGateway", () => {
  const inclusive = DI_PROCESS_XML.replace(/exclusiveGateway/g, "inclusiveGateway");
  refused(readBpmnDiXml(bytes(inclusive)), DiXmlRefusal, "invalid-flag");
  refused(importSemanticSheet(bytes(inclusive), { crypto }), SemanticSheetRefusal, "invalid-flag");
  const unflagged = readBpmnDiXml(bytes(inclusive.replace(' isMarkerVisible="true"', ""))); assert(unflagged.ok);
  expect(unflagged.views[0]!.shapes[4]).toStrictEqual({ entity: "entity:Gw_1", box: { x: 310, y: 53, width: 50, height: 50 }, bpmnDi: { id: "S_Gw" } });
});
