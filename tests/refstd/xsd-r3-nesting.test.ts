import { describe, expect, it } from "vitest";
import { flattenClosure } from "../../src/refstd/xsd-flatten.js";
import { loadClosure, type SchemaClosure, type SchemaDocument, type XsdResult } from "../../src/refstd/xsd-load.js";
import { schemaRecords } from "../../src/refstd/xsd-records.js";

const V = "urn:example:schema-vocab";
const NS = "urn:example:std-a";
const enc = (text: string) => new TextEncoder().encode(text);
const codeOf = (res: XsdResult<unknown>): string | undefined => (res.ok ? undefined : res.code);

/** A closure whose document element was assembled by hand, never read from bytes. */
function handBuilt(element: unknown): SchemaClosure {
  const document = { href: "root.xsd", sha256: "", targetNamespace: NS, element };
  return { root: "root.xsd", documents: [document as never], namespaces: [NS] };
}

/** A flat schema holding one caller-built type entry. */
function oneType(entry: unknown): XsdResult<unknown> {
  return schemaRecords({ types: [entry as never], globals: [], namespaces: [NS] });
}

const SHELL = { owner: `T{${NS}}X`, content: "empty", datatype: "", root: null, attributes: [], enumValues: [] };
const PARTICLE = { kind: "compositor", model: "sequence", min: 1, max: 1, children: [] };
const ELEMENT = { kind: "element", name: "a", min: 1, max: 1, type: "token", nillable: false, default: null, fixed: null, body: null };
const SIMPLE = { content: "simple", datatype: "token", root: null, attributes: [], enumValues: [] };
const ATTRIBUTE = { name: `{${NS}}a`, use: "optional", type: "token", default: null, fixed: null, body: null };

describe("refstd N5b nested intake (fix r3)", () => {
  it("r3_refuses a closure element that is not a parsed schema, without throwing", () => {
    const shapes: readonly unknown[] = [
      { children: [] },
      { name: "schema", namespaceURI: V, children: [1] },
      { name: "schema", namespaceURI: V, attributes: "none", children: [] },
      { name: 1, namespaceURI: V, attributes: [], children: [] },
      { name: "schema", namespaceURI: V, attributes: [{ name: 2, value: "", namespaceURI: null }], children: [] },
      { name: "schema", namespaceURI: V, attributes: [], children: [{ name: "complexType", namespaceURI: V, attributes: [], children: [] }] },
      { name: "notASchema", namespaceURI: V, attributes: [], children: [] },
      { name: "schema", namespaceURI: "urn:example:other", attributes: [], children: [] },
      { name: "schema", namespaceURI: V, attributes: [{ name: "targetNamespace", value: `${NS}-elsewhere`, namespaceURI: null }], children: [] },
    ];
    for (const element of shapes) expect(() => flattenClosure(handBuilt(element)), JSON.stringify(element)).not.toThrow();
    expect(shapes.map((element) => codeOf(flattenClosure(handBuilt(element))))).toEqual(shapes.map(() => "refstd-xsd-invalid"));
  });

  it("r3_accepts the tree the bounded reader produced and keeps its own copy", () => {
    const bytes = enc(`<schema xmlns="${V}" targetNamespace="${NS}"><complexType name="T"><sequence><element name="a" type="token"/></sequence></complexType></schema>`);
    const document: SchemaDocument = { href: "root.xsd", bytes };
    const loaded = loadClosure({ root: "root.xsd", documents: [document], pins: [] });
    if (!loaded.ok) throw new Error(loaded.message);
    const namespaces = [NS];
    const res = flattenClosure({ root: "root.xsd", documents: loaded.value.documents, namespaces });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.namespaces).not.toBe(namespaces);
    expect(res.value.types.map((type) => type.owner)).toEqual([`T{${NS}}T`]);
  });

  it("r3_refuses a flat type whose nested fields are not a body, without throwing", () => {
    const shapes: readonly unknown[] = [
      { ...SHELL, enumValues: [1] },
      { ...SHELL, attributes: "none" },
      { ...SHELL, root: { kind: "compositor" } },
      { ...SHELL, content: "element-only", root: { ...PARTICLE, model: "parallel" } },
      { ...SHELL, content: "element-only", root: { ...ELEMENT, default: 7 } },
      { ...SHELL, content: "element-only", root: { ...PARTICLE, children: [{ ...ELEMENT, nillable: "yes" }] } },
      { ...SHELL, content: "element-only", root: PARTICLE, attributes: [{ name: `{${NS}}a`, use: "optional", type: "token", default: 1, fixed: null, body: null }] },
      { ...SHELL, content: "element-only", root: PARTICLE, attributes: [{ name: `{${NS}}a`, use: "sometimes", type: "token", default: null, fixed: null, body: null }] },
      { ...SHELL, content: "element-only", root: { ...ELEMENT, body: { content: "simple", datatype: 1, root: null, attributes: [], enumValues: [] } } },
      { ...SHELL, content: "element-only", root: { ...ELEMENT, body: { ...SIMPLE, [Symbol("extra")]: 1 } } },
      { ...SHELL, content: "element-only", root: { ...ELEMENT, body: { ...SIMPLE, a: 1, b: 2, c: 3, d: 4, e: 5, f: 6, g: 7, h: 8 } } },
      { ...SHELL, content: "element-only", root: PARTICLE, attributes: [{ ...ATTRIBUTE, [Symbol("extra")]: 1 }] },
    ];
    for (const shape of shapes) expect(() => oneType(shape), JSON.stringify(shape)).not.toThrow();
    expect(shapes.map((shape) => codeOf(oneType(shape)))).toEqual(shapes.map(() => "refstd-xsd-invalid"));
  });

  it("r3_refuses a flat global whose nested fields are not a declaration", () => {
    const shell = { owner: `E{${NS}}g`, kind: "element", name: `{${NS}}g`, type: "token", nillable: false, default: null, fixed: null, body: null };
    const shapes: readonly unknown[] = [
      { ...shell, nillable: "yes" },
      { ...shell, body: { ...SIMPLE, [Symbol("extra")]: 1 } },
      { ...shell, body: { content: "empty", datatype: "", root: { kind: "element" }, attributes: [], enumValues: [] } },
      { ...shell, body: { content: "element-only", datatype: "", root: PARTICLE, attributes: [], enumValues: ["a", 2] } },
    ];
    const res = (shape: unknown): XsdResult<unknown> => schemaRecords({ types: [], globals: [shape as never], namespaces: [NS] });
    for (const shape of shapes) expect(() => res(shape), JSON.stringify(shape)).not.toThrow();
    expect(shapes.map((shape) => codeOf(res(shape)))).toEqual(shapes.map(() => "refstd-xsd-invalid"));
  });

  it("r3_accepts a well-formed hand-built type and global", () => {
    const type = { ...SHELL, content: "element-only", root: { ...PARTICLE, children: [ELEMENT] } };
    expect(codeOf(oneType(type))).toBeUndefined();
    const global = { owner: `E{${NS}}g`, kind: "element", name: `{${NS}}g`, type: "token", nillable: false, default: null, fixed: null, body: null };
    expect(codeOf(schemaRecords({ types: [], globals: [global as never], namespaces: [NS] }))).toBeUndefined();
  });
});
