import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { EA_FIELDS } from "../../src/diagram-pivot/xmi/xmi-ea-inventory.js";
import { readXml, type XmlElement } from "../../src/diagram-pivot/xml-read.js";
import { admitXmi } from "../../src/diagram-pivot/xmi/xmi-admit.js";

const fixture = (name: string) => readFileSync(new URL(`./fixtures/xmi/sparx-m7b-${name}`, import.meta.url));
type Fields = Record<string, string[]>;
function merge(fields: Fields, path: string, attrs: string[]) {
  fields[path] = [...new Set([...(fields[path] ?? []), ...attrs])].sort();
}

// The four TSVs are independent observations with the count column stripped.
const union: Fields = {};
for (const [profile, size, digest] of [
  ["archimate", 143, "008077c6f32f12c74bbc8f0c322511aee07bc83498f125b756fb64f362903477"],
  ["erd", 128, "061d89a85722aa98ab6235788fb90a5c32750d1e752c71f652e36bf7f3a3b328"],
  ["archimate-reexport", 143, "e6fac370e469859b97c3892589cac19897b0888a14ff0539de020f79c7cf9104"],
  ["erd-reexport", 128, "e477c6990f2364be31ee30e5f960cf7e4781fc8f36b74a5f7f60886ac6ae1796"],
] as const) {
  const expected: Fields = {};
  for (const line of fixture(profile + ".tsv").toString().trimEnd().split("\n")) {
    const [path, names] = line.split("\t") as [string, string];
    const attrs = names.slice(1, -1).split(",").filter(Boolean);
    merge(union, path, attrs);
    merge(expected, path, attrs);
  }
  it(`sparx-m7b-${profile} exercises every TSV path and attribute through admission`, () => {
    const bytes = fixture(profile + ".xmi");
    const doc = readXml(bytes);
    if (doc.status !== "ok") throw Error("fixture");
    const root = doc.root;
    const actual: Fields = {};
    function visit(el: XmlElement, path: string) {
      merge(actual, path, el.attributes.map(a => a.name).filter(n => !n.startsWith("xmlns")));
      for (const c of el.children) if (typeof c !== "string") visit(c, el === root ? c.name : path + "/" + c.name);
    }
    visit(doc.root, "xmi:XMI");
    expect(Object.keys(expected)).toHaveLength(size);
    expect(createHash("sha256").update(JSON.stringify(Object.entries(expected).sort())).digest("hex")).toBe(digest);
    expect(actual).toEqual(expected);
    expect(admitXmi(bytes)).toMatchObject({ status: "ok" });
  });
}

it("sparx-m7b admits exactly the per-path union of all four independent TSVs", () => {
  expect(Object.keys(union)).toHaveLength(173);
  expect(Object.fromEntries(Object.entries(EA_FIELDS).map(([path, attrs]) => [path, [...attrs].sort()]))).toEqual(union);
});

it("sparx-m7b retains optional shared XMI envelope attributes", () => {
  const xml = fixture("erd.xmi").toString().replace("<xmi:XMI ", '<xmi:XMI xmi:version="2.5.1" ' +
    'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="urn:synthetic ALPHA" ');
  expect(admitXmi(new TextEncoder().encode(xml))).toMatchObject({ status: "ok" });
});
