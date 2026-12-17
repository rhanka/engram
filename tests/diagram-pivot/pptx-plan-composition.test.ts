import { describe, expect, it } from "vitest";
import { readComposition, type CompositionBlock } from "../../src/diagram-pivot/composition-read.js";
import { FOCUS_COMPOSITION_PIN } from "../../src/diagram-pivot/composition-schema.js";
import { plan } from "../../src/diagram-pivot/pptx/plan-composition.js";

const em = 127000;
const boxEMU = { x: 5, y: 7, width: 4 * em, height: em };
const metrics = { fontSizePt: 10, lineHeightPt: 10, maxLines: 1, typeface: "Fixture" };
const frame = { boxEMU, ...metrics };
const tall = { ...frame, maxLines: 3, boxEMU: { ...boxEMU, height: 3 * em } };

function checked(...blocks: CompositionBlock[]) {
  const read = readComposition({ pages: [{ id: "p", role: "stakes", blocks }] }, FOCUS_COMPOSITION_PIN);
  if (read.status !== "ok") throw Error("invalid fixture");
  return read;
}

describe("pptx-plan-composition", () => {
  it("cuts at every declared UTF-16 offset in source order, retaining the original styled runs", () => {
    const c = checked({
      kind: "paragraph", sectionId: "s", splitPoints: [5, 2],
      runs: [{ kind: "strong", text: "abc" }, { kind: "emphasis", text: "🙂de" }, { kind: "plain", text: "f" }],
    });
    const frames = { stakes: { paragraph: frame } };
    const paragraph = {
      kind: "paragraph", blockId: "s", sectionId: "s", boxEMU, metrics,
      runs: [{ text: "abc", bold: true }, { text: "🙂de", italic: true }, { text: "f" }],
    };
    const expected = [
      { pageId: "p", role: "stakes", continuationIndex: 0, slideKey: '["p",0]',
        fragments: [{ ...paragraph, range: [0, 2] }] },
      { pageId: "p", role: "stakes", continuationIndex: 1, slideKey: '["p",1]',
        fragments: [{ ...paragraph, range: [2, 5] }] },
      { pageId: "p", role: "stakes", continuationIndex: 2, slideKey: '["p",2]',
        fragments: [{ ...paragraph, range: [5, 8] }] },
    ];
    expect(plan(c, frames)).toStrictEqual(expected);
    expect(plan(c, frames)).toStrictEqual(expected);
  });

  it("honours a declared cut even when the text fits and resets numbering per page", () => {
    const c = readComposition({ pages: [
      { id: "a", role: "title", blocks: [{ kind: "heading", sectionId: "h", text: "abcd", splitPoints: [1] }] },
      { id: "b", role: "diagram", blocks: [{ kind: "diagram", sectionId: "d", frame: "wide" }] },
    ] }, FOCUS_COMPOSITION_PIN);
    if (c.status !== "ok") throw Error("invalid fixture");
    expect(plan(c, { title: { heading: frame }, diagram: { wide: tall } })).toMatchObject([
      { slideKey: '["a",0]', title: { kind: "heading", level: 1, range: [0, 1] }, fragments: [] },
      { slideKey: '["a",1]', title: { kind: "heading", range: [1, 4] }, fragments: [] },
      { slideKey: '["b",0]', fragments: [{ kind: "diagram", sectionId: "d", frame: "wide", boxEMU: tall.boxEMU }] },
    ]);
  });

  it("keeps wraps on one slide and prints the destination before measuring", () => {
    const c = checked({ kind: "paragraph", sectionId: "s", runs: [{ kind: "link", text: "Go", href: "#a" }] });
    expect(plan(c, { stakes: { paragraph: tall } })).toMatchObject([
      { fragments: [{ range: [0, 7], runs: [{ text: "Go (#a)" }] }] },
    ]);
  });

  it("resets occupied frames on each continuation and preserves surrounding blocks", () => {
    const c = checked(
      { kind: "heading", sectionId: "intro", text: "A" },
      { kind: "heading", sectionId: "body", text: "BC", splitPoints: [1] },
      { kind: "heading", sectionId: "end", text: "D", splitPoints: [] },
    );
    expect(plan(c, { stakes: { heading: tall } })).toMatchObject([
      { title: { sectionId: "intro" }, fragments: [
        { sectionId: "body", range: [0, 1], boxEMU: { y: em + 7 } },
      ] },
      { fragments: [
        { sectionId: "body", range: [1, 2], boxEMU: { y: 7 } },
        { sectionId: "end", range: [0, 1], boxEMU: { y: em + 7 } },
      ] },
    ]);
  });

  it("never adds a cut to rescue an overflowing section with no split", () => {
    const c = checked({ kind: "paragraph", sectionId: "s", runs: [{ kind: "plain", text: "abcde" }] });
    expect(plan(c, { stakes: { paragraph: frame } })).toStrictEqual({
      status: "refused", diagnostics: [{
        kind: "refused", code: "codec-content-unfit", path: "s", message: "cannot place declared fragment",
      }],
    });
  });

  it("carries later blocks only on the final continuation and stacks items within their frame", () => {
    const c = checked(
      { kind: "list", sectionId: "l", items: ["one", "two", "end"], splitPoints: [2] },
      { kind: "references", sectionId: "r", citationRefs: ["A", "B"], splitPoints: [1] },
    );
    const refs = { ...frame, boxEMU: { ...boxEMU, x: 9 * em } };
    expect(plan(c, { stakes: { list: tall, references: refs } })).toMatchObject([
      { fragments: [
        { kind: "list-item", itemIndex: 0, boxEMU: { x: em + 5, y: 7 }, marker: { runs: [{ text: "•" }] } },
        { kind: "list-item", itemIndex: 1, boxEMU: { y: em + 7 }, range: [0, 3] },
      ] },
      { fragments: [{ kind: "list-item", itemIndex: 2 }, { kind: "reference", ref: "A" }] },
      { fragments: [{ kind: "reference", ref: "B", runs: [{ text: "B" }] }] },
    ]);
  });

  it("allows empty collections with room left and consumes no extra lines", () => {
    const c = checked(
      { kind: "list", sectionId: "l", items: [] },
      { kind: "list", sectionId: "item", items: ["a"] },
      { kind: "references", sectionId: "r", citationRefs: [] },
      { kind: "references", sectionId: "ref", citationRefs: ["b"] },
      { kind: "table", sectionId: "header", columns: ["c"], rows: [] },
      { kind: "table", sectionId: "t", columns: [], rows: [] },
    );
    expect(plan(c, { stakes: { list: frame, references: frame, table: tall } })).toMatchObject([
      { fragments: [
        { kind: "list-item", sectionId: "item", boxEMU: { y: 7 } },
        { kind: "reference", sectionId: "ref", boxEMU: { y: 7 } },
        { kind: "table", sectionId: "header", boxEMU: { y: 7, height: em } },
        { kind: "table", sectionId: "t", rowRange: [0, 0], headers: [], rows: [],
          boxEMU: { x: 5, y: 7 + em, width: 4 * em, height: 0 } },
      ] },
    ]);
  });

  it("uses body row indices, with a single header row and distinct cell boxes on each slide", () => {
    const c = checked({ kind: "table", sectionId: "t", columns: ["A", "B"],
      rows: [["aa", "b"], ["c", "d"]], splitPoints: [1] });
    const headers = [{ runs: [{ text: "A" }] }, { runs: [{ text: "B" }] }];
    expect(plan(c, { stakes: { table: tall } })).toMatchObject([
      { fragments: [{ kind: "table", rowRange: [0, 1], headers, rows: [[
        { runs: [{ text: "aa" }], boxEMU: { x: 5, y: 7 + em, width: 2 * em } },
        { runs: [{ text: "b" }], boxEMU: { x: 5 + 2 * em } },
      ]] }] },
      { fragments: [{ rowRange: [1, 2], headers, rows: [[{ runs: [{ text: "c" }] }, { runs: [{ text: "d" }] }]] }] },
    ]);
  });
});
