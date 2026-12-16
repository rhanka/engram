// M5 RED — XMI diagram export (plan lot M5): boxes, waypoints and connector
// routing round-trip exactly for both profiles, and a repeated placement is
// re-emitted as two occurrences of one element.
import { describe, expect, it } from "vitest";
import { admitXmi } from "../../src/diagram-pivot/xmi/xmi-admit.js";
import { projectXmiArchi, type XmiArchiProjection, type XmiArchiResult } from "../../src/diagram-pivot/xmi/xmi-map-archi.js";
import { projectXmiErd, type XmiErdProjection, type XmiErdResult } from "../../src/diagram-pivot/xmi/xmi-map-erd.js";
import { writeXmi, type XmiWriteInput, type XmiWriteResult } from "../../src/diagram-pivot/xmi/xmi-write.js";
import { sealSparxState } from "../../src/diagram-pivot/sparx-state.js";
import { readXml, type XmlElement } from "../../src/diagram-pivot/xml-read.js";

const XMI = "http://www.omg.org/spec/XMI/20131001";
const UML = "http://www.omg.org/spec/UML/20161101";
const enc = new TextEncoder();
const wrap = (model: string, ext: string): Uint8Array => enc.encode(
  `<xmi:XMI xmlns:xmi="${XMI}" xmlns:uml="${UML}" xmi:version="2.5.1">` +
  `<xmi:Documentation exporter="SparxEA" exporterVersion="16.1"/>` +
  `<uml:Model xmi:type="uml:Model" xmi:id="GUID-MODEL" name="Root">${model}</uml:Model>${ext}</xmi:XMI>`,
);
const ARCHI = wrap(
  `<packagedElement xmi:type="uml:Class" xmi:id="GUID-WEB" name="Web"/>` +
  `<packagedElement xmi:type="uml:Class" xmi:id="GUID-PAY" name="Pay"/>` +
  `<packagedElement xmi:type="uml:Dependency" xmi:id="GUID-COMP" name="contains">` +
  `<client xmi:idref="GUID-WEB"/><supplier xmi:idref="GUID-PAY"/></packagedElement>`,
  `<xmi:Extension extender="ea"><elements>` +
  `<element xmi:idref="GUID-WEB" name="Web"><properties stereotype="ArchiMate_ApplicationComponent"/></element>` +
  `<element xmi:idref="GUID-PAY" name="Pay"><properties stereotype="ArchiMate_ApplicationComponent"/></element>` +
  `</elements><connectors><connector xmi:idref="GUID-COMP" name="contains"><properties stereotype="ArchiMate_Composition"/></connector></connectors>` +
  `<diagrams><diagram xmi:id="GUID-D1" name="Landscape" type="ArchiMate"><elements>` +
  `<element subject="GUID-WEB" geometry="Left=10;Top=20;Right=110;Bottom=70;"/>` +
  `<element subject="GUID-WEB" geometry="Left=10;Top=100;Right=110;Bottom=150;"/>` +
  `<element subject="GUID-PAY" geometry="Left=200;Top=20;Right=300;Bottom=70;"/>` +
  `<element subject="GUID-COMP" geometry="EDGE=1$110:45$160:45$200:45"/>` +
  `</elements></diagram></diagrams></xmi:Extension>`,
);
const ERD = wrap(
  `<packagedElement xmi:type="uml:Class" xmi:id="GUID-CUST" name="Customer">` +
  `<ownedAttribute xmi:type="uml:Property" xmi:id="GUID-C-ID" name="id" isID="true"/></packagedElement>` +
  `<packagedElement xmi:type="uml:Class" xmi:id="GUID-ORD" name="Order">` +
  `<ownedAttribute xmi:type="uml:Property" xmi:id="GUID-O-ID" name="id" isID="true"/></packagedElement>` +
  `<packagedElement xmi:type="uml:Association" xmi:id="GUID-ASSOC" name="places">` +
  `<memberEnd xmi:idref="GUID-E1"/><memberEnd xmi:idref="GUID-E2"/>` +
  `<ownedEnd xmi:type="uml:Property" xmi:id="GUID-E1" type="GUID-CUST"/>` +
  `<ownedEnd xmi:type="uml:Property" xmi:id="GUID-E2" type="GUID-ORD"/></packagedElement>`,
  `<xmi:Extension extender="ea"><diagrams>` +
  `<diagram xmi:id="GUID-D1" name="Logical Model" type="Logical"><elements>` +
  `<element subject="GUID-CUST" geometry="Left=10;Top=20;Right=130;Bottom=90;"/>` +
  `<element subject="GUID-CUST" geometry="Left=10;Top=140;Right=130;Bottom=210;"/>` +
  `<element subject="GUID-ORD" geometry="Left=240;Top=20;Right=360;Bottom=90;"/>` +
  `<element subject="GUID-ASSOC" geometry="EDGE=3$130:55$185:55$240:55"/>` +
  `</elements></diagram></diagrams></xmi:Extension>`,
);
function state() {
  const sealed = sealSparxState({ codec: "xmi", version: "0.1.0", bindings: [], baselines: [] });
  if (sealed.status !== "ok") throw new Error("state seal refused");
  return sealed.state;
}
function admitOk(bytes: Uint8Array) {
  const res = admitXmi(bytes, { state: state() });
  if (res.status !== "ok") throw new Error(`admission refused: ${JSON.stringify(res.diagnostics)}`);
  return res;
}
const projA = (r: XmiArchiResult): XmiArchiProjection => { if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics)); return r; };
const projE = (r: XmiErdResult): XmiErdProjection => { if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics)); return r; };
const inputOf = (p: XmiArchiProjection | XmiErdProjection): XmiWriteInput => ({
  profile: p.profile, elements: p.elements, relations: p.relations, views: p.views,
  placements: p.placements, routing: p.routing, metadata: p.metadata,
});
const written = (r: XmiWriteResult): Uint8Array => { if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics)); return r.bytes; };

function diagramSubjects(bytes: Uint8Array): string[] {
  const read = readXml(bytes);
  if (read.status !== "ok") throw new Error("exported bytes do not read as XML");
  const out: string[] = [];
  const walk = (el: XmlElement, inDiagram: boolean): void => {
    const here = inDiagram || el.name.endsWith(":diagram") || el.name === "diagram";
    if (here) for (const a of el.attributes) if (a.name === "subject") out.push(a.value);
    for (const c of el.children) if (typeof c !== "string") walk(c, here);
  };
  walk(read.root, false);
  return out;
}

describe("Sparx XMI diagram export (M5)", () => {
  it("round-trips ArchiMate boxes, waypoints and routing exactly", () => {
    const admitted = admitOk(ARCHI);
    const proj = projA(projectXmiArchi(admitted));
    const bytes = written(writeXmi(inputOf(proj), { bindings: admitted.bindings, holder: admitted.holder }));
    const again = projA(projectXmiArchi(admitOk(bytes)));
    expect(again.views).toEqual(proj.views);
    expect(again.placements).toEqual(proj.placements);
    expect(again.routing).toEqual(proj.routing);
    expect(bytes).toEqual(written(writeXmi(inputOf(proj), { bindings: admitted.bindings, holder: admitted.holder })));
  });

  it("round-trips ERD boxes, waypoints and routing exactly for both profiles", () => {
    const admitted = admitOk(ERD);
    const proj = projE(projectXmiErd(admitted));
    const bytes = written(writeXmi(inputOf(proj), { bindings: admitted.bindings, holder: admitted.holder }));
    const again = projE(projectXmiErd(admitOk(bytes)));
    expect(again.views).toEqual(proj.views);
    expect(again.placements).toEqual(proj.placements);
    expect(again.routing).toEqual(proj.routing);
  });

  it("re-emits a repeated placement as two occurrences of one element", () => {
    const admitted = admitOk(ARCHI);
    const proj = projA(projectXmiArchi(admitted));
    const bytes = written(writeXmi(inputOf(proj), { bindings: admitted.bindings, holder: admitted.holder }));
    const subjects = diagramSubjects(bytes);
    const web = proj.elements.find((e) => e.name === "Web")!;
    const guid = (admitted.bindings ?? []).find((b) => b.pivotKey === web.entity)?.sourceId;
    expect(subjects.filter((s) => s === guid)).toHaveLength(2);
    const pay = proj.elements.find((e) => e.name === "Pay")!;
    const payGuid = (admitted.bindings ?? []).find((b) => b.pivotKey === pay.entity)?.sourceId;
    expect(subjects.filter((s) => s === payGuid)).toHaveLength(1);
  });
});
