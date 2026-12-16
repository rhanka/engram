import { describe, expect, it } from "vitest";
import { admitXmi } from "../../src/diagram-pivot/xmi/xmi-admit.js";
import { projectXmiArchi, type XmiArchiResult } from "../../src/diagram-pivot/xmi/xmi-map-archi.js";
import type { XmlElement } from "../../src/diagram-pivot/xml-read.js";

const XMI = "http://www.omg.org/spec/XMI/20131001";
const UML = "http://www.omg.org/spec/UML/20161101";
const enc = new TextEncoder();
const wrap = (model: string, ext = ""): Uint8Array => enc.encode(
  `<xmi:XMI xmlns:xmi="${XMI}" xmlns:uml="${UML}" xmi:version="2.5.1">` +
  `<xmi:Documentation exporter="SparxEA" exporterVersion="16.1"/>` +
  `<uml:Model xmi:type="uml:Model" xmi:id="GUID-MODEL" name="Root">${model}</uml:Model>` +
  `${ext ? `<xmi:Extension extender="ea">${ext}</xmi:Extension>` : ""}</xmi:XMI>`,
);
const el = (name: string, attrs: Record<string, string>, children: XmlElement[] = []): XmlElement => ({
  name,
  namespaceURI: null,
  attributes: Object.entries(attrs).map(([k, v]) => ({ name: k, namespaceURI: k.startsWith("xmi:") ? XMI : null, value: v })),
  children,
});
const ok = (r: XmiArchiResult) => { if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics)); return r; };
const comp = (id: string) => `<packagedElement xmi:type="uml:Class" xmi:id="${id}" name="${id}"/>`;
const compExt = (id: string) => `<element xmi:idref="${id}"><properties stereotype="ArchiMate_ApplicationComponent"/></element>`;
const rel = (id: string, c: string, s: string) =>
  `<packagedElement xmi:type="uml:Dependency" xmi:id="${id}"><client xmi:idref="${c}"/><supplier xmi:idref="${s}"/></packagedElement>`;
const relExt = (id: string, st: string) => `<connector xmi:idref="${id}"><properties stereotype="${st}"/></connector>`;

describe("M3 review round 1 — model & sheets (r1_)", () => {
  it("r1_ refuses relation targeting another relation, multi-end relations, and invalid ownedEnd", () => {
    const flowToFlow = admitXmi(wrap(
      comp("A") + comp("B") + rel("F1", "A", "B") + rel("F2", "A", "F1"),
      `<elements>${compExt("A")}${compExt("B")}</elements><connectors>${relExt("F1", "ArchiMate_Flow")}${relExt("F2", "ArchiMate_Flow")}</connectors>`,
    ));
    expect(projectXmiArchi(flowToFlow).status).toBe("refused");
    const multiClient = admitXmi(wrap(
      comp("A") + comp("B") + `<packagedElement xmi:type="uml:Dependency" xmi:id="F1"><client xmi:idref="A"/><client xmi:idref="B"/><supplier xmi:idref="B"/></packagedElement>`,
      `<elements>${compExt("A")}${compExt("B")}</elements><connectors>${relExt("F1", "ArchiMate_Flow")}</connectors>`,
    ));
    expect(projectXmiArchi(multiClient).status).toBe("refused");
    const threeEnds = admitXmi(wrap(
      comp("A") + comp("B") + `<packagedElement xmi:type="uml:Association" xmi:id="AS1"><memberEnd xmi:idref="E1"/><memberEnd xmi:idref="E2"/><memberEnd xmi:idref="E3"/>` +
      `<ownedEnd xmi:type="uml:Property" xmi:id="E1" type="A"/><ownedEnd xmi:type="uml:Property" xmi:id="E2" type="B"/><ownedEnd xmi:type="uml:Property" xmi:id="E3" type="A"/></packagedElement>`,
      `<elements>${compExt("A")}${compExt("B")}</elements><connectors>${relExt("AS1", "ArchiMate_Association")}</connectors>`,
    ));
    expect(projectXmiArchi(threeEnds).status).toBe("refused");
    const missingOwnedType = admitXmi(wrap(
      comp("A") + comp("B") + `<packagedElement xmi:type="uml:Association" xmi:id="AS2"><memberEnd xmi:idref="E1"/><memberEnd xmi:idref="E2"/>` +
      `<ownedEnd xmi:type="uml:Property" xmi:id="E1"/><ownedEnd xmi:type="uml:Property" xmi:id="E2" type="B"/></packagedElement>`,
      `<elements>${compExt("A")}${compExt("B")}</elements><connectors>${relExt("AS2", "ArchiMate_Association")}</connectors>`,
    ));
    expect(projectXmiArchi(missingOwnedType).status).toBe("refused");
  });

  it("r1_ resolves valid ownedEnd attributes and keeps projection deterministic and never-throw", () => {
    const validAssoc = admitXmi(wrap(
      comp("A") + comp("B") + `<packagedElement xmi:type="uml:Association" xmi:id="AS1"><memberEnd xmi:idref="E1"/><memberEnd xmi:idref="E2"/>` +
      `<ownedEnd xmi:type="uml:Property" xmi:id="E1" type="A"/><ownedEnd xmi:type="uml:Property" xmi:id="E2"><type xmi:idref="B"/></ownedEnd></packagedElement>`,
      `<elements>${compExt("A")}${compExt("B")}</elements><connectors>${relExt("AS1", "ArchiMate_Association")}</connectors>`,
    ));
    const first = ok(projectXmiArchi(validAssoc));
    const second = ok(projectXmiArchi(validAssoc));
    expect(first.relations[0]?.ends).toEqual([
      { role: "source", entity: "model/packagedElement/1" },
      { role: "target", entity: "model/packagedElement/2" },
    ]);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(projectXmiArchi(null as never).status).toBe("refused");
  });

  it("r3_ refuses a connector endpoint when a repeated placement carries no box to exclude", () => {
    const halfBoxed = admitXmi(wrap(
      comp("A") + comp("B") + rel("F1", "A", "B"),
      `<elements>${compExt("A")}${compExt("B")}</elements><connectors>${relExt("F1", "ArchiMate_Flow")}</connectors>` +
      `<diagrams><diagram xmi:id="D1" name="V" type="ArchiMate"><elements>` +
      `<element subject="A"/><element subject="A" geometry="Left=10;Top=20;Right=110;Bottom=70;"/>` +
      `<element subject="B" geometry="Left=200;Top=20;Right=300;Bottom=70;"/>` +
      `<element subject="F1" geometry="EDGE=1$60:45$200:45"/></elements></diagram></diagrams>`,
    ));
    const res = projectXmiArchi(halfBoxed);
    expect(res.status).toBe("refused");
    if (res.status === "refused") expect(res.diagnostics.some((d) => d.code === "codec-input-invalid" && d.message.includes("ambiguous"))).toBe(true);
  });

  it("r1_ refuses orphan extension sheets and merges repeated sheets without overwrite", () => {
    const orphan = admitXmi(wrap(comp("A"), `<elements>${compExt("A")}<element xmi:idref="ORPHAN"><properties alias="Lost"/></element></elements>`));
    expect(projectXmiArchi(orphan).status).toBe("refused");
    const base = admitXmi(wrap(comp("A"), `<elements>${compExt("A")}</elements>`));
    if (base.status !== "ok") throw new Error("unexpected");
    const extraExt = el("xmi:Extension", { extender: "extra" }, [
      el("elements", {}, [el("element", { "xmi:idref": "A" }, [el("properties", { author: "ada" })])]),
    ]);
    const repeated = { ...base, root: { ...base.root, children: [...base.root.children, extraExt] } };
    const res = ok(projectXmiArchi(repeated));
    expect(res.metadata[0]?.fields.author).toBe("ada");
    expect(res.metadata[0]?.fields.stereotype).toBe("ArchiMate_ApplicationComponent");
  });
});
