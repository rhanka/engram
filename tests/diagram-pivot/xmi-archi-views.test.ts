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

  const makeDoc = (model: string, ext: string) => enc.encode(
    `<xmi:XMI xmlns:xmi="${XMI}" xmlns:uml="${UML}" xmi:version="2.5.1">` +
    `<xmi:Documentation exporter="SparxEA" exporterVersion="16.1"/>` +
    `<uml:Model xmi:type="uml:Model" xmi:id="GUID-MODEL" name="Root">${model}</uml:Model>` +
    `<xmi:Extension extender="ea">${ext}</xmi:Extension></xmi:XMI>`,
  );
  const comp = (id: string) => `<packagedElement xmi:type="uml:Class" xmi:id="${id}" name="${id}"/>`;
  const compExt = (id: string) => `<element xmi:idref="${id}"><properties stereotype="ArchiMate_ApplicationComponent"/></element>`;
  const rel = (id: string, c: string, s: string) => `<packagedElement xmi:type="uml:Dependency" xmi:id="${id}"><client xmi:idref="${c}"/><supplier xmi:idref="${s}"/></packagedElement>`;
  const relExt = (id: string, st: string) => `<connector xmi:idref="${id}"><properties stereotype="${st}"/></connector>`;

  it("r1_ resolves connector endpoints per occurrence across repeated placements and refuses ambiguity", () => {
    const twoRoutes = admitXmi(makeDoc(
      comp("A") + comp("B") + rel("F1", "A", "B"),
      `<elements>${compExt("A")}${compExt("B")}</elements><connectors>${relExt("F1", "ArchiMate_Flow")}</connectors>` +
      `<diagrams><diagram xmi:id="D1" name="V" type="ArchiMate"><elements>` +
      `<element subject="A" geometry="Left=10;Top=20;Right=110;Bottom=70;"/>` +
      `<element subject="A" geometry="Left=10;Top=100;Right=110;Bottom=150;"/>` +
      `<element subject="B" geometry="Left=200;Top=20;Right=300;Bottom=70;"/>` +
      `<element subject="F1" geometry="EDGE=1$110:45$200:45"/><element subject="F1" geometry="EDGE=1$110:125$200:45"/>` +
      `</elements></diagram></diagrams>`,
    ));
    expect(projected(projectXmiArchi(twoRoutes)).views[0]?.edges.map((e) => e.ends[0].occurrence)).toEqual(["occ/view/0/0", "occ/view/0/1"]);
    const ambig = admitXmi(makeDoc(
      comp("A") + comp("B") + rel("F1", "A", "B"),
      `<elements>${compExt("A")}${compExt("B")}</elements><connectors>${relExt("F1", "ArchiMate_Flow")}</connectors>` +
      `<diagrams><diagram xmi:id="D1" name="V" type="ArchiMate"><elements>` +
      `<element subject="A" geometry="Left=10;Top=20;Right=110;Bottom=70;"/><element subject="A" geometry="Left=10;Top=100;Right=110;Bottom=150;"/>` +
      `<element subject="B" geometry="Left=200;Top=20;Right=300;Bottom=70;"/><element subject="F1"/></elements></diagram></diagrams>`,
    ));
    expect(projectXmiArchi(ambig).status).toBe("refused");
  });

  it("r1_ refuses cyclic nesting, self-parenting, and ambiguous parents", () => {
    const diagAB = `<diagrams><diagram xmi:id="D1" name="V" type="ArchiMate"><elements><element subject="A"/><element subject="B"/></elements></diagram></diagrams>`;
    expect(projectXmiArchi(admitXmi(makeDoc(
      comp("A") + comp("B") + rel("R1", "A", "B") + rel("R2", "B", "A"),
      `<elements>${compExt("A")}${compExt("B")}</elements><connectors>${relExt("R1", "ArchiMate_Composition")}${relExt("R2", "ArchiMate_Composition")}</connectors>${diagAB}`,
    ))).status).toBe("refused");
    expect(projectXmiArchi(admitXmi(makeDoc(
      comp("A") + rel("R1", "A", "A"),
      `<elements>${compExt("A")}</elements><connectors>${relExt("R1", "ArchiMate_Composition")}</connectors><diagrams><diagram xmi:id="D1" name="V" type="ArchiMate"><elements><element subject="A"/></elements></diagram></diagrams>`,
    ))).status).toBe("refused");
    expect(projectXmiArchi(admitXmi(makeDoc(
      comp("A") + comp("B") + comp("C") + rel("R1", "A", "B") + rel("R2", "C", "B"),
      `<elements>${compExt("A")}${compExt("B")}${compExt("C")}</elements><connectors>${relExt("R1", "ArchiMate_Composition")}${relExt("R2", "ArchiMate_Composition")}</connectors>` +
      `<diagrams><diagram xmi:id="D1" name="V" type="ArchiMate"><elements><element subject="A"/><element subject="B"/><element subject="C"/></elements></diagram></diagrams>`,
    ))).status).toBe("refused");
  });

  it("r1_ preserves routing style and rejects 3-coord points, wrong geometry kind, and blank subjects", () => {
    const routed = projected(projectXmiArchi(admitXmi(makeDoc(
      comp("A") + comp("B") + rel("F1", "A", "B"),
      `<elements>${compExt("A")}${compExt("B")}</elements><connectors>${relExt("F1", "ArchiMate_Flow")}</connectors>` +
      `<diagrams><diagram xmi:id="D1" name="V" type="ArchiMate"><elements><element subject="A" geometry="Left=0;Top=0;Right=10;Bottom=10;"/><element subject="B" geometry="Left=20;Top=0;Right=30;Bottom=10;"/><element subject="F1" geometry="EDGE=3$10:5$20:5"/></elements></diagram></diagrams>`,
    ))));
    expect((routed as { routing?: Record<string, string> }).routing?.["occ/view/0/2"]).toBe("3");
    expect(projectXmiArchi(admitXmi(makeDoc(
      comp("A") + comp("B") + rel("F1", "A", "B"),
      `<elements>${compExt("A")}${compExt("B")}</elements><connectors>${relExt("F1", "ArchiMate_Flow")}</connectors><diagrams><diagram xmi:id="D1" name="V" type="ArchiMate"><elements><element subject="A"/><element subject="B"/><element subject="F1" geometry="EDGE=1$1:2:3$4:5"/></elements></diagram></diagrams>`,
    ))).status).toBe("refused");
    expect(projectXmiArchi(admitXmi(makeDoc(
      comp("A"), `<elements>${compExt("A")}</elements><diagrams><diagram xmi:id="D1" name="V" type="ArchiMate"><elements><element subject="   " geometry="Left=0;Top=0;Right=10;Bottom=10;"/></elements></diagram></diagrams>`,
    ))).status).toBe("refused");
    expect(projectXmiArchi(admitXmi(makeDoc(
      comp("A"), `<elements>${compExt("A")}</elements><diagrams><diagram xmi:id="D1" name="V" type="ArchiMate"><elements><element subject="A" geometry="EDGE=1$1:2$3:4"/></elements></diagram></diagrams>`,
    ))).status).toBe("refused");
  });
});
