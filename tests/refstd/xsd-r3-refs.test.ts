import { describe, expect, it } from "vitest";
import { flattenClosure } from "../../src/refstd/xsd-flatten.js";
import { loadClosure, type SchemaDocument, type XsdResult } from "../../src/refstd/xsd-load.js";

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

const GROUP = `<group name="G"><sequence><element name="a" type="token"/></sequence></group>`;
const ATTRIBUTE_GROUP = `<attributeGroup name="G"><attribute name="a" type="token"/></attributeGroup>`;

describe("refstd N5b reference forms (fix r3)", () => {
  it("r3_refuses a child on a group reference instead of discarding it", () => {
    const body = `${GROUP}<complexType name="T"><sequence><group ref="G"><any/></group></sequence></complexType>`;
    expect(() => flatten(body)).not.toThrow();
    expect(codeOf(flatten(body))).toBe("refstd-xsd-invalid");
  });

  it("r3_refuses a child on an attributeGroup reference instead of discarding it", () => {
    const body = `${ATTRIBUTE_GROUP}<complexType name="T"><attributeGroup ref="G"><attribute name="b" type="token"/></attributeGroup></complexType>`;
    expect(() => flatten(body)).not.toThrow();
    expect(codeOf(flatten(body))).toBe("refstd-xsd-invalid");
  });

  it("r3_refuses an attribute the reference form does not carry", () => {
    const group = `<group name="G"><sequence/></group><complexType name="T"><sequence><group ref="G" name="H"/></sequence></complexType>`;
    expect(codeOf(flatten(group))).toBe("refstd-xsd-unsupported");
    const attributeGroup = `${ATTRIBUTE_GROUP}<complexType name="T"><attributeGroup ref="G" use="required"/></complexType>`;
    expect(codeOf(flatten(attributeGroup))).toBe("refstd-xsd-unsupported");
  });

  it("r3_refuses an attribute no form of the subset names", () => {
    const cases: readonly string[] = [
      `<element name="g" type="token"/><complexType name="T"><sequence><element ref="g" bogus="1"/></sequence></complexType>`,
      `<attribute name="a" type="token"/><complexType name="T"><attribute ref="a" bogus="1"/></complexType>`,
      `<complexType name="T"><sequence bogus="1"/></complexType>`,
      `<group name="G" bogus="1"><sequence/></group><complexType name="T"><sequence><element name="a" type="token"/></sequence></complexType>`,
      `<complexType name="B"><sequence/></complexType><complexType name="T"><complexContent><extension base="B" bogus="1"><sequence/></extension></complexContent></complexType>`,
    ];
    expect(cases.map((body) => codeOf(flatten(body)))).toEqual(cases.map(() => "refstd-xsd-unsupported"));
  });

  it("r3_requires a compositor body even on a group no type cites", () => {
    const body = `<group name="G"><group ref="H"/></group><group name="H"><sequence/></group><complexType name="T"><sequence><element name="a" type="token"/></sequence></complexType>`;
    expect(() => flatten(body)).not.toThrow();
    expect(codeOf(flatten(body))).toBe("refstd-xsd-invalid");
  });
});
