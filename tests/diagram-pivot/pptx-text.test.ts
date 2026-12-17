import { describe, expect, it } from "vitest";
import { textShape, type PlacedText } from "../../src/diagram-pivot/pptx/text.js";
import { writeXml } from "../../src/diagram-pivot/xml-write.js";
import { readXml } from "../../src/diagram-pivot/xml-read.js";

const boxEMU = { x: 31, y: 42, width: 304800, height: 457200 }; // 2.4 em, three 12 pt lines
const metrics = { boxEMU, fontSizePt: 10, lineHeightPt: 12, maxLines: 3, typeface: "Fixture", knownFont: true };
const placed: PlacedText = {
  blockId: "paragraph-1", boxEMU, range: [2, 11],
  runs: [{ text: "xxab " }, { text: "cd", bold: true }, { text: "e\n&🙂z", italic: true }],
};

function render(fragment: PlacedText): string {
  const shape = textShape(fragment, metrics, 17);
  if (shape.status !== "ok") throw new Error(JSON.stringify(shape.diagnostics));
  const written = writeXml(shape.object);
  if (written.status !== "ok") throw new Error(JSON.stringify(written.diagnostics));
  expect(readXml(written.bytes)).toMatchObject({ status: "ok", root: { name: "p:sp" } });
  return new TextDecoder().decode(written.bytes);
}

describe("pptx text shapes", () => {
  it("renders just the half-open range as editable paragraphs with native soft breaks", () => {
    const xml = render({ ...placed, range: [2, 12] });
    expect(xml.match(/<a:p>/g)).toHaveLength(2);
    expect(xml.match(/<a:br\b/g)).toHaveLength(1);
    expect(xml.match(/<a:t>.*?<\/a:t>/g)).toEqual(["<a:t>ab </a:t>", "<a:t>cd</a:t>", "<a:t>e</a:t>", "<a:t>&amp;🙂</a:t>"]);
    expect(xml).toMatch(/<a:rPr[^>]* b="1"[^>]*>.*?<a:t>cd<\/a:t>/);
    expect(xml).toMatch(/<a:rPr[^>]* i="1"[^>]*>.*?<a:t>e<\/a:t>/);
    expect(xml).toContain('<p:cNvPr id="17"');
    expect(xml).toContain('<a:off x="31" y="42"/>');
    expect(xml).toContain('<a:ext cx="304800" cy="457200"/>');
    expect(xml).toContain('<a:spcPts val="1200"/>');
    expect(xml).toContain('sz="1000"');
    expect(xml).toContain('typeface="Fixture"');
    expect(xml).toContain("<a:noAutofit/>");
    expect(render({ ...placed, range: [2, 12] })).toBe(xml);
  });

  it("preserves empty paragraphs and clips both ends within one styled run", () => {
    const xml = render({ ...placed, range: [1, 5], runs: [{ text: "Xa\n\nbY", bold: true }] });
    expect(xml.match(/<a:p>/g)).toHaveLength(3);
    expect(xml.match(/<a:t>.*?<\/a:t>/g)).toEqual(["<a:t>a</a:t>", "<a:t>b</a:t>"]);
    expect(xml.match(/ b="1"/g)).toHaveLength(2);
  });

  it("refuses invalid ranges and an overflowing placement without a partial shape", () => {
    for (const range of [[2, 11], [-1, 2], [2, 14], [3, 1], [0.5, 1]] as const) {
      expect(textShape({ ...placed, range }, metrics, 17)).toMatchObject({ status: "refused" });
    }
    const overflow = { ...placed, range: [2, 12] as const, boxEMU: { ...boxEMU, height: 1 } };
    const result = textShape(overflow, metrics, 17);
    expect(result).toMatchObject({ status: "refused", diagnostics: [{ code: "codec-content-unfit", path: "paragraph-1" }] });
    expect(result).not.toHaveProperty("object");
  });

  it("writes the supplied or default text shape name and escapes XML attributes", () => {
    const fragment = { ...placed, range: [2, 12] as const };
    for (const [shape, expected] of [
      [textShape(fragment, metrics, 7, "deck-7"), "deck-7"],
      [textShape(fragment, metrics, 7), "Text 7"],
      [textShape(fragment, metrics, 7, 'A & "B" <C>'), "A &amp; &quot;B&quot; &lt;C&gt;"],
    ] as const) {
      if (shape.status !== "ok") throw new Error(JSON.stringify(shape.diagnostics));
      const written = writeXml(shape.object);
      if (written.status !== "ok") throw new Error(JSON.stringify(written.diagnostics));
      const xml = new TextDecoder().decode(written.bytes);
      expect(xml.match(/<p:cNvPr\b[^>]* name="([^"]*)"/)?.[1]).toBe(expected);
    }
    expect(textShape(fragment, metrics, 7, "bad\u0000name")).toMatchObject({ status: "refused" });
  });
});
