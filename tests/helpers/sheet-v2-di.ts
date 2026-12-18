import { importSemanticSheet } from "../../src/bpmn-profile/semantic-sheet.js";
import { NODE_SHEET_CRYPTO_PORT as crypto } from "../../src/sheet-ontology/node-crypto.js";
import { XML, bytes } from "../bpmn/xml-fixture.js";
export function diFixture() {
  const model = importSemanticSheet(bytes(XML), { crypto }); if (!model.ok) throw model;
  const plane = ["view","view:D","presentation: {camera: {x: 0, y: 0, zoom: 1}, layoutMode: manual, bpmnDi: {planeId: P, planeElement: 'entity:Process_1', elementOrder: [S]}}"];
  const shape = ["view","occ:1:D:o","entity: entity:Task_1\ngeometry: {x: -2.5, y: 0, width: 10, height: 6}\nbpmnDi: {id: S}"];
  const tab = { name: "DI", rows: [...model.rows, plane, shape] };
  return { tab, model, plane, shape };
}
