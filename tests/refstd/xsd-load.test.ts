import { describe, expect, it } from "vitest";
import {
  digestOf,
  loadClosure,
  type SchemaClosure,
  type SchemaDocument,
  type SchemaPin,
  type XsdResult,
} from "../../src/refstd/xsd-load.js";

const V = "urn:example:schema-vocab";
const NS = "urn:example:std-a";
const NS_B = "urn:example:std-b";
const enc = (text: string) => new TextEncoder().encode(text);
const schema = (body: string, ns: string = NS) =>
  enc(`<schema xmlns="${V}" targetNamespace="${ns}">${body}</schema>`);
const doc = (href: string, body: string, ns?: string): SchemaDocument => ({ href, bytes: schema(body, ns) });
const pinOf = (document: SchemaDocument): SchemaPin => ({ href: document.href, sha256: digestOf(document.bytes) });
const codeOf = (res: XsdResult<unknown>): string | undefined => (res.ok ? undefined : res.code);

function must(res: XsdResult<SchemaClosure>): SchemaClosure {
  expect(res.ok).toBe(true);
  if (!res.ok) throw new Error(res.message);
  return res.value;
}

describe("refstd N5b xsd-load closure and pins (RED)", () => {
  it("walks an import then an include, each pinned, and reports the closure sorted", () => {
    const leaf = doc("leaf.xsd", `<group name="G"><sequence><element name="x" type="token"/></sequence></group>`);
    const middle = doc("middle.xsd", `<include schemaLocation="leaf.xsd"/>`, NS_B);
    const root = doc("root.xsd", `<import namespace="${NS_B}" schemaLocation="middle.xsd"/>`);
    const closure = must(
      loadClosure({ root: "root.xsd", documents: [root, middle, leaf], pins: [pinOf(middle), pinOf(leaf)] }),
    );
    expect(closure.root).toBe("root.xsd");
    expect(closure.documents.map((d) => d.href)).toEqual(["leaf.xsd", "middle.xsd", "root.xsd"]);
    expect(closure.documents.map((d) => d.targetNamespace)).toEqual([NS, NS_B, NS]);
    expect(closure.namespaces).toEqual([NS, NS_B]);
    expect(closure.documents[2]?.sha256).toBe(digestOf(root.bytes));
  });

  it("refuses an unpinned import (r3 row RED)", () => {
    const imported = doc("imported.xsd", `<complexType name="Party"/>`, NS_B);
    const root = doc("root.xsd", `<import namespace="${NS_B}" schemaLocation="imported.xsd"/>`);
    expect(codeOf(loadClosure({ root: "root.xsd", documents: [root, imported], pins: [] }))).toBe(
      "refstd-xsd-unpinned",
    );
  });

  it("refuses a pin that does not match the document bytes", () => {
    const imported = doc("imported.xsd", ``, NS_B);
    const root = doc("root.xsd", `<import namespace="${NS_B}" schemaLocation="imported.xsd"/>`);
    const pins = [{ href: "imported.xsd", sha256: "b".repeat(64) }];
    expect(codeOf(loadClosure({ root: "root.xsd", documents: [root, imported], pins }))).toBe(
      "refstd-xsd-pin-mismatch",
    );
  });

  it("refuses an absent document and an import without a location", () => {
    const root = doc("root.xsd", `<import namespace="${NS_B}" schemaLocation="absent.xsd"/>`);
    const pins = [{ href: "absent.xsd", sha256: "a".repeat(64) }];
    expect(codeOf(loadClosure({ root: "root.xsd", documents: [root], pins }))).toBe("refstd-xsd-unresolved");
    const bare = doc("bare.xsd", `<import namespace="${NS_B}"/>`);
    expect(codeOf(loadClosure({ root: "bare.xsd", documents: [bare], pins: [] }))).toBe("refstd-xsd-unresolved");
  });

  it("refuses the redefinition construct, a duplicate href and a malformed document as a closed result", () => {
    const redef = doc("redef.xsd", `<redefine schemaLocation="base.xsd"/>`);
    const base = doc("base.xsd", `<simpleType name="T"><restriction base="token"/></simpleType>`);
    expect(codeOf(loadClosure({ root: "redef.xsd", documents: [redef, base], pins: [pinOf(base)] }))).toBe(
      "refstd-xsd-unsupported",
    );
    const once = doc("once.xsd", ``);
    expect(codeOf(loadClosure({ root: "once.xsd", documents: [once, once], pins: [] }))).toBe(
      "refstd-xsd-duplicate",
    );
    const broken: SchemaDocument = { href: "broken.xsd", bytes: enc(`<schema xmlns="${V}">`) };
    expect(() => loadClosure({ root: "broken.xsd", documents: [broken], pins: [] })).not.toThrow();
    expect(codeOf(loadClosure({ root: "broken.xsd", documents: [broken], pins: [] }))).toBe("refstd-xsd-invalid");
    const foreign: SchemaDocument = { href: "foreign.xsd", bytes: enc(`<other/>`) };
    expect(codeOf(loadClosure({ root: "foreign.xsd", documents: [foreign], pins: [] }))).toBe("refstd-xsd-invalid");
    const noNamespace: SchemaDocument = { href: "tns.xsd", bytes: enc(`<schema xmlns="${V}"/>`) };
    expect(codeOf(loadClosure({ root: "tns.xsd", documents: [noNamespace], pins: [] }))).toBe("refstd-xsd-invalid");
  });

  it("ends a document cycle and ignores a pin outside the closure", () => {
    const a = doc("a.xsd", `<include schemaLocation="b.xsd"/>`);
    const b = doc("b.xsd", `<include schemaLocation="a.xsd"/>`);
    const outside = doc("outside.xsd", ``);
    const closure = must(
      loadClosure({ root: "a.xsd", documents: [a, b, outside], pins: [pinOf(b), pinOf(outside)] }),
    );
    expect(closure.documents.map((d) => d.href)).toEqual(["a.xsd", "b.xsd"]);
  });

  it("refuses a pin that is not a digest", () => {
    const imported = doc("imported.xsd", ``, NS_B);
    const root = doc("root.xsd", `<import namespace="${NS_B}" schemaLocation="imported.xsd"/>`);
    const pins = [{ href: "imported.xsd", sha256: "nope" }];
    expect(codeOf(loadClosure({ root: "root.xsd", documents: [root, imported], pins }))).toBe("refstd-xsd-invalid");
  });

  it("refuses a pinned import whose bytes are not a byte array instead of throwing (fix r1)", () => {
    const root = doc("root.xsd", `<import namespace="${NS_B}" schemaLocation="imported.xsd"/>`);
    const pins = [{ href: "imported.xsd", sha256: "a".repeat(64) }];
    const missing = { href: "imported.xsd", bytes: null } as unknown as SchemaDocument;
    expect(() => loadClosure({ root: "root.xsd", documents: [root, missing], pins })).not.toThrow();
    expect(codeOf(loadClosure({ root: "root.xsd", documents: [root, missing], pins }))).toBe("refstd-xsd-invalid");
  });

  it("hashes and parses one private copy, so no accessor can swap the bytes (fix r1)", () => {
    const first = schema(`<complexType name="Party"/>`, NS_B);
    const second = schema(`<complexType name="Other"/>`, NS_B);
    let reads = 0;
    const shifty = {
      href: "imported.xsd",
      get bytes() {
        reads += 1;
        return reads % 2 === 0 ? second : first;
      },
    } as unknown as SchemaDocument;
    const root = doc("root.xsd", `<import namespace="${NS_B}" schemaLocation="imported.xsd"/>`);
    const pins = [{ href: "imported.xsd", sha256: digestOf(first) }];
    expect(() => loadClosure({ root: "root.xsd", documents: [root, shifty], pins })).not.toThrow();
    expect(codeOf(loadClosure({ root: "root.xsd", documents: [root, shifty], pins }))).toBe("refstd-xsd-invalid");
    expect(reads).toBe(0);
  });

  it("refuses a symbol or a hidden field on its own input (fix r1)", () => {
    const root = doc("root.xsd", ``);
    const smuggled = { root: "root.xsd", documents: [root], pins: [], [Symbol("hidden")]: 1 };
    expect(codeOf(loadClosure(smuggled as never))).toBe("refstd-xsd-invalid");
    const hidden: Record<string, unknown> = { root: "root.xsd", documents: [root], pins: [] };
    Object.defineProperty(hidden, "extra", { value: 1, enumerable: false });
    expect(codeOf(loadClosure(hidden as never))).toBe("refstd-xsd-invalid");
  });
});
