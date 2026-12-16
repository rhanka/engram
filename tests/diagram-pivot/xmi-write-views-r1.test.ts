// Review round 1 RED tests for M5 diagram occurrence, geometry, and routing validation.
import { describe, expect, it } from "vitest";
import { admitXmi } from "../../src/diagram-pivot/xmi/xmi-admit.js";
import { projectXmiArchi, type XmiArchiResult } from "../../src/diagram-pivot/xmi/xmi-map-archi.js";
import { writeXmi, type XmiWriteInput, type XmiWriteResult } from "../../src/diagram-pivot/xmi/xmi-write.js";
import { sealSparxState } from "../../src/diagram-pivot/sparx-state.js";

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
  `<packagedElement xmi:type="uml:Dependency" xmi:id="GUID-COMP" name="contains"><client xmi:idref="GUID-WEB"/><supplier xmi:idref="GUID-PAY"/></packagedElement>`,
  `<xmi:Extension extender="ea"><elements>` +
  `<element xmi:idref="GUID-WEB"><properties stereotype="ArchiMate_ApplicationComponent"/></element>` +
  `<element xmi:idref="GUID-PAY"><properties stereotype="ArchiMate_ApplicationComponent"/></element></elements>` +
  `<connectors><connector xmi:idref="GUID-COMP"><properties stereotype="ArchiMate_Composition"/></connector></connectors>` +
  `<diagrams><diagram xmi:id="GUID-D1" name="Landscape" type="ArchiMate"><elements>` +
  `<element subject="GUID-WEB" geometry="Left=10;Top=20;Right=110;Bottom=70;"/>` +
  `<element subject="GUID-WEB" geometry="Left=10;Top=100;Right=110;Bottom=150;"/>` +
  `<element subject="GUID-PAY" geometry="Left=200;Top=20;Right=300;Bottom=70;"/>` +
  `<element subject="GUID-COMP" geometry="EDGE=1$110:45$160:45$200:45"/>` +
  `</elements></diagram></diagrams></xmi:Extension>`,
);
const state = () => { const s = sealSparxState({ codec: "xmi", version: "0.1.0", bindings: [], baselines: [] }); if (s.status !== "ok") throw new Error("state"); return s.state; };
const admitOk = (b: Uint8Array) => { const r = admitXmi(b, { state: state() }); if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics)); return r; };
const projA = (r: XmiArchiResult) => { if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics)); return r; };
const inputOf = (p: ReturnType<typeof projA>): XmiWriteInput => ({ profile: p.profile, elements: p.elements, relations: p.relations, views: p.views, placements: p.placements, routing: p.routing, metadata: p.metadata });
const codes = (r: XmiWriteResult) => r.status === "refused" ? r.diagnostics.map((d) => d.code) : [];

describe("Sparx XMI diagram export review r1 (M5)", () => {
  it("r1_refuses dangling subjects and connector endpoints that disagree with import resolution", () => {
    const admitted = admitOk(ARCHI);
    const base = inputOf(projA(projectXmiArchi(admitted)));
    const absentEntity: XmiWriteInput = {
      ...base,
      views: base.views.map((v) => ({ ...v, nodes: [...v.nodes, { occurrence: "occ/view/0/bad", entity: "entity/absent" }] })),
    };
    const rAbsent = writeXmi(absentEntity, { bindings: admitted.bindings, holder: admitted.holder });
    expect(rAbsent.status).toBe("refused");
    expect(codes(rAbsent)).toContain("codec-occurrence-unresolved");

    const absentRel: XmiWriteInput = {
      ...base,
      views: base.views.map((v) => ({ ...v, edges: v.edges.map((e) => ({ ...e, relation: "relation/absent" })) })),
    };
    const rAbsentRel = writeXmi(absentRel, { bindings: admitted.bindings, holder: admitted.holder });
    expect(rAbsentRel.status).toBe("refused");
    expect(codes(rAbsentRel)).toContain("codec-occurrence-unresolved");

    // Connector targets 2nd placement of Web (occ/view/0/1) while geometry starts in 1st placement (110, 45).
    const secondWeb = base.views[0]!.nodes.filter((n) => n.entity === base.elements[0]!.entity)[1]!.occurrence;
    const swappedEnd: XmiWriteInput = {
      ...base,
      views: base.views.map((v) => ({
        ...v,
        edges: v.edges.map((e) => ({ ...e, ends: [{ role: "source", occurrence: secondWeb }, e.ends[1]!] })),
      })),
    };
    const rSwap = writeXmi(swappedEnd, { bindings: admitted.bindings, holder: admitted.holder });
    expect(rSwap.status).toBe("refused");
    expect(codes(rSwap)).toContain("codec-occurrence-unresolved");
  });

  it("r1_refuses inexact box geometry and routing supplied without waypoints or unrepresentable style", () => {
    const admitted = admitOk(ARCHI);
    const base = inputOf(projA(projectXmiArchi(admitted)));
    const webOcc = base.views[0]!.nodes[0]!.occurrence;
    const edgeOcc = base.views[0]!.edges[0]!.occurrence;

    const inexactBox: XmiWriteInput = {
      ...base,
      placements: base.placements!.map((vp) => ({
        ...vp,
        placements: { ...vp.placements, [webOcc]: { box: [0.1, 0, 0.2, 50] } },
      })),
    };
    expect(writeXmi(inexactBox, { bindings: admitted.bindings, holder: admitted.holder }).status).toBe("refused");

    const exactFloatBox: XmiWriteInput = {
      ...base,
      placements: base.placements!.map((vp) => ({
        ...vp,
        placements: { ...vp.placements, [webOcc]: { box: [10.5, 20.25, 100.25, 50] } },
      })),
    };
    expect(writeXmi(exactFloatBox, { bindings: admitted.bindings, holder: admitted.holder }).status).toBe("ok");

    const routeNoWaypoints: XmiWriteInput = {
      ...base,
      placements: base.placements!.map((vp) => {
        const next = { ...vp.placements };
        delete next[edgeOcc];
        return { ...vp, placements: next };
      }),
      routing: { [edgeOcc]: "3" },
    };
    expect(writeXmi(routeNoWaypoints, { bindings: admitted.bindings, holder: admitted.holder }).status).toBe("refused");

    const untrimmedStyle: XmiWriteInput = { ...base, routing: { [edgeOcc]: " 1" } };
    expect(writeXmi(untrimmedStyle, { bindings: admitted.bindings, holder: admitted.holder }).status).toBe("refused");

    const unknownRouteKey: XmiWriteInput = { ...base, routing: { "occ/missing": "1" } };
    expect(writeXmi(unknownRouteKey, { bindings: admitted.bindings, holder: admitted.holder }).status).toBe("refused");
  });
});
