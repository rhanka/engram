import { describe, expect, it } from "vitest";
import type {
  FlatCompositor,
  FlatElementParticle,
  FlatParticle,
  FlatSchema,
  FlatType,
} from "../../src/refstd/xsd-flat.js";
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

function flatten(body: string): XsdResult<FlatSchema> {
  const loaded = loadClosure({ root: "root.xsd", documents: [rootOf(body)], pins: [] });
  return loaded.ok ? flattenClosure(loaded.value) : loaded;
}

function mustFlat(body: string): FlatSchema {
  const res = flatten(body);
  expect(res.ok).toBe(true);
  if (!res.ok) throw new Error(res.message);
  return res.value;
}

function typeOf(schema: FlatSchema, name: string): FlatType {
  const owner = `T{${NS}}${name}`;
  const found = schema.types.find((type) => type.owner === owner);
  if (!found) throw new Error(`missing ${owner}`);
  return found;
}

function compositor(node: FlatParticle | null): FlatCompositor {
  if (node === null || node.kind !== "compositor") throw new Error("expected a compositor");
  return node;
}

function element(node: FlatParticle | null): FlatElementParticle {
  if (node === null || node.kind !== "element") throw new Error("expected an element");
  return node;
}

const REFS = `
<element name="id" type="IdType"/>
<simpleType name="IdType"><restriction base="token"/></simpleType>
<group name="Addr"><sequence><element name="street" type="token"/><element name="city" type="token"/></sequence></group>
<attributeGroup name="Meta"><attribute name="lang" type="language"/><attribute name="rev" type="token"/></attributeGroup>
<complexType name="Order">
  <sequence>
    <element ref="id" minOccurs="0" maxOccurs="unbounded"/>
    <group ref="Addr" minOccurs="0"/>
  </sequence>
  <attributeGroup ref="Meta"/>
</complexType>`;

const DERIVED = `
<complexType name="Base"><sequence><element name="a" type="token"/></sequence>
  <attribute name="k" type="token" use="required"/><attribute name="j" type="token"/>
</complexType>
<complexType name="Wide"><complexContent><extension base="Base">
  <sequence><element name="b" type="token"/></sequence><attribute name="k2" type="token"/>
</extension></complexContent></complexType>
<complexType name="Narrow"><complexContent><restriction base="Base">
  <sequence><element name="a" type="token" minOccurs="0"/></sequence>
  <attribute name="k" type="token" use="prohibited"/><attribute name="j" type="language"/>
</restriction></complexContent></complexType>`;

describe("refstd N5b xsd-flatten ref, groups and derivation (RED)", () => {
  it("resolves an element ref to the global's fields and its own occurrence", () => {
    const order = typeOf(mustFlat(REFS), "Order");
    expect(order.content).toBe("element-only");
    const top = compositor(order.root);
    expect([top.model, top.min, top.max]).toEqual(["sequence", 1, 1]);
    const id = element(top.children[0] ?? null);
    expect([id.name, id.min, id.max, id.type, id.body]).toEqual([`{${NS}}id`, 0, "unbounded", `T{${NS}}IdType`, null]);
  });

  it("expands a group ref into its compositor with the reference's occurrence", () => {
    const top = compositor(typeOf(mustFlat(REFS), "Order").root);
    const addr = compositor(top.children[1] ?? null);
    expect([addr.model, addr.min, addr.max]).toEqual(["sequence", 0, 1]);
    expect(addr.children.map((child) => element(child).name)).toEqual([`{${NS}}street`, `{${NS}}city`]);
  });

  it("merges an attribute group ref into the type's attributes", () => {
    const order = typeOf(mustFlat(REFS), "Order");
    expect(order.attributes.map((attribute) => [attribute.name, attribute.use])).toEqual([
      [`{${NS}}lang`, "optional"],
      [`{${NS}}rev`, "optional"],
    ]);
  });

  it("extends as a sequence of the base root then the added particle, attributes plus the base's", () => {
    const wide = typeOf(mustFlat(DERIVED), "Wide");
    expect(wide.content).toBe("element-only");
    const wrapper = compositor(wide.root);
    expect([wrapper.model, wrapper.min, wrapper.max, wrapper.children.length]).toEqual(["sequence", 1, 1, 2]);
    expect(element(compositor(wrapper.children[0] ?? null).children[0] ?? null).name).toBe(`{${NS}}a`);
    expect(element(compositor(wrapper.children[1] ?? null).children[0] ?? null).name).toBe(`{${NS}}b`);
    expect(wide.attributes.map((attribute) => [attribute.name, attribute.use])).toEqual([
      [`{${NS}}k`, "required"],
      [`{${NS}}j`, "optional"],
      [`{${NS}}k2`, "optional"],
    ]);
  });

  it("restricts as the rewritten content, base attributes kept unless redeclared or prohibited", () => {
    const narrow = typeOf(mustFlat(DERIVED), "Narrow");
    const rewritten = compositor(narrow.root);
    expect([rewritten.model, rewritten.children.length]).toEqual(["sequence", 1]);
    expect(element(rewritten.children[0] ?? null).min).toBe(0);
    expect(narrow.attributes.map((attribute) => [attribute.name, attribute.type])).toEqual([[`{${NS}}j`, "language"]]);
  });

  it("carries simple content as a datatype chain plus attributes", () => {
    const body = `
<simpleType name="Code"><restriction base="token"><maxLength value="8"/></restriction></simpleType>
<complexType name="Carrier"><simpleContent><extension base="Code">
  <attribute name="scheme" type="token" use="required"/>
</extension></simpleContent></complexType>`;
    const carrier = typeOf(mustFlat(body), "Carrier");
    expect([carrier.content, carrier.datatype, carrier.root]).toEqual(["simple-content", "token|maxLength=8", null]);
    expect(carrier.attributes.map((attribute) => [attribute.name, attribute.use])).toEqual([
      [`{${NS}}scheme`, "required"],
    ]);
  });

  it("ends recursion: a type is cited by its owner path, never inlined", () => {
    const body = `<complexType name="Node"><sequence>
      <element name="child" type="Node" minOccurs="0" maxOccurs="unbounded"/>
    </sequence></complexType>`;
    const node = typeOf(mustFlat(body), "Node");
    const child = element(compositor(node.root).children[0] ?? null);
    expect([child.type, child.body]).toEqual([`T{${NS}}Node`, null]);
  });

  it("refuses a group cycle, an attributeGroup cycle and a derivation cycle", () => {
    const groups = `
<group name="A"><sequence><group ref="B"/></sequence></group>
<group name="B"><sequence><group ref="A"/></sequence></group>
<complexType name="C"><sequence><group ref="A"/></sequence></complexType>`;
    expect(codeOf(flatten(groups))).toBe("refstd-xsd-cycle");
    const attributeGroups = `
<attributeGroup name="X"><attributeGroup ref="Y"/></attributeGroup>
<attributeGroup name="Y"><attributeGroup ref="X"/></attributeGroup>
<complexType name="D"><attributeGroup ref="X"/></complexType>`;
    expect(codeOf(flatten(attributeGroups))).toBe("refstd-xsd-cycle");
    const derivation = `<complexType name="Self"><complexContent><extension base="Self"/></complexContent></complexType>`;
    expect(codeOf(flatten(derivation))).toBe("refstd-xsd-cycle");
  });

  it("refuses an unresolved reference and a duplicate name", () => {
    const missing = `<complexType name="T"><sequence><element ref="gone"/></sequence></complexType>`;
    expect(codeOf(flatten(missing))).toBe("refstd-xsd-unresolved-ref");
    const duplicate = `<complexType name="T"/><complexType name="T"/>`;
    expect(codeOf(flatten(duplicate))).toBe("refstd-xsd-duplicate");
  });
});
