import { describe, expect, it } from "vitest";
import { readComposition, type CheckedComposition, type CompositionBlock } from "../../src/diagram-pivot/composition-read.js";
import { FOCUS_COMPOSITION_PIN } from "../../src/diagram-pivot/composition-schema.js";
import { plan } from "../../src/diagram-pivot/pptx/plan-composition.js";

const unit = 127000;
const frame = {
  boxEMU: { x: 0, y: 0, width: 3 * unit, height: unit },
  fontSizePt: 10, lineHeightPt: 10, maxLines: 1, typeface: "Fixture",
};
const frames = { title: { heading: frame, paragraph: frame, wide: frame, list: frame, table: frame, references: frame } };
const heading = { kind: "heading", sectionId: "s", text: "abc" } as const;

function checked(...blocks: CompositionBlock[]) {
  const c = readComposition({ pages: [{ id: "p", role: "title", blocks }] }, FOCUS_COMPOSITION_PIN);
  if (c.status !== "ok") throw Error("invalid fixture");
  return c;
}

function refused(result: ReturnType<typeof plan>, code: string, path: string) {
  expect(result).toStrictEqual({ status: "refused", diagnostics: [
    { kind: "refused", code, path, message: expect.any(String) },
  ] });
}

describe("pptx-plan-composition-refusals", () => {
  it("rejects raw pages even if well formed", () => {
    refused(plan({ pages: [] } as unknown as CheckedComposition, frames), "codec-input-invalid", "$");
  });

  it("rejects a forged ok with malformed pages", () => {
    const forged = { status: "ok", pages: [null] } as unknown as CheckedComposition;
    refused(plan(forged, frames), "codec-input-invalid", "$.pages[0]");
  });

  it("does not execute a pages accessor on a forged ok", () => {
    const forged = { status: "ok" as const, get pages(): never { throw Error("getter executed"); } };
    refused(plan(forged, frames), "codec-input-invalid", "$.pages");
  });

  it("requires role metrics even on an empty page", () => {
    refused(plan(checked(), {}), "codec-input-missing", "metricsByRoleAndFrame.title");
  });

  it("requires the exact narrative frame", () => {
    refused(plan(checked(heading), { title: { paragraph: frame } }),
      "codec-input-missing", "metricsByRoleAndFrame.title.heading");
  });

  it("never borrows an inherited diagram frame", () => {
    refused(plan(checked({ kind: "diagram", sectionId: "s", frame: "constructor" }), frames),
      "codec-input-missing", "metricsByRoleAndFrame.title.constructor");
  });

  it("cannot place two diagrams into the same frame", () => {
    const slot = { kind: "diagram", frame: "wide" } as const;
    const c = checked({ ...slot, sectionId: "one" }, { ...slot, sectionId: "two" });
    refused(plan(c, frames), "codec-content-unfit", "two");
  });

  it.each([
    ["fractional width", { width: 1.5 }],
    ["zero height", { height: 0 }],
  ])("rejects a diagram frame with %s", (_, size) => {
    const wide = { ...frame, boxEMU: { ...frame.boxEMU, ...size } };
    const c = checked({ kind: "diagram", sectionId: "s", frame: "wide" });
    refused(plan(c, { title: { wide } }), "codec-content-unfit", "s");
  });

  it.each([
    ["terminal offset", { ...heading, splitPoints: [3] }],
    ["past the end", { ...heading, splitPoints: [4] }],
    ["surrogate pair", { ...heading, text: "🙂a", splitPoints: [1] }],
    ["CRLF", { ...heading, text: "a\r\nb", splitPoints: [2] }],
    ["diagram", { kind: "diagram", sectionId: "s", frame: "wide", splitPoints: [1] }],
    ["past the last item", { kind: "list", sectionId: "s", items: ["a"], splitPoints: [2] }],
    ["terminal body row", { kind: "table", sectionId: "s", columns: [], rows: [["a"]], splitPoints: [1] }],
    ["terminal citation", { kind: "references", sectionId: "s", citationRefs: ["a"], splitPoints: [1] }],
  ] as const)("cannot honour a split at %s", (_, block) => {
    // Give each half enough space so overflow cannot mask a bad text boundary.
    const room = { ...frame, maxLines: 3, boxEMU: { ...frame.boxEMU, height: 3 * unit } };
    refused(plan(checked(block), { title: { ...frames.title, heading: room } }), "codec-content-unfit", "s");
  });

  it.each([
    ["oversized prefix", { ...heading, text: "abcde", splitPoints: [4] }],
    ["oversized middle", { ...heading, text: "abcdef", splitPoints: [1, 5] }],
    ["oversized suffix", { ...heading, text: "abcde", splitPoints: [1] }],
    ["inline link", { kind: "paragraph", sectionId: "s", runs: [{ kind: "link", text: "A", href: "#b" }] }],
    ["list indentation", { kind: "list", sectionId: "s", items: ["abc"] }],
    ["table cell", { kind: "table", sectionId: "s", columns: [], rows: [["abcd"]] }],
    ["header and body", { kind: "table", sectionId: "s", columns: ["A"], rows: [["a"]] }],
    ["citation count", { kind: "references", sectionId: "s", citationRefs: ["a", "b"] }],
  ] as const)("refuses %s exceeding the frame", (_, block) => {
    refused(plan(checked(block), frames), "codec-content-unfit", "s");
  });

  it.each([
    ["line count", { ...frame, boxEMU: { ...frame.boxEMU, height: 2 * unit } }],
    ["physical height", { ...frame, maxLines: 2 }],
  ])("counts prior blocks against the frame's %s", (_, metric) => {
    const c = checked(heading, { ...heading, sectionId: "second" });
    refused(plan(c, { title: { heading: metric } }), "codec-content-unfit", "second");
  });

  it("propagates duplicate slide identities", () => {
    const c = readComposition({ pages: [...checked().pages, ...checked().pages] }, FOCUS_COMPOSITION_PIN);
    if (c.status !== "ok") throw Error("invalid fixture");
    refused(plan(c, frames), "codec-plan-invalid", "plan[1].slideKey");
  });
});
