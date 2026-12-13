import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { MAX_XML_ADVISORIES } from "../../src/diagram-pivot/xml-advisory.js";
import type { XmlElement } from "../../src/diagram-pivot/xml-read.js";
import { readXml } from "../../src/diagram-pivot/xml-read.js";

const encoder = new TextEncoder();
const XINCLUDE = "http://www.w3.org/2001/XInclude";
const XLINK = "http://www.w3.org/1999/xlink";

function ok(xml: string) {
  const result = readXml(encoder.encode(xml));
  if (result.status !== "ok") throw new Error(JSON.stringify(result));
  return result;
}

function child(element: XmlElement, index: number): XmlElement {
  const node = element.children[index];
  if (typeof node === "string") throw new Error(`expected an element at ${index}`);
  return node;
}

describe("xml reader: non-resolution and advisory hints", () => {
  it("reads an XInclude document instead of resolving the include", () => {
    const result = ok(`<r xmlns:i="${XINCLUDE}"><i:include href="elsewhere.xml"><fallback/></i:include></r>`);
    const include = child(result.root, 0);
    expect(include).toMatchObject({ name: "i:include", namespaceURI: XINCLUDE });
    expect(include.attributes).toEqual([{ name: "href", value: "elsewhere.xml", namespaceURI: null }]);
    expect(include.children).toMatchObject([{ name: "fallback" }]);
    expect(result.advisories).toEqual([
      { code: "include-element-hint", owner: "i:include", name: "" },
      { code: "external-target-hint", owner: "i:include", name: "href" },
    ]);
  });

  it("keeps an xlink href verbatim: nothing is fetched", () => {
    const result = ok(`<r xmlns:xl="${XLINK}"><a xl:href="https://example.invalid/x"/></r>`);
    expect(child(result.root, 0).attributes).toEqual([
      { name: "xl:href", value: "https://example.invalid/x", namespaceURI: XLINK },
    ]);
    expect(result.advisories).toEqual([{ code: "external-target-hint", owner: "a", name: "xl:href" }]);
  });

  it("hints at a stylesheet link but still reads the document", () => {
    expect(ok(`<?xml-stylesheet type="text/xsl" href="sheet.xsl"?><r/>`).advisories).toEqual([
      { code: "external-target-hint", owner: "xml-stylesheet", name: "href" },
    ]);
    expect(ok(`<?xml-stylesheet href="#local"?><r/>`).advisories).toEqual([]);
  });

  it("hints at the generic target shapes only", () => {
    expect(ok(`<r xml:base="https://example.invalid/" TargetMode="external" b="2"/>`).advisories).toEqual([
      { code: "external-target-hint", owner: "r", name: "xml:base" },
      { code: "external-target-hint", owner: "r", name: "TargetMode" },
    ]);
    expect(ok(`<r href="#a" target="plain" src="" xmlns:s="urn:s" s:b="x"/>`).advisories).toEqual([]);
  });

  it("deduplicates a hint that repeats and caps the advisory list", () => {
    expect(ok(`<r><a href="one.xml"/><a href="two.xml"/></r>`).advisories).toHaveLength(1);
    const many = Array.from({ length: MAX_XML_ADVISORIES + 8 }, (_, i) => `<a${i} href="t${i}.xml"/>`).join("");
    expect(ok(`<r>${many}</r>`).advisories).toHaveLength(MAX_XML_ADVISORIES);
  });

  it("resolves nothing: the xml modules reach no host capability", () => {
    const directory = new URL("../../src/diagram-pivot/", import.meta.url);
    const files = readdirSync(directory).filter((file) => file.startsWith("xml-") && file.endsWith(".ts"));
    expect(files.length).toBeGreaterThan(8);
    for (const file of files) {
      const source = readFileSync(new URL(file, directory), "utf8");
      for (const capability of ["node:", "fetch(", "import(", "require(", "XMLHttpRequest", "process."]) {
        expect(source, `${file} reaches ${capability}`).not.toContain(capability);
      }
    }
  });
});
