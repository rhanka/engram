import { describe, expect, it, vi } from "vitest";
import { forbiddenRefusal, type ForbiddenConstruct } from "../../src/diagram-pivot/bounds.js";
import * as xml from "../../src/diagram-pivot/xml-read-core.js";
import { readArchive } from "../../src/diagram-pivot/pptx/read-archive.js";
import { buildRawZip, deflateEntry, nodeInflateRaw, storedEntry } from "./zip-fixture.js";

const pkg = "http://schemas.openxmlformats.org/package/2006";
const office = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const p = "http://schemas.openxmlformats.org/presentationml/2006/main";
const enc = (s: string) => new TextEncoder().encode(s);
const links = (...items: string[]) => `<Relationships xmlns="${pkg}/relationships">${items.join("")}</Relationships>`;
const link = (id: string, kind: string, target: string, more = "") =>
  `<Relationship Id="${id}" Type="${office}/${kind}" Target="${target}" ${more}/>`;
const manifest = "[Content_Types].xml";
const main = "ppt/deck.xml";
const root = "_rels/.rels";
const fromDeck = "ppt/_rels/deck.xml.rels";
const first = "ppt/slides/one.xml";
const second = "ppt/slides/two.xml";
const fromOne = "ppt/slides/_rels/one.xml.rels";
const layout = "ppt/layouts/L.xml";
const one = link("s1", "slide", "./slides/one.xml");
const two = link("s2", "slide", "/ppt/slides/two.xml");
const files: Record<string, string> = {
  [manifest]: `<Types xmlns="${pkg}/content-types">` +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/></Types>',
  [first]: `<sld xmlns="${p}" xmlns:x="${office}"><tags x:id="t"/></sld>`,
  [second]: `<q:sld xmlns:q="${p}"/>`,
  [main]: `<q:presentation xmlns:q="${p}" xmlns:x="${office}"><q:sldIdLst>` +
    '<q:sldId id="333" x:id="s2"/><q:sldId id="256" x:id="s1"/></q:sldIdLst></q:presentation>',
  [root]: links(link("s1", "officeDocument", main)),
  [fromDeck]: links(one, two, link("c", "customXml", "../custom/item.xml")),
  [fromOne]: links(link("t", "tags", "../tags/t.xml"), link("l", "slideLayout", "../layouts/L.xml")),
  "ppt/slides/_rels/two.xml.rels": links(link("l", "slideLayout", "../layouts/L.xml")),
  "ppt/tags/t.xml": "<tagLst/>",
  "custom/item.xml": "<sealed/>",
  [layout]: `<sldLayout xmlns="${p}"/>`,
  "ppt/layouts/_rels/L.xml.rels": links(link("m", "slideMaster", "../master.xml")),
  "ppt/master.xml": `<sldMaster xmlns="${p}"/>`,
  "ppt/_rels/master.xml.rels": links(link("l", "slideLayout", "layouts/L.xml")),
};
const entries = (changes: Record<string, string> = {}, make = storedEntry) =>
  Object.entries({ ...files, ...changes }).map(([name, body]) => make(name, enc(body)));
const read = (changes: Record<string, string>) => readArchive(buildRawZip(entries(changes)));
const forbidden = (changes: Record<string, string>, name: ForbiddenConstruct) =>
  expect(read(changes)).toEqual(forbiddenRefusal(name));

describe("pptx-rels on independent OPC packages", () => {
  it.each(["stored", "deflate"])("resolves scoped links, shared parts and cycles once (%s)", method => {
    const parts = entries({}, method === "stored" ? storedEntry : deflateEntry);
    const caps: number[] = [];
    const parse = vi.spyOn(xml, "readXmlPart");
    const graph = readArchive(buildRawZip(parts), (data, cap) => {
      caps.push(cap);
      return nodeInflateRaw(data, cap);
    });
    const count = parse.mock.calls.length;
    parse.mockRestore();
    expect(count).toBe(parts.length);
    expect(caps).toEqual(method === "stored" ? [] : parts.map(part => part.uncompressedSize));
    if (graph.status !== "ok") throw new Error(JSON.stringify(graph));
    expect(graph.presentation).toBe(main);
    expect(graph.slides).toEqual([{ id: 333, relId: "s2", name: second }, { id: 256, relId: "s1", name: first }]);
    expect(graph.parts.size).toBe(parts.length);
    expect(graph.parts.get(first)?.root?.children).toHaveLength(1);
    expect(graph.relationships.get(first)?.get("t")).toEqual({ type: office + "/tags", target: "ppt/tags/t.xml" });
    expect(graph.relationships.get(main)?.get("c")?.target).toBe("custom/item.xml");
    expect(graph.relationships.get("ppt/master.xml")?.get("l")?.target).toBe(layout);
  });

  it("refuses bad CRC, wrong inflated length and missing or exceeded inflate caps", () => {
    const extra = deflateEntry("bad.xml", enc("<x/>"));
    const bytes = (size: number, crc32 = extra.crc32) =>
      buildRawZip([...entries(), { ...extra, uncompressedSize: size, crc32 }]);
    const invalid = (path: string) => ({ status: "refused", diagnostics: [{ code: "codec-read-malformed", path }] });
    expect(readArchive(bytes(4, 0), nodeInflateRaw)).toMatchObject(invalid("archive.crc32"));
    expect(readArchive(bytes(5), nodeInflateRaw)).toMatchObject(invalid("archive.size"));
    expect(readArchive(bytes(4))).toMatchObject(invalid("archive.inflate"));
    expect(readArchive(bytes(3), nodeInflateRaw)).toMatchObject({ status: "refused", diagnostics: [{ code: "codec-read-too-large" }] });
  });

  it("rejects unsafe names, collisions, DTDs, entities and XInclude even outside the slide graph", () => {
    forbidden({ "ppt/%64eck.xml": "<x/>" }, "unsafe-name");
    forbidden({ "../other.xml": "<x/>" }, "unsafe-name");
    forbidden({ "PPT/DECK.xml": "<x/>" }, "duplicate-entry");
    forbidden({ "other.xml": "<!DOCTYPE x><x/>" }, "doctype");
    forbidden({ "other.xml": "<x>&unknown;</x>" }, "entity");
    const hints = Array.from({ length: 32 }, (_, i) => `<a${i} href="x"/>`).join("");
    const xml = `<r>${hints}<z:include xmlns:z="http://www.w3.org/2001/XInclude"/></r>`;
    forbidden({ "other.XML": xml }, "xinclude");
    const override = '<Override PartName="/custom/payload.dat" ContentType="application/extra+xml"/>';
    forbidden({ [manifest]: files[manifest]!.replace("</Types>", override + "</Types>"), "custom/payload.dat": xml }, "xinclude");
  });

  it("requires a dot in the basename for a default content type", () => {
    const extra = '<Default Extension="v1/item" ContentType="application/xml"/>';
    const types = files[manifest]!.replace("</Types>", extra + "</Types>");
    for (const path of ["xml", "dir.v1/item"]) {
      expect(read({ [manifest]: types, [path]: "<x/>" })).toMatchObject({
        status: "refused", diagnostics: [{ code: "codec-read-malformed", message: "undeclared part", path }],
      });
    }
  });

  it("refuses the content types manifest as a relationship source", () => {
    const path = `_rels/${manifest}.rels`;
    expect(read({ [path]: links() })).toMatchObject({
      status: "refused", diagnostics: [{ code: "codec-read-malformed", message: "invalid relationship source", path }],
    });
  });

  it("refuses an external relationship with an ordinary internal-looking target", () => {
    const external = link("s2", "slide", "slides/two.xml", 'TargetMode="External"');
    const change = (mode: string) => ({ [fromDeck]: links(one, external.replace("External", mode)) });
    expect(read(change("Internal")).status).toBe("ok");
    const result = read(change("External"));
    expect(result.status).toBe("refused");
    expect(result).toEqual(forbiddenRefusal("external-target"));
  });

  it("checks external relationships on unreachable parts", () => {
    const orphan = links(link("r", "image", "orphan.xml", 'TargetMode="External"'));
    forbidden({ "orphan.xml": "<x/>", "_rels/orphan.xml.rels": orphan }, "external-target");
  });

  it("keeps escaped spaces in valid package paths", () => {
    const extra = link("e", "customXml", "../custom/a%20b.xml");
    const graph = read({ [fromDeck]: links(one, two, extra), "custom/a%20b.xml": "<x/>" });
    expect(graph.status).toBe("ok");
  });

  it.each(["https://outside/x", "//outside/x", "file:///x", "mailto:a@b", "\\\\server\\x"])("blocks %s", target => {
    forbidden({ [fromDeck]: links(one, link("s2", "slide", target)) }, "external-target");
  });

  it.each(["../../ppt/slides/two.xml", "%2e%2e/../x", "..%2fx", "..\\x"])("blocks escape %s", target => {
    forbidden({ [fromDeck]: links(one, link("s2", "slide", target)) }, "unsafe-name");
  });

  it.each([
    [manifest, files[manifest]!.replace('Extension="rels"', 'Extension="xml"')],
    [manifest, files[manifest]!.replace('Extension="xml"', 'Extension="bin"')],
    [fromDeck, links(one, one, two)], [fromDeck, links(one)], [fromDeck, links(one, two.replace("/slide\"", "/tags\""))],
    [fromDeck, links(one, two.replace("two.xml", "missing.xml"))], [fromDeck, links(one, two.replace('Id="s2"', 'Id="2"'))],
    [fromDeck, links(one, two.replace("Target=", 'TargetMode="invalid" Target='))],
    [fromDeck, links(one, two.replace("two.xml", "two.xml#bad"))],
    [fromDeck, links(one, two.replace("two.xml", "bad%"))],
    [main, files[main]!.replace("333", "256")], [main, files[main]!.replace("333", "333x")],
    [main, files[main]!.replace("s2", "s1")], [main, files[main]!.replace("x:id", "other")],
    [first, files[first]!.replace('x:id="t"', 'x:id="unknown"')], [root, links()],
    [root, links(link("a", "officeDocument", main), link("b", "officeDocument", main))],
    [root, links(link("a", "officeDocument", first))], [second, "<other/>"],
    ["_rels/missing.xml.rels", links()], [fromOne, "<Relationships/>"],
  ])("refuses malformed references in %s (case %#) without partial results", (name, body) => {
    expect(read({ [name]: body })).toEqual({
      status: "refused", diagnostics: [{ kind: "refused", code: "codec-read-malformed", message: expect.any(String), path: expect.any(String) }],
    });
  });
});
