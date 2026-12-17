import { describe, expect, it } from "vitest";
import { readComposition, type CompositionBlock } from "../../src/diagram-pivot/composition-read.js";
import { FOCUS_COMPOSITION_PIN } from "../../src/diagram-pivot/composition-schema.js";

const read = (value: unknown) => readComposition(value, FOCUS_COMPOSITION_PIN);
const heading = { kind: "heading", sectionId: "a", text: "" } as const;
const paragraph = {
  kind: "paragraph", sectionId: "b", splitPoints: [4, 2],
  runs: [
    { kind: "plain", text: "Go" }, { kind: "strong", text: " to" },
    { kind: "emphasis", text: " the" }, { kind: "link", text: " source", href: "#a" },
  ],
} as const;
const blocks: readonly CompositionBlock[] = [
  heading, paragraph,
  { kind: "list", sectionId: "c", items: ["", "item"] },
  { kind: "table", sectionId: "d", columns: ["key"], rows: [["x"], []] },
  { kind: "diagram", sectionId: "e", frame: "overview" },
  { kind: "references", sectionId: "f", citationRefs: ["ref1", "ref1"], splitPoints: [] },
];
const page = { id: "p", role: "title", blocks };
const withBlock = (block: unknown) => ({ pages: [{ ...page, blocks: [heading, block] }] });
const at = "$.pages[0].blocks[1]";

describe("composition-read", () => {
  it("preserves all seven roles, six block kinds, four run kinds and declared split order", () => {
    const roles = ["stakes", "question", "diagram", "outcome", "trace", "references"];
    const pages = [page, ...roles.map(role => ({ id: role, role, blocks: [] }))];
    expect(read({ pages })).toStrictEqual({ status: "ok", pages });
  });

  it.each([
    ["unknown block kind", withBlock({ ...heading, kind: "image" }), at + ".kind"],
    ["unknown role", { pages: [{ ...page, role: "intro" }] }, "$.pages[0].role"],
    ["extra root field", { pages: [], other: false }, "$.other"],
    ["extra page field", { pages: [{ ...page, title: "" }] }, "$.pages[0].title"],
    ["extra block field", withBlock({ ...heading, runs: [] }), at + ".runs"],
    ["extra run field", withBlock({ ...paragraph, runs: [{ kind: "plain", text: "", href: "x" }] }), at + ".runs[0].href"],
    ["non-positive split", withBlock({ ...heading, splitPoints: [1, 0] }), at + ".splitPoints[1]"],
    ["fractional split", withBlock({ ...heading, splitPoints: [1.5] }), at + ".splitPoints[0]"],
    ["repeated split", withBlock({ ...heading, splitPoints: [3, 3] }), at + ".splitPoints[1]"],
    ["unknown run", withBlock({ ...paragraph, runs: [{ kind: "code", text: "" }] }), at + ".runs[0].kind"],
    ["empty link", withBlock({ ...paragraph, runs: [{ kind: "link", text: "", href: "" }] }), at + ".runs[0].href"],
    ["empty id", { pages: [{ ...page, id: "" }] }, "$.pages[0].id"],
    ["empty section", withBlock({ ...heading, sectionId: "" }), at + ".sectionId"],
    ["empty frame", withBlock({ kind: "diagram", sectionId: "e", frame: "" }), at + ".frame"],
    ["empty citation", withBlock({ kind: "references", sectionId: "f", citationRefs: [""] }), at + ".citationRefs[0]"],
    ["list item", withBlock({ kind: "list", sectionId: "c", items: [null] }), at + ".items[0]"],
    ["table cell", withBlock({ kind: "table", sectionId: "d", columns: [], rows: [[2]] }), at + ".rows[0][0]"],
    ["wrong root", null, "$"],
    ["array root", [], "$"],
    ["null page", { pages: [null] }, "$.pages[0]"],
    ["symbol key on a page", { pages: [{ ...page, [Symbol("extra")]: 1 }] }, "$.pages[0]"],
    ["extra field on the pages array", { pages: Object.assign([], { extra: 1 }) }, "$.pages"],
    ["undefined optional field", withBlock({ ...heading, splitPoints: undefined }), at + ".splitPoints"],
    ["punctuation in a field", { pages: [], "a.b": true }, '$["a.b"]'],
    ["prototype field", { pages: [], ["__proto__"]: {} }, "$.__proto__"],
  ] as const)("refuses %s at the offending path", (_, value, path) => {
    expect(read(value)).toMatchObject({
      status: "refused", diagnostics: [{ kind: "refused", code: "codec-input-invalid", path }],
    });
  });

  it("keeps the checked pages independent of later edits to the input", () => {
    const input = { pages: [{ ...page, blocks: [{ ...heading }] }] };
    const checked = read(input);
    input.pages[0]!.blocks.length = 0;
    expect(checked).toStrictEqual({ status: "ok", pages: [{ ...page, blocks: [heading] }] });
  });

  it("refuses an accessor without reading it", () => {
    let called = false;
    const value = { get pages() { called = true; return []; } };
    expect(read(value)).toMatchObject({ status: "refused", diagnostics: [{ path: "$.pages" }] });
    expect(called).toBe(false);
  });

  it.each([
    ["block kind", withBlock({ sectionId: "a", text: "" }), at + ".kind"],
    ["run kind", withBlock({ ...paragraph, runs: [{ text: "source" }] }), at + ".runs[0].kind"],
    ["href on a link run", withBlock({ ...paragraph, runs: [{ kind: "link", text: "source" }] }), at + ".runs[0].href"],
    ["page in a sparse array", { pages: [, page] }, "$.pages[0]"],
  ] as const)("names the missing %s", (_, value, path) => {
    expect(read(value)).toMatchObject({
      status: "refused", diagnostics: [{ kind: "refused", code: "codec-input-missing", path }],
    });
  });
});
