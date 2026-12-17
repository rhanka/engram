import assert from "node:assert/strict";
import { posix } from "node:path";
import { expect, it } from "vitest";
import { XML_NAME } from "../../src/diagram-pivot/xml-names.js";
import { readXml, type XmlElement } from "../../src/diagram-pivot/xml-read.js";
import { readZip, type ZipReadEntry } from "../../src/diagram-pivot/zip-read.js";
import { pack } from "../../src/diagram-pivot/pptx/opc.js";

// Independent fixture oracle. Only the generic E4 readers touch the bytes.
const office = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/";
const pkg = "http://schemas.openxmlformats.org/package/2006/";
const p = "http://schemas.openxmlformats.org/presentationml/2006/main";
const mime = "application/vnd.openxmlformats-officedocument.";
const types: Record<string, string> = {
  officeDocument: mime + "presentationml.presentation.main+xml",
  slide: mime + "presentationml.slide+xml", slideMaster: mime + "presentationml.slideMaster+xml",
  slideLayout: mime + "presentationml.slideLayout+xml", theme: mime + "theme+xml",
  tags: mime + "presentationml.tags+xml", customXml: "application/xml",
};
function attr(node: XmlElement, key: string) {
  const a = node.attributes.find((item) => item.name === key);
  assert(a?.value, key);
  if (key === "r:id") assert.equal(a.namespaceURI, office.slice(0, -1));
  return a.value;
}
function find(root: XmlElement, name: string): XmlElement[] {
  const nodes = root.children.filter((c): c is XmlElement => typeof c !== "string");
  return nodes.flatMap((n) => n.name === name ? [n] : find(n, name));
}
function one(root: XmlElement, name: string) {
  const items = find(root, name);
  assert.equal(items.length, 1, name);
  return items[0]!;
}
function check(entries: readonly ZipReadEntry[], ids: number[]) {
  const files = new Map(entries.map((e) => [e.name, e.bytes]));
  assert.equal(new Set(entries.map((e) => e.name.toLowerCase())).size, entries.length, "duplicate part");
  const visited = new Set<string>();
  function xml(path: string, root: string, ns = p) {
    const bytes = files.get(path);
    assert(bytes, "missing target " + path);
    visited.add(path);
    const parsed = readXml(bytes);
    assert(parsed.status === "ok", path);
    assert.equal(parsed.root.name, root);
    assert.equal(parsed.root.namespaceURI, ns);
    return parsed.root;
  }
  const manifest = xml("[Content_Types].xml", "Types", pkg + "content-types");
  const overrides = new Map<string, string>();
  for (const item of find(manifest, "Override")) {
    const name = attr(item, "PartName");
    assert(name.startsWith("/") && files.has(name.slice(1)) && !overrides.has(name));
    overrides.set(name, attr(item, "ContentType"));
  }
  const defaults = new Map(find(manifest, "Default").map((d) => [attr(d, "Extension"), attr(d, "ContentType")]));
  assert.equal(defaults.get("rels"), "application/vnd.openxmlformats-package.relationships+xml");
  assert.equal(defaults.get("xml"), "application/xml");
  function links(source: string, count: number) {
    const dir = posix.dirname(source);
    const path = posix.join(dir, "_rels", posix.basename(source) + ".rels");
    const rels = find(xml(path, "Relationships", pkg + "relationships"), "Relationship");
    assert.equal(rels.length, count);
    const scoped = new Set<string>();
    for (const rel of rels) {
      const id = attr(rel, "Id");
      assert(XML_NAME.test(id) && !id.includes(":"), "invalid relationship ID");
      assert(!scoped.has(id), "duplicate relationship ID");
      scoped.add(id);
      assert(!rel.attributes.some((a) => a.name === "TargetMode"));
    }
    return (kind: string, ref?: XmlElement) => {
      const matches = rels.filter((r) => attr(r, "Type") === office + kind && (!ref || attr(r, "Id") === attr(ref, "r:id")));
      assert.equal(matches.length, 1, "relationship " + kind);
      const name = posix.join(dir, attr(matches[0]!, "Target"));
      assert(files.has(name), "missing target " + name);
      assert.equal(overrides.get("/" + name) ?? defaults.get(posix.extname(name).slice(1)), types[kind], "content type " + name);
      return name;
    };
  }
  const main = links("", 1)("officeDocument");
  const doc = xml(main, "p:presentation");
  const fromMain = links(main, ids.length + 2);
  xml(fromMain("customXml"), "record", "urn:test");
  const master = fromMain("slideMaster", one(doc, "p:sldMasterId"));
  const masterXml = xml(master, "p:sldMaster");
  const fromMaster = links(master, 2);
  xml(fromMaster("theme"), "a:theme", "http://schemas.openxmlformats.org/drawingml/2006/main");
  const layout = fromMaster("slideLayout", one(masterXml, "p:sldLayoutId"));
  xml(layout, "p:sldLayout");
  assert.equal(links(layout, 1)("slideMaster"), master);
  const refs = find(one(doc, "p:sldIdLst"), "p:sldId");
  const actual = refs.map((r) => Number(attr(r, "id")));
  assert.equal(new Set(actual).size, refs.length, "duplicate slide ID");
  assert.deepEqual(actual, ids);
  refs.forEach((ref, i) => {
    const slide = fromMain("slide", ref);
    const tree = xml(slide, "p:sld");
    const shapeIds = find(one(tree, "p:spTree"), "p:cNvPr").map((e) => attr(e, "id"));
    assert.equal(new Set(shapeIds).size, shapeIds.length);
    const fromSlide = links(slide, 2);
    assert.equal(fromSlide("slideLayout"), layout);
    const tag = xml(fromSlide("tags", one(tree, "p:tags")), "p:tagLst");
    assert.equal(attr(one(tag, "p:tag"), "val"), String(ids[i]));
  });
  assert.equal(visited.size, files.size, "unreachable part");
}

const theme = {
  colours: { dk1: "000000", lt1: "FFFFFF", dk2: "111111", lt2: "EEEEEE", accent1: "112233", accent2: "223344",
    accent3: "334455", accent4: "445566", accent5: "556677", accent6: "667788", hlink: "0000FF", folHlink: "800080" },
  majorFont: "Aptos Display", minorFont: "Aptos",
};
const encode = (text: string) => new TextEncoder().encode(text);
function fixture(ids: number[]) {
  const slides = ids.map((id, index) => {
    const relId = index === 0 ? "rId1" : "頁·2";
    const shape = readXml(encode(`<p:sp xmlns:p="${p}" xmlns:r="${office.slice(0, -1)}"><p:nvSpPr>
      <p:cNvPr id="2" name="Shape"/><p:cNvSpPr/><p:nvPr><p:custDataLst><p:tags r:id="${relId}"/></p:custDataLst></p:nvPr>
      </p:nvSpPr><p:spPr/></p:sp>`));
    assert(shape.status === "ok");
    const bytes = encode(`<p:tagLst xmlns:p="${p}"><p:tag name="PAGE" val="${id}"/></p:tagLst>`);
    return { id, objects: [shape.root], tagParts: [{ name: `ppt/tags/tag${id}.xml`, bytes,
      relId, relType: office + "tags", contentType: types.tags! }] };
  });
  const bytes = pack({ width: 12192000, height: 6858000 }, theme, slides, {
    name: "customXml/item1.xml", bytes: encode('<record xmlns="urn:test"/>'),
    relId: "rId1", relType: office + "customXml", contentType: "application/xml",
  });
  assert(bytes instanceof Uint8Array);
  const zip = readZip(bytes);
  assert(zip.status === "ok");
  return zip.entries;
}

it.each([[[256]], [[912, 256, 777]]])("traverses the package in page order %j", (ids) => check(fixture(ids), ids));

it("rejects a duplicate ZIP name", () => {
  const entries = fixture([256]);
  expect(() => check([...entries, entries[0]!], [256])).toThrow("duplicate part");
});

it.each([
  ["_rels/.rels", 'Id="rId1"', 'Id="a:b"', "invalid relationship ID"],
  ["_rels/.rels", 'Id="rId1"', 'Id="1bad"', "invalid relationship ID"],
  ["ppt/presentation.xml", /<p:sldMasterId [^>]+>/, "", "p:sldMasterId"],
  ["ppt/_rels/presentation.xml.rels", "slides/slide1.xml", "slides/gone.xml", "missing target"],
  ["[Content_Types].xml", types.slide!, types.tags!, "content type"],
  ["ppt/presentation.xml", 'id="912"', 'id="256"', "duplicate slide ID"],
  ["ppt/slides/_rels/slide1.xml.rels", /Id="(?!rId1")[^"]+"/, 'Id="rId1"', "duplicate relationship ID"],
  ["ppt/slides/slide1.xml", 'r:id="rId1"', 'r:id="gone"', "relationship tags"],
] as const)("rejects damage in %s (%s)", (path, before, after, reason) => {
  const entries = fixture([912, 256]).map((e) => e.name !== path ? e :
    { name: path, bytes: encode(new TextDecoder().decode(e.bytes).replace(before, after)) });
  expect(() => check(entries, [912, 256])).toThrow(reason);
});
