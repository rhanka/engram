// Review round 3 RED tests for M5 export (FINAL): proven substitution,
// namespace-exact ownership, and per-extender multi-extender admission.
import { describe, expect, it } from "vitest";
import { admitXmi } from "../../src/diagram-pivot/xmi/xmi-admit.js";
import { projectXmiArchi, type XmiArchiResult } from "../../src/diagram-pivot/xmi/xmi-map-archi.js";
import { writeXmi, type XmiWriteInput, type XmiWriteResult } from "../../src/diagram-pivot/xmi/xmi-write.js";
import { sealSparxState } from "../../src/diagram-pivot/sparx-state.js";
import { sealDocumentExtensions } from "../../src/diagram-pivot/sparx-ext.js";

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
const inputOf = (p: ReturnType<typeof projA>): XmiWriteInput => ({ profile: p.profile, elements: p.elements, relations: p.relations, views: p.views, placements: p.placements, routing: p.routing, metadata: p.metadata });
const written = (r: XmiWriteResult): Uint8Array => { if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics)); return r.bytes; };
const codes = (r: { status: string; diagnostics?: readonly { code: string }[] }) => (r.diagnostics ?? []).map((d) => d.code);
const archiBytes = wrap(
  `<packagedElement xmi:type="uml:Class" xmi:id="GUID-C1" name="A"/><packagedElement xmi:type="uml:Class" xmi:id="GUID-C2" name="B"/>`,
  `<xmi:Extension extender="ea"><elements><element xmi:idref="GUID-C1"><properties stereotype="ArchiMate_ApplicationComponent"/></element><element xmi:idref="GUID-C2"><properties stereotype="ArchiMate_ApplicationComponent"/></element></elements>` +
  `<diagrams><diagram xmi:id="GUID-D1" name="One" type="ArchiMate"/><diagram xmi:id="GUID-D2" name="Two" type="ArchiMate"/></diagrams></xmi:Extension>`,
);
const seal = (extender: string, xml: string) => {
  const s = sealDocumentExtensions([{ id: extender, namespace: XMI, bytes: enc.encode(`<xmi:Extension xmlns:xmi="${XMI}" extender="${extender}">${xml}</xmi:Extension>`) }]);
  if (s.status !== "ok") throw new Error("seal"); return s.holder;
};

describe("Sparx XMI export review r3 (M5 FINAL)", () => {
  it("r3_refuses a deleted custom pivot key and an unproven raw diagram id, and restores a bound custom key", () => {
    const admitted = admitOk(archiBytes, true);
    const base = inputOf(projA(projectXmiArchi(admitted)));
    const deletedCustom = writeXmi(base, { bindings: admitted.bindings, holder: seal("vendor", `<element xmi:idref="custom/99"/>`) });
    expect(deletedCustom.status).toBe("refused");
    expect(codes(deletedCustom)).toContain("codec-binding-missing");
    const rawDiagram = writeXmi(base, { bindings: admitted.bindings, holder: seal("vendor", `<diagrams><diagram xmi:id="GUID-UNPROVEN"/></diagrams>`) });
    expect(rawDiagram.status).toBe("refused");
    expect(codes(rawDiagram)).toContain("codec-binding-missing");
    const customBind = { dialect: "xmi-2.5.1" as const, tool: "SparxEA", extender: "vendor", sourceId: "GUID-CUSTOM", pivotKey: "custom/99" };
    const restored = writeXmi(base, { bindings: [...(admitted.bindings ?? []), customBind], holder: seal("vendor", `<element xmi:idref="custom/99"/>`) });
    expect(dec.decode(written(restored))).toContain(`xmi:idref="GUID-CUSTOM"`);
  });

  it("r3_keeps foreign-namespace elements and connectors payload byte-identical in the writer extension", () => {
    const proj = projA(projectXmiArchi(admitOk(archiBytes)));
    const payload = `<xmi:Extension xmlns:xmi="${XMI}" xmlns:v="urn:vendor" extender="ea">` +
      `<elements><element name="owned"/></elements>` +
      `<v:elements><v:element>opaque</v:element></v:elements>` +
      `<elements><v:element>foreign-child</v:element></elements>` +
      `<v:connectors><v:connector>opaque-connector</v:connector></v:connectors></xmi:Extension>`;
    const sealed = sealDocumentExtensions([{ id: "ea", namespace: XMI, bytes: enc.encode(payload) }]);
    if (sealed.status !== "ok") throw new Error("seal");
    const out = dec.decode(written(writeXmi(inputOf(proj), { holder: sealed.holder })));
    expect(out).toContain("<v:elements><v:element>opaque</v:element></v:elements>");
    expect(out).toContain("<elements><v:element>foreign-child</v:element></elements>");
    expect(out).toContain("<v:connectors><v:connector>opaque-connector</v:connector></v:connectors>");
  });

  it("r3_accepts multi-extender references when per-extender bindings agree and refuses only a real conflict", () => {
    const extA = `<xmi:Extension extender="ea"><diagrams><diagram xmi:id="D1"><elements><element subject="C1"/></elements></diagram></diagrams></xmi:Extension>`;
    const extB = `<xmi:Extension extender="custom"><diagrams><diagram xmi:id="D2"><elements><element subject="C1"/></elements></diagram></diagrams></xmi:Extension>`;
    const agree = [
      { dialect: "xmi-2.5.1" as const, tool: "SparxEA", extender: "ea", sourceId: "C1", pivotKey: "entity/A" },
      { dialect: "xmi-2.5.1" as const, tool: "SparxEA", extender: "ea", sourceId: "D1", pivotKey: "view/A" },
      { dialect: "xmi-2.5.1" as const, tool: "SparxEA", extender: "custom", sourceId: "C1", pivotKey: "entity/A" },
      { dialect: "xmi-2.5.1" as const, tool: "SparxEA", extender: "custom", sourceId: "D2", pivotKey: "view/B" },
    ];
    for (const ext of [extA + extB, extB + extA]) {
      const res = admitXmi(wrap(`<packagedElement xmi:type="uml:Class" xmi:id="C1" name="One"/>`, ext), { bindings: agree, state: state() });
      if (res.status !== "ok") throw new Error(`agreeing multi-extender admission refused: ${JSON.stringify(res.diagnostics)}`);
      expect(res.bindings).toContainEqual(expect.objectContaining({ extender: "ea", sourceId: "C1", pivotKey: "entity/A" }));
      expect(res.bindings).toContainEqual(expect.objectContaining({ extender: "custom", sourceId: "C1", pivotKey: "entity/A" }));
    }
    const partial = agree.filter((b) => !(b.extender === "custom" && b.sourceId === "C1"));
    const inferred = admitXmi(wrap(`<packagedElement xmi:type="uml:Class" xmi:id="C1" name="One"/>`, extA + extB), { bindings: partial, state: state() });
    if (inferred.status !== "ok") throw new Error(`partial multi-extender admission refused: ${JSON.stringify(inferred.diagnostics)}`);
    expect(inferred.bindings).toContainEqual(expect.objectContaining({ extender: "custom", sourceId: "C1", pivotKey: "entity/A" }));
    const conflict = agree.map((b) => b.extender === "custom" && b.sourceId === "C1" ? { ...b, pivotKey: "entity/B" } : b);
    for (const ext of [extA + extB, extB + extA]) {
      const bad = admitXmi(wrap(`<packagedElement xmi:type="uml:Class" xmi:id="C1" name="One"/>`, ext), { bindings: conflict, state: state() });
      expect(bad.status).toBe("refused");
      expect(codes(bad)).toContain("codec-metadata-binding-opaque");
    }
  });
});
