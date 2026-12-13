import { describe, expect, it } from "vitest";
import { READ_BOUNDS } from "../../src/diagram-pivot/bounds.js";
import type { XmlElement } from "../../src/diagram-pivot/xml-read.js";
import { readXml } from "../../src/diagram-pivot/xml-read.js";
import { writeXml } from "../../src/diagram-pivot/xml-write.js";

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const { xml } = READ_BOUNDS;

function nested(depth: number): Record<string, unknown> {
  let node: Record<string, unknown> = { name: "e", namespaceURI: null, attributes: [], children: [] };
  for (let level = 1; level < depth; level++) {
    node = { name: "e", namespaceURI: null, attributes: [], children: [node] };
  }
  return node;
}

function element(name: string, attributes: unknown[], children: unknown[]): Record<string, unknown> {
  return { name, namespaceURI: null, attributes, children };
}

function written(value: unknown): string {
  const result = writeXml(value);
  if (result.status !== "ok") throw new Error(JSON.stringify(result));
  return decoder.decode(result.bytes);
}

describe("xml writer: escape expansion", () => {
  it("charges the escaped length of an attribute value", () => {
    const atLimit = "&".repeat(Math.floor(xml.attributeBytes / 5));
    const tree = element("r", [{ name: "a", value: atLimit, namespaceURI: null }], []);
    expect(writeXml(tree).status).toBe("ok");
    const over = element("r", [{ name: "a", value: `${atLimit}&`, namespaceURI: null }], []);
    expect(writeXml(over)).toMatchObject({
      status: "refused",
      diagnostics: [{ code: "codec-read-too-large", path: "xml.attributeBytes" }],
    });
  });

  it("escapes markup and control characters and reads them back", () => {
    const source = '<r a="&amp;&quot;&lt;&gt;&#9;&#10;&#13;">&amp;&lt;&gt;&quot;&#9;&#10;&#13;</r>';
    const tree = readXml(encoder.encode(source));
    if (tree.status !== "ok") throw new Error(JSON.stringify(tree));
    expect(written(tree.root)).toBe(source);
    expect(readXml(encoder.encode(written(tree.root)))).toEqual({ status: "ok", root: tree.root, advisories: [] });
  });
});

describe("xml writer: bound and closed result", () => {
  it("writes at the depth bound and refuses one deeper", () => {
    expect(writeXml(nested(xml.depth)).status).toBe("ok");
    expect(writeXml(nested(xml.depth + 1))).toMatchObject({
      status: "refused",
      diagnostics: [{ code: "codec-read-too-deep", path: "xml.depth" }],
    });
  });

  it("refuses a cyclic tree instead of overflowing the stack", () => {
    const node: Record<string, unknown> = element("e", [], []);
    (node.children as unknown[]).push(node);
    expect(writeXml(node)).toMatchObject({
      status: "refused",
      diagnostics: [{ code: "codec-read-too-deep", path: "xml.depth" }],
    });
  });

  it("converts an unexpected failure into a closed refusal", () => {
    const hostile = {
      name: "r",
      namespaceURI: null,
      attributes: [],
      get children(): unknown {
        throw new Error("unexpected writer failure");
      },
    };
    expect(writeXml(hostile)).toMatchObject({
      status: "refused",
      diagnostics: [{ code: "codec-read-malformed" }],
    });
    expect(() => writeXml(hostile)).not.toThrow();
  });

  it("bounds attributes by the declared length, never by an iterator", () => {
    const list = [
      { name: "a", value: "1", namespaceURI: null },
      { name: "b", value: "2", namespaceURI: null },
    ];
    const items = [...list];
    const decorated = Object.assign(list, {
      [Symbol.iterator]: function* () {
        yield* items;
        yield { name: "c", value: "3", namespaceURI: null };
        yield { name: "d", value: "4", namespaceURI: null };
      },
    });
    expect(written(element("r", decorated, []))).toBe('<r a="1" b="2"/>');
  });

  it("keeps the read tree shape when the writer refuses", () => {    const tree = readXml(encoder.encode("<r/>"));
    if (tree.status !== "ok") throw new Error(JSON.stringify(tree));
    const broken: XmlElement = { ...tree.root, name: "r><evil" };
    expect(writeXml(broken)).toMatchObject({ status: "refused", diagnostics: [{ code: "codec-read-malformed" }] });
  });
});
