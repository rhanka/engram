// M3 RED — ArchiMate diagrams of an admitted XMI 2.5.1 file: one element drawn
// twice gives one pivot element and two occurrences, a box survives exactly, a
// routed connector keeps every waypoint in order, and a containment relation
// assigns the parent by the frozen nesting direction (IP3 owns the pivot
// placement projection; the result stays occurrence-keyed here).
import { describe, expect, it } from "vitest";
import { admitXmi } from "../../src/diagram-pivot/xmi/xmi-admit.js";
import { projectXmiArchi, type XmiArchiResult } from "../../src/diagram-pivot/xmi/xmi-map-archi.js";

const XMI = "http://www.omg.org/spec/XMI/20131001";
const UML = "http://www.omg.org/spec/UML/20161101";
const enc = new TextEncoder();

const MODEL =
  `<packagedElement xmi:type="uml:Class" xmi:id="GUID-WEB" name="Web"/>` +
  `<packagedElement xmi:type="uml:Class" xmi:id="GUID-PAY" name="Pay"/>` +
  `<packagedElement xmi:type="uml:Dependency" xmi:id="GUID-COMP" name="contains">` +
  `<client xmi:idref="GUID-WEB"/><supplier xmi:idref="GUID-PAY"/></packagedElement>`;

const EXTENSION =
  `<xmi:Extension extender="ea"><elements>` +
  `<element xmi:idref="GUID-WEB" name="Web"><properties stereotype="ArchiMate_ApplicationComponent"/></element>` +
  `<element xmi:idref="GUID-PAY" name="Pay"><properties stereotype="ArchiMate_ApplicationComponent"/></element>` +
  `</elements><connectors>` +
  `<connector xmi:idref="GUID-COMP" name="contains"><properties stereotype="ArchiMate_Composition"/></connector>` +
  `</connectors><diagrams>` +
  `<diagram xmi:id="GUID-D1" name="Landscape" type="ArchiMate"><elements>` +
  `<element subject="GUID-WEB" geometry="Left=10;Top=20;Right=110;Bottom=70;"/>` +
  `<element subject="GUID-WEB" geometry="Left=10;Top=100;Right=110;Bottom=150;"/>` +
  `<element subject="GUID-PAY" geometry="Left=200;Top=20;Right=300;Bottom=70;"/>` +
  `<element subject="GUID-COMP" geometry="EDGE=1$110:45$160:45$200:45"/>` +
  `</elements></diagram></diagrams></xmi:Extension>`;

const BYTES = enc.encode(
  `<xmi:XMI xmlns:xmi="${XMI}" xmlns:uml="${UML}" xmi:version="2.5.1">` +
  `<xmi:Documentation exporter="SparxEA" exporterVersion="16.1"/>` +
  `<uml:Model xmi:type="uml:Model" xmi:id="GUID-MODEL" name="Root">${MODEL}</uml:Model>${EXTENSION}</xmi:XMI>`,
);

function projected(result: XmiArchiResult) {
  if (result.status !== "ok") throw new Error(`projection refused: ${JSON.stringify(result.diagnostics)}`);
  return result;
}

describe("Sparx XMI ArchiMate diagrams (M3)", () => {
  const res = projected(projectXmiArchi(admitXmi(BYTES)));
  const view = res.views[0];

  it("gives one pivot element and two occurrences for one element drawn twice", () => {
    expect(res.elements.map((one) => one.entity)).toEqual(["model/packagedElement/1", "model/packagedElement/2"]);
    expect(view?.view).toBe("view/0");
    expect(view?.name).toBe("Landscape");
    expect(view?.kind).toBe("ArchiMate");
    expect(view?.nodes.filter((one) => one.entity === "model/packagedElement/1").map((one) => one.occurrence))
      .toEqual(["occ/view/0/0", "occ/view/0/1"]);
  });

  it("survives each box exactly and keys it by occurrence", () => {
    const placements = res.placements.find((one) => one.view === "view/0");
    expect(placements?.frame).toBe("engram-scene-px/1");
    expect(placements?.placements["occ/view/0/0"]).toEqual({ box: [10, 20, 100, 50] });
    expect(placements?.placements["occ/view/0/1"]).toEqual({ box: [10, 100, 100, 50] });
    expect(placements?.placements["occ/view/0/2"]).toEqual({ box: [200, 20, 100, 50] });
  });

  it("keeps every waypoint of a routed connector, in order", () => {
    expect(view?.edges).toEqual([{
      occurrence: "occ/view/0/3", relation: "model/packagedElement/3",
      ends: [
        { role: "source", occurrence: "occ/view/0/0" },
        { role: "target", occurrence: "occ/view/0/2" },
      ],
    }]);
    const placements = res.placements.find((one) => one.view === "view/0");
    expect(placements?.placements["occ/view/0/3"])
      .toEqual({ waypoints: [[110, 45], [160, 45], [200, 45]] });
  });

  it("assigns the container as parent by the frozen nesting direction", () => {
    expect(view?.nodes.find((one) => one.occurrence === "occ/view/0/2"))
      .toEqual({ occurrence: "occ/view/0/2", entity: "model/packagedElement/2", parent: "occ/view/0/0", nestedBy: "model/packagedElement/3" });
  });
});
