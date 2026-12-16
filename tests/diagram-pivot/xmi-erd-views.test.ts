// M4 RED — ERD diagrams of an admitted XMI 2.5.1 file: one class drawn twice
// gives one pivot class and two occurrences, a box survives exactly, and a
// routed association keeps every waypoint in order.
import { describe, expect, it } from "vitest";
import { admitXmi } from "../../src/diagram-pivot/xmi/xmi-admit.js";
import { projectXmiErd, type XmiErdResult } from "../../src/diagram-pivot/xmi/xmi-map-erd.js";

const XMI = "http://www.omg.org/spec/XMI/20131001";
const UML = "http://www.omg.org/spec/UML/20161101";
const enc = new TextEncoder();

const MODEL =
  `<packagedElement xmi:type="uml:Class" xmi:id="GUID-CUST" name="Customer">` +
  `<ownedAttribute xmi:type="uml:Property" xmi:id="GUID-C-ID" name="id" isID="true"/>` +
  `</packagedElement>` +
  `<packagedElement xmi:type="uml:Class" xmi:id="GUID-ORD" name="Order">` +
  `<ownedAttribute xmi:type="uml:Property" xmi:id="GUID-O-ID" name="id" isID="true"/>` +
  `</packagedElement>` +
  `<packagedElement xmi:type="uml:Association" xmi:id="GUID-ASSOC" name="places">` +
  `<memberEnd xmi:idref="GUID-E1"/><memberEnd xmi:idref="GUID-E2"/>` +
  `<ownedEnd xmi:type="uml:Property" xmi:id="GUID-E1" type="GUID-CUST"/>` +
  `<ownedEnd xmi:type="uml:Property" xmi:id="GUID-E2" type="GUID-ORD"/>` +
  `</packagedElement>`;

const EXTENSION =
  `<xmi:Extension extender="ea"><diagrams>` +
  `<diagram xmi:id="GUID-D1" name="Logical Model" type="Logical"><elements>` +
  `<element subject="GUID-CUST" geometry="Left=10;Top=20;Right=130;Bottom=90;"/>` +
  `<element subject="GUID-CUST" geometry="Left=10;Top=140;Right=130;Bottom=210;"/>` +
  `<element subject="GUID-ORD" geometry="Left=240;Top=20;Right=360;Bottom=90;"/>` +
  `<element subject="GUID-ASSOC" geometry="EDGE=3$130:55$185:55$240:55"/>` +
  `</elements></diagram></diagrams></xmi:Extension>`;

const BYTES = enc.encode(
  `<xmi:XMI xmlns:xmi="${XMI}" xmlns:uml="${UML}" xmi:version="2.5.1">` +
  `<xmi:Documentation exporter="SparxEA" exporterVersion="16.1"/>` +
  `<uml:Model xmi:type="uml:Model" xmi:id="GUID-MODEL" name="Root">${MODEL}</uml:Model>${EXTENSION}</xmi:XMI>`,
);

const ok = (r: XmiErdResult) => { if (r.status !== "ok") throw new Error(`refused: ${JSON.stringify(r.diagnostics)}`); return r; };

describe("Sparx XMI ERD diagrams (M4)", () => {
  const res = ok(projectXmiErd(admitXmi(BYTES)));
  const view = res.views[0];

  it("gives one pivot class and two occurrences when one class is drawn twice", () => {
    expect(res.elements.map((one) => one.entity)).toEqual(["model/packagedElement/1", "model/packagedElement/3"]);
    expect(view?.view).toBe("view/0");
    expect(view?.name).toBe("Logical Model");
    expect(view?.kind).toBe("Logical");
    expect(view?.nodes.filter((one) => one.entity === "model/packagedElement/1").map((one) => one.occurrence))
      .toEqual(["occ/view/0/0", "occ/view/0/1"]);
  });

  it("survives each box exactly and keys it by occurrence", () => {
    const placements = res.placements.find((one) => one.view === "view/0");
    expect(placements?.frame).toBe("engram-scene-px/1");
    expect(placements?.placements["occ/view/0/0"]).toEqual({ box: [10, 20, 120, 70] });
    expect(placements?.placements["occ/view/0/1"]).toEqual({ box: [10, 140, 120, 70] });
    expect(placements?.placements["occ/view/0/2"]).toEqual({ box: [240, 20, 120, 70] });
  });

  it("keeps every waypoint of a routed association, in order, and preserves routing style", () => {
    expect(view?.edges).toEqual([{
      occurrence: "occ/view/0/3",
      relation: "model/packagedElement/5",
      ends: [
        { role: "source", occurrence: "occ/view/0/0" },
        { role: "target", occurrence: "occ/view/0/2" },
      ],
    }]);
    const placements = res.placements.find((one) => one.view === "view/0");
    expect(placements?.placements["occ/view/0/3"]).toEqual({ waypoints: [[130, 55], [185, 55], [240, 55]] });
    expect(res.routing["occ/view/0/3"]).toBe("3");
  });

  it("defaults omitted diagram type to ERD and refuses invalid geometry or ambiguous endpoints", () => {
    const makeDoc = (ext: string) => enc.encode(
      `<xmi:XMI xmlns:xmi="${XMI}" xmlns:uml="${UML}" xmi:version="2.5.1">` +
      `<xmi:Documentation exporter="SparxEA" exporterVersion="16.1"/>` +
      `<uml:Model xmi:type="uml:Model" xmi:id="GUID-MODEL" name="Root">${MODEL}</uml:Model>` +
      `<xmi:Extension extender="ea">${ext}</xmi:Extension></xmi:XMI>`,
    );
    const untyped = ok(projectXmiErd(admitXmi(makeDoc(
      `<diagrams><diagram xmi:id="D1" name="Data"><elements><element subject="GUID-CUST" geometry="Left=0;Top=0;Right=50;Bottom=30;"/></elements></diagram></diagrams>`,
    ))));
    expect(untyped.views[0]?.kind).toBe("ERD");
    const refuseView = (ext: string) => {
      const admit = admitXmi(makeDoc(ext));
      expect(admit.status).toBe("ok");
      const res = projectXmiErd(admit);
      expect(res.status).toBe("refused");
      if (res.status === "refused") expect(res.diagnostics.some((d) => d.code === "codec-input-invalid")).toBe(true);
    };
    refuseView(
      `<diagrams><diagram xmi:id="D1" name="Bad"><elements>` +
      `<element subject="GUID-CUST" geometry="Left=10;Top=20;Right=130;Bottom=90;"/>` +
      `<element subject="GUID-CUST" geometry="Left=10;Top=140;Right=130;Bottom=210;"/>` +
      `<element subject="GUID-ORD" geometry="Left=240;Top=20;Right=360;Bottom=90;"/>` +
      `<element subject="GUID-ASSOC"/></elements></diagram></diagrams>`,
    );
    refuseView(
      `<diagrams><diagram xmi:id="D1" name="BadGeom"><elements><element subject="GUID-CUST" geometry="EDGE=1$0:0$10:10"/></elements></diagram></diagrams>`,
    );
  });
});
