import { describe, expect, it } from "vitest";
import { INSTANCE as xsi } from "../../src/refstd/codec-names.js";
import { canon } from "../../src/refstd/canon.js";
import { decode } from "../../src/refstd/decode.js";
import { encode } from "../../src/refstd/encode.js";
import type { CodecOptions, MessageResult } from "../../src/refstd/codec-types.js";
import type { DeclarationRecord } from "../../src/refstd/record.js";

const ns = "urn:std-a";
const codes = "urn:family-x";
const doc = "T{urn:std-a}Doc";
const payload = "T{urn:std-a}Payload";
const name = (local: string) => "{urn:std-a}" + local;
const bytes = (xml: string) => new TextEncoder().encode(xml);
const xml = (body: string) => '<a:packet xmlns:a="' + ns + '" xmlns:c="' + codes + '">' + body + "</a:packet>";
const entry = '<a:entry z="last" a="first"><a:value>c:k</a:value><a:note>  c:k &#13;</a:note></a:entry>';
function get<T>(result: MessageResult<T>): T {
  if (!result.ok) throw new Error(result.code + ": " + result.message);
  return result.value;
}
function element(path: string, local: string, type: string, min = 1, max = 1): DeclarationRecord {
  return { kind: "element", path, name: name(local), type, min, max, nillable: false };
}
const records: DeclarationRecord[] = [
  { kind: "element", path: "E" + name("packet"), name: name("packet"), type: doc, min: "", max: "", nillable: false },
  { kind: "type", path: doc, content: "element-only", datatype: "" },
  { kind: "compositor", path: doc + "/1", model: "sequence", min: 1, max: 1 },
  element(doc + "/1/1", "entry", payload, 1, 2),
  { kind: "type", path: payload, content: "element-only", datatype: "" },
  { kind: "compositor", path: payload + "/1", model: "all", min: 1, max: 1 },
  element(payload + "/1/1", "value", "QName"),
  element(payload + "/1/2", "note", "string"),
  { kind: "attribute", path: payload + "/@{}a", name: "{}a", type: "string", use: "required" },
  { kind: "attribute", path: payload + "/@{}z", name: "{}z", type: "string", use: "optional" },
];
const options: CodecOptions = {
  records,
  rootPath: "E" + name("packet"),
  namespaces: [{ uri: ns, prefix: "s" }, { uri: codes, prefix: "v" }],
  carried: [doc + "/1/1"],
  canonValue(datatype, value, { nsBindings }) {
    if (datatype === "string") return { ok: true, value };
    const match = /^(?:([\w-]+):)?([\w-]+)$/.exec(value.trim());
    if (datatype === "QName" && match) {
      const uri = nsBindings?.[match[1] ?? ""];
      if (uri !== undefined || !match[1]) return { ok: true, value: "{" + (uri ?? "") + "}" + match[2] };
      return { ok: false, code: "refstd-datatype-unsupported", message: "unbound synthetic prefix" };
    }
    return { ok: false, code: "refstd-lexical-invalid", message: "invalid synthetic value" };
  },
};

describe("refstd message codec", () => {
  it("canonicalizes prefixes, QName text, attribute order and element-only whitespace", () => {
    const alternate = '<packet xmlns="' + ns + '" xmlns:q="' + codes + '" xmlns:h="' + xsi + '" h:schemaLocation="ignored">' +
      '\n<!-- ignored --><?hint ignored?><entry a="first" z="last"><value>q:k</value><note>  c:k &#13;</note></entry></packet>';
    const canonical = get(canon(bytes(xml(entry)), options));
    expect(get(canon(bytes(alternate), options))).toEqual(canonical);
    expect(new TextDecoder().decode(canonical)).toBe(
      '<s:packet xmlns:s="' + ns + '"><s:entry a="first" z="last"><s:value xmlns:v="' + codes +
      '">v:k</s:value><s:note>  c:k &#13;</s:note></s:entry></s:packet>');
  });

  it("refuses an unknown element inside a carried subtree", () => {
    expect(decode(bytes(xml(entry.replaceAll("a:note", "a:extra"))), options))
      .toMatchObject({ ok: false, code: "refstd-element-unknown" });
  });

  it.each(["", entry.repeat(3)])("refuses occurrence breaches (%#)", (body) => {
    expect(decode(bytes(xml(body)), options)).toMatchObject({ ok: false, code: "refstd-content-invalid" });
  });

  it("keeps a carried subtree with its declaration and full content", () => {
    const tree = get(decode(bytes(xml(entry)), options));
    expect(tree.children).toEqual([{
      path: doc + "/1/1", name: name("entry"), carried: true,
      attributes: [{ name: "{}a", value: "first" }, { name: "{}z", value: "last" }],
      children: [
        { path: payload + "/1/1", name: name("value"), carried: false, attributes: [], children: [{ qname: "{" + codes + "}k" }] },
        { path: payload + "/1/2", name: name("note"), carried: false, attributes: [], children: ["  c:k \r"] },
      ],
    }]);
  });

  it("round-trips message bytes in canonical form", () => {
    const message = bytes(xml(entry + "\n" + entry.replace("c:k", "c:other")));
    const regenerated = get(encode(get(decode(message, options)), options));
    expect(get(canon(regenerated, options))).toEqual(get(canon(message, options)));
    expect(regenerated).toEqual(get(canon(message, options)));
    expect(get(decode(regenerated, options)).children).toMatchObject(["k", "other"].map((local) =>
      ({ children: [{ children: [{ qname: "{" + codes + "}" + local }] }, { children: ["  c:k \r"] }] })));
  });

  it("round-trips a constructed tree and refuses one with a wrong declaration", () => {
    const tree = {
      path: "E" + name("packet"), name: name("packet"), carried: false, attributes: [],
      children: [{
        path: doc + "/1/1", name: name("entry"), carried: true, attributes: [{ name: "{}a", value: "first" }],
        children: [
          { path: payload + "/1/2", name: name("note"), carried: false, attributes: [], children: ["  independently made  "] },
          { path: payload + "/1/1", name: name("value"), carried: false, attributes: [], children: [{ qname: "{" + codes + "}k" }] },
        ],
      }],
    };
    expect(get(decode(get(encode(tree, options)), options))).toEqual(tree);
    expect(encode({ ...tree, path: "E" + name("other") }, options)).toMatchObject({ ok: false });
  });

  it("refuses malformed XML and an unbound QName with closed results", () => {
    expect(canon(bytes("<!DOCTYPE packet><packet/>"), options)).toMatchObject({ ok: false, code: "refstd-xml-invalid" });
    expect(decode(bytes(xml(entry.replace("c:k", "other:k"))), options))
      .toMatchObject({ ok: false, code: "refstd-datatype-unsupported" });
    expect(encode(null as never, options)).toMatchObject({ ok: false });
  });

  it("uses the QName's local namespace scope, including default namespace resets", () => {
    const message = xml(entry.replace("<a:value>c:k", '<a:value xmlns="' + codes + '">k'));
    expect(get(canon(bytes(message), options))).toEqual(get(canon(bytes(xml(entry)), options)));
    const reset = xml(entry.replace("<a:value>c:k", '<a:value xmlns="">k')).replace("<a:packet", '<a:packet xmlns="' + codes + '"');
    expect(new TextDecoder().decode(get(canon(bytes(reset), options)))).toContain("<s:value>k</s:value>");
  });
});


it("matches nested choice branches and enforces the containing group's bounds", () => {
  const path = doc + "/1";
  const nested: CodecOptions = {
    ...options, carried: [],
    records: [
      ...records.slice(0, 2),
      { kind: "compositor", path, model: "sequence", min: 2, max: 2 },
      { kind: "compositor", path: path + "/1", model: "choice", min: 1, max: 1 },
      element(path + "/1/1", "left", "string"),
      element(path + "/1/2", "right", "string"),
      element(path + "/2", "tail", "string", 0, 1),
    ],
  };
  const body = "<a:right/><a:tail/><a:left/>";
  expect(get(decode(bytes(xml(body)), nested)).children).toMatchObject([
    { path: path + "/1/2" }, { path: path + "/2" }, { path: path + "/1/1" },
  ]);
  for (const invalid of ["<a:left/>", body + "<a:right/>", "<a:tail/><a:right/><a:left/>"]) {
    expect(decode(bytes(xml(invalid)), nested)).toMatchObject({ ok: false, code: "refstd-content-invalid" });
  }
});

it("round-trips an explicitly nilled element and refuses nil with content", () => {
  const optionsWithNil: CodecOptions = {
    ...options,
    records: records.map((record) => record.kind === "element" && record.name === name("note")
      ? { ...record, nillable: true } : record),
  };
  const nil = '<a:note xmlns:i="' + xsi + '" i:nil="1"';
  const message = bytes(xml(entry.replace(/<a:note>.*<\/a:note>/, nil + "/>")));
  const tree = get(decode(message, optionsWithNil));
  expect(get(encode(tree, optionsWithNil))).toEqual(get(canon(message, optionsWithNil)));
  expect(tree.children).toMatchObject([{ children: [{}, { attributes: [{ name: "{" + xsi + "}nil", value: "1" }] }] }]);
  expect(new TextDecoder().decode(get(encode(tree, optionsWithNil)))).toContain(' xsi:nil="1"');
  expect(decode(message, options)).toMatchObject({ ok: false, code: "refstd-attribute-invalid" });
  expect(decode(bytes(xml(entry.replace("<a:note>", nil + ">"))), optionsWithNil))
    .toMatchObject({ ok: false, code: "refstd-content-invalid" });
});
