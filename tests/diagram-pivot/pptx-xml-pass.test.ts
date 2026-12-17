import { expect, it, vi } from "vitest";
import * as tokenizer from "../../src/diagram-pivot/xml-tokens.js";
import { readArchive } from "../../src/diagram-pivot/pptx/read-archive.js";
import { buildRawZip, deflateEntry, nodeInflateRaw, storedEntry } from "./zip-fixture.js";

const encode = (text: string) => new TextEncoder().encode(text);
const pkg = "http://schemas.openxmlformats.org/package/2006";
const office = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const pml = "http://schemas.openxmlformats.org/presentationml/2006/main";
const rels = (id: string, type: string, target: string) =>
  `<Relationships xmlns="${pkg}/relationships"><Relationship Id="${id}" Type="${office}/${type}" Target="${target}"/></Relationships>`;

// 4 manifest tokens, 4 relationship files of 3 tokens each, 3 empty elements.
const cycle = {
  "[Content_Types].xml": `<Types xmlns="${pkg}/content-types">` +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/></Types>',
  "_rels/.rels": rels("doc", "officeDocument", "deck.xml"),
  "deck.xml": `<presentation xmlns="${pml}"/>`,
  "_rels/deck.xml.rels": rels("master", "slideMaster", "master.xml"),
  "master.xml": `<sldMaster xmlns="${pml}"/>`,
  "_rels/master.xml.rels": rels("layout", "slideLayout", "layout.xml"),
  "layout.xml": `<sldLayout xmlns="${pml}"/>`,
  "_rels/layout.xml.rels": rels("back", "slideMaster", "master.xml"),
};
const parts = Object.entries(cycle).map(([name, body]) => deflateEntry(name, encode(body)));

it("tokenizes each XML part once, including a master/layout cycle and an unreachable part", () => {
  const orphan = "<orphan/>";
  const bytes = buildRawZip([...parts, storedEntry("extra.xml", encode(orphan))]);
  const scan = vi.spyOn(tokenizer, "tokenizeXml");
  try {
    const graph = readArchive(bytes, nodeInflateRaw);
    if (graph.status !== "ok") throw new Error(JSON.stringify(graph));
    expect(graph.relationships.get("layout.xml")?.get("back")?.target).toBe("master.xml");
    const scanned = scan.mock.calls.map(([input]) => new TextDecoder().decode(input));
    expect(scanned).toHaveLength(parts.length + 1);
    expect(scanned.sort()).toEqual([...Object.values(cycle), orphan].sort());
  } finally {
    scan.mockRestore();
  }
});

it("accepts 8,000,000 tokens across parts and refuses the first token of the next part", () => {
  const filler = "<fill/>" + "<!---->".repeat(8_000_000 - 19 - 1);
  const full = [...parts, storedEntry("fill.xml", encode(filler))];
  expect(readArchive(buildRawZip(full), nodeInflateRaw).status).toBe("ok");
  const over = buildRawZip([...full, storedEntry("next.xml", encode("<next/>"))]);
  expect(readArchive(over, nodeInflateRaw)).toMatchObject({
    status: "refused",
    diagnostics: [{ code: "codec-read-too-many", path: "xml.tokensPerFile" }],
  });
});
