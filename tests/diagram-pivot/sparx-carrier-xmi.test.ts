// L4 — the Sparx carrier in XMI: write then read present, normal import clean, emit-last, refusal.
import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { admitXmi } from "../../src/diagram-pivot/xmi/xmi-admit.js";
import { projectXmiArchi, type XmiArchiResult } from "../../src/diagram-pivot/xmi/xmi-map-archi.js";
import { writeXmi, type XmiWriteInput, type XmiWriteResult } from "../../src/diagram-pivot/xmi/xmi-write.js";
import { runXmiSyntheticGate } from "../../src/diagram-pivot/xmi/xmi-gate.js";
import { extractXmiCarrier, sparxXmiSelfCheck, stripXmiCarrierTags, verifyXmiCarrierRecords } from "../../src/diagram-pivot/sparx-carrier-xmi.js";

const enc = new TextEncoder(), dec = new TextDecoder();
const prov = { origin: "manual" } as const;
const entry = (subject: string, kind: "entity" | "relation", fields: object, provenance: object = {}) => ({ subject, kind, fields, provenance }) as never;
function model(): XmiWriteInput {
  return {
    profile: "archimate@2",
    elements: [
      { entity: "el-1", profile: "archimate@2", type: "application-component", name: "Alpha", attributes: {}, parts: [] },
      { entity: "el-2", profile: "archimate@2", type: "artifact", name: "User Artifact", attributes: {}, parts: [] },
      { entity: "el-3", profile: "archimate@2", type: "business-object", name: "Beta", attributes: {}, parts: [] },
    ],
    relations: [{
      relation: "cx-1", profile: "archimate@2", type: "flow", name: "flows", attributes: {},
      ends: [{ role: "source", entity: "el-1" }, { role: "target", entity: "el-3" }],
    }],
    views: [],
    metadata: [
      entry("entity/el-1", "entity", { alias: "A1", taggedValues: [{ key: "owner", value: "Core team" }] }, { alias: prov, "taggedValues#owner,,0": prov }),
      entry("relation/cx-1", "relation", { alias: "flow alias" }, { alias: prov }),
    ],
  };
}
const written = (r: XmiWriteResult): Uint8Array => { if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics)); return r.bytes; };
const admitted = (bytes: Uint8Array) => { const r = admitXmi(bytes); if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics)); return r; };
const projected = (r: XmiArchiResult) => { if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics)); return r; };
const carrierBytes = (): Uint8Array => written(writeXmi(model(), { carrier: true }));
const payloadOf = (bytes: Uint8Array): string => {
  const text = dec.decode(bytes), start = text.indexOf("engram-carrier/0.1"), end = text.indexOf("</notes>", start);
  if (start < 0 || end < 0) throw new Error("carrier notes not found in written bytes");
  return text.slice(start, end).replaceAll("&#10;", "\n");
};

it("writes then reads an untouched model with every record present", () => {
  const bytes = carrierBytes(), adm = admitted(bytes), proj = projected(projectXmiArchi(adm));
  expect(proj.carrier?.format).toBe("engram.sparx-carrier/0.1");
  expect(proj.carrier?.rows).toHaveLength(4);
  expect(verifyXmiCarrierRecords(proj.carrier!, adm.root, adm.bound, proj).status).toBe("ok");
  expect(proj.elements.map((e) => e.name)).toEqual(["Alpha", "User Artifact", "Beta"]);
  expect(proj.relations.map((r) => r.name)).toEqual(["flows"]);
});

it("imports a carrier-bearing file with no engram_* tags and no extra Artifact", () => {
  const proj = projected(projectXmiArchi(admitted(carrierBytes()), { strict: true, mappedTagKeys: ["owner"] }));
  expect(proj.elements).toHaveLength(3);
  expect(proj.elements.map((e) => e.name)).not.toContain("engram-carrier");
  const keys = proj.metadata.flatMap((m) => (m.fields.taggedValues ?? []).map((t) => t.key));
  expect(keys).toEqual(["owner"]);
  expect(JSON.stringify(proj.metadata)).not.toContain("engram_");
});

it("leaves user Artifact keys unchanged and emits the carrier last", () => {
  const bytes = carrierBytes(), proj = projected(projectXmiArchi(admitted(bytes)));
  expect(proj.elements.map((e) => e.entity)).toEqual([
    "model/packagedElement/1", "model/packagedElement/2", "model/packagedElement/3",
  ]);
  expect(proj.elements.find((e) => e.type === "artifact")?.entity).toBe("model/packagedElement/2");
  const text = dec.decode(bytes);
  expect(text.indexOf("engram-carrier")).toBeGreaterThan(text.indexOf("flows"));
  expect(text.indexOf("engram-carrier")).toBeGreaterThan(text.indexOf("Beta"));
});

it("reads a corrupted carrier as carrier-unverified, never as an ordinary record", () => {
  const text = dec.decode(carrierBytes()), at = text.indexOf("&#10;", text.indexOf("engram-carrier/0.1")) + 5;
  const flipped = `${text.slice(0, at)}${text[at] === "A" ? "B" : "A"}${text.slice(at + 1)}`;
  const bytes = enc.encode(flipped), adm = admitted(bytes);
  expect(extractXmiCarrier(adm.root).status).toBe("unverified");
  expect(projectXmiArchi(adm).status).toBe("refused");
});

it("reads two recognised carriers as carrier-unverified", () => {
  const payload = payloadOf(carrierBytes());
  const XMI = "http://www.omg.org/spec/XMI/20131001", UML = "http://www.omg.org/spec/UML/20161101";
  const artifact = (id: string) => `<packagedElement xmi:type="uml:Artifact" xmi:id="${id}" name="engram-carrier"/>`;
  const sheet = (id: string) => `<element xmi:idref="${id}" name="engram-carrier"><notes>${payload}</notes></element>`;
  const bytes = enc.encode(
    `<xmi:XMI xmlns:xmi="${XMI}" xmlns:uml="${UML}" xmi:version="2.5.1"><xmi:Documentation exporter="SparxEA" exporterVersion="16.1"/>` +
    `<uml:Model xmi:type="uml:Model" xmi:id="GUID-MODEL" name="Root">${artifact("GUID-CAR1")}${artifact("GUID-CAR2")}</uml:Model>` +
    `<xmi:Extension extender="ea"><elements>${sheet("GUID-CAR1")}${sheet("GUID-CAR2")}</elements></xmi:Extension></xmi:XMI>`,
  );
  const adm = admitted(bytes);
  expect(extractXmiCarrier(adm.root).status).toBe("unverified");
  expect(projectXmiArchi(adm).status).toBe("refused");
});

it("refuses the export self-check for a model it cannot round-trip, and for reserved tags", () => {
  const base = model();
  const lossy: XmiWriteInput = {
    ...base,
    relations: base.relations.map((r) => ({
      ...r, ends: [{ ...r.ends[0]!, multiplicity: "1" }, r.ends[1]!] as XmiWriteInput["relations"][number]["ends"],
    })),
  };
  expect(writeXmi(lossy, { carrier: true }).status).toBe("refused");
  const reserved: XmiWriteInput = {
    ...base,
    metadata: [entry("entity/el-1", "entity", { taggedValues: [{ key: "engram_id", value: "k1x" }] }, { "taggedValues#engram_id,,0": prov })],
  };
  expect(writeXmi(reserved, { carrier: true }).status).toBe("refused");
});

it("keeps the default export byte-identical to origin/main (opt-in)", () => {
  const def = written(writeXmi(model())), text = dec.decode(def);
  // Golden from origin/main (9efd37f) writeXmi(model()) run on the extracted tree: sha256 + length pin the exact bytes.
  expect(def.length).toBe(1654); expect(createHash("sha256").update(def).digest("hex")).toBe("ba993de91aaafdf3e51449504f9c144a7cbcbb4fe4417e1ffaa2135c33ef02ef");
  expect(text).not.toContain("engram-carrier");
  expect(text).not.toContain("engram_id");
  expect(written(writeXmi(model(), { carrier: false }))).toEqual(def);
  expect(projected(projectXmiArchi(admitted(def))).carrier).toBeUndefined();
  const base = model(), lossy: XmiWriteInput = { ...base, relations: base.relations.map((r) => ({ ...r, ends: [{ ...r.ends[0]!, multiplicity: "1" }, r.ends[1]!] as XmiWriteInput["relations"][number]["ends"] })) };
  expect(writeXmi(lossy).status).toBe("ok");
  expect(writeXmi(lossy, { carrier: true }).status).toBe("refused");
});

it("trims carrier tag names and drops a whitespace-only tags container", () => {
  const spaced = dec.decode(carrierBytes()).replaceAll('name="engram_id"', 'name=" engram_id "').replaceAll('name="engram_hash"', 'name=" engram_hash "');
  const adm = admitted(enc.encode(spaced)), proj = projected(projectXmiArchi(adm, { strict: true, mappedTagKeys: ["owner"] }));
  expect(proj.metadata.flatMap((m) => (m.fields.taggedValues ?? []).map((t) => t.key))).toEqual(["owner"]);
  expect(verifyXmiCarrierRecords(proj.carrier!, adm.root, adm.bound, proj).status).toBe("ok");
  const tag = (name: string, value: string) => ({ name: "tag", namespaceURI: null, attributes: [{ name: "name", value: name, namespaceURI: null }, { name: "value", value, namespaceURI: null }], children: [] }) as never;
  const sheet = { name: "element", namespaceURI: null, attributes: [], children: [{ name: "tags", namespaceURI: null, attributes: [], children: ["\n  ", tag("engram_id", "k"), tag("engram_hash", "h"), "\n"] }] } as never;
  expect((stripXmiCarrierTags(sheet) as unknown as { children: readonly unknown[] }).children).toHaveLength(0);
});

it("requires the re-projected digest in the export self-check", () => {
  const bytes = carrierBytes(), adm = admitted(bytes), proj = projected(projectXmiArchi(adm));
  expect(sparxXmiSelfCheck({ bytes, envelope: proj.carrier!, reproject: () => ({ status: "ok", root: adm.root, bound: adm.bound, elements: proj.elements, relations: proj.relations, metadata: proj.metadata }) }).status).toBe("refused");
});

it("merges carrier tags split across sheets for one record", () => {
  const adm = admitted(carrierBytes()), proj = projected(projectXmiArchi(adm)), env = proj.carrier!;
  const tuple = env.carrier.tuples.find((t) => t.recordRef === "el-1")!, row = env.rows.find((r) => r.engram_id === tuple.key)!;
  const guid = adm.bound.find((b) => b.pivotKey === "model/packagedElement/1")!.sourceId;
  const tag = (name: string, value: string) => ({ name: "tag", namespaceURI: null, attributes: [{ name: "name", value: name, namespaceURI: null }, { name: "value", value, namespaceURI: null }], children: [] });
  const sheet = (tags: unknown[]) => ({ name: "element", namespaceURI: null, attributes: [{ name: "xmi:idref", value: guid, namespaceURI: "http://www.omg.org/spec/XMI/20131001" }], children: [{ name: "tags", namespaceURI: null, attributes: [], children: tags }] });
  const ext = (s: unknown) => ({ name: "xmi:Extension", namespaceURI: null, attributes: [], children: [{ name: "elements", namespaceURI: null, attributes: [], children: [s] }] });
  const root = { name: "xmi:XMI", namespaceURI: null, attributes: [], children: [ext(sheet([tag("engram_id", row.engram_id)])), ext(sheet([tag("engram_hash", row.engram_hash)]))] } as never;
  const mini = { carrier: { tuples: [tuple] }, rows: [row] } as never;
  expect(verifyXmiCarrierRecords(mini, root, [{ sourceId: guid, pivotKey: "model/packagedElement/1" }], { elements: [proj.elements[0]!], relations: [], metadata: proj.metadata }).status).toBe("ok");
});

it("scopes the strict engram_* exemption to element and connector sheets", () => {
  const X = "http://www.omg.org/spec/XMI/20131001", U = "http://www.omg.org/spec/UML/20161101";
  const mk = (holder: string) => enc.encode(`<xmi:XMI xmlns:xmi="${X}" xmlns:uml="${U}" xmi:version="2.5.1"><xmi:Documentation exporter="SparxEA" exporterVersion="16.1"/><uml:Model xmi:type="uml:Model" xmi:id="M" name="Root"><packagedElement xmi:type="uml:Class" xmi:id="E1" name="A"/></uml:Model><xmi:Extension extender="ea">${holder}</xmi:Extension></xmi:XMI>`);
  expect(admitXmi(mk(`<diagrams><diagram xmi:id="D1" name="d"><tags><tag name="engram_id" value="k"/></tags></diagram></diagrams>`), { strict: true }).status).toBe("refused");
  expect(admitXmi(mk(`<elements><element xmi:idref="E1"><tags><tag name="engram_id" value="k"/></tags></element></elements>`), { strict: true }).status).toBe("ok");
});

it("keeps the existing XMI gate corpus green", () => {
  const gate = runXmiSyntheticGate();
  expect(gate.archimate.gate.status).toBe("ok");
  expect(gate.erd.gate.status).toBe("ok");
});
