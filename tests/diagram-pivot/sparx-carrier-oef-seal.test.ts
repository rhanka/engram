// L5 fix r1 — the seal's half: a name the carrier owns is compared trimmed on tagged values and on the
// attributes the writer promotes into the same property namespace, so a padded `engram_*` user property
// refuses the export instead of being deleted later with status ok. A definition-typed tagged value and
// its `propertyDefinitions` block survive a carried round trip, a doubled definition identifier refuses
// the read, and two recognised carriers are unverified, never an ordinary record.
import { expect, it } from "vitest";
import { readXml, type XmlElement } from "../../src/diagram-pivot/xml-read.js";
import { projectOef, oefElementRefs, oefModelRefs, type OefProjectionResult } from "../../src/diagram-pivot/oef/oef-map.js";
import { writeOefProjection, type OefWriteResult } from "../../src/diagram-pivot/oef/oef-write.js";
import { syntheticOefXml } from "../../src/diagram-pivot/oef/oef-gate-witnesses.js";
import { taggedValueProvenanceKey, type PivotMetadataEntry } from "../../src/diagram-pivot/metadata-fields.js";
import type { PivotDocument } from "../../src/diagram-pivot/contract-fields.js";
import { deriveSourceId } from "../../src/diagram-pivot/sparx-ids.js";
import { extractOefCarrier, makeOefCarrierReproject, verifyOefCarrierRecords } from "../../src/diagram-pivot/sparx-carrier-oef.js";

const D = "exchange-3.1", XSI = "http://www.w3.org/2001/XMLSchema-instance", enc = new TextEncoder(), CARRIER = { carrier: true } as const;
const encSeg = (key: string): string => key.replaceAll("%", "%25").replaceAll("/", "%2F"), dId = (refs: readonly string[]): string => deriveSourceId(D, refs);
const model = (body: string): Uint8Array => enc.encode(`<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" xmlns:xsi="${XSI}" identifier="${dId(oefModelRefs())}" version="1">${body}</model>`);
const PD = `<propertyDefinition identifier="pd-owner" type="string"><name>Owner</name></propertyDefinition>`, DEFINITION = `<propertyDefinitions>${PD}</propertyDefinitions>`;
const DEFINED = model(`<name>Defined</name>${DEFINITION}<elements><element identifier="${dId(oefElementRefs("Node", 0))}" xsi:type="Node"><name>Host</name><properties><property propertyDefinitionRef="pd-owner"><value>platform</value></property></properties></element></elements>`);
const projected = (bytes: Uint8Array): Extract<OefProjectionResult, { status: "ok" }> => {
  const r = projectOef(bytes);
  if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics));
  return r;
};
const rootOf = (bytes: Uint8Array): XmlElement => {
  const r = readXml(bytes);
  if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics));
  return r.root;
};
const base = projected(syntheticOefXml());
const entryFor = (key: string): PivotMetadataEntry => ({ subject: `entity/${encSeg(base.pivot.elements[0]!.entity)}`, kind: "entity", fields: { taggedValues: [{ key, value: "planted" }] }, provenance: { [taggedValueProvenanceKey({ key }, 0)]: { origin: "manual" } } });
const withTag = (key: string): PivotDocument => ({ ...base.pivot, metadata: [entryFor(key)] });
const withAttribute = (key: string): PivotDocument => ({ ...base.pivot, elements: base.pivot.elements.map((e, i) => (i === 0 ? { ...e, attributes: { [key]: "planted" } } : e)) });
const carried = (pivot: PivotDocument): OefWriteResult => writeOefProjection({ ...base, pivot }, CARRIER);
const plain = (pivot: PivotDocument): OefWriteResult => writeOefProjection({ ...base, pivot });
const codes = (result: OefWriteResult): string => (result.status === "ok" ? "ok" : JSON.stringify(result.diagnostics));

it("refuses a padded engram_* tagged value at seal, where an uncarried export still writes it", () => {
  expect(codes(carried(withTag(" engram_id ")))).toContain("reserved to the carrier");
  expect(plain(withTag(" engram_id ")).status).toBe("ok");
});

it("refuses an exact and a padded engram_* attribute key at seal", () => {
  expect(codes(carried(withAttribute("engram_hash")))).toContain("reserved to the carrier");
  expect(codes(carried(withAttribute(" engram_hash ")))).toContain("reserved to the carrier");
  expect(plain(withAttribute(" engram_hash ")).status).toBe("ok");
});

it("carries a definition-typed tagged value and its property definitions", () => {
  const read = projected(DEFINED), tagged = read.pivot.metadata?.[0]?.fields.taggedValues ?? [];
  expect(read.propertyDefinitions.map((d) => d.identifier)).toEqual(["pd-owner"]);
  expect(tagged[0]).toMatchObject({ key: "Owner", value: "platform", definitionRef: "pd-owner", valueKind: "string" });
  const result = writeOefProjection(read, CARRIER);
  if (result.status !== "ok") throw new Error(JSON.stringify(result.diagnostics));
  const again = projected(result.bytes), held = extractOefCarrier(rootOf(result.bytes)), observed = makeOefCarrierReproject(projectOef)(result.bytes);
  expect(again.propertyDefinitions).toEqual(read.propertyDefinitions);
  expect(again.pivot.metadata?.[0]?.fields.taggedValues).toEqual(tagged);
  expect(JSON.stringify(again.pivot)).not.toContain("engram_");
  expect(observed.status).toBe("ok");
  if (observed.status !== "ok" || held.envelope === undefined) return;
  expect(verifyOefCarrierRecords(held.envelope, observed).status).toBe("ok");
});

it("refuses a doubled property definition identifier on read", () => {
  const text = new TextDecoder().decode(DEFINED), refused = projectOef(enc.encode(text.replace(PD, PD + PD)));
  expect(refused.status).toBe("refused");
  if (refused.status !== "refused") return;
  expect(JSON.stringify(refused.diagnostics)).toContain("duplicate property definition identifier");
});

it("reads two recognised carriers as unverified and refuses the projection", () => {
  const result = writeOefProjection(base, CARRIER);
  if (result.status !== "ok") throw new Error(JSON.stringify(result.diagnostics));
  const text = new TextDecoder().decode(result.bytes), close = text.indexOf("</elements>");
  const block = text.slice(text.lastIndexOf("<element ", close), close), bytes = enc.encode(text.replace(block, block + block));
  expect(extractOefCarrier(rootOf(bytes)).status).toBe("unverified");
  expect(projectOef(bytes).status).toBe("refused");
});
