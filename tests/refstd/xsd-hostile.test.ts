import { describe, expect, it } from "vitest";
import { flattenClosure } from "../../src/refstd/xsd-flatten.js";
import { loadClosure, type SchemaClosure, type SchemaDocument, type XsdResult } from "../../src/refstd/xsd-load.js";
import { schemaRecords } from "../../src/refstd/xsd-records.js";

const V = "urn:example:schema-vocab";
const NS = "urn:example:std-a";
const enc = (text: string) => new TextEncoder().encode(text);
const rootOf = (body: string): SchemaDocument => ({
  href: "root.xsd",
  bytes: enc(`<schema xmlns="${V}" targetNamespace="${NS}">${body}</schema>`),
});
const codeOf = (res: XsdResult<unknown>): string | undefined => (res.ok ? undefined : res.code);

function flatten(body: string): XsdResult<unknown> {
  const loaded = loadClosure({ root: "root.xsd", documents: [rootOf(body)], pins: [] });
  return loaded.ok ? flattenClosure(loaded.value) : loaded;
}

function chain(count: number): string {
  const parts: string[] = [];
  for (let index = 0; index < count; index++) {
    const body = index === count - 1 ? `<element name="leaf" type="token"/>` : `<group ref="g${index + 1}"/>`;
    parts.push(`<group name="g${index}"><sequence>${body}</sequence></group>`);
  }
  return parts.join("");
}

function fanOut(levels: number): string {
  const parts: string[] = [];
  for (let index = 0; index < levels; index++) {
    const body = index === levels - 1 ? `<element name="leaf" type="token"/>` : `<group ref="g${index + 1}"/><group ref="g${index + 1}"/>`;
    parts.push(`<group name="g${index}"><sequence>${body}</sequence></group>`);
  }
  return parts.join("");
}

describe("refstd N5b hostile inputs (fix r1)", () => {
  it("refuses a schema-level construct that only exists on Object.prototype", () => {
    for (const name of ["constructor", "toString", "__proto__"]) {
      const body = `<${name} name="X"/>`;
      expect(() => flatten(body), name).not.toThrow();
      expect(codeOf(flatten(body)), name).toBe("refstd-xsd-unsupported");
    }
  });

  it("ends a deep acyclic chain of sibling-defined groups with a coded refusal", () => {
    const body = `<complexType name="T"><sequence><group ref="g0"/></sequence></complexType>${chain(200)}`;
    expect(() => flatten(body)).not.toThrow();
    expect(codeOf(flatten(body))).toBe("refstd-xsd-too-deep");
  });

  it("ends an exponential fan-out of group references with a coded refusal", () => {
    const body = `<complexType name="T"><sequence><group ref="g0"/></sequence></complexType>${fanOut(15)}`;
    expect(codeOf(flatten(body))).toBe("refstd-xsd-budget");
  });

  it("ends deep acyclic chains of simple types and of derivations with a coded refusal", () => {
    const simple: string[] = [];
    const complex: string[] = [];
    for (let index = 0; index < 200; index++) {
      simple.push(index === 0 ? `<simpleType name="s0"><restriction base="token"/></simpleType>` : `<simpleType name="s${index}"><restriction base="s${index - 1}"/></simpleType>`);
      complex.push(index === 0 ? `<complexType name="c0"><sequence><element name="x0" type="token"/></sequence></complexType>` : `<complexType name="c${index}"><complexContent><extension base="c${index - 1}"><sequence/></extension></complexContent></complexType>`);
    }
    expect(codeOf(flatten(simple.join("")))).toBe("refstd-xsd-too-deep");
    expect(codeOf(flatten(complex.join("")))).toBe("refstd-xsd-too-deep");
  });

  it("ends a record flood at the record ceiling instead of signing it", () => {
    const globals = Array.from({ length: 20_001 }, (_, index) => ({
      owner: `E{${NS}}g${index}`, kind: "element" as const, name: `{${NS}}g${index}`,
      type: "token", nillable: false, default: null, fixed: null, body: null,
    }));
    expect(codeOf(schemaRecords({ types: [], globals, namespaces: [NS] }))).toBe("refstd-xsd-budget");
  });

  it("refuses the occurrence forms Number() would read as a count, and canonicalises the others", () => {
    const refused = [`minOccurs=""`, `maxOccurs="0x10"`, `minOccurs="1e2" maxOccurs="unbounded"`, `minOccurs=" 1"`, `maxOccurs="1 "`, `maxOccurs="0.0"`, `minOccurs="-1"`];
    for (const attributes of refused) {
      const body = `<complexType name="T"><sequence><element name="a" type="token" ${attributes}/></sequence></complexType>`;
      expect(codeOf(flatten(body)), attributes).toBe("refstd-xsd-invalid");
    }
    const plain = flatten(`<complexType name="T"><sequence><element name="a" type="token" minOccurs="0" maxOccurs="2"/></sequence></complexType>`);
    const padded = flatten(`<complexType name="T"><sequence><element name="a" type="token" minOccurs="00" maxOccurs="+2"/></sequence></complexType>`);
    expect(padded).toEqual(plain);
  });

  it("refuses a nested or hostile input at the public entries instead of throwing", () => {
    const empty = { root: "root.xsd", documents: [], namespaces: [] };
    expect(() => flattenClosure({ ...empty, documents: [null] } as unknown as SchemaClosure)).not.toThrow();
    expect(codeOf(flattenClosure({ ...empty, documents: [null] } as unknown as SchemaClosure))).toBe("refstd-xsd-invalid");
    expect(codeOf(flattenClosure({ ...empty, namespaces: 1 } as unknown as SchemaClosure))).toBe("refstd-xsd-invalid");
    const loaded = loadClosure({ root: "root.xsd", documents: [rootOf("")], pins: [] });
    if (!loaded.ok) throw new Error(loaded.message);
    const namespaces = [NS];
    const copied = flattenClosure({ root: "root.xsd", documents: loaded.value.documents, namespaces });
    expect(copied.ok).toBe(true);
    if (copied.ok) {
      expect(copied.value.namespaces).toEqual([NS]);
      expect(copied.value.namespaces).not.toBe(namespaces);
    }
    const hostile = new Proxy({}, { ownKeys() { throw new Error("no listing"); } }) as never;
    expect(codeOf(schemaRecords({ types: [hostile], globals: [], namespaces: [] }))).toBe("refstd-xsd-invalid");
    expect(() => schemaRecords({ types: [null as never], globals: [], namespaces: [] })).not.toThrow();
    expect(codeOf(schemaRecords({ types: [null as never], globals: [], namespaces: [] }))).toBe("refstd-xsd-invalid");
    const swapped = { owner: `T{${NS}}X`, content: "simple", datatype: "token", root: null, attributes: [], get enumValues(): never { throw new Error("no read"); } };
    expect(() => schemaRecords({ types: [swapped], globals: [], namespaces: [] })).not.toThrow();
    expect(codeOf(schemaRecords({ types: [swapped], globals: [], namespaces: [] }))).toBe("refstd-xsd-invalid");
    const trapped = { get use(): never { throw new Error("no read"); } };
    const typed = { owner: `T{${NS}}X`, content: "empty", datatype: "", root: null, attributes: [trapped], enumValues: [] };
    expect(codeOf(schemaRecords({ types: [typed], globals: [], namespaces: [] }))).toBe("refstd-xsd-invalid");
  });
});
