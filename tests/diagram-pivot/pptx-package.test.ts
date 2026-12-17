import assert from "node:assert/strict";
import { expect, it } from "vitest";
import { pack, type Part, type Slide } from "../../src/diagram-pivot/pptx/opc.js";
import { readXml } from "../../src/diagram-pivot/xml-read.js";
import { readZip } from "../../src/diagram-pivot/zip-read.js";

const size = { width: 12192000, height: 6858000 };
const colours = {
  dk1: "101010", lt1: "FAFAFA", dk2: "102030", lt2: "EFEFEF",
  accent1: "112233", accent2: "334455", accent3: "556677", accent4: "778899",
  accent5: "99AABB", accent6: "BBAA99", hlink: "0000FF", folHlink: "990099",
};
const theme = { colours, majorFont: "A & B", minorFont: "C" };
const blank: Slide = { id: 256, objects: [], tagParts: [] };
const p = "http://schemas.openxmlformats.org/presentationml/2006/main";
const r = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const encode = (xml: string) => new TextEncoder().encode(xml);

function sample(reverse: boolean) {
  const tags: Part[] = ["z", "A"].map((key) => ({
    name: `ppt/tags/${key}.xml`, contentType: "application/vnd.openxmlformats-officedocument.presentationml.tags+xml",
    relId: "tag" + key, relType: r + "/tags", bytes: encode(`<p:tagLst xmlns:p="${p}"/>`),
  }));
  const objects = tags.map(({ relId }, i) => {
    const attributes = [`id="${i + 2}"`, `name="${relId}"`];
    const xml = readXml(encode(`<p:sp xmlns:p="${p}" xmlns:r="${r}"><p:nvSpPr>
      <p:cNvPr ${(reverse ? attributes.reverse() : attributes).join(" ")}/><p:cNvSpPr/>
      <p:nvPr><p:custDataLst><p:tags r:id="${relId}"/></p:custDataLst></p:nvPr>
      </p:nvSpPr><p:spPr/></p:sp>`));
    assert(xml.status === "ok");
    return xml.root;
  });
  const permuted = Object.fromEntries(Object.entries(colours).reverse()) as typeof colours;
  const tagParts = Object.freeze(reverse ? tags.reverse() : tags);
  const bytes = pack(size, { ...theme, colours: reverse ? permuted : colours }, [{ ...blank, objects, tagParts }]);
  assert(bytes instanceof Uint8Array);
  return bytes;
}

it("writes identical bytes across calls, input map and attribute permutations, and time zones", () => {
  const original = process.env.TZ;
  try {
    process.env.TZ = "UTC";
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const bytes = sample(false);
    assert.deepEqual(sample(false), bytes);
    assert.deepEqual(sample(true), bytes);
    process.env.TZ = "Pacific/Kiritimati";
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).not.toEqual(zone);
    assert.deepEqual(sample(true), bytes);
    const zip = readZip(bytes);
    assert(zip.status === "ok");
    const names = zip.entries.map((e) => e.name);
    expect(names.filter((n) => n.startsWith("ppt/tags/"))).toEqual(["ppt/tags/A.xml", "ppt/tags/z.xml"]);
    const view = new DataView(bytes.buffer, bytes.byteOffset);
    let offset = 0;
    for (const entry of zip.entries) {
      expect(view.getUint16(offset + 8, true)).toBe(0); // STORED
      expect(view.getUint32(offset + 10, true)).toBe(0x00210000); // DOS epoch
      offset += 30 + view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true) + entry.bytes.length;
    }
  } finally {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  }
});

it("writes the supplied EMUs and all resolved theme slots on a blank slide without carriers", () => {
  const bytes = pack(size, theme, [blank]);
  assert(bytes instanceof Uint8Array);
  const zip = readZip(bytes);
  assert(zip.status === "ok");
  const text = (name: string) => new TextDecoder().decode(zip.entries.find((e) => e.name === name)!.bytes);
  expect(text("ppt/presentation.xml")).toContain('<p:sldSz cx="12192000" cy="6858000"');
  expect(text("ppt/_rels/presentation.xml.rels")).not.toContain("customXml");
  const xml = text("ppt/theme/theme1.xml");
  for (const [slot, colour] of Object.entries(colours)) {
    expect(xml).toContain(`<a:${slot}><a:srgbClr val="${colour}"/></a:${slot}>`);
  }
  expect(xml).toContain('<a:majorFont><a:latin typeface="A &amp; B"/>');
  expect(xml).toContain('<a:minorFont><a:latin typeface="C"/>');
});

it("refuses invalid slide IDs, sizes, colour slots and collisions without a file", () => {
  for (const id of [255, 256.5, 0x80000000]) {
    expect(pack(size, theme, [{ ...blank, id }])).toMatchObject({ status: "refused" });
  }
  expect(pack(size, theme, [blank, blank])).toMatchObject({ status: "refused" });
  expect(pack({ ...size, width: 0 }, theme, [blank])).toMatchObject({ status: "refused" });
  expect(pack(size, { ...theme, colours: { ...colours, dk1: "red" } }, [blank])).toMatchObject({ status: "refused" });
  const part = { name: "ppt/tags/a.xml", relType: r + "/tags", relId: "tagA",
    contentType: "application/vnd.openxmlformats-officedocument.presentationml.tags+xml", bytes: encode("<x/>") };
  const withParts = (...tagParts: Part[]) => pack(size, theme, [{ ...blank, tagParts }]);
  expect(withParts(part, { ...part, name: "ppt/tags/b.xml" })).toMatchObject({ status: "refused" });
  expect(withParts(part, { ...part, name: "ppt/tags/A.xml", relId: "tagB" })).toMatchObject({ status: "refused" });
});

it("propagates a writeXml refusal", () => {
  const result = pack(size, { ...theme, minorFont: "a\u0000b" }, [blank]);
  expect(result).toMatchObject({ status: "refused", diagnostics: [{ code: "codec-read-malformed" }] });
});

function taggedPage(id: string): Slide {
  const parsed = readXml(encode(`<p:sp xmlns:p="${p}" xmlns:r="${r}"><p:nvSpPr>
    <p:cNvPr id="${id}" name="First"/><p:cNvSpPr/><p:nvPr><p:custDataLst><p:tags r:id="t1"/></p:custDataLst></p:nvPr>
    </p:nvSpPr><p:spPr/></p:sp>`));
  assert(parsed.status === "ok");
  const part = { name: "ppt/tags/t1.xml", relType: r + "/tags", relId: "t1",
    contentType: "application/vnd.openxmlformats-officedocument.presentationml.tags+xml",
    bytes: encode(`<p:tagLst xmlns:p="${p}"/>`) };
  return { ...blank, objects: [parsed.root], tagParts: [part] };
}

it.each(["0", "01", "4294967296"])("refuses noncanonical or out-of-range shape ID %s", (id) => {
  expect(pack(size, theme, [taggedPage(id)])).toMatchObject({ status: "refused" });
});

it.each([["1", "2"], ["4294967295", "1"]])("accepts shape ID %s and assigns root group ID %s", (id, group) => {
  const page = taggedPage(id);
  const bytes = pack(size, theme, [page]);
  assert(bytes instanceof Uint8Array);
  const zip = readZip(bytes);
  assert(zip.status === "ok");
  const xml = zip.entries.find((entry) => entry.name === "ppt/slides/slide1.xml")!;
  expect(new TextDecoder().decode(xml.bytes)).toContain(`<p:nvGrpSpPr><p:cNvPr id="${group}"`);
});

it("refuses duplicate shape IDs and dangling tag links", () => {
  const page = taggedPage("1");
  expect(pack(size, theme, [{ ...page, objects: [...page.objects, ...page.objects] }])).toMatchObject({ status: "refused" });
  expect(pack(size, theme, [{ ...page, tagParts: [] }])).toMatchObject({ status: "refused" });
});
