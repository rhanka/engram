// L4 — the Sparx carrier in XMI: write then read present, normal import clean, emit-last, refusal.
import { expect, it } from "vitest";
import { admitXmi } from "../../src/diagram-pivot/xmi/xmi-admit.js";
import { projectXmiArchi, type XmiArchiResult } from "../../src/diagram-pivot/xmi/xmi-map-archi.js";
import { writeXmi, type XmiWriteInput, type XmiWriteResult } from "../../src/diagram-pivot/xmi/xmi-write.js";
import { runXmiSyntheticGate } from "../../src/diagram-pivot/xmi/xmi-gate.js";
import { extractXmiCarrier, verifyXmiCarrierRecords } from "../../src/diagram-pivot/sparx-carrier-xmi.js";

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
const carrierBytes = (): Uint8Array => written(writeXmi(model()));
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
  expect(writeXmi(lossy).status).toBe("refused");
  const reserved: XmiWriteInput = {
    ...base,
    metadata: [entry("entity/el-1", "entity", { taggedValues: [{ key: "engram_id", value: "k1x" }] }, { "taggedValues#engram_id,,0": prov })],
  };
  expect(writeXmi(reserved).status).toBe("refused");
});

it("keeps the existing XMI gate corpus green", () => {
  const gate = runXmiSyntheticGate();
  expect(gate.archimate.gate.status).toBe("ok");
  expect(gate.erd.gate.status).toBe("ok");
});
