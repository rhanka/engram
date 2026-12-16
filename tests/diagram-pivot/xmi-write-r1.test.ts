// Review round 1 RED tests for M5 export, extension preservation, and M2/M5 admission.
import { describe, expect, it } from "vitest";
import { admitXmi } from "../../src/diagram-pivot/xmi/xmi-admit.js";
import { projectXmiArchi, type XmiArchiResult } from "../../src/diagram-pivot/xmi/xmi-map-archi.js";
import { projectXmiErd, type XmiErdResult } from "../../src/diagram-pivot/xmi/xmi-map-erd.js";
import { writeXmi, type XmiWriteInput, type XmiWriteResult } from "../../src/diagram-pivot/xmi/xmi-write.js";
import { sealSparxState } from "../../src/diagram-pivot/sparx-state.js";
import { sealDocumentExtensions } from "../../src/diagram-pivot/sparx-ext.js";
import { deriveSourceId } from "../../src/diagram-pivot/sparx-ids.js";
import { readXml, type XmlElement } from "../../src/diagram-pivot/xml-read.js";

const XMI = "http://www.omg.org/spec/XMI/20131001";
const UML = "http://www.omg.org/spec/UML/20161101";
const enc = new TextEncoder();
const dec = new TextDecoder();
const wrap = (model: string, ext = ""): Uint8Array => enc.encode(
  `<xmi:XMI xmlns:xmi="${XMI}" xmlns:uml="${UML}" xmi:version="2.5.1">` +
  `<xmi:Documentation exporter="SparxEA" exporterVersion="16.1"/>` +
  `<uml:Model xmi:type="uml:Model" xmi:id="GUID-MODEL" name="Root">${model}</uml:Model>${ext}</xmi:XMI>`,
);
const state = () => { const s = sealSparxState({ codec: "xmi", version: "0.1.0", bindings: [], baselines: [] }); if (s.status !== "ok") throw new Error("state"); return s.state; };
const admitOk = (b: Uint8Array, withState = false) => { const r = admitXmi(b, withState ? { state: state() } : undefined); if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics)); return r; };
const projA = (r: XmiArchiResult) => { if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics)); return r; };
const projE = (r: XmiErdResult) => { if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics)); return r; };
const inputOf = (p: ReturnType<typeof projA> | ReturnType<typeof projE>): XmiWriteInput => ({ profile: p.profile, elements: p.elements, relations: p.relations, views: p.views, placements: p.placements, routing: p.routing, metadata: p.metadata });
const written = (r: XmiWriteResult): Uint8Array => { if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics)); return r.bytes; };
const codes = (r: { status: string; diagnostics?: readonly { code: string }[] }) => (r.diagnostics ?? []).map((d) => d.code);

const erdBytes = wrap(
  `<packagedElement xmi:type="uml:Class" xmi:id="GUID-CUST" name="Customer"><ownedAttribute xmi:type="uml:Property" xmi:id="GUID-C-ID" name="id" isID="true"/></packagedElement>` +
  `<packagedElement xmi:type="uml:Class" xmi:id="GUID-ORD" name="Order"><ownedAttribute xmi:type="uml:Property" xmi:id="GUID-O-CUST" name="cid"/></packagedElement>` +
  `<packagedElement xmi:type="uml:Association" xmi:id="GUID-FK" name="placed_by"><memberEnd xmi:idref="GUID-E1"/><memberEnd xmi:idref="GUID-E2"/>` +
  `<ownedEnd xmi:type="uml:Property" xmi:id="GUID-E1" type="GUID-ORD"/><ownedEnd xmi:type="uml:Property" xmi:id="GUID-E2" type="GUID-CUST"/>` +
  `<ownedRule xmi:type="uml:Constraint" xmi:id="GUID-RULE" name="placed_by" kind="foreign-key"><constrainedElement xmi:idref="GUID-O-CUST"/><constrainedElement xmi:idref="GUID-C-ID"/></ownedRule></packagedElement>`,
  `<xmi:Extension extender="ea"><connectors><connector xmi:idref="GUID-FK"><properties stereotype="FK"/></connector></connectors></xmi:Extension>`,
);
const archiBytes = wrap(
  `<packagedElement xmi:type="uml:Class" xmi:id="GUID-C1" name="A"/><packagedElement xmi:type="uml:Class" xmi:id="GUID-C2" name="B"/>`,
  `<xmi:Extension extender="ea"><elements><element xmi:idref="GUID-C1"><properties stereotype="ArchiMate_ApplicationComponent"/></element><element xmi:idref="GUID-C2"><properties stereotype="ArchiMate_ApplicationComponent"/></element></elements>` +
  `<diagrams><diagram xmi:id="GUID-D1" name="One" type="ArchiMate"/><diagram xmi:id="GUID-D2" name="Two" type="ArchiMate"/></diagrams></xmi:Extension>`,
);

function diagramIds(bytes: Uint8Array): string[] {
  const r = readXml(bytes);
  if (r.status !== "ok") throw new Error("xml");
  const out: string[] = [];
  const walk = (el: XmlElement) => { if (el.name === "diagram") out.push(el.attributes.find((a) => a.name === "xmi:id")?.value ?? ""); for (const c of el.children) if (typeof c !== "string") walk(c); };
  walk(r.root);
  return out;
}

describe("Sparx XMI export review r1 (M5)", () => {
  it("r1_restores ERD association end and FK rule GUIDs through SH2 bindings on rename", () => {
    const admitted = admitOk(erdBytes, true);
    const proj = projE(projectXmiErd(admitted));
    const renamed: XmiWriteInput = { ...inputOf(proj), elements: proj.elements.map((e) => e.name === "Customer" ? { ...e, name: "Client" } : e) };
    const text = dec.decode(written(writeXmi(renamed, { bindings: admitted.bindings, holder: admitted.holder })));
    expect(text).toContain(`"GUID-E1"`);
    expect(text).toContain(`"GUID-E2"`);
    expect(text).toContain(`"GUID-RULE"`);
  });

  it("r1_resolves diagram GUIDs by stable view key across reordering, deletion, and bindings", () => {
    const admitted = admitOk(archiBytes, true);
    const proj = projA(projectXmiArchi(admitted));
    const reordered: XmiWriteInput = { ...inputOf(proj), views: [proj.views[1]!, proj.views[0]!] };
    expect(diagramIds(written(writeXmi(reordered, { bindings: admitted.bindings, holder: admitted.holder })))).toEqual(["GUID-D2", "GUID-D1"]);
    const deletedFirst: XmiWriteInput = { ...inputOf(proj), views: [proj.views[1]!] };
    const delIds = diagramIds(written(writeXmi(deletedFirst, { bindings: admitted.bindings, holder: admitted.holder })));
    expect(delIds).toEqual(["GUID-D2"]);
    const custom = [
      ...(admitted.bindings ?? []),
      { dialect: "xmi-2.5.1" as const, tool: "SparxEA", extender: "ea", sourceId: "GUID-BIND-0", pivotKey: "view/0" },
      { dialect: "xmi-2.5.1" as const, tool: "SparxEA", extender: "ea", sourceId: "GUID-BIND-1", pivotKey: "view/1" },
    ];
    expect(diagramIds(written(writeXmi(reordered, { bindings: custom, holder: admitted.holder })))).toEqual(["GUID-BIND-1", "GUID-BIND-0"]);
  });

  it("r1_refuses substituted extensions referencing deleted or unbound pivot keys without synthesizing bindings", () => {
    const admitted = admitOk(archiBytes, true);
    const proj = projA(projectXmiArchi(admitted));
    const base = inputOf(proj);
    const seal = (xml: string) => { const s = sealDocumentExtensions([{ id: "vendor", namespace: XMI, bytes: enc.encode(`<xmi:Extension xmlns:xmi="${XMI}" extender="vendor">${xml}</xmi:Extension>`) }]); if (s.status !== "ok") throw new Error("seal"); return s.holder; };
    const deletedOnly = writeXmi(base, { bindings: admitted.bindings, holder: seal(`<element xmi:idref="model/packagedElement/99"/>`) });
    expect(deletedOnly.status).toBe("refused");
    expect(codes(deletedOnly)).toContain("codec-binding-missing");
    const vBind = { dialect: "xmi-2.5.1" as const, tool: "SparxEA", extender: "vendor", sourceId: "GUID-V1", pivotKey: "model/packagedElement/1" };
    const mixedDeleted = writeXmi(base, { bindings: [...(admitted.bindings ?? []), vBind], holder: seal(`<element xmi:idref="model/packagedElement/1"/><element xmi:idref="model/packagedElement/99"/>`) });
    expect(mixedDeleted.status).toBe("refused");
    expect(codes(mixedDeleted)).toContain("codec-binding-missing");
    const wrongExtender = writeXmi(base, { bindings: admitted.bindings, holder: seal(`<element xmi:idref="model/packagedElement/1"/>`) });
    expect(wrongExtender.status).toBe("refused");
    expect(codes(wrongExtender)).toContain("codec-binding-missing");
    const derivedExt = deriveSourceId("xmi-2.5.1", ["model/packagedElement/2"]);
    const derivedOk = writeXmi(base, { bindings: [vBind], holder: seal(`<element xmi:idref="model/packagedElement/1"/><element xmi:idref="${derivedExt}"/>`) });
    expect(derivedOk.status).toBe("ok");
  });

  it("r1_preserves opaque vendor extension containers and text while regenerating only owned sections", () => {
    const proj = projA(projectXmiArchi(admitOk(archiBytes)));
    const payload = `<xmi:Extension xmlns:xmi="${XMI}" extender="vendor"><elements><custom>kept text</custom></elements>tail text</xmi:Extension>`;
    const sealed = sealDocumentExtensions([{ id: "vendor", namespace: XMI, bytes: enc.encode(payload) }]);
    if (sealed.status !== "ok") throw new Error("seal");
    const out = dec.decode(written(writeXmi(inputOf(proj), { holder: sealed.holder })));
    expect(out).toContain("<elements><custom>kept text</custom></elements>tail text</xmi:Extension>");
  });

  it("r1_refuses ambiguous model identifier referenced by multiple extenders in both document orders", () => {
    const extA = `<xmi:Extension extender="ea"><diagrams><diagram xmi:id="D1"><elements><element subject="C1"/></elements></diagram></diagrams></xmi:Extension>`;
    const extB = `<xmi:Extension extender="custom"><diagrams><diagram xmi:id="D2"><elements><element subject="C1"/></elements></diagram></diagrams></xmi:Extension>`;
    const bindings = [
      { dialect: "xmi-2.5.1" as const, tool: "SparxEA", extender: "ea", sourceId: "C1", pivotKey: "entity/A" },
      { dialect: "xmi-2.5.1" as const, tool: "SparxEA", extender: "ea", sourceId: "D1", pivotKey: "view/A" },
      { dialect: "xmi-2.5.1" as const, tool: "SparxEA", extender: "custom", sourceId: "C1", pivotKey: "entity/B" },
      { dialect: "xmi-2.5.1" as const, tool: "SparxEA", extender: "custom", sourceId: "D2", pivotKey: "view/B" },
    ];
    const ab = admitXmi(wrap(`<packagedElement xmi:type="uml:Class" xmi:id="C1" name="One"/>`, extA + extB), { bindings, state: state() });
    const ba = admitXmi(wrap(`<packagedElement xmi:type="uml:Class" xmi:id="C1" name="One"/>`, extB + extA), { bindings, state: state() });
    expect(ab.status).toBe("refused");
    expect(ba.status).toBe("refused");
    expect(codes(ab)).toContain("codec-metadata-binding-opaque");
    expect(codes(ba)).toContain("codec-metadata-binding-opaque");
  });
});
