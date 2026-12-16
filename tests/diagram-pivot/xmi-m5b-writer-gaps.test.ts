// RED M5b — the four M5 writer gaps the M6 gate pinned (plan M5 export and the
// bijection law): a generalization and an enumeration literal reach the
// dialect, and a datatype identifier follows the projection's datatypeRef and
// its bindings instead of the datatype name alone.
import { describe, expect, it } from "vitest";
import { admitXmi } from "../../src/diagram-pivot/xmi/xmi-admit.js";
import { projectXmiErd, type XmiErdProjection, type XmiErdResult } from "../../src/diagram-pivot/xmi/xmi-map-erd.js";
import { writeXmi, type XmiWriteInput, type XmiWriteResult } from "../../src/diagram-pivot/xmi/xmi-write.js";
import { sealSparxState } from "../../src/diagram-pivot/sparx-state.js";
import { deriveSourceId } from "../../src/diagram-pivot/sparx-ids.js";
import type { CodecState } from "../../src/diagram-pivot/port.js";

const XMI = "http://www.omg.org/spec/XMI/20131001", UML = "http://www.omg.org/spec/UML/20161101";
const enc = new TextEncoder(), dec = (b: Uint8Array): string => new TextDecoder("utf-8", { fatal: true }).decode(b);
const wrap = (model: string): Uint8Array => enc.encode(
  `<xmi:XMI xmlns:xmi="${XMI}" xmlns:uml="${UML}" xmi:version="2.5.1">` +
  `<xmi:Documentation exporter="SparxEA" exporterVersion="16.1"/>` +
  `<uml:Model xmi:type="uml:Model" xmi:id="GUID-MODEL" name="Root">${model}</uml:Model></xmi:XMI>`);
const emptyState = (): CodecState => {
  const sealed = sealSparxState({ codec: "xmi", version: "0.1.0", bindings: [], baselines: [] });
  if (sealed.status !== "ok") throw new Error("state seal refused");
  return sealed.state;
};
const admit = (bytes: Uint8Array, state?: CodecState) => {
  const res = admitXmi(bytes, state === undefined ? undefined : { state });
  if (res.status !== "ok") throw new Error(`admission refused: ${JSON.stringify(res.diagnostics)}`);
  return res;
};
const projected = (admitted: ReturnType<typeof admit>): XmiErdProjection => {
  const res: XmiErdResult = projectXmiErd(admitted);
  if (res.status !== "ok") throw new Error(`projection refused: ${JSON.stringify(res.diagnostics)}`);
  return res;
};
const inputOf = (p: XmiErdProjection): XmiWriteInput => ({ profile: p.profile, elements: p.elements, relations: p.relations, views: p.views, placements: p.placements, routing: p.routing, metadata: p.metadata });
const written = (r: XmiWriteResult): Uint8Array => {
  if (r.status !== "ok") throw new Error(`export refused: ${JSON.stringify(r.diagnostics)}`);
  return r.bytes;
};
const part = (id: string, name: string, dt: string, flags = ""): string =>
  `<ownedAttribute xmi:type="uml:Property" xmi:id="${id}" name="${name}"${flags}><type xmi:idref="${dt}"/></ownedAttribute>`;
const general = (id: string, name: string, inner: string): string =>
  `<packagedElement xmi:type="uml:Class" xmi:id="${id}" name="${name}">${inner}</packagedElement>`;

const GEN = wrap(general("GUID-PET", "Pet", "") +
  general("GUID-DOG", "Dog", `<generalization xmi:type="uml:Generalization" xmi:id="GUID-GEN" general="GUID-PET"/>`));
const LIT = wrap(`<packagedElement xmi:type="uml:Enumeration" xmi:id="GUID-EN" name="Kind">` +
  `<ownedLiteral xmi:type="uml:EnumerationLiteral" xmi:id="GUID-L1" name="Primary"/>` +
  `<ownedLiteral xmi:type="uml:EnumerationLiteral" xmi:id="GUID-L2" name="Secondary"/></packagedElement>` +
  general("GUID-ORD", "Order", part("GUID-O-1", "kind", "GUID-EN")));
const DT = wrap(`<packagedElement xmi:type="uml:DataType" xmi:id="GUID-INT" name="integer"/>` +
  general("GUID-CUST", "Customer", part("GUID-C-ID", "customer_id", "GUID-INT", ` isID="true"`)));

describe("Sparx XMI writer gaps (M5b)", () => {
  it("m5b_generalization_is_emitted_and_keeps_its_bound_identifier", () => {
    const admitted = admit(GEN, emptyState()), proj = projected(admitted);
    const dog = proj.elements.find((e) => e.name === "Dog");
    expect(dog?.attributes.generalizations).toHaveLength(1);
    const bytes = written(writeXmi(inputOf(proj), { bindings: admitted.bindings, holder: admitted.holder }));
    const text = dec(bytes);
    expect(text).toContain(`<generalization xmi:type="uml:Generalization" xmi:id="GUID-GEN" general="GUID-PET"`);
    const again = projected(admit(bytes, admitted.state));
    expect(again.elements.map((e) => e.attributes.generalizations)).toEqual(proj.elements.map((e) => e.attributes.generalizations));
    expect(written(writeXmi(inputOf(proj), { bindings: admitted.bindings, holder: admitted.holder }))).toEqual(bytes);
  });

  it("m5b_enumeration_literal_is_emitted_and_keeps_its_declaration", () => {
    const admitted = admit(LIT, emptyState()), proj = projected(admitted);
    const enumeration = proj.elements.find((e) => e.type === "enumeration");
    expect(enumeration?.name).toBe("Kind");
    expect(enumeration?.attributes.literals).toHaveLength(2);
    const bytes = written(writeXmi(inputOf(proj), { bindings: admitted.bindings, holder: admitted.holder }));
    const text = dec(bytes);
    expect(text).toContain(`<packagedElement xmi:type="uml:Enumeration" xmi:id="GUID-EN" name="Kind">`);
    expect(text).toContain(`<ownedLiteral xmi:type="uml:EnumerationLiteral" xmi:id="GUID-L1" name="Primary"/>`);
    expect(text).toContain(`<ownedLiteral xmi:type="uml:EnumerationLiteral" xmi:id="GUID-L2" name="Secondary"/>`);
    expect(text).toContain(`<type xmi:idref="GUID-EN"/>`);
    expect(text.split(`xmi:id="GUID-EN"`).length - 1).toBe(1);
    const again = projected(admit(bytes, admitted.state));
    expect(again.elements.map((e) => [e.type, e.name, e.attributes])).toEqual(proj.elements.map((e) => [e.type, e.name, e.attributes]));
  });

  it("m5b_datatype_identifier_follows_the_datatype_ref_not_the_name", () => {
    const proj = projected(admit(DT, emptyState()));
    const column = proj.elements.find((e) => e.name === "Customer")!.parts[0]!;
    const ref = String(column.attributes.datatypeRef), text = dec(written(writeXmi(inputOf(proj))));
    expect(ref).not.toBe("");
    expect(text).toContain(`<packagedElement xmi:type="uml:DataType" xmi:id="${deriveSourceId("xmi-2.5.1", [ref])}" name="integer"/>`);
    expect(text).toContain(`<type xmi:idref="${deriveSourceId("xmi-2.5.1", [ref])}"/>`);
  });

  it("m5b_datatype_identifier_keeps_its_binding_across_a_bound_round_trip", () => {
    const admitted = admit(DT, emptyState()), proj = projected(admitted);
    const bytes = written(writeXmi(inputOf(proj), { bindings: admitted.bindings, holder: admitted.holder }));
    expect(dec(bytes)).toContain(`<type xmi:idref="GUID-INT"/>`);
    const again = projected(admit(bytes, admitted.state));
    expect(again.elements.map((e) => e.parts)).toEqual(proj.elements.map((e) => e.parts));
  });
});
