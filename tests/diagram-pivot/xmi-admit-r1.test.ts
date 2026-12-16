import { describe, expect, it } from "vitest";
import { openDocumentExtensions } from "../../src/diagram-pivot/sparx-ext.js";
import { resolveSparxIds, type CodecState } from "../../src/diagram-pivot/sparx-ids.js";
import { admitXmi, type XmiAdmitOptions } from "../../src/diagram-pivot/xmi/xmi-admit.js";
import { XMI_INVENTORY_PINS } from "../../src/diagram-pivot/xmi/xmi-inventory.js";

const XMI = "http://www.omg.org/spec/XMI/20131001";
const UML = "http://www.omg.org/spec/UML/20161101";
const enc = new TextEncoder();
const dec = new TextDecoder();

const wrap = (modelBody: string, extBody = ""): Uint8Array => enc.encode(
  `<xmi:XMI xmlns:xmi="${XMI}" xmlns:uml="${UML}" xmi:version="2.5.1">` +
  `<xmi:Documentation exporter="SparxEA" exporterVersion="16.1"/>` +
  `<uml:Model xmi:type="uml:Model" xmi:id="M1" name="Root">${modelBody}</uml:Model>${extBody}</xmi:XMI>`,
);

const emptyState = (): CodecState => {
  const res = resolveSparxIds({ expect: { codec: "xmi", version: "0.1.0" }, presented: [] });
  if (res.status !== "ok") throw new Error("failed to create empty state");
  return res.state;
};

describe("Sparx XMI admission review round 1 (M2 + A-M2)", () => {
  it("r1_resolves xmi:type QNames against in-scope namespaces", () => {
    const rebound = wrap(`<packagedElement xmlns:uml="urn:foreign" xmi:type="uml:Class" xmi:id="C1" name="Evil"/>`);
    const inherited = wrap(`<packagedElement xmi:type="uml:Package" xmi:id="P1" xmlns:u="urn:foreign"><packagedElement xmi:type="u:Class" xmi:id="C1"/></packagedElement>`);
    const unbound = wrap(`<packagedElement xmi:type="bogus:Class" xmi:id="C1"/>`);
    for (const bad of [rebound, inherited, unbound]) {
      const res = admitXmi(bad);
      expect(res.status).toBe("refused");
      if (res.status === "refused") expect(res.diagnostics.some((d) => d.code === "graph-codec-out-of-scope")).toBe(true);
    }
    const aliased = wrap(`<packagedElement xmlns:u="${UML}" xmi:type="u:Class" xmi:id="C1" name="Good"/>`);
    expect(admitXmi(aliased).status).toBe("ok");
  });

  it("r1_catches duplicate xmi:id with distinct xmi:idref and explicit IDs on diagram elements", () => {
    const dualAttrs = wrap(
      `<packagedElement xmi:type="uml:Class" xmi:id="R1"/><packagedElement xmi:type="uml:Class" xmi:id="R2"/>`,
      `<xmi:Extension extender="ea"><elements><element xmi:idref="R1" xmi:id="DUP"/><element xmi:idref="R2" xmi:id="DUP"/></elements></xmi:Extension>`,
    );
    const res1 = admitXmi(dualAttrs);
    expect(res1.status).toBe("refused");
    if (res1.status === "refused") expect(res1.diagnostics.some((d) => d.code === "codec-duplicate-id")).toBe(true);

    const diagDup = wrap(
      `<packagedElement xmi:type="uml:Class" xmi:id="C1"/>`,
      `<xmi:Extension extender="ea"><diagrams><diagram xmi:id="D1"><elements>` +
      `<element subject="C1" xmi:id="DUP" geometry="Left=0;Top=0;Right=10;Bottom=10;"/>` +
      `<element subject="C1" xmi:id="DUP" geometry="Left=20;Top=0;Right=30;Bottom=10;"/>` +
      `</elements></diagram></diagrams></xmi:Extension>`,
    );
    const res2 = admitXmi(diagDup);
    expect(res2.status).toBe("refused");
    if (res2.status === "refused") expect(res2.diagnostics.some((d) => d.code === "codec-duplicate-id")).toBe(true);
  });

  it("r1_resolves preset bindings by complete quadruple including extender regardless of binding order", () => {
    const bytes = wrap(
      `<packagedElement xmi:type="uml:Class" xmi:id="E1" name="Alpha"/>`,
      `<xmi:Extension extender="custom"><elements><element xmi:idref="E1" name="Alpha"/></elements></xmi:Extension>`,
    );
    const bEa = { dialect: "xmi-2.5.1" as const, tool: "SparxEA", extender: "ea", sourceId: "E1", pivotKey: "entity/A" };
    const bCustom = { dialect: "xmi-2.5.1" as const, tool: "SparxEA", extender: "custom", sourceId: "E1", pivotKey: "entity/B" };
    const r1 = admitXmi(bytes, { bindings: [bEa, bCustom], state: emptyState() });
    const r2 = admitXmi(bytes, { bindings: [bCustom, bEa], state: emptyState() });
    expect(r1.status).toBe("ok");
    expect(r2.status).toBe("ok");
    if (r1.status === "ok" && r2.status === "ok") {
      expect(r1.bound[0]?.pivotKey).toBe("entity/B");
      expect(r2.bound[0]?.pivotKey).toBe("entity/B");
      const ext1 = openDocumentExtensions(r1.holder);
      const ext2 = openDocumentExtensions(r2.holder);
      expect(ext1.status === "ok" && dec.decode(ext1.extensions[0]!.bytes)).toContain("entity/B");
      expect(ext2.status === "ok" && dec.decode(ext2.extensions[0]!.bytes)).toContain("entity/B");
      expect(r1.state?.payload).toBe(r2.state?.payload);
    }
  });

  it("r1_refuses non-whitespace text outside explicitly inventoried text-bearing constructs", () => {
    const badTexts = [
      wrap(`<packagedElement xmi:type="uml:Class" xmi:id="C1">unexpected</packagedElement>`),
      wrap(`<packagedElement xmi:type="uml:Class" xmi:id="C1"><ownedComment xmi:type="uml:Comment" xmi:id="CM1">unexpected<body>ok</body></ownedComment></packagedElement>`),
      wrap(`<packagedElement xmi:type="uml:Class" xmi:id="C1"/>`, `<xmi:Extension extender="ea"><elements><element xmi:idref="C1">unexpected</element></elements></xmi:Extension>`),
      wrap(`<packagedElement xmi:type="uml:Class" xmi:id="C1"/>`, `<xmi:Extension extender="ea"><elements><element xmi:idref="C1"><properties alias="A">unexpected</properties></element></elements></xmi:Extension>`),
    ];
    for (const bad of badTexts) expect(admitXmi(bad).status).toBe("refused");

    const okText = wrap(
      `\n  <packagedElement xmi:type="uml:Class" xmi:id="C1">\n    <ownedComment xmi:type="uml:Comment" xmi:id="CM1"><body>Note</body></ownedComment>\n` +
      `    <ownedRule xmi:type="uml:Constraint" xmi:id="R1"><specification xmi:type="uml:OpaqueExpression" xmi:id="S1"><language>OCL</language><body>true</body></specification></ownedRule>\n  </packagedElement>\n`,
      `<xmi:Extension extender="ea">\n  <elements><element xmi:idref="C1"><notes xml:lang="en">Ext</notes><documentation xml:lang="fr">Doc</documentation></element></elements>\n</xmi:Extension>`,
    );
    expect(admitXmi(okText).status).toBe("ok");
  });

  it("r1_refuses sparse and malformed option arrays without throwing", () => {
    const bytes = wrap(`<packagedElement xmi:type="uml:Class" xmi:id="C1"/>`);
    const badOpts = [
      { bindings: new Array(1) }, { bindings: [null] }, { mappedTagKeys: new Array(1) },
      { derivedIds: { "model:0": new Array(1) } }, { pins: null }, { pins: { ...XMI_INVENTORY_PINS, descriptorDigest: undefined } }, null,
    ] as unknown as XmiAdmitOptions[];
    for (const opts of badOpts) {
      const res = admitXmi(bytes, opts);
      expect(res.status).toBe("refused");
      if (res.status === "refused") expect(res.diagnostics.some((d) => d.code === "codec-input-invalid")).toBe(true);
    }
  });
});
