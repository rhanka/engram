import { describe, expect, it } from "vitest";
import { readXml } from "../../src/diagram-pivot/xml-read.js";
import { tokenizeXml } from "../../src/diagram-pivot/xml-tokens.js";
import { writeXml } from "../../src/diagram-pivot/xml-write.js";

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const read = (xml: string) => readXml(encoder.encode(xml));

function root(xml: string) {
  const result = read(xml);
  if (result.status !== "ok") throw new Error(JSON.stringify(result));
  return result.root;
}

describe("bounded XML 1.0 codec", () => {
  it("writes, reads the same tree and rewrites byte-equal UTF-8", () => {
    const source = '<r xmlns="urn:root" xmlns:p="urn:p" b="2" p:a="&amp;&quot;&lt;&gt;&#9;&#10;&#13;">' +
      'café &amp;&lt;&gt;&quot;&#13;<p:e/><e xmlns=""/>tail</r>';
    const tree = root(source);
    const first = writeXml(tree);
    if (first.status !== "ok") throw new Error(JSON.stringify(first));
    expect(decoder.decode(first.bytes)).toBe(source);
    const parsed = readXml(first.bytes);
    expect(parsed).toEqual({ status: "ok", root: tree });
    if (parsed.status !== "ok") throw new Error(JSON.stringify(parsed));
    expect(writeXml(parsed.root)).toEqual(first);
  });

  it("tokenizes CDATA and text with a closed result", () => {
    const kinds: string[] = [];
    expect(tokenizeXml(encoder.encode("<r><![CDATA[&]]>&amp;</r>"), (token) => {
      kinds.push(token.kind);
    })).toEqual({ status: "ok" });
    expect(kinds).toEqual(["start", "cdata", "text", "end"]);
  });

  it("resolves prefixes by scope and leaves unprefixed attributes unqualified", () => {
    const tree = root('<r xmlns="urn:outer" xmlns:p="urn:one" a="a" xml:lang="en">' +
      '<p:e xmlns:p="urn:two" p:a="b"/><p:e/><e xmlns=""/></r>');
    expect(tree).toMatchObject({
      name: "r", namespaceURI: "urn:outer",
      attributes: [
        { name: "xmlns", namespaceURI: "http://www.w3.org/2000/xmlns/" },
        { name: "xmlns:p", namespaceURI: "http://www.w3.org/2000/xmlns/" },
        { name: "a", namespaceURI: null },
        { name: "xml:lang", namespaceURI: "http://www.w3.org/XML/1998/namespace" },
      ],
      children: [
        { name: "p:e", namespaceURI: "urn:two", attributes: [{ name: "xmlns:p" }, { name: "p:a", namespaceURI: "urn:two" }] },
        { name: "p:e", namespaceURI: "urn:one" },
        { name: "e", namespaceURI: null },
      ],
    });
  });

  it("decodes declared windows-1252 and writes the decoded characters as UTF-8", () => {
    const header = encoder.encode("<?xml version='1.0' encoding='windows-1252'?><r>");
    const input = Uint8Array.from([...header, 0x80, 0x85, 0x93, 0xe9, 0x94, ...encoder.encode("</r>")]);
    const result = readXml(input);
    expect(result).toMatchObject({ status: "ok", root: { children: ["€…“é”"] } });
    if (result.status !== "ok") throw new Error(JSON.stringify(result));
    const written = writeXml(result.root);
    expect(written.status === "ok" && decoder.decode(written.bytes)).toBe("<r>€…“é”</r>");
  });

  it("coalesces CDATA and character references and preserves referenced whitespace", () => {
    const tree = root("<r a='a\r\nb\tc&#xA;&#x9;&#13;'><![CDATA[<&\r\n]]>&#65;&#x1F600;&#13;<![CDATA[&x;]]></r>");
    expect(tree.attributes[0]?.value).toBe("a b c\n\t\r");
    expect(tree.children).toEqual(["<&\nA😀\r&x;"]);
    const written = writeXml(tree);
    expect(written.status === "ok" && readXml(written.bytes)).toEqual({ status: "ok", root: tree });
  });

  it.each([
    ["<!DOCTYPE r><r/>", "doctype"],
    ["<r>&custom;</r>", "entity"],
    ["<r xmlns:i='http://www.w3.org/2001/XInclude'><i:include/></r>", "xinclude"],
    ["<include xmlns='http://www.w3.org/2001/XInclude'/>", "xinclude"],
    ["<r href='https://example.invalid/r'/>", "external-target"],
    ["<Relationship TargetMode='External' Target='elsewhere.xml'/>", "external-target"],
    ["<?xml-stylesheet href='elsewhere.xsl'?><r/>", "external-target"],
  ])("refuses %s by forbidden construct", (xml, construct) => {
    expect(read(xml)).toMatchObject({
      status: "refused",
      diagnostics: [{ code: "codec-read-forbidden", message: expect.stringContaining(construct) }],
    });
  });

  it.each([
    "<p:r/>", "<r p:a='1'/>", "<r><s></r></s>", "<r/><s/>", "<r/>tail",
    "<r>&#0;</r>", "<r>&#xD800;</r>", "<r>&#x110000;</r>", "<r>&#xFFFE;</r>",
    "<r>&#x;</r>", "<r>&;</r>", "<r a='&amp'/>", "<r a='<'/>", "<r>]]></r>",
    "<r a='1'a='2'/>", "<r a='1' a='2'/>", "<r xmlns:p='urn:n' xmlns:q='urn:n' p:a='1' q:a='2'/>",
    "<r xmlns:xml='urn:no'/>", "<r xmlns:p=''/>", "<r xmlns:xmlns='urn:no'/>",
    "<r xmlns='http://www.w3.org/2000/xmlns/'/>", "<p:1r xmlns:p='urn:p'/>",
    "<r><!-- illegal--comment --></r>", " <" + "?xml version='1.0'?><r/>",
    "<?xml version='1.1'?><r/>", "<?xml version='1.0' encoding='UTF-16'?><r/>",
    "<r>\u0000</r>", "<r></r >junk", "&#32;<r/>", "<r/><![CDATA[]]>",
  ])("refuses malformed XML %j", (xml) => {
    expect(read(xml)).toMatchObject({ status: "refused", diagnostics: [{ code: "codec-read-malformed" }] });
  });

  it("accepts a stylesheet fragment in the same document", () => {
    expect(read("<?xml-stylesheet type='text/xsl' href='&#35;local'?><r/>").status).toBe("ok");
  });

  it("rejects malformed UTF-8 and a BOM conflicting with declared windows-1252", () => {
    for (const input of [
      Uint8Array.of(0x3c, 0x72, 0x3e, 0xc0, 0x80, 0x3c, 0x2f, 0x72, 0x3e),
      encoder.encode("\uFEFF<?xml version='1.0' encoding='windows-1252'?><r/>"),
    ]) {
      expect(readXml(input)).toMatchObject({ status: "refused", diagnostics: [{ code: "codec-read-malformed" }] });
    }
  });

  it("refuses invalid writer trees through the same closed result", () => {
    const tree = root("<r/>");
    for (const invalid of [
      { ...tree, name: "r><evil" },
      { ...tree, namespaceURI: "urn:missing" },
      { ...tree, children: ["\u0000"] },
      { ...tree, children: [null] },
    ]) {
      expect(writeXml(invalid)).toMatchObject({ status: "refused", diagnostics: [{ code: "codec-read-malformed" }] });
    }
  });
});
