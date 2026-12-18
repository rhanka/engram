import { writeXml } from "../../src/diagram-pivot/xml-write.js";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { runXmiM7 } from "../../src/diagram-pivot/tool-written-m7.js";
import { readXml, type XmlElement } from "../../src/diagram-pivot/xml-read.js";
import { admitXmi } from "../../src/diagram-pivot/xmi/xmi-admit.js";
import { detectXmi } from "../../src/diagram-pivot/xmi/xmi-detect.js";
import { projectXmiArchi } from "../../src/diagram-pivot/xmi/xmi-map-archi.js";
import { projectXmiErd } from "../../src/diagram-pivot/xmi/xmi-map-erd.js";
import * as writer from "../../src/diagram-pivot/xmi/xmi-write.js";

afterEach(() => vi.restoreAllMocks());
const encode = (xml: string) => new TextEncoder().encode(xml);
const digest = (data: unknown) => createHash("sha256").update(JSON.stringify(data)).digest("hex");
const uml = "http://www.omg.org/spec/UML/20161101";
const doc = (uri: string) => encode(`<xmi:XMI xmlns:xmi="http://www.omg.org/spec/XMI/20131001" xmlns:u="${uml}" xmlns:d="${uri}"><u:Model/><d:Diagram/></xmi:XMI>`);
it.each(["UMLDI", "UMLDC"])("sparx-m7b-accepts pinned %s elements", suffix => {
  expect(detectXmi(doc(uml + "/" + suffix))).toMatchObject({ status: "ok" });
});
it.each(["20131001", "20131001/UMLDI", "20161101/UMLDI/other"])("sparx-m7b-refuses mixed UML %s", version => {
  expect(detectXmi(doc("http://www.omg.org/spec/UML/" + version))).toMatchObject({
    status: "refused", diagnostics: [{ kind: "refused", code: "graph-codec-out-of-scope", path: "xmi.uml" }],
  });
});

const cases = [
  { profile: "archimate", project: projectXmiArchi, identifiers: 88, elements: 29, relationships: 11, paths: 143,
    guids: "73d00289790338b518b763f6a91f6cf9cdb04dd01f3a8083c740f2b86be2bdaa" },
  { profile: "erd", project: projectXmiErd, identifiers: 54, elements: 3, relationships: 1, paths: 128,
    guids: "43572af392dfe4522edc19b5f324516371a7cdb1e1d15592659e535bc7b657be" },
];
for (const { profile, project, identifiers, elements, relationships, guids } of cases) {
  const bytes = readFileSync(new URL(`./fixtures/xmi/sparx-m7b-${profile}.xmi`, import.meta.url));
  const erd = profile === "erd";
  it(`sparx-m7b-${profile} admits EA, maps types from applications, labels and routes`, () => {
    const admitted = admitXmi(bytes);
    expect(admitted.status).toBe("ok");
    const p = project(admitted);
    if (p.status !== "ok") throw Error(JSON.stringify(p.diagnostics.slice(0, 3)));
    expect(p.views.map(v => v.name)).toEqual(["BETA", "GAMMA"]);
    expect(p.placements.map(v => v.placements)).toEqual([
      { "occ/view/0/0": { box: [12, 20, 100, 60] }, "occ/view/0/1": { box: [240, 90, 90, 60] },
        "occ/view/0/0/label/0": { box: [14, 22, 60, 12] },
        "occ/view/0/2": { waypoints: [[112, 50], [177, 50], [177, 120], [240, 120]] } },
      { "occ/view/1/0": { box: [33, 44, 142, 55] } },
    ]);
    expect(p.routing["occ/view/0/2"]).toContain("177:50$177:120");
    expect(p.metadata.flatMap(m => m.fields.taggedValues ?? [])).toContainEqual({ key: "GAMMA", value: "BETA" });
    if (erd) {
      expect(p.elements.map(e => e.type)).toEqual(["package", "entity", "entity"]);
      expect(p.elements[1]!.attributes).toMatchObject({ keys: [{ primary: true, columns: ["model/ownedAttribute/2"] }] });
      expect(p.elements[1]!.parts[1]!.attributes).toMatchObject({ isFK: true, datatype: "ALPHA", multiplicity: "1" });
      expect(p.relations[0]!.ends.map(e => e.multiplicity)).toEqual(["0..*", "1"]);
    } else {
      expect(p.elements.slice(0, 3).map(e => e.type)).toEqual(["application-component", "application-function", "application-interface"]);
      expect(p.relations.map(r => r.type).sort()).toEqual(["access", "aggregation", "assignment", "association", "composition",
        "flow", "influence", "realization", "serving", "specialization", "triggering"]);
    }
  });
  it(`sparx-m7b-${profile} preserves GUIDs, metadata and every placement through M7`, () => {
    const write = vi.spyOn(writer, "writeXmi");
    const counts = { elements, relationships, identifiers, classes: erd ? 2 : 0, attributes: erd ? 3 : 0, associations: erd ? 1 : 0,
      views: 2, repeatedElements: 1, repeatedOccurrences: 2, taggedValues: 2, boxes: 4, waypoints: 4 };
    const result = runXmiM7(bytes);
    if (result.status !== "ok") throw Error(JSON.stringify(result.diagnostics.slice(0, 3)));
    expect(result).toEqual({ status: "ok", renamedClasses: Number(erd), source: counts, roundTrip: counts,
      equal: Object.fromEntries(Object.keys(counts).map(k => [k, true])), boxes: { preserved: 4, total: 4 }, waypoints: { preserved: 4, total: 4 } });
    expect(write).toHaveBeenCalledTimes(erd ? 2 : 1);
    for (const [i, output] of write.mock.results.entries()) {
      const xml = new TextDecoder().decode(output.value.bytes);
      expect([...xml.matchAll(/xmi:type="((?:umldi|dc):[^"]+)"/g)].map(m => m[1])).toEqual([
        "umldi:UMLClassDiagram", "umldi:UMLClassifierShape", "dc:bounds", "umldi:UMLNameLabel", "dc:bounds",
        "umldi:UMLShape", "dc:bounds", "umldi:UMLEdge", "umldi:UMLKeywordLabel", "umldi:UMLMultiplicityLabel",
        "dc:waypoint", "dc:waypoint", "dc:waypoint", "dc:waypoint", "umldi:UMLClassDiagram", "umldi:UMLShape", "dc:bounds",
      ]);
      expect(digest([...xml.matchAll(/xmi:id="([^"]+)"/g)].map(m => m[1]))).toBe(guids);
      expect(xml.match(/<profiles>.*<\/profiles>/)![0]).toBe(bytes.toString().match(/<profiles>.*<\/profiles>/)![0]);
      expect(xml).toContain("<body>GAMMA &amp; BETA</body>");
      expect(xml).toContain('<thecustomprofile:engram_entry engram_entry="ALPHA"');
      if (!i) expect(xml).toBe(bytes.toString());
      else expect(xml).toContain('xmi:type="uml:Class" name="GAMMA"');
    }
  });
}

it("sparx-m7b-maps distinct EA coordinates and manual bends from packed geometry", () => {
  const text = readFileSync(new URL("./fixtures/xmi/sparx-m7b-archimate.xmi", import.meta.url), "utf8")
    .replace(' Left="12" Top="20" Right="112" Bottom="80"', "").replace("Left=12", "Left=9")
    .replace(' Path="177:50$177:120"', "").replace("177:50$177:120", "179:50|179:120");
  const p = projectXmiArchi(admitXmi(encode(text)));
  if (p.status !== "ok") throw Error(JSON.stringify(p.diagnostics));
  expect(p.placements[0]!.placements["occ/view/0/0/ea"]).toEqual({ box: [9, 20, 103, 60] });
  expect(p.placements[0]!.placements["occ/view/0/2/ea"]).toEqual({ waypoints: [[112, 50], [179, 50], [179, 120], [240, 120]] });
  expect(JSON.parse(p.routing["occ/view/0/2"]!)).toEqual({ mode: "3", path: "179:50|179:120", offsets: ["0", "0", "0", "0"] });
  expect(runXmiM7(encode(text))).toMatchObject({ status: "ok", boxes: { preserved: 5, total: 5 }, waypoints: { preserved: 8, total: 8 } });
});
it("sparx-m7b-maps EA direction with reversed UML member ends", () => {
  const text = readFileSync(new URL("./fixtures/xmi/sparx-m7b-archimate.xmi", import.meta.url), "utf8")
    .replace(/(<memberEnd [^>]+\/>)(<memberEnd [^>]+\/>)/, "$2$1");
  const p = projectXmiArchi(admitXmi(encode(text)));
  if (p.status !== "ok") throw Error("projection");
  expect(p.relations.find(r => r.type === "aggregation")!.ends).toEqual([
    { role: "source", entity: "model/packagedElement/1" }, { role: "target", entity: "model/packagedElement/3" },
  ]);
});

for (const { profile, paths } of cases) {
  it(`sparx-m7b-${profile} refuses an extra field independently at all ${paths} paths`, () => {
    const bytes = readFileSync(new URL(`./fixtures/xmi/sparx-m7b-${profile}.xmi`, import.meta.url));
    const doc = readXml(bytes);
    if (doc.status !== "ok") throw Error("fixture");
    const seen = new Set<string>(), root = doc.root;
    const annotate = (el: XmlElement, path: string): XmlElement => {
      const attributes = [...el.attributes];
      if (!seen.has(path)) attributes.push({ name: "ALPHA", value: "BETA", namespaceURI: null });
      seen.add(path);
      return { ...el, attributes, children: el.children.map(c => typeof c === "string" ? c : annotate(c, el === root ? c.name : path + "/" + c.name)) };
    };
    const annotated = writeXml(annotate(root, "xmi:XMI"));
    if (annotated.status !== "ok") throw Error("annotate");
    const refusal = admitXmi(annotated.bytes);
    expect(seen.size).toBe(paths);
    expect(refusal).toMatchObject({ status: "refused", diagnostics: expect.arrayContaining(
      [...seen].map(path => expect.objectContaining({ kind: "refused", code: "graph-codec-out-of-scope", path: path + "/@ALPHA" })),
    ) });
  });
}

it("sparx-m7b counts bounded edge labels by ordinal and skips unbounded labels", () => {
  const xml = readFileSync(new URL("./fixtures/xmi/sparx-m7b-erd.xmi", import.meta.url), "utf8")
    .replace('xmi:type="umldi:UMLMultiplicityLabel" text="BETA"/>', 'xmi:type="umldi:UMLMultiplicityLabel" text="BETA">' +
      '<bounds xmi:id="c" xmi:type="dc:bounds" x="112" y="34" width="11" height="12"/></ownedElement>');
  const p = projectXmiErd(admitXmi(encode(xml)));
  if (p.status !== "ok") throw Error(JSON.stringify(p.diagnostics));
  expect(p.placements[0]!.placements["occ/view/0/2/label/1"]).toEqual({ box: [112, 34, 11, 12] });
  expect(runXmiM7(encode(xml))).toMatchObject({ status: "ok", renamedClasses: 1,
    boxes: { preserved: 5, total: 5 }, waypoints: { preserved: 4, total: 4 } });
});

it.each(["archimate", "erd"])("sparx-m7b still maps standard Bounds and Point in %s", profile => {
  const xml = readFileSync(new URL(`./fixtures/xmi/sparx-m7b-${profile}.xmi`, import.meta.url), "utf8")
    .replaceAll("dc:bounds", "dc:Bounds").replaceAll("dc:waypoint", "dc:Point")
    .replaceAll("umldi:UMLClassDiagram", "umldi:UMLDiagram").replace("umldi:UMLEdge", "umldi:UMLAssociationEdge");
  expect(runXmiM7(encode(xml))).toMatchObject({ status: "ok",
    boxes: { preserved: 4, total: 4 }, waypoints: { preserved: 4, total: 4 } });
});
