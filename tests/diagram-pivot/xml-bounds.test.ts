import { describe, expect, it } from "vitest";
import { READ_BOUNDS, READ_LIMITS } from "../../src/diagram-pivot/bounds.js";
import { readXml } from "../../src/diagram-pivot/xml-read.js";

const bytes = new TextEncoder();
const { xml, file } = READ_BOUNDS;

function paddedFile(size: number): Uint8Array {
  const input = new Uint8Array(size).fill(0x20);
  input.set(bytes.encode("<!--"));
  input.set(bytes.encode("--><r/>"), size - 7);
  return input;
}

const cases = [
  ["xml.depth", xml.depth, (n: number) => bytes.encode("<r>".repeat(n) + "</r>".repeat(n))],
  ["xml.elementsPerPart", xml.elementsPerPart, (n: number) => bytes.encode("<r>" + "<e/>".repeat(n - 1) + "</r>")],
  ["xml.attributesPerElement", xml.attributesPerElement, (n: number) => bytes.encode(
    "<r" + Array.from({ length: n }, (_, i) => ` a${i}=""`).join("") + "/>",
  )],
  ["xml.nameBytes", xml.nameBytes, (n: number) => bytes.encode("<" + "é".repeat(Math.floor(n / 2)) + "a".repeat(n % 2) + "/>")],
  ["xml.attributeBytes", xml.attributeBytes, (n: number) => bytes.encode('<r a="' + "x".repeat(n) + '"/>')],
  ["xml.textBytes", xml.textBytes, (n: number) => bytes.encode("<r>" + "x".repeat(n) + "</r>")],
  ["xml.tokensPerFile", xml.tokensPerFile, (n: number) => bytes.encode("<r/>" + "<!---->".repeat(n - 1))],
  ["file.bytes", file.bytes, paddedFile],
] as const;

describe("codec-bounds on hand-built XML", () => {
  it.each(cases)("%s accepts at its limit and refuses one over by name", (path, limit, fixture) => {
    const code = READ_LIMITS.find((entry) => entry.name === path)!.code;
    expect(readXml(fixture(limit)).status).toBe("ok");
    expect(readXml(fixture(limit + 1))).toMatchObject({
      status: "refused",
      diagnostics: [{ kind: "refused", code, path }],
    });
  });

  it("charges contiguous text even through CDATA and comments", () => {
    const first = "x".repeat(xml.textBytes - 1);
    expect(readXml(bytes.encode(`<r>${first}<!----><![CDATA[y]]></r>`)).status).toBe("ok");
    expect(readXml(bytes.encode(`<r>${first}<!----><![CDATA[yz]]></r>`))).toMatchObject({
      status: "refused",
      diagnostics: [{ code: "codec-read-too-large", path: "xml.textBytes" }],
    });
  });
});
