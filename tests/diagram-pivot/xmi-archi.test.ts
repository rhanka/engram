// M3 RED — ArchiMate projection of an admitted XMI 2.5.1 file (plan M3 and
// metadata amendment A-M3): stereotypes and tagged values reach the pivot, an
// unmapped tagged value is refused by name in strict mode and never dropped in
// loose mode, and the D2 cross-part connector binds to its single relationship.
import { describe, expect, it } from "vitest";
import { admitXmi } from "../../src/diagram-pivot/xmi/xmi-admit.js";
import { projectXmiArchi, type XmiArchiResult } from "../../src/diagram-pivot/xmi/xmi-map-archi.js";

const XMI = "http://www.omg.org/spec/XMI/20131001";
const UML = "http://www.omg.org/spec/UML/20161101";
const enc = new TextEncoder();

function wrap(modelBody: string, extBody = ""): Uint8Array {
  return enc.encode(
    `<xmi:XMI xmlns:xmi="${XMI}" xmlns:uml="${UML}" xmi:version="2.5.1">` +
    `<xmi:Documentation exporter="SparxEA" exporterVersion="16.1"/>` +
    `<uml:Model xmi:type="uml:Model" xmi:id="GUID-MODEL" name="Root">${modelBody}</uml:Model>${extBody}</xmi:XMI>`,
  );
}

const extension = (body: string): string => `<xmi:Extension extender="ea">${body}</xmi:Extension>`;
const subject = (kind: string, key: string): string => `${kind}/${key.replaceAll("%", "%25").replaceAll("/", "%2F")}`;

function admitted(bytes: Uint8Array) {
  const res = admitXmi(bytes);
  expect(res.status).toBe("ok");
  if (res.status !== "ok") throw new Error("admission refused before projection");
  return res;
}

function projected(result: XmiArchiResult) {
  if (result.status !== "ok") throw new Error(`projection refused: ${JSON.stringify(result.diagnostics)}`);
  return result;
}

const componentSheet =
  `<elements><element xmi:idref="GUID-C1" name="Payments">` +
  `<properties stereotype="ArchiMate_ApplicationComponent" alias="Payment hub"/>` +
  `<tags><tag name="owner" value="Core team"/><tag name="budget" value="1M"/></tags>` +
  `</element></elements>`;

describe("Sparx XMI ArchiMate projection (M3)", () => {
  it("projects a stereotyped element with its tagged values", () => {
    const res = projected(projectXmiArchi(admitted(wrap(
      `<packagedElement xmi:type="uml:Class" xmi:id="GUID-C1" name="Payments"/>`,
      extension(componentSheet),
    ))));
    expect(res.profile).toBe("archimate@2");
    expect(res.fidelity).toBe("none");
    expect(res.elements).toEqual([{
      entity: "model/packagedElement/1", profile: "archimate@2", type: "application-component",
      name: "Payments", attributes: {}, parts: [],
    }]);
    const entry = res.metadata.find((one) => one.subject === subject("entity", "model/packagedElement/1"));
    expect(entry?.kind).toBe("entity");
    expect(entry?.fields.stereotype).toBe("ArchiMate_ApplicationComponent");
    expect(entry?.fields.taggedValues).toEqual([
      { key: "owner", value: "Core team" },
      { key: "budget", value: "1M" },
    ]);
    expect(JSON.stringify(res)).not.toContain("GUID-C1");
  });

  it("refuses an unmapped tagged value by name in strict mode and never drops it otherwise", () => {
    const bytes = wrap(
      `<packagedElement xmi:type="uml:Class" xmi:id="GUID-C1" name="Payments"/>`,
      extension(componentSheet),
    );
    const strict = projectXmiArchi(admitted(bytes), { strict: true, mappedTagKeys: ["owner"] });
    expect(strict.status).toBe("refused");
    if (strict.status === "refused") {
      const diag = strict.diagnostics.find((one) => one.code === "codec-metadata-tagged-unmapped");
      expect(diag?.kind).toBe("refused");
      expect(diag?.message).toContain("budget");
    }
    const loose = projected(projectXmiArchi(admitted(bytes)));
    const tagged = loose.metadata[0]?.fields.taggedValues ?? [];
    expect(tagged.map((one) => one.key)).toEqual(["owner", "budget"]);
  });

  it("binds the cross-part duplicate connector to one pivot relationship", () => {
    const bytes = wrap(
      `<packagedElement xmi:type="uml:Class" xmi:id="GUID-WEB" name="Web"/>` +
      `<packagedElement xmi:type="uml:Class" xmi:id="GUID-PAY" name="Pay"/>` +
      `<packagedElement xmi:type="uml:Dependency" xmi:id="GUID-CONN" name="payments flow">` +
      `<client xmi:idref="GUID-WEB"/><supplier xmi:idref="GUID-PAY"/></packagedElement>`,
      extension(
        `<elements>` +
        `<element xmi:idref="GUID-WEB" name="Web"><properties stereotype="ArchiMate_ApplicationComponent"/></element>` +
        `<element xmi:idref="GUID-PAY" name="Pay"><properties stereotype="ArchiMate_ApplicationComponent"/></element>` +
        `</elements><connectors><connector xmi:idref="GUID-CONN" name="payments flow">` +
        `<properties stereotype="ArchiMate_Flow" alias="payment flow"/></connector></connectors>`,
      ),
    );
    const admit = admitted(bytes);
    const bound = admit.bound.find((one) => one.sourceId === "GUID-CONN" && one.part === "d2-cross-part");
    const res = projected(projectXmiArchi(admit));
    expect(bound?.pivotKey).toBe("model/packagedElement/3");
    expect(res.relations).toEqual([{
      relation: "model/packagedElement/3", profile: "archimate@2", type: "flow", name: "payments flow",
      attributes: {},
      ends: [
        { role: "source", entity: "model/packagedElement/1" },
        { role: "target", entity: "model/packagedElement/2" },
      ],
    }]);
    expect(res.metadata.find((one) => one.subject === subject("relation", "model/packagedElement/3"))?.fields.alias)
      .toBe("payment flow");
    expect(JSON.stringify(res)).not.toContain("GUID-CONN");
  });

  it("consumes a stereotype declaration and keeps the applied stereotype", () => {
    const res = projected(projectXmiArchi(admitted(wrap(
      `<packagedElement xmi:type="uml:Stereotype" xmi:id="GUID-ST" name="ArchiMate_ApplicationComponent">` +
      `<ownedAttribute xmi:type="uml:Property" xmi:id="GUID-ATTR" name="base_Class"/></packagedElement>` +
      `<packagedElement xmi:type="uml:Class" xmi:id="GUID-C1" name="Payments"/>`,
      extension(componentSheet),
    ))));
    expect(res.elements.map((one) => [one.entity, one.type]))
      .toEqual([["model/packagedElement/3", "application-component"]]);
    expect(res.metadata.map((one) => one.fields.stereotype)).toEqual(["ArchiMate_ApplicationComponent"]);
  });
});
