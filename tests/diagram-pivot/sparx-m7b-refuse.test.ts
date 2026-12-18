import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { admitXmi } from "../../src/diagram-pivot/xmi/xmi-admit.js";
import { runXmiM7 } from "../../src/diagram-pivot/tool-written-m7.js";

const fixture = readFileSync(new URL("./fixtures/xmi/sparx-m7b-archimate.xmi", import.meta.url), "utf8");
const edit = (from: string, to: string) => new TextEncoder().encode(fixture.replace(from, to));
const refused = (code: string) => ({ status: "refused", diagnostics: expect.arrayContaining([expect.objectContaining({ kind: "refused", code })]) });
it.each([
  ["extension path", "<code ", "<alien/><code "],
  ["misplaced field", "<code ", '<code isLeaf="true" '],
  ["UML classifier", 'xmi:type="uml:Component"', 'xmi:type="uml:Alien"'],
  ["profile", "ArchiMate3:ArchiMate_Flow", "ArchiMate3:ArchiMate_Alien"],
  ["UMLDI namespace", "20161101/UMLDI", "20161101other"],
  ["wrong namespace", "http://www.omg.org/spec/UML/20161101/UMLDI", "urn:wrong"],
  ["unexpected text", "<code ", "ALPHA<code "],
])("sparx-m7b-refuses unknown %s", (_, from, to) => {
  expect(admitXmi(edit(from, to))).toMatchObject(refused("graph-codec-out-of-scope"));
});

const id = (n: number) => "EAID_11111111_2222_4333_8444_" + String(n).padStart(12, "0");
const erd = readFileSync(new URL("./fixtures/xmi/sparx-m7b-erd.xmi", import.meta.url), "utf8");
const project = (source: string, from: string | RegExp, to: string) => runXmiM7(new TextEncoder().encode(source.replace(from, to)));
it.each([
  ["missing extender", 'extender="Enterprise Architect"', 'extender=""', "codec-metadata-binding-opaque"],
  ["nested document", "<code ", "<xmi:XMI/><code ", "graph-codec-out-of-scope"],
  ["second root", "<uml:Model ", "<xmi:XMI/><uml:Model ", "graph-codec-out-of-scope"],
  ["package substitution", 'xmi:type="uml:Package"', 'xmi:type="uml:Class"', "graph-codec-out-of-scope"],
  ["bad bounds namespace", "20161101/UMLDC", "20131001/UMLDC", "graph-codec-out-of-scope"],
  ["unknown DI type", "umldi:UMLShape", "umldi:Alien", "graph-codec-out-of-scope"],
  ["missing DI type", 'xmi:type="umldi:UMLShape"', "", "graph-codec-out-of-scope"],
  ["blank tag", 'name="GAMMA" value="BETA"', 'name="" value="BETA"', "codec-metadata-invalid-value"],
])("sparx-m7b-admission checks %s", (_, from, to, code) => {
  expect(admitXmi(edit(from, to))).toMatchObject(refused(code));
});
it.each([
  ["diagram without sheet", '<diagram xmi:id="' + id(90), '<diagram xmi:id="' + id(999), "umldi:Diagram/0"],
  ["missing occurrence", /<element subject="[^"]+" geometry="Left=12[^>]+\/>/, "", "occ/view/0/0"],
  ["unmatched occurrence", /<element subject="[^"]+" geometry="Left=12[^>]+\/>/, "$&$&", "umldi:Diagram/0"],
  ["missing shape bounds", /<bounds [^>]+\/>/, "", "occ/view/0/0"],
  ["duplicate bounds", /<bounds [^>]+\/>/, '$&<bounds xmi:id="ALPHA" xmi:type="dc:bounds" x="1" y="2" width="3" height="4"/>', "occ/view/0/0"],
  ["duplicate label bounds", /<bounds [^>]*x="14"[^>]+\/>/, '$&<bounds xmi:id="ALPHA" xmi:type="dc:bounds" x="1" y="2" width="3" height="4"/>', "occ/view/0/0"],
  ["waypoint on shape", /<bounds [^>]+\/>/, '$&<waypoint xmi:id="ALPHA" xmi:type="dc:waypoint" x="1" y="2"/>', "occ/view/0/0"],
  ["bounds on edge", /<waypoint [^>]+\/>/, '$&<bounds xmi:id="ALPHA" xmi:type="dc:bounds" x="1" y="2" width="3" height="4"/>', "occ/view/0/2"],
  ["edge end", 'source="' + id(901), 'source="' + id(902), "occ/view/0/2"],
  ["connector endpoint", '<source xmi:idref="' + id(1), '<source xmi:idref="' + id(3), "model[32]"],
  ["connector target", '<target xmi:idref="' + id(2), '<target xmi:idref="' + id(3), "model[32]"],
  ["orphan application", "</uml:Model>", '</uml:Model><ArchiMate3:ArchiMate_Goal base_Class="ALPHA"/>', "ArchiMate3"],
  ["wrong application base", 'base_Class="' + id(4), 'base_Class="' + id(1), "ArchiMate3"],
  ["contradictory box fields", "Left=12", "Left=13", "occ/view/0/0"],
  ["bad label box", 'x="14"', 'x="bad"', "placements.occ/view/0/0/label/0.box[0]"],
  ["bad waypoint", 'x="177"', 'x="bad"', "placements.occ/view/0/2.waypoints[1]"],
] as const)("sparx-m7b-projection checks %s", (_, from, to, path) => {
  expect(project(fixture, from, to)).toMatchObject({
    status: "refused", diagnostics: expect.arrayContaining([expect.objectContaining({ kind: "refused", code: "codec-input-invalid", path })]),
  });
});
it("sparx-m7b-requires entity applications", () => {
  expect(project(erd, /<thecustomprofile:entity [^>]+\/>/, "")).toMatchObject(refused("graph-codec-out-of-scope"));
});
it("sparx-m7b-rejects orphan key applications", () => {
  expect(project(erd, /base_Property="[^"]+"/, 'base_Property="ALPHA"')).toMatchObject(refused("codec-input-invalid"));
});
it("sparx-m7b-rejects mixed profiles", () => {
  expect(project(erd, "</uml:Model>", '</uml:Model><ArchiMate3:ArchiMate_Goal xmlns:ArchiMate3="urn:synthetic:ArchiMate3" base_Class="ALPHA"/>'))
    .toMatchObject(refused("graph-codec-out-of-scope"));
});
it.each(["", 'xmi:id=""', 'xmi:id="  "'])("sparx-m7b-locates a missing or blank UML identifier %s before binding", replacement => {
  expect(admitXmi(edit('xmi:id="' + id(1) + '"', replacement))).toMatchObject({
    status: "refused", diagnostics: [{ kind: "refused", code: "codec-input-invalid", path: "uml:Model/packagedElement/packagedElement" }],
  });
});
it.each([
  ["element", 0, 0, 0],
  ["connector", 30, 32, 31],
] as const)("sparx-m7b-locates repeated EA %s definitions and discounts endpoint links", (name, source, model, ext) => {
  const container = "<" + name + "s>";
  const declaration = "<" + name + ' xmi:idref="' + id(source) + '"/>';
  expect(admitXmi(edit(container, container + declaration))).toMatchObject({
    status: "refused", diagnostics: [{ kind: "unverified", code: "codec-duplicate-id", locations: [
      { part: "model", position: model }, { part: "extension", position: ext }, { part: "extension", position: ext + 1 },
    ] }],
  });
});
it("sparx-m7b-refuses a drawing with no model relationship", () => {
  const xml = fixture.replace('modelElement="' + id(35), 'modelElement="' + id(999))
    .replace('subject="' + id(35), 'subject="' + id(999));
  expect(runXmiM7(new TextEncoder().encode(xml))).toMatchObject({ status: "refused",
    diagnostics: [{ kind: "refused", code: "codec-input-invalid", path: "occ/view/0/2" }] });
});

it.each([
  ["diagram type", "umldi:UMLClassDiagram", "umldi:UMLClassShape", "uml:Model/umldi:Diagram"],
  ["diagram namespace", "umldi:UMLClassDiagram", "uml:UMLClassDiagram", "uml:Model/umldi:Diagram"],
  ["nested label", "umldi:UMLNameLabel", "umldi:Alien", "uml:Model/umldi:Diagram/ownedElement/ownedElement"],
  ["invented diagram", "umldi:UMLClassDiagram", "umldi:UMLFooDiagram", "uml:Model/umldi:Diagram"],
  ["invented shape", "umldi:UMLShape", "umldi:UMLFooShape", "uml:Model/umldi:Diagram/ownedElement"],
  ["invented label", "umldi:UMLNameLabel", "umldi:UMLFooLabel", "uml:Model/umldi:Diagram/ownedElement/ownedElement"],
  ["invented edge", "umldi:UMLEdge", "umldi:UMLFooEdge", "uml:Model/umldi:Diagram/ownedElement"],
  ["bounds spelling", "dc:bounds", "dc:Foo", "uml:Model/umldi:Diagram/ownedElement/bounds"],
  ["waypoint spelling", "dc:waypoint", "dc:Waypoint", "uml:Model/umldi:Diagram/ownedElement/waypoint"],
  ["bounds type", "dc:bounds", "dc:waypoint", "uml:Model/umldi:Diagram/ownedElement/bounds"],
  ["point type", "dc:waypoint", "dc:bounds", "uml:Model/umldi:Diagram/ownedElement/waypoint"],
  ["standard bounds type", "dc:bounds", "dc:Point", "uml:Model/umldi:Diagram/ownedElement/bounds"],
  ["standard point type", "dc:waypoint", "dc:Bounds", "uml:Model/umldi:Diagram/ownedElement/waypoint"],
  ["bounds namespace", "dc:bounds", "uml:bounds", "uml:Model/umldi:Diagram/ownedElement/bounds"],
  ["point namespace", "dc:waypoint", "uml:waypoint", "uml:Model/umldi:Diagram/ownedElement/waypoint"],
  ["standard point namespace", "dc:waypoint", "uml:Point", "uml:Model/umldi:Diagram/ownedElement/waypoint"],
  ["unprefixed bounds", 'xmi:type="dc:bounds"', 'xmlns:Bounds="http://www.omg.org/spec/UML/20161101/UMLDC" xmi:type="Bounds"',
    "uml:Model/umldi:Diagram/ownedElement/bounds"],
  ["unprefixed bounds with a shorter prefix", 'xmi:type="dc:bounds"', 'xmlns:Bound="http://www.omg.org/spec/UML/20161101/UMLDC" xmi:type="Bounds"',
    "uml:Model/umldi:Diagram/ownedElement/bounds"],
  ["empty diagram prefix", "</uml:Model>",
    '<umldi:Diagram xmlns="http://www.omg.org/spec/UML/20161101/UMLDI" xmi:id="ALPHA" xmi:type=":UMLClassDiagram"/></uml:Model>',
    "uml:Model/umldi:Diagram"],
  ["model type namespace", "uml:Component", "umldi:Component", "uml:Model/packagedElement/packagedElement"],
])("sparx-m7b distinguishes unsupported %s from a missing inventory field", (_, from, to, path) => {
  expect(admitXmi(edit(from, to))).toMatchObject({ status: "refused", diagnostics: [{
    kind: "refused", code: "graph-codec-out-of-scope", path: path + "/@xmi:type", message: "unsupported EA type or namespace",
  }] });
});
it("sparx-m7b rejects unlisted xmi attributes inside opaque definitions", () => {
  expect(admitXmi(edit("<ownedComment ", '<ownedComment xmi:idref="ALPHA" '))).toMatchObject({
    status: "refused", diagnostics: [{ kind: "refused", code: "graph-codec-out-of-scope",
      path: "xmi:Extension/profiles/uml:Profile/ownedComment/@xmi:idref" }],
  });
});
it("sparx-m7b refuses a model-side rebinding of the XMI namespace", () => {
  expect(admitXmi(edit("<edge ", '<edge xmlns:xmi="http://schema.omg.org/spec/XMI/2.1" '))).toMatchObject({
    status: "refused", diagnostics: expect.arrayContaining([expect.objectContaining({
      kind: "refused", code: "graph-codec-out-of-scope", path: "uml:Model/packagedElement/edge/@xmi:id",
    })]),
  });
});

it.each(["bounds", "waypoint"])("sparx-m7b restricts the lowercase %s spelling to dc", name => {
  const xml = fixture.replace('<' + name + ' ', '<' + name + ' xmlns:other="http://www.omg.org/spec/UML/20161101/UMLDC" ')
    .replace('xmi:type="dc:' + name + '"', 'xmi:type="other:' + name + '"');
  expect(admitXmi(new TextEncoder().encode(xml))).toMatchObject({ status: "refused", diagnostics: [{
    kind: "refused", code: "graph-codec-out-of-scope", path: "uml:Model/umldi:Diagram/ownedElement/" + name + "/@xmi:type",
  }] });
});
