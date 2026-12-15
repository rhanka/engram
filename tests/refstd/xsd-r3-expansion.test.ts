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

/** An extension chain with no compositor and no attribute: nothing else to charge. */
function emptyChain(count: number): string {
  const parts = [`<complexType name="c0"/>`];
  for (let index = 1; index < count; index++) {
    parts.push(`<complexType name="c${index}"><complexContent><extension base="c${index - 1}"/></complexContent></complexType>`);
  }
  return parts.join("");
}

describe("refstd N5b expansion charging (fix r3)", () => {
  it("r3_charges every derivation step, so an empty extension chain ends on depth", () => {
    expect(codeOf(flatten(emptyChain(60))), "a 60-step chain stays inside the depth").toBeUndefined();
    expect(() => flatten(emptyChain(200))).not.toThrow();
    expect(codeOf(flatten(emptyChain(200)))).toBe("refstd-xsd-too-deep");
  });

  it("r3_charges every facet, so a flood of them is refused instead of folded", () => {
    const kept = `<simpleType name="T"><restriction base="token"><pattern value="a"/><pattern value="b"/></restriction></simpleType>`;
    expect(codeOf(flatten(kept)), "two facets stay inside the budget").toBeUndefined();
    const flood = `<simpleType name="T"><restriction base="token">${`<pattern value="a"/>`.repeat(20_001)}</restriction></simpleType>`;
    expect(() => flatten(flood)).not.toThrow();
    expect(codeOf(flatten(flood))).toBe("refstd-xsd-budget");
  });

  it("r3_refuses a facet outside a simple content instead of charging it away", () => {
    const body = `<complexType name="B"><sequence/></complexType><complexType name="T"><complexContent><extension base="B"><length value="3"/></extension></complexContent></complexType>`;
    expect(() => flatten(body)).not.toThrow();
    expect(codeOf(flatten(body))).toBe("refstd-xsd-unsupported");
  });
});
