import { describe, expect, it } from "vitest";
import { contentModel } from "../../src/refstd/grammar.js";
import { readRecords, type XsdRecordSet } from "../../src/refstd/xsd-records.js";
import { digestOf, type SchemaDocument, type XsdResult } from "../../src/refstd/xsd-load.js";

const V = "urn:example:schema-vocab";
const NS = "urn:example:std-a";
const enc = (text: string) => new TextEncoder().encode(text);
const rootOf = (body: string, ns: string = NS): SchemaDocument => ({
  href: "root.xsd",
  bytes: enc(`<schema xmlns="${V}" targetNamespace="${ns}">${body}</schema>`),
});
const codeOf = (res: XsdResult<unknown>): string | undefined => (res.ok ? undefined : res.code);

function recordsOf(body: string): XsdResult<XsdRecordSet> {
  return readRecords({ root: "root.xsd", documents: [rootOf(body)], pins: [] });
}

function mustRecords(body: string): XsdRecordSet {
  const res = recordsOf(body);
  expect(res.ok).toBe(true);
  if (!res.ok) throw new Error(res.message);
  return res.value;
}

const ORDER = `
<element name="order" type="Order"/>
<attribute name="code" type="token"/>
<complexType name="Order">
  <sequence>
    <element name="id" type="token"/>
    <element name="party">
      <complexType><attribute name="role" type="token" default="primary"/></complexType>
    </element>
  </sequence>
  <attribute name="version" type="token" use="required"/>
</complexType>
<simpleType name="Party"><restriction base="token">
  <enumeration value="a"/><enumeration value="b"/>
</restriction></simpleType>`;

describe("refstd N5b xsd-records records and refusals (RED)", () => {
  it("writes one record per node under the owners, particle steps, attributes and enum values", () => {
    const set = mustRecords(ORDER);
    expect(set.records.map((record) => `${record.kind} ${record.path}`)).toEqual([
      `attribute A{${NS}}code`,
      `element E{${NS}}order`,
      `type T{${NS}}Order`,
      `compositor T{${NS}}Order/1`,
      `element T{${NS}}Order/1/1`,
      `element T{${NS}}Order/1/2`,
      `type T{${NS}}Order/1/2/type`,
      `attribute T{${NS}}Order/1/2/type/@{${NS}}role`,
      `attribute T{${NS}}Order/@{${NS}}version`,
      `type T{${NS}}Party`,
      `enum-value T{${NS}}Party/#1`,
      `enum-value T{${NS}}Party/#2`,
    ]);
    const party = set.records.find((record) => record.path === `T{${NS}}Order/1/2`);
    expect(party).toEqual({
      kind: "element",
      path: `T{${NS}}Order/1/2`,
      name: `{${NS}}party`,
      min: 1,
      max: 1,
      type: `T{${NS}}Order/1/2/type`,
      nillable: false,
      default: null,
      fixed: null,
    });
    expect(set.records.find((record) => record.path === `E{${NS}}order`)).toMatchObject({ min: "", max: "" });
    expect(set.records.find((record) => record.path === `A{${NS}}code`)).toMatchObject({ use: "", type: "token" });
    expect(set.records.find((record) => record.path === `T{${NS}}Party/#2`)).toMatchObject({ value: "b" });
    expect(set.digest).toMatch(/^[0-9a-f]{64}$/);
  });

  it("hands every emitted type to the N5a content model", () => {
    const set = mustRecords(ORDER);
    for (const record of set.records) {
      if (record.kind !== "type") continue;
      expect(contentModel(set.records, record.path).ok).toBe(true);
    }
  });

  it("changes the digest when a construct changes and keeps it equal across two runs", () => {
    const base = `<complexType name="T"><sequence><element name="a" type="token"/></sequence></complexType>`;
    const wider = `<complexType name="T"><sequence><element name="a" type="token" maxOccurs="unbounded"/></sequence></complexType>`;
    expect(mustRecords(base).digest).toBe(mustRecords(base).digest);
    expect(mustRecords(base).digest).not.toBe(mustRecords(wider).digest);
  });

  it("reaches the records of an imported document through its pin", () => {
    const NS_B = "urn:example:std-b";
    const imported: SchemaDocument = {
      href: "imported.xsd",
      bytes: enc(
        `<schema xmlns="${V}" targetNamespace="${NS_B}"><complexType name="P"><sequence>` +
          `<element name="q" type="token"/></sequence></complexType></schema>`,
      ),
    };
    const root: SchemaDocument = rootOf(
      `<import namespace="${NS_B}" schemaLocation="imported.xsd"/>` +
        `<complexType name="T"><sequence><element name="p" type="{${NS_B}}P"/></sequence></complexType>`,
    );
    const pins = [{ href: "imported.xsd", sha256: digestOf(imported.bytes) }];
    const set = readRecords({ root: "root.xsd", documents: [root, imported], pins });
    expect(set.ok).toBe(true);
    if (!set.ok) throw new Error(set.message);
    expect(set.value.records.map((record) => record.path)).toEqual([
      `T{${NS}}T`,
      `T{${NS}}T/1`,
      `T{${NS}}T/1/1`,
      `T{${NS_B}}P`,
      `T{${NS_B}}P/1`,
      `T{${NS_B}}P/1/1`,
    ]);
    const ref = set.value.records.find((record) => record.path === `T{${NS}}T/1/1`);
    expect(ref).toMatchObject({ name: `{${NS}}p`, type: `T{${NS_B}}P` });
    const unpinned = readRecords({ root: "root.xsd", documents: [root, imported], pins: [] });
    expect(codeOf(unpinned)).toBe("refstd-xsd-unpinned");
  });

  it("holds one case per construct, each supported or refused by code", () => {
    const cases: ReadonlyArray<readonly [string, string, string]> = [
      ["element with a type", `<complexType name="T"><sequence><element name="a" type="token"/></sequence></complexType>`, "ok"],
      ["element ref", `<element name="g" type="token"/><complexType name="T"><sequence><element ref="g"/></sequence></complexType>`, "ok"],
      ["choice", `<complexType name="T"><choice><element name="a" type="token"/></choice></complexType>`, "ok"],
      ["all", `<complexType name="T"><all><element name="a" type="token"/></all></complexType>`, "ok"],
      ["group ref", `<group name="G"><sequence><element name="a" type="token"/></sequence></group><complexType name="T"><sequence><group ref="G"/></sequence></complexType>`, "ok"],
      ["attributeGroup ref", `<attributeGroup name="G"><attribute name="a" type="token"/></attributeGroup><complexType name="T"><attributeGroup ref="G"/></complexType>`, "ok"],
      ["attribute ref", `<attribute name="g" type="token"/><complexType name="T"><attribute ref="g" use="required"/></complexType>`, "ok"],
      ["extension", `<complexType name="B"><sequence><element name="a" type="token"/></sequence></complexType><complexType name="T"><complexContent><extension base="B"><sequence><element name="b" type="token"/></sequence></extension></complexContent></complexType>`, "ok"],
      ["restriction", `<complexType name="B"><sequence><element name="a" type="token"/></sequence></complexType><complexType name="T"><complexContent><restriction base="B"><sequence><element name="a" type="token"/></sequence></restriction></complexContent></complexType>`, "ok"],
      ["enumeration", `<simpleType name="T"><restriction base="token"><enumeration value="a"/></restriction></simpleType>`, "ok"],
      ["simpleContent extension", `<simpleType name="C"><restriction base="token"/></simpleType><complexType name="T"><simpleContent><extension base="C"><attribute name="a" type="token"/></extension></simpleContent></complexType>`, "ok"],
      ["anonymous particle type", `<complexType name="T"><sequence><element name="a"><complexType><attribute name="x" type="token"/></complexType></element></sequence></complexType>`, "ok"],
      ["annotation", `<complexType name="T"><annotation/><sequence><element name="a" type="token"/></sequence></complexType>`, "ok"],
      ["wildcard any", `<complexType name="T"><sequence><any/></sequence></complexType>`, "refstd-xsd-unsupported"],
      ["wildcard anyAttribute", `<complexType name="T"><anyAttribute/></complexType>`, "refstd-xsd-unsupported"],
      ["list type", `<simpleType name="T"><list itemType="token"/></simpleType>`, "refstd-xsd-unsupported"],
      ["union type", `<simpleType name="T"><union memberTypes="token"/></simpleType>`, "refstd-xsd-unsupported"],
      ["redefinition", `<redefine schemaLocation="base.xsd"/>`, "refstd-xsd-unsupported"],
      ["notation", `<notation name="n"/>`, "refstd-xsd-unsupported"],
      ["key", `<complexType name="T"><sequence><element name="a" type="token"><key name="k"/></element></sequence></complexType>`, "refstd-xsd-unsupported"],
      ["substitution group", `<element name="g" type="token" substitutionGroup="h"/>`, "refstd-xsd-unsupported"],
      ["refused base", `<simpleType name="T"><restriction base="float"/></simpleType>`, "refstd-datatype-unsupported"],
      ["unknown type", `<complexType name="T"><sequence><element name="a" type="Gone"/></sequence></complexType>`, "refstd-xsd-unresolved-ref"],
    ];
    for (const [label, body, expected] of cases) {
      const res = recordsOf(body);
      if (expected === "ok") {
        expect(res.ok, label).toBe(true);
        if (res.ok) expect(res.value.records.length, label).toBeGreaterThan(0);
      } else {
        expect(codeOf(res), label).toBe(expected);
      }
    }
  });
});
