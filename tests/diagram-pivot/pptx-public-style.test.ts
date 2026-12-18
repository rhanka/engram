import assert from "node:assert/strict";
import { afterEach, expect, it, vi } from "vitest";
import * as planner from "../../src/diagram-pivot/pptx/plan-composition.js";
import * as adapter from "../../src/diagram-pivot/pptx/variant.js";
import { readArchive } from "../../src/diagram-pivot/pptx/read-archive.js";
import type { XmlElement } from "../../src/diagram-pivot/xml-read.js";
import { attr, child, children } from "./pptx-node-fixture.js";
import { aptos, encode, port, registry } from "./pptx-port-fixture.js";
import { block, mixed, page, pin, prose } from "./pptx-request-decks.js";
import { colours, digest, layers, section } from "./pptx-theme-fixture.js";

afterEach(() => { vi.restoreAllMocks(); });
const other = ["artifact", "distribution-network", "assessment", "capability", "deliverable", "grouping", "location", "junction"];
const diagrams = {
  B: section("application", "application-component"), A: section(),
  ...Object.fromEntries(other.map(id => [id, section(id, id)])),
};
const pages = [...mixed.composition.pages, ...other.map(id => ({ ...page, id, blocks: [{ ...block, sectionId: id }] }))];
const face = (node: XmlElement) => attr(child(node, "a:latin"), "typeface");

it("pins the approved bodies independently, including the two different faces", () => {
  expect(registry.map(entry => digest(entry.body))).toEqual([
    "2763f4b3d25623cfbd4c3e7b597c5cbde9832d4f7c9b01b30340dcbfdab13f86",
    "16d5a4d0814a34037d0f6e2c0e15b470781ed3f676194b6942ce314ee3eb5e06",
  ]);
});

it.each([
  { themePin: aptos, major: "Aptos Display", minor: "Aptos", locale: "fr", caption: "Acteur métier" },
  { themePin: aptos, major: "Aptos Display", minor: "Aptos", locale: "en", caption: "BusinessActor" },
  { themePin: pin, major: "Inter", minor: "Inter", locale: "fr", caption: "Acteur métier" },
])("plans and writes $major / $minor in $locale", ({ themePin, major, minor, locale, caption }) => {
  const resolve = vi.spyOn(adapter, "makeDeckAdapter");
  const plan = vi.spyOn(planner, "plan"), write = vi.fn(encode);
  const result = port({ encode: write })({ ...mixed, diagrams, themePin, locale, composition: { pages } });
  assert(result.status === "ok", JSON.stringify(result.status === "refused" && result));
  expect(resolve).toHaveBeenCalledTimes(1);
  expect(plan).toHaveBeenCalledTimes(1);
  const metrics = plan.mock.calls[0]![1];
  expect(Object.isFrozen(metrics)).toBe(true);
  expect(Object.keys(metrics).sort()).toEqual(["diagram", "outcome", "question", "references", "stakes", "title", "trace"]);
  for (const frames of Object.values(metrics)) {
    const boxes = Object.values(frames).map(m => m.boxEMU);
    for (const [kind, m] of Object.entries(frames)) {
      expect(m.typeface).toBe(kind === "heading" ? major : minor);
      expect(m.knownFont).toBe(false);
      expect(Object.isFrozen(m.boxEMU)).toBe(true);
      expect(Number.isInteger(m.maxLines) && m.maxLines > 0).toBe(true);
      const { x, y, width, height } = m.boxEMU;
      expect([x, y, width, height].every(Number.isSafeInteger)).toBe(true);
      expect(x >= 0 && y >= 0 && width > 0 && height > 0 && x + width <= 12192000 && y + height <= 6858000).toBe(true);
      expect(boxes.filter(b => x < b.x + b.width && b.x < x + width && y < b.y + b.height && b.y < y + height)).toHaveLength(1);
    }
  }
  expect(metrics.diagram).toMatchObject({
    heading: { fontSizePt: 24, lineHeightPt: 30, maxLines: 2, boxEMU: { x: 457200, y: 228600, width: 11277600, height: 762000 } },
    paragraph: { fontSizePt: 16, lineHeightPt: 20, maxLines: 2, boxEMU: { x: 457200, y: 1143000, width: 11277600, height: 609600 } },
    "slide-16:9": { boxEMU: { x: 2032000, y: 1905000, width: 8128000, height: 4572000 } },
  });
  const [, sections, style, strict] = write.mock.calls[0]!;
  expect([...sections.keys()]).toEqual([
    "A", "B", "artifact", "assessment", "capability", "deliverable", "distribution-network", "grouping", "junction", "location",
  ]);
  expect(style.layerColours).toEqual(layers);
  expect(strict).toBe(false);
  expect(result.files.map(f => f.name)).toEqual(["deck.pptx"]);
  expect(result.report.fit).toBe("estimated");
  const graph = readArchive(result.files[0]!.bytes);
  assert(graph.status === "ok");
  const root = (name: string) => graph.parts.get(name)!.root!;
  const size = child(root("ppt/presentation.xml"), "p:sldSz");
  expect([attr(size, "cx"), attr(size, "cy")]).toEqual(["12192000", "6858000"]);
  const theme = child(root("ppt/theme/theme1.xml"), "a:themeElements");
  const scheme = child(theme, "a:clrScheme"), fonts = child(theme, "a:fontScheme");
  for (const [key, value] of Object.entries(colours)) {
    expect(attr(child(child(scheme, "a:" + key), "a:srgbClr"), "val")).toBe(value);
  }
  expect([face(child(fonts, "a:majorFont")), face(child(fonts, "a:minorFont"))]).toEqual([major, minor]);
  const narrative: string[] = [], fills: string[] = [];
  for (const { name } of graph.slides) {
    const tree = child(child(root(name), "p:cSld"), "p:spTree");
    for (const shape of children(tree, "p:sp")) {
      const paragraphs = children(child(shape, "p:txBody"), "a:p");
      const runs = paragraphs.flatMap(p => children(p, "a:r"));
      const text = runs.map(r => child(r, "a:t").children.join(""));
      const expected = text[0] === "Décision" ? major : minor;
      for (const run of runs) expect(face(child(run, "a:rPr"))).toBe(expected);
      if (attr(child(child(shape, "p:nvSpPr"), "p:cNvPr"), "name")!.startsWith("deck-")) {
        for (const p of paragraphs) expect(face(child(child(p, "a:pPr"), "a:defRPr"))).toBe(expected);
        narrative.push(...text);
      }
      if (text.includes("Alpha")) {
        if (!fills.length) expect(text).toEqual([caption, "Alpha"]);
        fills.push(attr(child(child(child(shape, "p:spPr"), "a:solidFill"), "a:srgbClr"), "val")!);
      }
    }
  }
  expect(fills).toEqual([
    "FEF4B9", "D2EAFC", "CCF3CC", "D8ECD7", "E7DAFC", "F6E0C8", "FDE2E2", "F8FAFC", "F6E8DA", "FFFFFF",
  ]);
  expect(narrative).toEqual(["Décision", "Voir ", "le plan (https://example.org/plan)", "•", "Lire", "•", "Signer", "Coût", "10", "R1"]);
});

it("keeps heading continuations and forwards strict and sealed state on text-only decks", () => {
  const write = vi.fn(encode), send = port({ encode: write });
  const title = { kind: "heading", sectionId: "h", text: "OneTwo", splitPoints: [3] };
  const request = { ...prose, themePin: aptos, composition: { pages: [{ id: "t", role: "title", blocks: [title] }] } };
  const first = send(request);
  assert(first.status === "ok", JSON.stringify(first.status === "refused" && first));
  expect(send({ ...request, state: first.state, strict: true }).status).toBe("ok");
  const [slides, sections, , strict, prior] = write.mock.calls[1]!;
  expect([sections.size, strict, prior]).toEqual([0, true, first.state]);
  expect(slides.map(s => [s.slideKey, s.title?.range, s.title?.metrics.typeface])).toEqual([
    ['["t",0]', [0, 3], "Aptos Display"], ['["t",1]', [3, 6], "Aptos Display"],
  ]);
});
