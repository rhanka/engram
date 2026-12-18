import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { runXmiM7 } from "../../src/diagram-pivot/tool-written-m7.js";
import * as writer from "../../src/diagram-pivot/xmi/xmi-write.js";
import * as archimate from "../../src/diagram-pivot/xmi/xmi-map-archi.js";
import * as state from "../../src/diagram-pivot/sparx-state.js";

const input = (profile: string) => readFileSync(new URL(`./fixtures/xmi/sparx-m7-${profile}.xmi`, import.meta.url), "utf8");
const archi = input("archimate");
const encode = (xml: string) => new TextEncoder().encode(xml);
const original = writer.writeXmi;
afterEach(() => vi.restoreAllMocks());

function changeOutput(edit: (xml: string) => string) {
  vi.spyOn(writer, "writeXmi").mockImplementationOnce((pivot, options) => {
    const result = original(pivot, options);
    if (result.status !== "ok") throw new Error("expected successful write");
    return { ...result, bytes: encode(edit(new TextDecoder().decode(result.bytes))) };
  });
}

const refused = (code: string, path: string) => ({
  status: "refused", diagnostics: [{ kind: "refused", code, path }],
});
const loss = (path: string) => refused("codec-projection-incomplete", path);

for (const profile of ["erd", "archimate"]) {
  const bytes = encode(input(profile));
  it.each([
    ["move second box", "Left=33", "Left=34", 2, 4],
    ["drop box", ' geometry="Left=12;Top=20;Right=112;Bottom=80"', "", 2, 4],
    ["move bend", "177:120", "178:120", 3, 3],
    ["drop bend", "$240:120", "", 3, 3],
    ["drop route", ' geometry="EDGE=3$112:50$177:50$177:120$240:120"', "", 3, 0],
    ["extra bend", "$240:120", "$240:120$244:133", 3, 4],
  ] as const)(`sparx-m7-${profile} refuses geometry loss %s`, (_, from, to, boxes, waypoints) => {
    changeOutput(xml => xml.replace(from, to));
    expect(runXmiM7(bytes)).toMatchObject({ ...loss("placements"),
      boxes: { preserved: boxes, total: 3 }, waypoints: { preserved: waypoints, total: 4 },
    });
  });
  it.each([
    ["tag", 'value="BETA"', 'value="ALPHA"'],
    ["routing", "EDGE=3", "EDGE=2"],
    ["GUID", "000000000001", "000000000099"],
  ])(`sparx-m7-${profile} refuses changed %s despite equal counts`, (_, from, to) => {
    changeOutput(xml => xml.replaceAll(from, to));
    expect(runXmiM7(bytes)).toMatchObject({ ...loss("projection"), equal: { identifiers: true, taggedValues: true } });
  });
}

it("sparx-m7-erd refuses a changed multiplicity", () => {
  changeOutput(xml => xml.replace('value="-1"', 'value="7"'));
  expect(runXmiM7(encode(input("erd")))).toMatchObject(loss("projection"));
});

it("sparx-m7-archimate reports a lost view and repeat", () => {
  changeOutput(xml => xml.replace(/<diagram [^>]*name="GAMMA".*?<\/diagram>/, ""));
  expect(runXmiM7(encode(archi))).toMatchObject({ ...loss("placements"),
    roundTrip: { views: 1, identifiers: 5, repeatedOccurrences: 0, repeatedElements: 0 },
    equal: { views: false, identifiers: false, repeatedOccurrences: false, boxes: false, waypoints: true },
  });
});

it("sparx-m7 refuses a failed state seal", () => {
  vi.spyOn(state, "sealSparxState").mockReturnValueOnce({ status: "refused",
    diagnostics: [{ kind: "refused", code: "codec-state-invalid", path: "state", message: "ALPHA" }] });
  expect(runXmiM7(encode(archi))).toMatchObject(refused("codec-state-invalid", "state"));
});

it("sparx-m7 refuses the wrong XMI version", () => {
  expect(runXmiM7(encode(archi.replace("2.5.1", "2.1")))).toMatchObject(refused("graph-codec-out-of-scope", "xmi.version"));
});

it("sparx-m7 refuses a broken ArchiMate projection", () => {
  const xml = archi.replace("Left=12", "Left=bad");
  expect(runXmiM7(encode(xml))).toMatchObject(refused("codec-input-invalid", "extension/diagrams/diagram[0]/elements/element[0]"));
});

it("sparx-m7 propagates writer refusal", () => {
  const xml = archi.replace('value="BETA"', 'value="EAID_11111111_2222_4333_8444_000000000001"');
  expect(runXmiM7(encode(xml))).toMatchObject(refused("codec-metadata-guid-leaked", "metadata{entity/model/packagedElement/1}"));
});

it("sparx-m7 refuses unreadable output", () => {
  const project = vi.spyOn(archimate, "projectXmiArchi");
  changeOutput(xml => xml.replace("2.5.1", "2.1"));
  expect(runXmiM7(encode(archi))).toMatchObject(refused("graph-codec-out-of-scope", "xmi.version"));
  expect(project).toHaveBeenCalledTimes(1);
});

it("sparx-m7 refuses a box added to an unplaced occurrence", () => {
  const xml = archi.replace(' geometry="Left=33;Top=44;Right=175;Bottom=99;"', "");
  changeOutput(out => out.replace(/(subject="[^"]+")\/>/, '$1 geometry="Left=1;Top=2;Right=3;Bottom=4"/>'));
  expect(runXmiM7(encode(xml))).toMatchObject({ ...loss("placements"), boxes: { preserved: 2, total: 2 },
    roundTrip: { boxes: 3 }, equal: { boxes: false } });
});

it("sparx-m7 refuses a projection error on reimport", () => {
  changeOutput(out => out.replace("Left=33", "Left=bad"));
  expect(runXmiM7(encode(archi))).toMatchObject(refused("codec-input-invalid", "extension/diagrams/diagram[1]/elements/element[0]"));
});

it("sparx-m7 projects ArchiMate stereotypes without a prefix or diagram marker", () => {
  const xml = archi.replaceAll("ArchiMate_", "").replaceAll(' type="ArchiMate"', "");
  expect(runXmiM7(encode(xml))).toMatchObject({ status: "ok", source: { elements: 2, classes: 0, views: 2 } });
});

it("sparx-m7 refuses GUID regeneration confined to the rename", () => {
  vi.spyOn(writer, "writeXmi").mockImplementationOnce(original);
  changeOutput(out => out.replaceAll("000000000001", "000000000099"));
  expect(runXmiM7(encode(input("erd")))).toMatchObject({ ...loss("projection"), renamedClasses: 0 });
});

it.each([
  ["stereotype", ' type="ArchiMate"'],
  ["diagram type", "ArchiMate_"],
])("sparx-m7 keeps an explicit ArchiMate %s on the ArchiMate path", (_, omit) => {
  const xml = archi.replaceAll(omit, "").replace("Left=33", "Left=bad");
  expect(runXmiM7(encode(xml))).toMatchObject(refused("codec-input-invalid", "extension/diagrams/diagram[1]/elements/element[0]"));
});

it.each(["archimate", "erd"])("sparx-m7 counts both placements on one %s diagram", profile => {
  const xml = input(profile).replace(/<diagram [^>]*>[\s\S]*?<\/diagram>/, "")
    .replace(/(<element [^>]*Left=33[^>]*\/>)/, "$1$1");
  const counts = { repeatedOccurrences: 2, repeatedElements: 1, boxes: 2, views: 1, waypoints: 0 };
  expect(runXmiM7(encode(xml))).toMatchObject({ status: "ok", source: counts, roundTrip: counts });
});

it("sparx-m7 refuses an unrepresentable ERD rename after a successful first write", () => {
  const xml = readFileSync(new URL("./fixtures/xmi/sparx-m7b-erd.xmi", import.meta.url), "utf8")
    .replace('xmi:type="uml:Class" name="ALPHA"', 'xmi:type="uml:Class"');
  const write = vi.spyOn(writer, "writeXmi");
  const failure = refused("codec-projection-incomplete", "ea");
  expect(runXmiM7(encode(xml))).toMatchObject({ ...failure, renamedClasses: 0 });
  expect(write.mock.results.map(r => r.value)).toMatchObject([{ status: "ok" }, failure]);
});
