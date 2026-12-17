import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { runXmiM7 } from "../../src/diagram-pivot/tool-written-m7.js";
import { admitXmi } from "../../src/diagram-pivot/xmi/xmi-admit.js";
import { projectXmiArchi } from "../../src/diagram-pivot/xmi/xmi-map-archi.js";
import { projectXmiErd } from "../../src/diagram-pivot/xmi/xmi-map-erd.js";
import * as writer from "../../src/diagram-pivot/xmi/xmi-write.js";

afterEach(() => vi.restoreAllMocks());
const cases = [
  { profile: "archimate", project: projectXmiArchi, classes: 0, attributes: 0, associations: 0, identifiers: 6, prefix: "11111111" },
  { profile: "erd", project: projectXmiErd, classes: 2, attributes: 2, associations: 1, identifiers: 10, prefix: "22222222" },
] as const;

for (const { profile, project, classes, attributes, associations, identifiers, prefix } of cases) {
  const input = readFileSync(new URL(`./fixtures/xmi/sparx-m7-${profile}.xmi`, import.meta.url));
  const counts = { elements: 2, relationships: 1, views: 2, classes, attributes, associations, identifiers,
    taggedValues: 1, repeatedElements: 1, repeatedOccurrences: 2, boxes: 3, waypoints: 4 };

  it(`sparx-m7-${profile} admits foreign bytes and re-emits the same GUIDs, placements and facets`, () => {
    const write = vi.spyOn(writer, "writeXmi");
    expect(runXmiM7(input)).toEqual({
      status: "ok", renamedClasses: profile === "erd" ? 1 : 0, source: counts, roundTrip: counts,
      equal: Object.fromEntries(Object.keys(counts).map(key => [key, true])),
      boxes: { preserved: 3, total: 3 }, waypoints: { preserved: 4, total: 4 },
    });
    const output = write.mock.results[0]!.value.bytes;
    for (const bytes of [input, output]) {
      const admitted = admitXmi(bytes);
      expect(admitted).toMatchObject({ status: "ok", target: { xmiVersion: "2.5.1", umlVersion: "2.5.1" } });
      const projection = project(admitted);
      if (projection.status !== "ok") throw new Error("projection refused");
      const alpha = "model/packagedElement/1";
      expect(projection.elements.map(e => e.name)).toEqual(["ALPHA", "BETA"]);
      expect(projection.elements.filter(e => e.entity === alpha)).toHaveLength(1);
      expect(projection.views.map(v => v.nodes.filter(n => n.entity === alpha).map(n => n.occurrence)))
        .toEqual([["occ/view/0/0"], ["occ/view/1/0"]]);
      expect(projection.placements.map(p => p.placements)).toEqual([
        { "occ/view/0/0": { box: [12, 20, 100, 60] }, "occ/view/0/1": { box: [240, 90, 90, 60] },
          "occ/view/0/2": { waypoints: [[112, 50], [177, 50], [177, 120], [240, 120]] } },
        { "occ/view/1/0": { box: [33, 44, 142, 55] } },
      ]);
      expect(projection.routing).toEqual({ "occ/view/0/2": "3" });
      expect(projection.metadata.flatMap(m => m.fields.taggedValues ?? [])).toEqual([{ key: "GAMMA", value: "BETA" }]);
      const xml = new TextDecoder().decode(bytes);
      const guid = (i: number) => `EA${i === 0 ? "PK" : "ID"}_${prefix}_2222_4333_8444_00000000000${i}`;
      expect([...xml.matchAll(/xmi:id="([^"]+)"/g)].map(m => m[1])).toEqual(Array.from({ length: identifiers }, (_, i) => guid(i)));
      expect(xml.split(`subject="${guid(1)}"`).length - 1).toBe(2);
      if (profile === "erd") {
        expect(projection.elements.map(e => e.attributes)).toMatchObject([
          { keys: [{ primary: true, columns: ["model/ownedAttribute/2"] }] },
          { keys: [{ primary: true, columns: ["model/ownedAttribute/4"] }] },
        ]);
        expect(projection.relations[0]!.ends.map(e => e.multiplicity)).toEqual(["0..*", "1"]);
      } else {
        expect(projection.elements.map(e => e.type)).toEqual(["application-component", "application-component"]);
        expect(projection.relations.map(r => r.type)).toEqual(["flow"]);
      }
    }
  });

  if (profile === "erd") it("sparx-m7-erd renamed class keeps its foreign identifier", () => {
    const write = vi.spyOn(writer, "writeXmi");
    expect(runXmiM7(input).status).toBe("ok");
    const renamed = write.mock.results[1]!.value;
    if (renamed.status !== "ok") throw new Error("rename refused");
    const read = admitXmi(renamed.bytes);
    if (read.status !== "ok") throw new Error("rename read refused");
    expect(read.bound).toContainEqual(expect.objectContaining({
      pivotKey: "model/packagedElement/1", sourceId: "EAID_22222222_2222_4333_8444_000000000001",
    }));
    expect(projectXmiErd(read)).toMatchObject({ status: "ok", elements: [{ name: "GAMMA", entity: "model/packagedElement/1" }, { name: "BETA" }] });
  });
}

it("sparx-m7-erd changes the label even when the first class already uses GAMMA", () => {
  const xml = readFileSync(new URL("./fixtures/xmi/sparx-m7-erd.xmi", import.meta.url), "utf8").replaceAll("ALPHA", "GAMMA");
  const write = vi.spyOn(writer, "writeXmi");
  expect(runXmiM7(new TextEncoder().encode(xml))).toMatchObject({ status: "ok", renamedClasses: 1 });
  expect(projectXmiErd(admitXmi(write.mock.results[1]!.value.bytes))).toMatchObject({
    status: "ok", elements: [{ name: "ALPHA" }, { name: "BETA" }],
  });
});

it.each([
  ["all", "Enterprise Architect"],
  ["elements", "Enterprise Architect"],
  ["connectors", "Enterprise Architect"],
  ["diagrams", "Enterprise Architect"],
  ["none", "ALPHA"],
])("sparx-m7 selects the sheet extender with %s present", (container, extender) => {
  const xml = readFileSync(new URL("./fixtures/xmi/sparx-m7-erd.xmi", import.meta.url), "utf8")
    .replace("<xmi:Extension", '<xmi:Extension extender="ALPHA"/><xmi:Extension')
    .replace("</xmi:XMI>", '<xmi:Extension extender="BETA"/></xmi:XMI>')
    .replace(/<(elements|connectors|diagrams)>[\s\S]*?<\/\1>/g, (block, name) => container === "all" || name === container ? block : "");
  const write = vi.spyOn(writer, "writeXmi");
  expect(runXmiM7(new TextEncoder().encode(xml))).toMatchObject({ status: "ok", renamedClasses: 1 });
  expect(write).toHaveBeenCalledTimes(2);
  for (const { value } of write.mock.results) {
    const output = new TextDecoder().decode(value.bytes);
    expect(output.match(/<xmi:Extension [^>]*extender="([^"]+)"[^>]*><elements>/)?.[1]).toBe(extender);
  }
});
