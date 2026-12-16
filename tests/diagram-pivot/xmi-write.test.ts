// M5 RED — XMI 2.5.1 export (plan lot M5, metadata amendment A-M3 export side):
// a rename keeps every bound GUID, a hash-pinned extension payload round-trips
// byte-identical, a tampered document extension is refused codec-extension-tamper,
// output is admitted against the closed inventory, and every metadata field
// reaches the dialect with language, definitionRef and valueKind intact.
import { describe, expect, it } from "vitest";
import { admitXmi } from "../../src/diagram-pivot/xmi/xmi-admit.js";
import { projectXmiArchi, type XmiArchiProjection, type XmiArchiResult } from "../../src/diagram-pivot/xmi/xmi-map-archi.js";
import { projectXmiErd, type XmiErdProjection, type XmiErdResult } from "../../src/diagram-pivot/xmi/xmi-map-erd.js";
import { writeXmi, type XmiWriteInput, type XmiWriteResult } from "../../src/diagram-pivot/xmi/xmi-write.js";
import { sealSparxState } from "../../src/diagram-pivot/sparx-state.js";
import { sealDocumentExtensions } from "../../src/diagram-pivot/sparx-ext.js";
import { bindMetadataIdentifier } from "../../src/diagram-pivot/metadata-bind.js";
import type { DocumentExtensionHolder } from "../../src/diagram-pivot/sparx-ext.js";

const XMI = "http://www.omg.org/spec/XMI/20131001"; const UML = "http://www.omg.org/spec/UML/20161101"; const enc = new TextEncoder(); const dec = new TextDecoder(); const wrap = (model: string, ext = ""): Uint8Array => enc.encode(
  `<xmi:XMI xmlns:xmi="${XMI}" xmlns:uml="${UML}" xmi:version="2.5.1">` +
  `<xmi:Documentation exporter="SparxEA" exporterVersion="16.1"/>` +
  `<uml:Model xmi:type="uml:Model" xmi:id="GUID-MODEL" name="Root">${model}</uml:Model>${ext}</xmi:XMI>`,
); const ext = (body: string): string => `<xmi:Extension extender="ea">${body}</xmi:Extension>`; const archiBytes = wrap(
  `<packagedElement xmi:type="uml:Class" xmi:id="GUID-C1" name="Payments"/>` +
  `<packagedElement xmi:type="uml:Class" xmi:id="GUID-C2" name="Ledger"/>` +
  `<packagedElement xmi:type="uml:Dependency" xmi:id="GUID-R1"><client xmi:idref="GUID-C1"/><supplier xmi:idref="GUID-C2"/></packagedElement>`,
  ext(`<elements><element xmi:idref="GUID-C1" name="Payments"><properties stereotype="ArchiMate_ApplicationComponent"/></element>` +
    `<element xmi:idref="GUID-C2" name="Ledger"><properties stereotype="ArchiMate_BusinessObject"/></element></elements>` +
    `<connectors><connector xmi:idref="GUID-R1"><properties stereotype="ArchiMate_Flow"/></connector></connectors>`),
); const erdBytes = wrap(
  `<packagedElement xmi:type="uml:Package" xmi:id="GUID-PKG" name="Sales">` +
  `<packagedElement xmi:type="uml:Class" xmi:id="GUID-CUST" name="Customer">` +
  `<ownedAttribute xmi:type="uml:Property" xmi:id="GUID-C-ID" name="customer_id" isID="true"/></packagedElement>` +
  `<packagedElement xmi:type="uml:Class" xmi:id="GUID-ORD" name="Order">` +
  `<ownedAttribute xmi:type="uml:Property" xmi:id="GUID-O-ID" name="order_id" isID="true"/>` +
  `<ownedAttribute xmi:type="uml:Property" xmi:id="GUID-O-CUST" name="customer_id"/></packagedElement>` +
  `<packagedElement xmi:type="uml:Association" xmi:id="GUID-FK" name="placed_by">` +
  `<memberEnd xmi:idref="GUID-E1"/><memberEnd xmi:idref="GUID-E2"/>` +
  `<ownedEnd xmi:type="uml:Property" xmi:id="GUID-E1" type="GUID-ORD"/><ownedEnd xmi:type="uml:Property" xmi:id="GUID-E2" type="GUID-CUST"/>` +
  `<ownedRule xmi:type="uml:Constraint" xmi:id="GUID-RULE" name="placed_by" kind="foreign-key">` +
  `<constrainedElement xmi:idref="GUID-O-CUST"/><constrainedElement xmi:idref="GUID-C-ID"/></ownedRule>` +
  `</packagedElement></packagedElement>`,
  ext(`<connectors><connector xmi:idref="GUID-FK"><properties stereotype="FK"/></connector></connectors>`),
); const state = () => { const sealed = sealSparxState({ codec: "xmi", version: "0.1.0", bindings: [], baselines: [] }); if (sealed.status !== "ok") throw new Error("state seal refused"); return sealed.state; };
const admitOk = (bytes: Uint8Array, withState = false, bindings?: Parameters<typeof admitXmi>[1] extends { bindings?: infer B } ? B : never) => { const res = admitXmi(bytes, withState ? { state: state() } : bindings !== undefined ? { bindings } : undefined); if (res.status !== "ok") throw new Error(`admission refused: ${JSON.stringify(res.diagnostics)}`); return res; };
const projA = (r: XmiArchiResult): XmiArchiProjection => { if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics)); return r; };
const projE = (r: XmiErdResult): XmiErdProjection => { if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics)); return r; };
const inputOf = (p: XmiArchiProjection | XmiErdProjection): XmiWriteInput => ({ profile: p.profile, elements: p.elements, relations: p.relations, views: p.views, placements: p.placements, routing: p.routing, metadata: p.metadata });
const written = (r: XmiWriteResult): Uint8Array => { if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics)); return r.bytes; };
const codes = (r: { status: string; diagnostics?: readonly { code: string }[] }): string[] => (r.diagnostics ?? []).map((d) => d.code);

describe("Sparx XMI export (M5)", () => {
  it("keeps every bound GUID across a rename and writes deterministic bytes", () => {
    const admitted = admitOk(archiBytes, true); const proj = projA(projectXmiArchi(admitted));
    const renamed: XmiWriteInput = { ...inputOf(proj), elements: proj.elements.map((e) => e.name === "Payments" ? { ...e, name: "Payments Renamed" } : e) }; const opts = { bindings: admitted.bindings, holder: admitted.holder };
    const bytes = written(writeXmi(renamed, opts));
    expect(written(writeXmi(renamed, opts))).toEqual(bytes); const text = dec.decode(bytes);
    for (const b of admitted.bindings ?? []) expect(text).toContain(`"${b.sourceId}"`); const again = projA(projectXmiArchi(admitOk(bytes)));
    expect(again.elements.map((e) => [e.entity, e.name, e.type])).toEqual(renamed.elements.map((e) => [e.entity, e.name, e.type]));
    expect(again.relations).toEqual(proj.relations);
  });

  it("keeps ERD keys, pairs and GUIDs across a rename", () => {
    const admitted = admitOk(erdBytes, true); const proj = projE(projectXmiErd(admitted)); const renamed: XmiWriteInput = { ...inputOf(proj), elements: proj.elements.map((e) => e.name === "Customer" ? { ...e, name: "Client" } : e) };
    const bytes = written(writeXmi(renamed, { bindings: admitted.bindings, holder: admitted.holder }));
    const text = dec.decode(bytes), itemKeys = new Set([...proj.elements.flatMap((e) => [e.entity, ...e.parts.map((p) => p.id)]), ...proj.relations.map((r) => r.relation), "model/Model/0"]);
    for (const b of admitted.bindings ?? []) if (itemKeys.has(b.pivotKey)) expect(text).toContain(`"${b.sourceId}"`); const again = projE(projectXmiErd(admitOk(bytes)));
    expect(again.elements.find((e) => e.entity === renamed.elements.find((x) => x.name === "Client")!.entity)?.name).toBe("Client");
    expect(again.relations).toEqual(proj.relations);
    expect(again.elements.map((e) => e.parts)).toEqual(proj.elements.map((e) => e.parts));
  });

  it("re-emits a hash-pinned extension payload byte-identical and refuses a tampered holder", () => {
    const pivotKey = "model/packagedElement/1"; const payload = `<xmi:Extension xmlns:xmi="${XMI}" extender="vendor"><element xmi:idref="${pivotKey}"/></xmi:Extension>`;
    const sealed = sealDocumentExtensions([{ id: "vendor", namespace: XMI, bytes: enc.encode(payload) }]); if (sealed.status !== "ok") throw new Error("holder seal refused");
    const holder: DocumentExtensionHolder = sealed.holder; const bindings = [{ dialect: "xmi-2.5.1" as const, tool: "SparxEA", extender: "vendor", sourceId: "GUID-V1", pivotKey }];
    const proj = projA(projectXmiArchi(admitOk(archiBytes))); const bytes = written(writeXmi(inputOf(proj), { bindings, holder }));
    expect(dec.decode(bytes)).toContain(payload.replace(pivotKey, "GUID-V1")); const entry = holder.extensions[0]!;
    const tampered: DocumentExtensionHolder = { ...holder, extensions: [{ ...entry, payload: `ff${entry.payload.slice(2)}` }] }; const refused = writeXmi(inputOf(proj), { bindings, holder: tampered });
    expect(refused.status).toBe("refused");
    expect(codes(refused)).toContain("codec-extension-tamper");
  });

  it("writes output admitted against the closed inventory for both profiles", () => {
    const a = written(writeXmi(inputOf(projA(projectXmiArchi(admitOk(archiBytes)))))); const e = written(writeXmi(inputOf(projE(projectXmiErd(admitOk(erdBytes))))));
    expect(admitXmi(a).status).toBe("ok");
    expect(admitXmi(e).status).toBe("ok");
    expect(dec.decode(a)).toContain(`xmi:version="2.5.1"`);
    expect(dec.decode(e)).toContain(`xmi:version="2.5.1"`);
  });

  it("round-trips every metadata field with language, definitionRef and valueKind intact", () => {
    const bytes = wrap(
      `<packagedElement xmi:type="uml:Class" xmi:id="GUID-C1" name="Payments"><ownedComment xmi:type="uml:Comment" xmi:id="GUID-NOTE" body="Payment note" xml:lang="en"/></packagedElement>` +
      `<packagedElement xmi:type="uml:Class" xmi:id="GUID-C2" name="Ledger"/>` +
      `<packagedElement xmi:type="uml:Dependency" xmi:id="GUID-R1"><client xmi:idref="GUID-C1"/><supplier xmi:idref="GUID-C2"/></packagedElement>`,
      ext(`<elements><element xmi:idref="GUID-C1" name="Payments">` +
        `<properties stereotype="ArchiMate_ApplicationComponent" alias="Payment hub" status="active" version="2.1" phase="build" author="ada" created="2024-01-02" modified="2024-03-04T05:06:07Z" keywords="core, payments"/>` +
        `<notes value="Composant de paiement" xml:lang="fr"/>` +
        `<tags><tag name="owner" value="Core team"/><tag name="revenue" value="12" definitionRef="prop-revenue" valueKind="quantity" xml:lang="fr"/>` +
        `<tag name="revenue" value="13" definitionRef="prop-revenue" valueKind="quantity" xml:lang="fr"/><tag name="revenue" value="14" definitionRef="prop-revenue" valueKind="quantity" xml:lang="en"/></tags>` +
        `<documents><document title="Runbook" reference="https://example.org/runbook"/></documents>` +
        `<constraints><constraint kind="requirement" text="p95 under 50 ms"/></constraints></element>` +
        `<element xmi:idref="GUID-C2" name="Ledger"><properties stereotype="ArchiMate_BusinessObject"/></element></elements>` +
        `<connectors><connector xmi:idref="GUID-R1"><properties stereotype="ArchiMate_Flow" alias="payment flow"/></connector></connectors>` +
        `<diagrams><diagram xmi:id="GUID-D1" name="Landscape" type="ArchiMate"><properties status="landscape" alias="Layer"/><tags><tag name="sheet" value="drawn"/></tags></diagram></diagrams>`),
    ); const admitted = admitOk(bytes, true); const proj = projA(projectXmiArchi(admitted)); const out = written(writeXmi(inputOf(proj), { bindings: admitted.bindings, holder: admitted.holder }));
    expect(dec.decode(out)).toContain(`"GUID-C1"`); const bound = bindMetadataIdentifier(admitted.bindings ?? [], { dialect: "xmi-2.5.1", tool: "SparxEA", extender: "ea", sourceId: "GUID-D1" }, "view/0");
    if (bound.status !== "ok") throw new Error("diagram binding refused"); const again = projA(projectXmiArchi(admitOk(out, false, bound.bindings)));
    expect(again.metadata.map((m) => m.fields)).toEqual(proj.metadata.map((m) => m.fields));
    expect(again.metadata.map((m) => m.subject)).toEqual(proj.metadata.map((m) => m.subject)); const strict = writeXmi(inputOf(proj), { strict: true, mappedTagKeys: ["owner"] });
    expect(strict.status).toBe("refused");
    expect(codes(strict)).toContain("codec-metadata-tagged-unmapped");
  });

  it("refuses garbage and unrepresentable input without throwing", () => {
    expect(writeXmi(null as never).status).toBe("refused");
    expect(writeXmi({ profile: "bogus" } as never).status).toBe("refused"); const proj = projA(projectXmiArchi(admitOk(archiBytes)));
    const badType: XmiWriteInput = { ...inputOf(proj), elements: proj.elements.map((e, i) => i === 0 ? { ...e, type: "no-such-type" } : e) };
    expect(writeXmi(badType).status).toBe("refused"); const badMeta: XmiWriteInput = { ...inputOf(proj), metadata: [{ subject: "entity/model%2FpackagedElement%2F1", kind: "entity", fields: { bogus: "x" } as never, provenance: {} }] };
    const refused = writeXmi(badMeta);
    expect(refused.status).toBe("refused");
    expect(codes(refused)).toContain("codec-metadata-unknown-field");
  });
});
