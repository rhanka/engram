import { describe, expect, it } from "vitest";
import { READ_BOUNDS } from "../../src/diagram-pivot/bounds.js";
import type { XmlElement } from "../../src/diagram-pivot/xml-read.js";
import { readXml } from "../../src/diagram-pivot/xml-read.js";
import { writeXml } from "../../src/diagram-pivot/xml-write.js";

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const { xml } = READ_BOUNDS;
const ASTRAL = "\u{1F600}";

function root(xmlBytes: Uint8Array): XmlElement {
  const result = readXml(xmlBytes);
  if (result.status !== "ok") throw new Error(JSON.stringify(result));
  return result.root;
}

function singleByteDocument(name: string): Uint8Array {
  const header = encoder.encode("<?xml version='1.0' encoding='windows-1252'?><");
  return Uint8Array.from([...header, ...Array.from(name, (character) => character.charCodeAt(0)), 0x2f, 0x3e]);
}

describe("xml reader: contiguous text runs", () => {
  it("joins fragmented text, CDATA and comment-separated runs once", () => {
    const tree = root(encoder.encode("<r>a<![CDATA[b]]>c<!--note-->d<e/>f<![CDATA[g]]>h</r>"));
    expect(tree.children).toHaveLength(3);
    expect(tree.children[0]).toBe("abcd");
    expect(tree.children[2]).toBe("fgh");
  });

  it("coalesces a thousand small chunks into one string", () => {
    const chunks = Array.from({ length: 1000 }, (_, index) => `<![CDATA[x${index % 10}]]>`).join("");
    const tree = root(encoder.encode(`<r>${chunks}</r>`));
    expect(tree.children).toHaveLength(1);
    expect(tree.children[0]).toBe(Array.from({ length: 1000 }, (_, index) => `x${index % 10}`).join(""));
  });

  it("charges every chunk of one run against textBytes", () => {
    const run = Math.floor((xml.textBytes - 4) / 2);
    const chunks = `<![CDATA[${"x".repeat(run)}]]><![CDATA[${"y".repeat(run)}]]><![CDATA[zzzz]]>`;
    expect(root(encoder.encode(`<r>${chunks}</r>`)).children[0]).toHaveLength(run * 2 + 4);
    expect(readXml(encoder.encode(`<r>${chunks}z</r>`))).toMatchObject({
      status: "refused",
      diagnostics: [{ code: "codec-read-too-large", path: "xml.textBytes" }],
    });
  });
});

describe("xml reader: supplementary-plane characters", () => {
  it("round-trips an astral name and text through the writer", () => {
    const source = `<${ASTRAL}>${ASTRAL}</${ASTRAL}>`;
    const tree = root(encoder.encode(source));
    expect(tree.name).toBe(ASTRAL);
    expect(tree.children[0]).toBe(ASTRAL);
    const written = writeXml(tree);
    expect(written.status === "ok" && decoder.decode(written.bytes)).toBe(source);
  });

  it("counts an astral name as four UTF-8 bytes at the name bound", () => {
    const atLimit = ASTRAL.repeat(xml.nameBytes / 4);
    expect(readXml(encoder.encode(`<${atLimit}/>`)).status).toBe("ok");
    expect(readXml(encoder.encode(`<${atLimit}${ASTRAL}/>`))).toMatchObject({
      status: "refused",
      diagnostics: [{ code: "codec-read-too-large", path: "xml.nameBytes" }],
    });
  });
});

describe("xml reader: windows-1252 byte accounting", () => {
  it("counts a declared single-byte name one byte per character", () => {
    const atLimit = "é".repeat(xml.nameBytes);
    expect(readXml(singleByteDocument(atLimit)).status).toBe("ok");
    expect(readXml(singleByteDocument(`${atLimit}é`))).toMatchObject({
      status: "refused",
      diagnostics: [{ code: "codec-read-too-large", path: "xml.nameBytes" }],
    });
    expect(readXml(encoder.encode(`<${atLimit}/>`))).toMatchObject({
      status: "refused",
      diagnostics: [{ code: "codec-read-too-large", path: "xml.nameBytes" }],
    });
  });

  it("counts single-byte text one byte per character", () => {
    const header = encoder.encode("<?xml version='1.0' encoding='windows-1252'?><r>");
    const body = Uint8Array.from([...Array.from({ length: 16 }, () => 0xe9), 0x3c, 0x2f, 0x72, 0x3e]);
    expect(root(Uint8Array.from([...header, ...body])).children).toEqual(["é".repeat(16)]);
  });
});
