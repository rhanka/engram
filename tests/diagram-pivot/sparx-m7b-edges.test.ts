import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { runXmiM7 } from "../../src/diagram-pivot/tool-written-m7.js";
import { admitXmi } from "../../src/diagram-pivot/xmi/xmi-admit.js";
import { projectXmiArchi } from "../../src/diagram-pivot/xmi/xmi-map-archi.js";
import { projectXmiErd } from "../../src/diagram-pivot/xmi/xmi-map-erd.js";
import * as writer from "../../src/diagram-pivot/xmi/xmi-write.js";

afterEach(() => vi.restoreAllMocks());
const fixture = (name: string) => readFileSync(new URL(`./fixtures/xmi/sparx-m7b-${name}.xmi`, import.meta.url), "utf8");
const ends = (src: number, tgt: number) => [
  { role: "source", occurrence: "occ/view/0/" + src },
  { role: "target", occurrence: "occ/view/0/" + tgt },
];
const id = (n: number) => "EAID_22222222_2222_4333_8444_" + String(n).padStart(12, "0");
const refs = (src: number, tgt: number) => `source="${id(src)}" target="${id(tgt)}"`;
const model = fixture("erd").replace(refs(901, 902), refs(1, 2));
const project = (xml: string) => projectXmiErd(admitXmi(Buffer.from(xml)));
const rejected = (code: string, role: string, message: string) => ({
  status: "refused", diagnostics: [{ kind: "refused", code, path: "occ/view/0/2/@" + role, message }],
});

it.each([[1, 2], [901, 2], [1, 902], [901, 902]])("EA resolves and retains source %i and target %i", (src, tgt) => {
  const xml = model.replace(refs(1, 2), refs(src, tgt));
  const write = vi.spyOn(writer, "writeXmi");
  expect(project(xml)).toMatchObject({ status: "ok", views: [{ edges: [{ ends: ends(0, 1) }] }, { edges: [] }] });
  expect(runXmiM7(Buffer.from(xml))).toMatchObject({ status: "ok", renamedClasses: 1 });
  expect(write).toHaveBeenCalledTimes(2);
  for (const result of write.mock.results) expect(Buffer.from(result.value.bytes).toString()).toContain(refs(src, tgt));
});

it.each(["archimate", "erd"])("EA %s re-export retains model IDs and extension metadata", profile => {
  const xml = fixture(profile + "-reexport");
  const write = vi.spyOn(writer, "writeXmi");
  const read = admitXmi(Buffer.from(xml));
  const p = profile === "erd" ? projectXmiErd(read) : projectXmiArchi(read);
  expect(p).toMatchObject({ status: "ok", views: [{ edges: [{ ends: ends(0, 1) }] }, { edges: [] }] });
  expect(runXmiM7(Buffer.from(xml))).toMatchObject({ status: "ok", renamedClasses: Number(profile === "erd") });
  expect(write).toHaveBeenCalledTimes(profile === "erd" ? 2 : 1);
  for (const [i, result] of write.mock.results.entries()) {
    const text = Buffer.from(result.value.bytes).toString();
    expect(text).toBe(i ? xml.replaceAll('name="ALPHA" scope="public" xmi:type="uml:Class"', 'name="GAMMA" scope="public" xmi:type="uml:Class"')
      .replace('xmi:type="uml:Class" name="ALPHA"', 'xmi:type="uml:Class" name="GAMMA"') : xml);
    const expected = profile === "erd" ? refs(1, 2) :
      'source="EAID_11111111_2222_4333_8444_000000000001" target="EAID_11111111_2222_4333_8444_000000000002"';
    expect(text.match(/<ownedElement [^>]*umldi:UMLEdge[^>]*>/)?.[0]).toContain(expected);
    expect(text).toContain('virtualInheritance="false"');
    expect(text).toContain('lastloaddate="2026-12-16" lastsavedate="2026-12-17"');
    expect(text).toContain('TExplicitNavigability="ALPHA" Theme="ALPHA"');
  }
});

function repeat(xml: string, subject: number) {
  const shape = `<ownedElement xmi:id="${id(904)}" xmi:type="umldi:UMLShape" modelElement="${id(subject)}">` +
    '<bounds xmi:id="extra" xmi:type="dc:bounds" x="9" y="8" width="7" height="6"/></ownedElement>';
  const drawing = `<element subject="${id(subject)}" geometry="Left=9;Top=8;Right=16;Bottom=14;" DUID="EXTRA"/>`;
  return xml.replace("</umldi:Diagram>", shape + "</umldi:Diagram>").replace("</elements>\n<extendedProperties", drawing + "</elements>\n<extendedProperties");
}
it.each([["source", 1], ["target", 2]] as const)("EA refuses ambiguous model %s without an occurrence hint", (role, subject) => {
  expect(project(repeat(model, subject))).toEqual(rejected("codec-occurrence-repeated", role, "ambiguous UMLDI edge end in this diagram"));
});
it("EA refuses a model element drawn only in another diagram", () => {
  const xml = model.replace('UMLClassifierShape" modelElement="' + id(1), 'UMLClassifierShape" modelElement="' + id(0))
    .replace('<element subject="' + id(1), '<element subject="' + id(0));
  expect(project(xml)).toEqual(rejected("codec-occurrence-unresolved", "source", "no matching UMLDI shape in this diagram"));
});
it("EA refuses a shape reference from another diagram", () => {
  expect(project(model.replace(refs(1, 2), refs(911, 2)))).toEqual(rejected("codec-occurrence-unresolved", "source", "no matching UMLDI shape in this diagram"));
});

it.each([["source", 1], ["target", 2]] as const)("EA connector %s selects an explicit shape after the edge", (role, subject) => {
  const xml = repeat(model, subject).replace(`<${role} xmi:idref="${id(subject)}"`, `<${role} xmi:idref="${id(904)}"`);
  expect(project(xml)).toMatchObject({ status: "ok", views: [{ edges: [{ ends: role === "source" ? ends(3, 1) : ends(0, 3) }] }, {}] });
  expect(runXmiM7(Buffer.from(xml))).toMatchObject({ status: "ok", renamedClasses: 1 });
});
it.each([["SOID", 1], ["EOID", 2]] as const)("EA diagram connector %s selects its unique DUID", (key, subject) => {
  const xml = repeat(model, subject).replace("SX=0;", key + "=EXTRA;SX=0;");
  expect(project(xml)).toMatchObject({ status: "ok", views: [{ edges: [{ ends: subject === 1 ? ends(3, 1) : ends(0, 3) }] }, {}] });
  expect(runXmiM7(Buffer.from(xml))).toMatchObject({ status: "ok", renamedClasses: 1 });
});
it("EA uses a target style hint for a repeated shape", () => {
  const xml = repeat(model, 2).replace('geometry="SX=0;', 'style="EOID=EXTRA;" geometry="SX=0;');
  expect(project(xml)).toMatchObject({ status: "ok", views: [{ edges: [{ ends: ends(0, 3) }] }, {}] });
});
it("EA does not guess between duplicate DUIDs", () => {
  const xml = repeat(model, 1).replace("SX=0;", "SOID=ALPHA;SX=0;").replace('DUID="EXTRA"', 'DUID="ALPHA"');
  expect(project(xml)).toEqual(rejected("codec-occurrence-repeated", "source", "ambiguous UMLDI edge end in this diagram"));
});
it("EA shape ID directly selects a repeated occurrence", () => {
  expect(project(repeat(model, 1).replace(refs(1, 2), refs(904, 2)))).toMatchObject({
    status: "ok", views: [{ edges: [{ ends: ends(3, 1) }] }, {}],
  });
});

it("EA refuses a label in place of a shape", () => {
  const xml = model.replace("umldi:UMLClassifierShape", "umldi:UMLNameLabel");
  expect(project(xml)).toEqual(rejected("codec-occurrence-unresolved", "source", "no matching UMLDI shape in this diagram"));
});
it("EA refuses a target that disagrees with the relationship", () => {
  expect(project(model.replace(refs(1, 2), refs(1, 1)))).toEqual({
    status: "refused", diagnostics: [{ kind: "refused", code: "codec-input-invalid", path: "occ/view/0/2",
      message: "UMLDI edge does not connect the projected ends" }],
  });
});
it("EA uses a diagram style hint without a model connector", () => {
  const xml = repeat(model, 1).replace(/<connectors>.*?<\/connectors>/s, "")
    .replace('geometry="SX=0;', 'style="EOID=OTHER;SOID=EXTRA;" geometry="SX=0;')
    .replace('DUID="EXTRA"', 'style="Color=1;DUID=EXTRA;"');
  expect(project(xml)).toMatchObject({ status: "ok", views: [{ edges: [{ ends: ends(3, 1) }] }, {}] });
});
it("EA rejects conflicting connector and diagram hints", () => {
  const xml = repeat(model, 1).replace(`<source xmi:idref="${id(1)}"`, `<source xmi:idref="${id(901)}"`)
    .replace("SX=0;", "SOID=EXTRA;SX=0;");
  expect(project(xml)).toEqual(rejected("codec-occurrence-unresolved", "source", "no matching UMLDI shape in this diagram"));
});
it("EA cannot borrow a connector hint from another diagram", () => {
  const xml = repeat(model, 1).replace(`<source xmi:idref="${id(1)}"`, `<source xmi:idref="${id(911)}"`);
  expect(project(xml)).toEqual(rejected("codec-occurrence-unresolved", "source", "no matching UMLDI shape in this diagram"));
});
it("EA ArchiMate reconciles shape references before checking relationship direction", () => {
  const xml = fixture("archimate-reexport")
    .replace(/(<connector name="GAMMA".*?<source xmi:idref="[^"]+)001"/, (_, prefix) => prefix + '901"')
    .replace(/(<connector name="GAMMA".*?<target xmi:idref="[^"]+)002"/, (_, prefix) => prefix + '902"');
  expect(xml).toContain('<source xmi:idref="EAID_11111111_2222_4333_8444_000000000901"');
  expect(xml).toContain('<target xmi:idref="EAID_11111111_2222_4333_8444_000000000902"');
  expect(runXmiM7(Buffer.from(xml))).toMatchObject({ status: "ok", boxes: { preserved: 4, total: 4 } });
});
it("EA connector cannot use a nested label as a shape hint", () => {
  const xml = model.replace(`<source xmi:idref="${id(1)}"`, `<source xmi:idref="${id(112)}"`);
  expect(project(xml)).toMatchObject({
    status: "refused", diagnostics: expect.arrayContaining([expect.objectContaining({
      kind: "refused", code: "codec-input-invalid", message: "connector source/target disagrees with association ends",
    })]),
  });
});
