// L5 — the Sparx carrier in OEF: write then read present, a clean normal import, keys unchanged,
// carrier-unverified on a corrupted payload, the D4 rule 8 self-check, and the OEF gate corpus.
// Carrier emission is opt-in: a default export stays byte-identical to origin/main's writer.
import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { readXml, type XmlElement } from "../../src/diagram-pivot/xml-read.js";
import { projectOef, type OefProjectionResult } from "../../src/diagram-pivot/oef/oef-map.js";
import { writeOefProjection, type OefWriteResult } from "../../src/diagram-pivot/oef/oef-write.js";
import { runOefSyntheticGate } from "../../src/diagram-pivot/oef/oef-gate.js";
import { OEF_INVENTORY } from "../../src/diagram-pivot/oef/oef-inventory.js";
import { syntheticOefXml } from "../../src/diagram-pivot/oef/oef-gate-witnesses.js";
import { taggedValueProvenanceKey } from "../../src/diagram-pivot/metadata-fields.js";
import { extractOefCarrier, makeOefCarrierReproject, planOefCarrier, sparxOefSelfCheck, verifyOefCarrierRecords } from "../../src/diagram-pivot/sparx-carrier-oef.js";

const enc = new TextEncoder(), dec = (b: Uint8Array): string => new TextDecoder().decode(b);
const CARRIER = { carrier: true } as const;
const projected = (bytes: Uint8Array, options: Parameters<typeof projectOef>[1] = {}): Extract<OefProjectionResult, { status: "ok" }> => {
  const r = projectOef(bytes, options);
  if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics));
  return r;
};
const written = (options: Parameters<typeof writeOefProjection>[1] = {}): Uint8Array => {
  const r: OefWriteResult = writeOefProjection(projected(syntheticOefXml()), options);
  if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics));
  return r.bytes;
};
const rootOf = (bytes: Uint8Array): XmlElement => {
  const r = readXml(bytes);
  if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics));
  return r.root;
};
const flip = (text: string, at: number): Uint8Array => enc.encode(`${text.slice(0, at)}${text[at] === "0" ? "1" : "0"}${text.slice(at + 1)}`);

it("writes then reads an untouched model with every record present", () => {
  const bytes = written(CARRIER), carrier = extractOefCarrier(rootOf(bytes));
  expect(carrier.status).toBe("ok");
  const envelope = carrier.envelope!;
  expect(envelope.format).toBe("engram.sparx-carrier/0.1");
  expect(envelope.rows).toHaveLength(5);
  const observed = makeOefCarrierReproject(projectOef)(bytes);
  expect(observed.status).toBe("ok");
  if (observed.status !== "ok") return;
  expect(observed.elements.map((e) => e.name)).toEqual(["Zone", "Host", "Kernel"]);
  expect(verifyOefCarrierRecords(envelope, observed).status).toBe("ok");
});

it("imports a carrier-bearing file with no engram_* tag and no carrier element", () => {
  const again = projected(written(CARRIER), { strict: true });
  expect(again.pivot.elements).toHaveLength(3);
  expect(again.pivot.elements.map((e) => e.name)).not.toContain("engram-carrier");
  expect(again.report.elements).toBe(3);
  expect(JSON.stringify(again.pivot)).not.toContain("engram_");
});

it("drops orphaned carrier properties on ordinary OEF import but refuses each reserved name at seal", () => {
  const properties = '<properties><property key="keyword" value="platform"/>' +
    '<property key="engram_id" value="orphan"/><property key="engram_hash" value="stale"/></properties>';
  const bytes = enc.encode(dec(syntheticOefXml()).replace("</element>", properties + "</element>"));
  expect(extractOefCarrier(rootOf(bytes)).status).toBe("missing");
  const read = projectOef(bytes, { strict: true });
  expect(read.status, JSON.stringify(read.diagnostics)).toBe("ok");
  if (read.status !== "ok") return;
  const { metadata = [] } = read.pivot;
  expect(read.report.properties).toBe(1);
  expect(JSON.stringify(metadata)).not.toMatch(/engram_id|engram_hash/);
  const entry = metadata.find(m => m.fields.keywords?.includes("platform"));
  expect(entry).toBeDefined();
  for (const key of ["engram_id", "engram_hash"]) {
    const fields = { taggedValues: [{ key, value: "planted" }] };
    const provenance = { [taggedValueProvenanceKey({ key }, 0)]: { origin: "manual" as const } };
    const sealed = planOefCarrier({ ...read.pivot, metadata: [{ ...entry!, fields, provenance }] });
    expect(sealed).toMatchObject({
      status: "refused", diagnostics: [{ message: expect.stringContaining(key + " is reserved to the carrier") }],
    });
  }
});

it("leaves user keys unchanged and emits the carrier last", () => {
  const before = projected(syntheticOefXml()).pivot, bytes = written(CARRIER), after = projected(bytes).pivot;
  expect(after.elements.map((e) => e.entity)).toEqual(before.elements.map((e) => e.entity));
  expect(after.relations.map((r) => r.relation)).toEqual(before.relations.map((r) => r.relation));
  const text = dec(bytes), close = text.indexOf("</elements>");
  expect(text.indexOf("engram-carrier")).toBeGreaterThan(text.indexOf("Kernel"));
  expect(text.slice(text.indexOf("engram-carrier"), close)).not.toContain("<element ");
});

it("reads planted doubled carrier tags as one pair, the way a re-export writes them", () => {
  const text = dec(written(CARRIER)), id = /<property key="engram_id" value="[^"]+"\/>/.exec(text)![0], hash = /<property key="engram_hash" value="[^"]+"\/>/.exec(text)![0];
  const bytes = enc.encode(text.replace(id, id + id).replace(hash, hash + hash)), again = projected(bytes, { strict: true }), carrier = extractOefCarrier(rootOf(bytes));
  expect(again.pivot.elements).toHaveLength(3);
  expect(JSON.stringify(again.pivot)).not.toContain("engram_");
  expect(carrier.status).toBe("ok");
  const observed = makeOefCarrierReproject(projectOef)(bytes);
  expect(observed.status).toBe("ok");
  if (observed.status !== "ok") return;
  expect(verifyOefCarrierRecords(carrier.envelope!, observed).status).toBe("ok");
});

it("reads a corrupted carrier as carrier-unverified, never as an ordinary record", () => {
  const text = dec(written(CARRIER)), at = text.indexOf("engram-carrier/0.1") + 20;
  const bytes = flip(text, at);
  expect(extractOefCarrier(rootOf(bytes)).status).toBe("unverified");
  expect(projectOef(bytes).status).toBe("refused");
});

it("refuses the export, never a silent no-claim, for a model the self-check cannot prove", () => {
  const base = projected(syntheticOefXml());
  const pivot = { ...base.pivot, elements: base.pivot.elements.map((e, i) => (i === 0 ? { ...e, attributes: { vendor: "acme" } } : e)) };
  const plain = writeOefProjection({ ...base, pivot }), carried = writeOefProjection({ ...base, pivot }, CARRIER);
  expect(plain.status).toBe("ok");
  if (plain.status !== "ok") return;
  // D4 rule 8: an explicit carrier request the self-check cannot prove refuses the export; the golden opt-in path stays untouched.
  expect(carried.status).toBe("refused");
  if (carried.status !== "refused") return;
  expect(JSON.stringify(carried.diagnostics)).toContain("rebuilt record hash disagrees with the row");
  expect(new TextDecoder().decode(plain.bytes)).not.toContain("engram_");
});

it("keeps the default export byte-identical to origin/main (opt-in)", () => {
  const def = written(), text = dec(def);
  // Golden from origin/main (b1df36ff1, the branch base; oef-write.ts blob 9b54d72) writeOefProjection(projectOef(syntheticOefXml())) run on the extracted tree: sha256 + length pin the exact bytes.
  expect(def.length).toBe(2458);
  expect(createHash("sha256").update(def).digest("hex")).toBe("854a9f9a107d11ba7a30c470359123e1d1e6d9bcf53931848354b14d7b1351b2");
  expect(text).not.toContain("engram-carrier");
  expect(text).not.toContain("engram_id");
  expect(written({ carrier: false })).toEqual(def);
  expect(extractOefCarrier(rootOf(def)).status).toBe("missing");
  expect(extractOefCarrier(rootOf(written(CARRIER))).status).toBe("ok");
});

it("trims padded carrier tag names and keeps the carrier", () => {
  const spaced = dec(written(CARRIER)).replaceAll('key="engram_id"', 'key=" engram_id "').replaceAll('key="engram_hash"', 'key=" engram_hash "');
  const bytes = enc.encode(spaced), again = projected(bytes, { strict: true }), carrier = extractOefCarrier(rootOf(bytes));
  expect(again.pivot.elements).toHaveLength(3);
  expect(JSON.stringify(again.pivot)).not.toContain("engram_");
  expect(carrier.status).toBe("ok");
  const observed = makeOefCarrierReproject(projectOef)(bytes);
  expect(observed.status).toBe("ok");
  if (observed.status !== "ok") return;
  expect(verifyOefCarrierRecords(carrier.envelope!, observed).status).toBe("ok");
});

it("refuses the self-check for real when an observed record disagrees with its sealed row", () => {
  const bytes = written(CARRIER), envelope = extractOefCarrier(rootOf(bytes)).envelope!, reproject = makeOefCarrierReproject(projectOef);
  expect(sparxOefSelfCheck({ bytes, envelope, reproject }).status).toBe("ok");
  const tampered = enc.encode(dec(bytes).replace("<name>Kernel</name>", "<name>Kernem</name>"));
  expect(sparxOefSelfCheck({ bytes: tampered, envelope, reproject }).status).toBe("refused");
});

it("requires the re-projected envelope digest, not just a recognised carrier", () => {
  const bytes = written(CARRIER), envelope = extractOefCarrier(rootOf(bytes)).envelope!, observed = makeOefCarrierReproject(projectOef)(bytes);
  expect(observed.status).toBe("ok");
  if (observed.status !== "ok") return;
  expect(sparxOefSelfCheck({ bytes, envelope, reproject: () => observed }).status).toBe("ok");
  expect(sparxOefSelfCheck({ bytes, envelope, reproject: () => ({ ...observed, carrier: undefined }) }).status).toBe("refused");
  expect(sparxOefSelfCheck({ bytes, envelope, reproject: () => ({ ...observed, carrier: { ...envelope, envelopeDigest: `${envelope.envelopeDigest}0` } }) }).status).toBe("refused");
});

it("keeps the existing OEF gate corpus green", () => {
  const gate = runOefSyntheticGate();
  expect(gate.gate.status, JSON.stringify(gate.gate.diagnostics)).toBe("ok");
  expect(gate.perConstruct.importCaseCount).toBe(OEF_INVENTORY.length);
  expect(gate.perConstruct.exportCaseCount).toBe(OEF_INVENTORY.length);
  expect(gate.perConstruct.importFaults).toEqual([]);
  expect(gate.perConstruct.exportFaults).toEqual([]);
});
