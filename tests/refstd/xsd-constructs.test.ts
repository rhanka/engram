import { describe, expect, it } from "vitest";
import { flattenClosure } from "../../src/refstd/xsd-flatten.js";
import { loadClosure, type SchemaDocument, type XsdResult } from "../../src/refstd/xsd-load.js";
import { readRecords, schemaRecords, type XsdRecordSet } from "../../src/refstd/xsd-records.js";
import type { FlatSchema, FlatType } from "../../src/refstd/xsd-flat.js";

const V = "urn:example:schema-vocab";
const NS = "urn:example:std-a";
const enc = (text: string) => new TextEncoder().encode(text);
const rootOf = (body: string): SchemaDocument => ({
  href: "root.xsd",
  bytes: enc(`<schema xmlns="${V}" targetNamespace="${NS}">${body}</schema>`),
});
const codeOf = (res: XsdResult<unknown>): string | undefined => (res.ok ? undefined : res.code);

function records(body: string): XsdResult<XsdRecordSet> {
  return readRecords({ root: "root.xsd", documents: [rootOf(body)], pins: [] });
}

function flatten(body: string): XsdResult<unknown> {
  const loaded = loadClosure({ root: "root.xsd", documents: [rootOf(body)], pins: [] });
  return loaded.ok ? flattenClosure(loaded.value) : loaded;
}

function mustRecords(body: string): XsdRecordSet {
  const res = records(body);
  if (!res.ok) throw new Error(`${res.code}: ${res.message}`);
  return res.value;
}

function datatypeOf(body: string, name = "T"): string {
  const owner = `T{${NS}}${name}`;
  const record = mustRecords(body).records.find((entry) => entry.path === owner);
  if (record === undefined || record.kind !== "type") throw new Error(`no type record ${owner}`);
  return record.datatype;
}

const shapeOf = (set: XsdRecordSet): string[] =>
  set.records.map((record) =>
    record.kind === "compositor" ? `compositor ${record.path} ${record.model}` : `${record.kind} ${record.path}`,
  );

describe("refstd N5b construct validation (fix r1)", () => {
  it("refuses a construct inside a group or attributeGroup that no type cites", () => {
    const group = `<group name="G"><sequence><any/></sequence></group><complexType name="T"><sequence><element name="a" type="token"/></sequence></complexType>`;
    expect(codeOf(flatten(group))).toBe("refstd-xsd-unsupported");
    const attributeGroup = `<attributeGroup name="AG"><anyAttribute/></attributeGroup><complexType name="T"><sequence><element name="a" type="token"/></sequence></complexType>`;
    expect(codeOf(flatten(attributeGroup))).toBe("refstd-xsd-unsupported");
  });

  it("refuses mixed content on a type and on its content declaration", () => {
    const mixed = `<complexType name="T" mixed="true"><sequence><element name="a" type="token"/></sequence></complexType>`;
    expect(codeOf(flatten(mixed))).toBe("refstd-xsd-unsupported");
    const content = `<complexType name="B"><sequence><element name="a" type="token"/></sequence></complexType><complexType name="T"><complexContent mixed="true"><extension base="B"><sequence><element name="b" type="token"/></sequence></extension></complexContent></complexType>`;
    expect(codeOf(flatten(content))).toBe("refstd-xsd-unsupported");
  });

  it("refuses an attribute reference that carries a type of its own", () => {
    const named = `<attribute name="g" type="token"/><complexType name="T"><attribute ref="g" use="required" type="token"/></complexType>`;
    expect(codeOf(flatten(named))).toBe("refstd-xsd-invalid");
    const inline = `<attribute name="g" type="token"/><complexType name="T"><attribute ref="g"><simpleType><restriction base="token"/></simpleType></attribute></complexType>`;
    expect(codeOf(flatten(inline))).toBe("refstd-xsd-invalid");
  });

  it("keeps every repeated pattern, one group per step, and escapes the delimiters", () => {
    const repeated = `<simpleType name="T"><restriction base="token"><pattern value="a|b"/><pattern value="c&amp;d"/></restriction></simpleType>`;
    expect(datatypeOf(repeated)).toBe("token|pattern@1=a\\|b+c\\&d");
    const pair = `<simpleType name="T"><restriction base="token"><pattern value="a"/><pattern value="b"/></restriction></simpleType>`;
    const single = `<simpleType name="T"><restriction base="token"><pattern value="a&amp;b"/></restriction></simpleType>`;
    const joined = `<simpleType name="T"><restriction base="token"><pattern value="a+b"/></restriction></simpleType>`;
    expect(datatypeOf(pair)).toBe("token|pattern@1=a+b");
    expect(datatypeOf(single)).toBe("token|pattern@1=a\\&b");
    expect(datatypeOf(joined)).toBe("token|pattern@1=a\\+b");
    expect(datatypeOf(single)).not.toBe(datatypeOf(pair));
    expect(datatypeOf(joined)).not.toBe(datatypeOf(pair));
    const doubled = `<simpleType name="T"><restriction base="token"><pattern value="a"/><pattern value="a"/></restriction></simpleType>`;
    expect(datatypeOf(doubled)).toBe("token|pattern@1=a");
    const outer = `<simpleType name="B"><restriction base="token"><pattern value="a"/></restriction></simpleType><simpleType name="T"><restriction base="B"><pattern value="b"/></restriction></simpleType>`;
    expect(datatypeOf(outer)).toBe("token|pattern@1=a&pattern@2=b");
    expect(datatypeOf(outer)).not.toBe(datatypeOf(pair));
  });

  it("refuses one single-valued facet declared twice in a step", () => {
    const twice = `<simpleType name="T"><restriction base="token"><maxLength value="8"/><maxLength value="4"/></restriction></simpleType>`;
    expect(codeOf(records(twice))).toBe("refstd-xsd-invalid");
    const nested = `<simpleType name="B"><restriction base="token"><maxLength value="8"/></restriction></simpleType><simpleType name="T"><restriction base="B"><maxLength value="4"/></restriction></simpleType>`;
    expect(datatypeOf(nested)).toBe("token|maxLength=4");
    const innermost = `<simpleType name="B"><restriction base="token"><enumeration value="a"/><enumeration value="b"/></restriction></simpleType><simpleType name="T"><restriction base="B"><enumeration value="c"/></restriction></simpleType>`;
    expect(datatypeOf(innermost)).toBe("token|enumeration=c");
  });

  it("emits exactly the compositor model, group and attribute references the schema declares", () => {
    const body = `
<element name="g" type="token"/>
<attribute name="code" type="token"/>
<group name="G"><choice><element name="p" type="token"/><element name="q" type="token"/></choice></group>
<attributeGroup name="AG"><attribute name="lang" type="language"/></attributeGroup>
<complexType name="T"><all><element name="one" type="token"/></all><attribute ref="code" use="required"/><attributeGroup ref="AG"/></complexType>
<complexType name="U"><sequence><group ref="G"/><element ref="g"/></sequence></complexType>`;
    const set = mustRecords(body);
    expect(shapeOf(set)).toEqual([
      `attribute A{${NS}}code`,
      `element E{${NS}}g`,
      `type T{${NS}}T`,
      `compositor T{${NS}}T/1 all`,
      `element T{${NS}}T/1/1`,
      `attribute T{${NS}}T/@{${NS}}code`,
      `attribute T{${NS}}T/@{${NS}}lang`,
      `type T{${NS}}U`,
      `compositor T{${NS}}U/1 sequence`,
      `compositor T{${NS}}U/1/1 choice`,
      `element T{${NS}}U/1/1/1`,
      `element T{${NS}}U/1/1/2`,
      `element T{${NS}}U/1/2`,
    ]);
    expect(set.records.find((record) => record.path === `T{${NS}}T/@{${NS}}code`)).toMatchObject({
      use: "required",
      type: "token",
    });
    expect(set.records.find((record) => record.path === `T{${NS}}U/1/2`)).toMatchObject({ name: `{${NS}}g`, type: "token" });
  });

  it("hands a hand-built flat schema to the N5a content model instead of signing it", () => {
    const attribute = { name: `{${NS}}a`, use: "optional" as const, type: "token", default: null, fixed: null, body: null };
    const type: FlatType = { owner: `T{${NS}}X`, content: "simple", datatype: "token", root: null, attributes: [attribute], enumValues: [] };
    const rejected: FlatSchema = { types: [type], globals: [], namespaces: [NS] };
    expect(codeOf(schemaRecords(rejected))).toBe("refstd-grammar-invalid");
    const clean: FlatSchema = { types: [{ ...type, attributes: [] }], globals: [], namespaces: [NS] };
    expect(codeOf(schemaRecords(clean))).toBeUndefined();
  });
});
