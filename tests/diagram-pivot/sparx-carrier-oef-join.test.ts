// L5 fix r1 — the D3 join on the observed OEF side: a rank-derived positional key is replaced by the
// sealed tuple's recordRef before hashing (step 2), and a connector end's own tag maps it the same way
// (step 3). Per-type ranks stay per type, and the carrier never takes a rank, wherever it sits.
import { expect, it } from "vitest";
import { readXml, type XmlElement } from "../../src/diagram-pivot/xml-read.js";
import { projectOef, oefElementRefs, oefModelRefs, oefRelationshipRefs, type OefProjectionResult } from "../../src/diagram-pivot/oef/oef-map.js";
import { oefPivotKeyOf } from "../../src/diagram-pivot/oef/oef-props.js";
import { writeOefProjection, type OefWriteResult } from "../../src/diagram-pivot/oef/oef-write.js";
import { deriveSourceId } from "../../src/diagram-pivot/sparx-ids.js";
import type { PivotElement, PivotRelation } from "../../src/diagram-pivot/contract-fields.js";
import { extractOefCarrier, makeOefCarrierReproject, verifyOefCarrierRecords, type OefCarrierObserved } from "../../src/diagram-pivot/sparx-carrier-oef.js";

const D = "exchange-3.1", XSI = "http://www.w3.org/2001/XMLSchema-instance", enc = new TextEncoder(), CARRIER = { carrier: true } as const;
const dec = (b: Uint8Array): string => new TextDecoder().decode(b), dId = (refs: readonly string[]): string => deriveSourceId(D, refs);
const model = (body: string): Uint8Array => enc.encode(`<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" xmlns:xsi="${XSI}" identifier="${dId(oefModelRefs())}" version="1">${body}</model>`);
const element = (type: string, n: number, name: string, inner = ""): string => `<element identifier="${dId(oefElementRefs(type, n))}" xsi:type="${type}"><name>${name}</name>${inner}</element>`;
const keyOf = (type: string, n: number): string => oefPivotKeyOf("element", oefElementRefs(type, n));
// Interleaved: Artifact, Node, Artifact, Node. A type-agnostic counter would hand every key a new rank.
const TWO_TYPES = model(`<name>Interleaved</name><elements>${element("Artifact", 0, "Sheet A")}${element("Node", 0, "Host")}${element("Artifact", 1, "Sheet B")}${element("Node", 1, "Guest")}</elements>`);
const PAIR = model(`<name>Pair</name><elements>${element("Node", 0, "Host")}${element("Node", 1, "Guest")}</elements><relationships><relationship identifier="${dId(oefRelationshipRefs("Association", oefElementRefs("Node", 0), oefElementRefs("Node", 1), 0))}" xsi:type="Association" source="${dId(oefElementRefs("Node", 0))}" target="${dId(oefElementRefs("Node", 1))}"><name>links</name></relationship></relationships>`);
const projected = (bytes: Uint8Array): Extract<OefProjectionResult, { status: "ok" }> => {
  const r = projectOef(bytes);
  if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics));
  return r;
};
const written = (xml: Uint8Array): Uint8Array => {
  const r: OefWriteResult = writeOefProjection(projected(xml), CARRIER);
  if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics));
  return r.bytes;
};
const rootOf = (bytes: Uint8Array): XmlElement => {
  const r = readXml(bytes);
  if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics));
  return r.root;
};
const keysOf = (bytes: Uint8Array): readonly string[] => projected(bytes).pivot.elements.map((e) => e.entity);
const elementsAt = (text: string): number => text.indexOf("<elements>") + "<elements>".length;
const carrierAt = (text: string): number => text.lastIndexOf("<element ", text.indexOf("</elements>"));
/** Hand-move the carrier, emitted last, to the front of the model's elements. */
const movedFirst = (text: string): string => {
  const at = elementsAt(text), open = carrierAt(text), block = text.slice(open, text.indexOf("</elements>"));
  return text.slice(0, at) + block + text.slice(at, open) + text.slice(text.indexOf("</elements>"));
};
/** The re-projected observed side, or its refusal as text. */
const present = (bytes: Uint8Array): string => {
  const carrier = extractOefCarrier(rootOf(bytes)), observed = makeOefCarrierReproject(projectOef)(bytes);
  if (observed.status !== "ok") return JSON.stringify(observed.diagnostics);
  if (carrier.envelope === undefined) return `carrier ${carrier.status}`;
  const checked = verifyOefCarrierRecords(carrier.envelope, observed);
  return checked.status === "ok" ? "ok" : JSON.stringify(checked.diagnostics);
};

it("ranks one element type at a time when two types interleave", () => {
  expect(keysOf(TWO_TYPES)).toEqual([keyOf("Artifact", 0), keyOf("Node", 0), keyOf("Artifact", 1), keyOf("Node", 1)]);
});

it("keeps every user key when the carrier is hand-moved first among user Artifacts", () => {
  const bytes = written(TWO_TYPES), moved = movedFirst(dec(bytes));
  expect(moved).not.toBe(dec(bytes));
  expect(keysOf(enc.encode(moved))).toEqual(keysOf(TWO_TYPES));
  expect(projected(enc.encode(moved)).pivot.elements.map((e) => e.name)).toEqual(["Sheet A", "Host", "Sheet B", "Guest"]);
  expect(present(enc.encode(moved))).toBe("ok");
});

it("joins a reordered pair of same-type elements and their connector through the tags", () => {
  const bytes = written(PAIR), carrier = extractOefCarrier(rootOf(bytes)), observed = makeOefCarrierReproject(projectOef)(bytes);
  if (observed.status !== "ok" || carrier.envelope === undefined) throw new Error("the fixture must re-project");
  expect(verifyOefCarrierRecords(carrier.envelope, observed).status).toBe("ok");
  // Child reorder on re-export: the same two records arrive under each other's positional key, each keeping its own tags.
  const [first, second] = observed.elements as [PivotElement, PivotElement], [key0, key1] = [first.entity, second.entity];
  const reordered: OefCarrierObserved = {
    ...observed, elements: [{ ...first, entity: key1 }, { ...second, entity: key0 }],
    relations: observed.relations.map((rel) => ({ ...rel, ends: [{ ...rel.ends[0], entity: key1 }, { ...rel.ends[1], entity: key0 }] as unknown as PivotRelation["ends"] })),
  };
  expect(verifyOefCarrierRecords(carrier.envelope, reordered).status).toBe("ok");
});
