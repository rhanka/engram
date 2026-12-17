import { describe, expect, it } from "vitest";
import { READ_BOUNDS, READ_LIMITS, type ReadLimitName } from "../../src/diagram-pivot/bounds.js";
import { readArchive } from "../../src/diagram-pivot/pptx/read-archive.js";
import { buildRawZip, deflateEntry, nodeInflateRaw, storedEntry, type RawFixtureEntry } from "./zip-fixture.js";

const { archive, xml, file } = READ_BOUNDS;
const enc = (s: string) => new TextEncoder().encode(s);
const pkg = "http://schemas.openxmlformats.org/package/2006";
const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const p = "http://schemas.openxmlformats.org/presentationml/2006/main";
const link = (type: string, target: string) => `<Relationships xmlns="${pkg}/relationships">` +
  `<Relationship Id="a" Type="${rel}/${type}" Target="${target}"/></Relationships>`;

// Exactly 6 + 3 + 5 + 3 + 1 lexical tokens, including the two relationship parts.
const deck = [
  storedEntry("[Content_Types].xml", enc(`<Types xmlns="${pkg}/content-types">` +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/><Default Extension="bin" ContentType="application/octet-stream"/>' +
    '<Override PartName="/s.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/></Types>')),
  storedEntry("_rels/.rels", enc(link("officeDocument", "p.xml"))),
  storedEntry("p.xml", enc(`<presentation xmlns="${p}" xmlns:r="${rel}"><sldIdLst>` +
    '<sldId id="256" r:id="a"/></sldIdLst></presentation>')),
  storedEntry("_rels/p.xml.rels", enc(link("slide", "s.xml"))),
  storedEntry("s.xml", enc(`<sld xmlns="${p}"/>`)),
];
const read = (...extra: RawFixtureEntry[]) => readArchive(buildRawZip([...deck, ...extra]), nodeInflateRaw);
const binary = (name: string, size = 0) => storedEntry(name, new Uint8Array(size));
function refused(result: ReturnType<typeof read>, path: ReadLimitName) {
  const { code } = READ_LIMITS.find(row => row.name === path)!;
  expect(result).toEqual({ status: "refused", diagnostics: [{ kind: "refused", code, path, message: expect.any(String) }] });
}

describe("pptx-bounds on raw ZIP parts", () => {
  it("file.bytes and archive.inflatedPerEntryBytes", () => {
    const n = archive.inflatedPerEntryBytes;
    const overhead = buildRawZip([...deck, binary("a.bin"), binary("b.bin")]).length;
    const at = buildRawZip([...deck, binary("a.bin", n), binary("b.bin", file.bytes - overhead - n)]);
    expect(at.length).toBe(file.bytes);
    expect(readArchive(at).status).toBe("ok");
    const over = new Uint8Array(file.bytes + 1);
    over.set(at);
    over[at.length - 2] = 1; // EOCD comment length, followed by the single extra byte.
    refused(readArchive(over), "file.bytes");
    refused(read(binary("a.bin", n + 1)), "archive.inflatedPerEntryBytes");
  });

  it("archive.entries and archive.nameBytes", () => {
    const parts = Array.from({ length: archive.entries - deck.length - 1 }, (_, i) => binary(`${i}.bin`));
    const base = "x".repeat(archive.nameBytes - 4);
    const full = [...parts, binary(base + ".bin")];
    expect(read(...full).status).toBe("ok");
    refused(read(...full, binary("extra.bin")), "archive.entries");
    refused(read(binary(base + "x.bin")), "archive.nameBytes");
  });

  it("archive.ratio at 200 and one more inflated byte", () => {
    const at = deflateEntry("r.bin", new Uint8Array(4200));
    const over = deflateEntry("r.bin", new Uint8Array(4201));
    expect(at.compressed.length * archive.ratio).toBe(4200);
    expect(over.compressed.length).toBe(at.compressed.length);
    expect(read(at).status).toBe("ok");
    refused(read(over), "archive.ratio");
  });

  it("archive.inflatedTotalBytes includes XML and binary parts", () => {
    const n = archive.inflatedPerEntryBytes;
    const plain = new Uint8Array(n);
    // A deterministic prefix keeps these real deflate streams below the ratio bound.
    for (let i = 0, state = 1; i < 400 * 1024; i++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      plain[i] = state >>> 24;
    }
    const part = deflateEntry("0.bin", plain);
    const seven = Array.from({ length: 7 }, (_, i) => ({ ...part, nameBytes: enc(`${i}.bin`) }));
    const used = deck.reduce((sum, entry) => sum + entry.uncompressedSize, 7 * n);
    const last = deflateEntry("7.bin", plain.subarray(0, archive.inflatedTotalBytes - used));
    expect(read(...seven, last).status).toBe("ok");
    refused(read(...seven, last, binary("plus.bin", 1)), "archive.inflatedTotalBytes");
  });
});

const xmlCases = [
  ["xml.depth", xml.depth, (n: number) => "<r>".repeat(n) + "</r>".repeat(n)],
  ["xml.elementsPerPart", xml.elementsPerPart, (n: number) => "<r>" + "<e/>".repeat(n - 1) + "</r>"],
  ["xml.attributesPerElement", xml.attributesPerElement, (n: number) =>
    "<r" + Array.from({ length: n }, (_, i) => ` a${i}=""`).join("") + "/>"],
  ["xml.nameBytes", xml.nameBytes, (n: number) => "<" + "é".repeat(n >> 1) + "x".repeat(n % 2) + "/>"],
  ["xml.attributeBytes", xml.attributeBytes, (n: number) => '<r a="' + "x".repeat(n) + '"/>'],
  ["xml.textBytes", xml.textBytes, (n: number) => "<r>" + "x".repeat(n) + "</r>"],
] as const;

describe("pptx-bounds on XML parts", () => {
  it.each(xmlCases)("%s", (path, n, body) => {
    const attempt = (count: number) => read(storedEntry("other.xml", enc(body(count))));
    expect(attempt(n).status).toBe("ok");
    refused(attempt(n + 1), path);
  });

  it("xml.tokensPerFile counts declarations, dropped comments, PI and coalesced text across parts", () => {
    const a = storedEntry("a.xml", enc('<?xml version="1.0"?><x>t<![CDATA[y]]></x><?z?>'));
    const b = (delta: number) => storedEntry("b.xml", enc("<b/>" + "<!---->".repeat(xml.tokensPerFile - 18 - 6 - 1 + delta)));
    expect(read(a, b(0)).status).toBe("ok");
    refused(read(a, b(1)), "xml.tokensPerFile");
  });
});
