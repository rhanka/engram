// M5 RED (ERRATUM-notes-r3, lot M5) — XMI writer nesting cases: parents,
// the containment relation direction and one connector with stable IDs survive
// export; dropping placement-transform inversion breaks geometry by more than
// one unit, and skipping strict checks writes output for an absent transform
// with authored placements or for unrepresentable nesting.
import { describe, expect, it } from "vitest";
import { admitXmi } from "../../src/diagram-pivot/xmi/xmi-admit.js";
import { projectXmiArchi, type XmiArchiResult } from "../../src/diagram-pivot/xmi/xmi-map-archi.js";
import { writeXmi, type XmiWriteInput, type XmiWriteResult } from "../../src/diagram-pivot/xmi/xmi-write.js";
import { sealSparxState } from "../../src/diagram-pivot/sparx-state.js";
import { sealDocumentExtensions } from "../../src/diagram-pivot/sparx-ext.js";
import { normalizePlacement, persistViewTransform } from "../../src/diagram-pivot/placement-transform.js";
import type { SparxViewPlacements } from "../../src/diagram-pivot/sparx-geom.js";

const XMI = "http://www.omg.org/spec/XMI/20131001";
const UML = "http://www.omg.org/spec/UML/20161101";
const enc = new TextEncoder();
const dec = new TextDecoder();
const wrap = (model: string, ext: string): Uint8Array => enc.encode(
  `<xmi:XMI xmlns:xmi="${XMI}" xmlns:uml="${UML}" xmi:version="2.5.1">` +
  `<xmi:Documentation exporter="SparxEA" exporterVersion="16.1"/>` +
  `<uml:Model xmi:type="uml:Model" xmi:id="GUID-MODEL" name="Root">${model}</uml:Model>` +
  `<xmi:Extension extender="ea">${ext}</xmi:Extension></xmi:XMI>`,
);
const comp = (id: string) => `<packagedElement xmi:type="uml:Class" xmi:id="${id}" name="${id}"/>`;
const sheet = (id: string) => `<element xmi:idref="${id}"><properties stereotype="ArchiMate_ApplicationComponent"/></element>`;
const rel = (id: string, c: string, s: string) => `<packagedElement xmi:type="uml:Dependency" xmi:id="${id}"><client xmi:idref="${c}"/><supplier xmi:idref="${s}"/></packagedElement>`;
const relSheet = (id: string, st: string) => `<connectors><connector xmi:idref="${id}"><properties stereotype="${st}"/></connector></connectors>`;
const diagram = (items: string) => `<diagrams><diagram xmi:id="D1" name="V" type="ArchiMate"><elements>${items}</elements></diagram></diagrams>`;
const box = (s: string, l: number, t: number, r: number, b: number) => `<element subject="${s}" geometry="Left=${l};Top=${t};Right=${r};Bottom=${b};"/>`;

const COMP_BYTES = wrap(
  comp("WEB") + comp("PAY") + rel("COMP", "WEB", "PAY"),
  `<elements>${sheet("WEB")}${sheet("PAY")}</elements>` +
  relSheet("COMP", "ArchiMate_Composition") +
  diagram(box("WEB", 10, 20, 110, 70) + box("PAY", 200, 20, 300, 70) + `<element subject="COMP" geometry="EDGE=1$110:45$200:45"/>`),
) ;
function state() {
  const sealed = sealSparxState({ codec: "xmi", version: "0.1.0", bindings: [], baselines: [] });
  if (sealed.status !== "ok") throw new Error("state seal refused"); return sealed.state;
}
const admitOk = (bytes: Uint8Array) => { const res = admitXmi(bytes, { state: state() }); if (res.status !== "ok") throw new Error(`admission refused: ${JSON.stringify(res.diagnostics)}`); return res; };
const projOk = (r: XmiArchiResult) => { if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics)); return r; };
const inputOf = (p: ReturnType<typeof projOk>): XmiWriteInput => ({ profile: p.profile, elements: p.elements, relations: p.relations, views: p.views, placements: p.placements, routing: p.routing, metadata: p.metadata });
const written = (r: XmiWriteResult): Uint8Array => { if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics)); return r.bytes; };
const codes = (r: { status: string; diagnostics?: readonly { code: string }[] }): string[] => (r.diagnostics ?? []).map((d) => d.code);

describe("Sparx XMI nesting export (M5)", () => {
  it("reopens parents, direction and one connector with stable IDs", () => {
    const admitted = admitOk(COMP_BYTES);
    const proj = projOk(projectXmiArchi(admitted));
    const bytes = written(writeXmi(inputOf(proj), { bindings: admitted.bindings, holder: admitted.holder }));
    expect(dec.decode(bytes)).toContain(`"COMP"`);
    const again = projOk(projectXmiArchi(admitOk(bytes)));
    expect(again.views).toEqual(proj.views);
    expect(again.relations).toEqual(proj.relations);
    expect(again.placements).toEqual(proj.placements);
  });

  it("keeps specialization direction, where the target is the container", () => {
    const bytes = wrap(
      comp("PARENT") + comp("CHILD") + rel("SPEC", "CHILD", "PARENT"),
      `<elements>${sheet("PARENT")}${sheet("CHILD")}</elements>` +
      relSheet("SPEC", "ArchiMate_Specialization") +
      diagram(box("PARENT", 10, 20, 210, 120) + box("CHILD", 30, 40, 110, 90) + `<element subject="SPEC" geometry="EDGE=1$70:40$110:70"/>`),
    );
    const admitted = admitOk(bytes);
    const proj = projOk(projectXmiArchi(admitted));
    const node = proj.views[0]!.nodes.find((n) => n.entity === proj.elements.find((e) => e.name === "CHILD")!.entity)!;
    expect(node.parent).toBeDefined();
    expect(node.nestedBy).toBe(proj.relations[0]!.relation);
    const out = written(writeXmi(inputOf(proj), { bindings: admitted.bindings, holder: admitted.holder }));
    const again = projOk(projectXmiArchi(admitOk(out)));
    expect(again.views).toEqual(proj.views);
  });

  it("inverts a persisted placement transform instead of writing scene coordinates", () => {
    const admitted = admitOk(COMP_BYTES);
    const proj = projOk(projectXmiArchi(admitted));
    const transform = { view: "view/0", frame: "engram-scene-px/1" as const, origin: [10, 20] as const, scale: 2, mirror: true, extentHeight: 400 };
    const persisted = persistViewTransform(admitted.holder, transform);
    if (persisted.status !== "ok") throw new Error("transform persist refused");
    const placements: SparxViewPlacements[] = proj.placements.map((vp) => {
      const map: Record<string, SparxViewPlacements["placements"][string]> = {};
      for (const [occ, pl] of Object.entries(vp.placements)) {
        const n = normalizePlacement(transform, pl);
        if (n.status !== "ok") throw new Error("normalize refused");
        map[occ] = n.placement;
      }
      return { view: vp.view, frame: vp.frame, placements: map };
    });
    const bytes = written(writeXmi({ ...inputOf(proj), placements }, { bindings: admitted.bindings, holder: persisted.holder }));
    const again = projOk(projectXmiArchi(admitOk(bytes)));
    expect(again.placements).toEqual(proj.placements);
  });

  it("refuses strict export with authored placements but no persisted transform", () => {
    const admitted = admitOk(COMP_BYTES);
    const proj = projOk(projectXmiArchi(admitted));
    const input = inputOf(proj);
    const empty = sealDocumentExtensions([]);
    if (empty.status !== "ok") throw new Error("empty holder refused");
    const refused = writeXmi(input, { bindings: admitted.bindings, holder: empty.holder, strict: true });
    expect(refused.status).toBe("refused");
    expect(codes(refused)).toContain("codec-strict");
    expect(writeXmi(input, { bindings: admitted.bindings, holder: empty.holder }).status).toBe("ok");
  });

  it("refuses unrepresentable nesting and collapsed nodes", () => {
    const admitted = admitOk(COMP_BYTES);
    const proj = projOk(projectXmiArchi(admitted));
    const base = inputOf(proj);
    const wrongNestedBy = {
      ...base,
      relations: proj.relations.map((r) => ({ ...r, type: "flow" })),
    };
    const refused = writeXmi(wrongNestedBy, { bindings: admitted.bindings, holder: admitted.holder });
    expect(refused.status).toBe("refused");
    expect(codes(refused).some((c) => c.startsWith("codec-nesting"))).toBe(true);
    const collapsed = {
      ...base,
      views: proj.views.map((v) => ({ ...v, nodes: v.nodes.map((n, i) => i === 0 ? { ...n, collapsed: true as const } : n) })),
    };
    expect(writeXmi(collapsed, { bindings: admitted.bindings, holder: admitted.holder }).status).toBe("refused");
  });
});
