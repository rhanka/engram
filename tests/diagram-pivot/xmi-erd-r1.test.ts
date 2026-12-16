import { describe, expect, it } from "vitest";
import { admitXmi } from "../../src/diagram-pivot/xmi/xmi-admit.js";
import { projectXmiErd, type XmiErdResult } from "../../src/diagram-pivot/xmi/xmi-map-erd.js";
import type { XmlElement } from "../../src/diagram-pivot/xml-read.js";

const XMI = "http://www.omg.org/spec/XMI/20131001";
const UML = "http://www.omg.org/spec/UML/20161101";
const enc = new TextEncoder();

const wrap = (model: string, ext = ""): Uint8Array => enc.encode(
  `<xmi:XMI xmlns:xmi="${XMI}" xmlns:uml="${UML}" xmi:version="2.5.1">` +
  `<xmi:Documentation exporter="SparxEA" exporterVersion="16.1"/>` +
  `<uml:Model xmi:type="uml:Model" xmi:id="M1" name="Root">${model}</uml:Model>` +
  `${ext ? `<xmi:Extension extender="ea">${ext}</xmi:Extension>` : ""}</xmi:XMI>`,
);
const mult = (low: string, up: string, id: string) =>
  `<lowerValue xmi:type="uml:LiteralInteger" xmi:id="${id}L" value="${low}"/><upperValue xmi:type="uml:LiteralUnlimitedNatural" xmi:id="${id}U" value="${up}"/>`;
const ok = (bytes: Uint8Array): Extract<XmiErdResult, { status: "ok" }> => {
  const admit = admitXmi(bytes); expect(admit.status).toBe("ok");
  const res = projectXmiErd(admit); if (res.status !== "ok") throw new Error(JSON.stringify(res.diagnostics));
  return res;
};
const refuseProj = (bytes: Uint8Array, code = "codec-input-invalid", msg?: string) => {
  const admit = admitXmi(bytes); expect(admit.status).toBe("ok");
  const res = projectXmiErd(admit); expect(res.status).toBe("refused");
  if (res.status === "refused") expect(res.diagnostics.some((d) => d.code === code && (!msg || d.message.includes(msg)))).toBe(true);
};
const el = (name: string, attrs: Record<string, string>, children: XmlElement[] = []): XmlElement =>
  ({ name, namespaceURI: null, attributes: Object.entries(attrs).map(([k, v]) => ({ name: k, namespaceURI: k.startsWith("xmi:") ? XMI : null, value: v })), children });
const cls = (id: string, body: string) => `<packagedElement xmi:type="uml:Class" xmi:id="${id}" name="${id}">${body}</packagedElement>`;
const prop = (id: string, name: string, extra = "", body = "") =>
  `<ownedAttribute xmi:type="uml:Property" xmi:id="${id}" name="${name}" ${extra}>${body}</ownedAttribute>`;
const assoc = (id: string, e1: string, e2: string, t1: string, t2: string, extra = "") =>
  `<packagedElement xmi:type="uml:Association" xmi:id="${id}" name="${id}"><memberEnd xmi:idref="${e1}"/><memberEnd xmi:idref="${e2}"/>` +
  `<ownedEnd xmi:type="uml:Property" xmi:id="${e1}" type="${t1}"/><ownedEnd xmi:type="uml:Property" xmi:id="${e2}" type="${t2}"/>${extra}</packagedElement>`;

describe("M4 review round 1 — ERD projection witnesses (r1_)", () => {
  it("r1_ rejects duplicate FK columns, stereotype-only FK, and target without candidate key", () => {
    const base = cls("A", prop("A1", "k1", `isID="true"`) + prop("A2", "k2", `isID="true"`)) +
      cls("B", prop("B1", "f1") + prop("B2", "f2"));
    refuseProj(wrap(base + assoc("R1", "E1", "E2", "B", "A",
      `<ownedRule xmi:type="uml:Constraint" xmi:id="K1" name="k1" kind="foreign-key"><constrainedElement xmi:idref="B1"/><constrainedElement xmi:idref="A1"/><constrainedElement xmi:idref="B2"/><constrainedElement xmi:idref="A1"/></ownedRule>`)));
    refuseProj(wrap(base + assoc("R1b", "E1", "E2", "B", "A",
      `<ownedRule xmi:type="uml:Constraint" xmi:id="K1" name="k1" kind="foreign-key"><constrainedElement xmi:idref="B1"/><constrainedElement xmi:idref="A1"/><constrainedElement xmi:idref="B1"/><constrainedElement xmi:idref="A2"/></ownedRule>`)));
    refuseProj(wrap(base + assoc("R2", "E1", "E2", "B", "A"),
      `<connectors><connector xmi:idref="R2"><properties stereotype="FK"/></connector></connectors>`));
    refuseProj(wrap(cls("A", prop("A1", "c1")) + cls("B", prop("B1", "f1")) +
      assoc("R3", "E1", "E2", "B", "A", `<ownedRule xmi:type="uml:Constraint" xmi:id="K1" name="k1" kind="foreign-key"><constrainedElement xmi:idref="B1"/><constrainedElement xmi:idref="A1"/></ownedRule>`)));
    const ukFk = ok(wrap(cls("A", prop("A1", "u1", `isUnique="true"`)) + cls("B", prop("B1", "f1")) +
      assoc("R4", "E1", "E2", "B", "A", `<ownedRule xmi:type="uml:Constraint" xmi:id="K1" name="k1" kind="foreign-key"><constrainedElement xmi:idref="B1"/><constrainedElement xmi:idref="A1"/></ownedRule>`)));
    expect(ukFk.relations[0]?.attributes.targetKey).toBe((ukFk.elements[0]?.attributes.keys as { id: string }[])[0]?.id);
  });

  it("r1_ refuses multiple foreign-key rules on one association instead of dropping the second", () => {
    const model = cls("A", prop("A1", "k1", `isID="true"`)) + cls("B", prop("B1", "f1") + prop("B2", "f2")) +
      assoc("R1", "E1", "E2", "B", "A",
        `<ownedRule xmi:type="uml:Constraint" xmi:id="K1" name="k1" kind="foreign-key"><constrainedElement xmi:idref="B1"/><constrainedElement xmi:idref="A1"/></ownedRule>` +
        `<ownedRule xmi:type="uml:Constraint" xmi:id="K2" name="k2" kind="foreign-key"><constrainedElement xmi:idref="B2"/><constrainedElement xmi:idref="A1"/></ownedRule>`);
    refuseProj(wrap(model));
  });

  it("r1_ preserves self-association end order and refuses conflicting connector sheets", () => {
    const selfDoc = wrap(
      cls("A", prop("A1", "id", `isID="true"`)) +
      `<packagedElement xmi:type="uml:Association" xmi:id="R1" name="mgr"><memberEnd xmi:idref="E1"/><memberEnd xmi:idref="E2"/>` +
      `<ownedEnd xmi:type="uml:Property" xmi:id="E1" name="sub" type="A">${mult("0", "*", "M1")}</ownedEnd>` +
      `<ownedEnd xmi:type="uml:Property" xmi:id="E2" name="boss" type="A">${mult("0", "1", "M2")}</ownedEnd></packagedElement>`,
      `<connectors><connector xmi:idref="R1"><source xmi:idref="A"/><target xmi:idref="A"/></connector></connectors>`,
    );
    const first = ok(selfDoc);
    const second = ok(selfDoc);
    expect(first.relations[0]?.ends.map((e) => [e.role, e.roleName, e.multiplicity])).toEqual([
      ["source", "sub", "0..*"], ["target", "boss", "0..1"],
    ]);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    refuseProj(wrap(
      cls("A", prop("A1", "id", `isID="true"`)) + cls("B", prop("B1", "id", `isID="true"`)) + assoc("R1", "E1", "E2", "A", "B"),
      `<connectors><connector xmi:idref="R1"><source xmi:idref="A"/><source xmi:idref="B"/><target xmi:idref="B"/></connector></connectors>`,
    ));
    const base = admitXmi(wrap(
      cls("A", prop("A1", "id", `isID="true"`)) + cls("B", prop("B1", "id", `isID="true"`)) + assoc("R1", "E1", "E2", "A", "B"),
      `<connectors><connector xmi:idref="R1"><source xmi:idref="A"/><target xmi:idref="B"/></connector></connectors>`,
    ));
    expect(base.status).toBe("ok");
    if (base.status !== "ok") throw new Error("unexpected");
    const extraExt = el("xmi:Extension", { extender: "extra" }, [
      el("connectors", {}, [el("connector", { "xmi:idref": "R1" }, [el("source", { "xmi:idref": "B" }), el("target", { "xmi:idref": "A" })])]),
    ]);
    const conflict = projectXmiErd({ ...base, root: { ...base.root, children: [...base.root.children, extraExt] } });
    expect(conflict.status).toBe("refused");
    if (conflict.status === "refused") expect(conflict.diagnostics.some((d) => d.code === "codec-input-invalid" && d.message.includes("conflicting"))).toBe(true);
  });

  it("r1_ requires class endpoints and opposite-class ownership for attribute ends", () => {
    refuseProj(wrap(
      cls("A", prop("A1", "id", `isID="true"`)) + cls("B", prop("B1", "id", `isID="true"`)) +
      cls("C", `<ownedAttribute xmi:type="uml:Property" xmi:id="C_TO_B" name="b" type="B" association="R1"/>`) +
      `<packagedElement xmi:type="uml:Association" xmi:id="R1"><memberEnd xmi:idref="C_TO_B"/><memberEnd xmi:idref="E2"/>` +
      `<ownedEnd xmi:type="uml:Property" xmi:id="E2" type="A"/></packagedElement>`,
    ));
    refuseProj(wrap(
      `<packagedElement xmi:type="uml:Package" xmi:id="P1" name="Pkg"/>` + cls("A", prop("A1", "id", `isID="true"`)) +
      assoc("R1", "E1", "E2", "P1", "A"),
    ));
  });

  it("r1_ preserves attribute 0..0 distinctly from 0..1 and compares large bounds losslessly", () => {
    const attrs = ok(wrap(cls("A",
      prop("P0", "zero", "", mult("0", "0", "M0")) +
      prop("P1", "opt", "", mult("0", "1", "M1")) +
      prop("P2", "big", "", mult("9007199254740992", "9007199254740993", "M2")),
    )));
    expect(attrs.elements[0]?.parts.map((p) => [p.name, p.attributes.nullable, p.attributes.multiplicity])).toEqual([
      ["zero", true, "0"], ["opt", true, "0..1"], ["big", false, "9007199254740992..9007199254740993"],
    ]);
    refuseProj(wrap(cls("A", prop("P3", "rev", "", mult("9007199254740993", "9007199254740992", "M3")))));
  });

  it("r1_ validates datatype classifier kind and preserves distinct same-named datatype identity", () => {
    refuseProj(wrap(
      `<packagedElement xmi:type="uml:Package" xmi:id="P1" name="Pkg"/>` +
      cls("A", prop("A1", "bad", "", `<type xmi:idref="P1"/>`)),
    ));
    const twoTypes = ok(wrap(
      `<packagedElement xmi:type="uml:DataType" xmi:id="DT1" name="code"/>` +
      `<packagedElement xmi:type="uml:DataType" xmi:id="DT2" name="code"/>` +
      cls("A", prop("A1", "c1", "", `<type xmi:idref="DT1"/>`) + prop("A2", "c2", "", `<type xmi:idref="DT2"/>`)),
    ));
    const [p1, p2] = twoTypes.elements[0]!.parts;
    expect([p1?.attributes.datatype, p2?.attributes.datatype]).toEqual(["code", "code"]);
    expect(p1?.attributes.datatypeRef).toBeDefined();
    expect(p2?.attributes.datatypeRef).toBeDefined();
    expect(p1?.attributes.datatypeRef).not.toBe(p2?.attributes.datatypeRef);
  });
});
