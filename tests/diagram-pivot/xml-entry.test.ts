import { describe, expect, it } from "vitest";
import * as entry from "../../src/diagram-pivot/codecs.js";
import * as reader from "../../src/diagram-pivot/xml-read.js";
import { readXml } from "../../src/diagram-pivot/xml-read.js";
import { writeXml } from "../../src/diagram-pivot/xml-write.js";

const encoder = new TextEncoder();
const read = (xml: string) => readXml(encoder.encode(xml));

describe("xml public surface: the bounded reader and nothing raw", () => {
  it("publishes the reader and the writer through the codec entry", () => {
    expect(entry.readXml).toBe(readXml);
    expect(entry.writeXml).toBe(writeXml);
    expect([...entry.XML_ADVISORY_CODES]).toEqual(["external-target-hint", "include-element-hint"]);
    expect(Object.isFrozen(entry.XML_ADVISORY_CODES)).toBe(true);
  });

  it("keeps the tokenizer, the resolver and the interning table internal", () => {
    for (const name of ["tokenizeXml", "resolveElement", "NamespaceBindings", "XmlNameTable", "XmlAdvisoryLog", "elementAdvisories"]) {
      expect(name in entry, `${name} stays internal`).toBe(false);
    }
    expect(Object.keys(reader).sort()).toEqual(["XML_ADVISORY_CODES", "readXml"]);
    expect(Object.keys(reader)).not.toContain("tokenizeXml");
  });

  it("enforces depth, namespace validity and expanded-name uniqueness in the reader", () => {
    expect(entry.readXml(encoder.encode("<r>".repeat(1) + "<e>".repeat(64) + "</e>".repeat(64) + "</r>"))).toMatchObject({
      status: "refused",
      diagnostics: [{ code: "codec-read-too-deep", path: "xml.depth" }],
    });
    expect(read("<p:r/>")).toMatchObject({ status: "refused", diagnostics: [{ code: "codec-read-malformed" }] });
    expect(read('<r xmlns:p="urn:n" xmlns:q="urn:n" p:a="1" q:a="2"/>')).toMatchObject({
      status: "refused",
      diagnostics: [{ code: "codec-read-malformed" }],
    });
  });
});
