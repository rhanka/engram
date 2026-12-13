import { describe, expect, it } from "vitest";
import { XmlNameTable } from "../../src/diagram-pivot/xml-intern.js";
import { NamespaceBindings, resolveElement } from "../../src/diagram-pivot/xml-namespaces.js";
import type { XmlElement } from "../../src/diagram-pivot/xml-read.js";
import { readXml } from "../../src/diagram-pivot/xml-read.js";

const encoder = new TextEncoder();
const XMLNS = "http://www.w3.org/2000/xmlns/";

function root(xml: string): XmlElement {
  const result = readXml(encoder.encode(xml));
  if (result.status !== "ok") throw new Error(JSON.stringify(result));
  return result.root;
}

function element(node: XmlElement, index: number): XmlElement {
  const child = node.children[index];
  if (typeof child === "string") throw new Error(`expected an element at ${index}`);
  return child;
}

describe("xml names: one id per distinct namespace URI", () => {
  it("gives a URI one stable id and holds one entry per URI", () => {
    const table = new XmlNameTable();
    expect(table.idOf("urn:a")).toBe(0);
    expect(table.idOf("urn:b")).toBe(1);
    expect(table.idOf("urn:a")).toBe(0);
    expect(table.idOf(null)).toBe(-1);
    expect(table.size).toBe(2);
  });

  it("keeps many attributes under one very long URI at a constant table size", () => {
    const long = "urn:" + "n".repeat(64 * 1024);
    const table = new XmlNameTable();
    const namespace = new NamespaceBindings();
    const raw = [
      { name: "xmlns:p", value: long },
      ...Array.from({ length: 250 }, (_, i) => ({ name: `p:a${i}`, value: "v" })),
    ];
    namespace.open(raw);
    const resolved = resolveElement("r", raw, namespace, table).attributes;
    expect(resolved).toHaveLength(251);
    expect(resolved.slice(1).every((attribute) => attribute.namespaceURI === long)).toBe(true);
    // One id for the declaration namespace, one for the long URI: 250 attributes
    // add no entry, so no key carries the URI per attribute.
    expect(table.size).toBe(2);
    namespace.close();
    expect(namespace.size).toBe(0);
  });

  it("grows by one table entry per distinct URI, never per attribute", () => {
    const table = new XmlNameTable();
    const namespace = new NamespaceBindings();
    for (let index = 0; index < 250; index++) {
      const raw = [{ name: "xmlns:p", value: `urn:${index}` }, { name: "p:a", value: "v" }];
      namespace.open(raw);
      resolveElement("r", raw, namespace, table);
      namespace.close();
    }
    expect(table.size).toBe(251);
    expect(namespace.size).toBe(0);
    expect(table.idOf(XMLNS)).toBe(0);
  });

  it("refuses an unbalanced namespace scope", () => {
    expect(() => new NamespaceBindings().close()).toThrow();
  });

  it("holds only the live bindings of the open path and drops them on close", () => {
    const namespace = new NamespaceBindings();
    namespace.open(Array.from({ length: 250 }, (_, i) => ({ name: `xmlns:p${i}`, value: `urn:${i}` })));
    expect(namespace.size).toBe(250);
    for (let depth = 0; depth < 64; depth++) namespace.open([{ name: `xmlns:q${depth}`, value: `urn:q${depth}` }]);
    expect(namespace.size).toBe(314);
    for (let depth = 0; depth < 64; depth++) namespace.close();
    expect(namespace.size).toBe(250);
    namespace.close();
    expect(namespace.size).toBe(0);
  });

  it("reads many attributes under one very long namespace URI", () => {
    const long = "urn:" + "x".repeat(64 * 1024);
    const attributes = Array.from({ length: 250 }, (_, i) => ` p:a${i}="v"`).join("");
    const result = readXml(encoder.encode(`<r xmlns:p="${long}"${attributes}/>`));
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.root.attributes).toHaveLength(251);
    expect(new Set(result.root.attributes.slice(1).map((attribute) => attribute.namespaceURI))).toEqual(new Set([long]));
  });
});

describe("xml names: inherited and redeclared bindings", () => {
  it("inherits a prefix down the tree and honours a redeclaration at its scope", () => {
    const tree = root('<a xmlns:p="urn:one"><b><c p:x="1"><d xmlns:p="urn:two" p:x="2"/></c></b></a>');
    const c = element(element(tree, 0), 0);
    expect(c.attributes[0]?.namespaceURI).toBe("urn:one");
    expect(element(c, 0).attributes[1]?.namespaceURI).toBe("urn:two");
  });

  it("resolves siblings from the shared in-scope bindings", () => {
    const tree = root('<r xmlns:p="urn:1"><a p:x="1"/><b><c p:x="2"/></b><a xmlns:p="urn:2" p:x="3"/></r>');
    expect(element(tree, 0).attributes[0]?.namespaceURI).toBe("urn:1");
    expect(element(element(tree, 1), 0).attributes[0]?.namespaceURI).toBe("urn:1");
    expect(element(tree, 2).attributes[1]?.namespaceURI).toBe("urn:2");
  });

  it("inherits the default namespace for elements only and honours its undeclaration", () => {
    const tree = root('<a xmlns="urn:d"><b><c xmlns=""><d/></c></b></a>');
    const b = element(tree, 0);
    expect(b.namespaceURI).toBe("urn:d");
    expect(element(b, 0).namespaceURI).toBeNull();
    expect(element(element(b, 0), 0).namespaceURI).toBeNull();
    expect(tree.attributes[0]?.namespaceURI).toBe(XMLNS);
  });

  it("resolves an inherited prefix at the depth limit", () => {
    const tree = root(`<a xmlns:p="urn:p">${"<b>".repeat(62)}<c p:x="1"/>${"</b>".repeat(62)}</a>`);
    let deepest = tree;
    for (let index = 0; index < 63; index++) deepest = element(deepest, 0);
    expect(deepest.name).toBe("c");
    expect(deepest.attributes[0]?.namespaceURI).toBe("urn:p");
  });

  it("refuses an unbound prefix on an element or an attribute", () => {
    for (const xml of ["<p:r/>", "<r p:a='1'/>", "<r><s><p:t/></s></r>"]) {
      expect(readXml(encoder.encode(xml))).toMatchObject({
        status: "refused",
        diagnostics: [{ code: "codec-read-malformed" }],
      });
    }
  });
});
