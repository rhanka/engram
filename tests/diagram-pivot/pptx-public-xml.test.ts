import { afterAll, beforeAll, expect, it } from "vitest";
import type { XmlElement } from "../../src/diagram-pivot/xml-read.js";
import { glue, idOf, metadata } from "./pptx-edge-fixture.js";
import { archiveOf, baselines } from "./pptx-gate-fixtures.js";
import { attr, child, children } from "./pptx-node-fixture.js";
import { consume, pack } from "./pptx-pack.mjs";
import { request, scratch, cleanUp, ledger } from "./pptx-packed-mixed.js";
import { colours, pin } from "./pptx-theme-fixture.js";

const dir = scratch();
beforeAll(() => pack(dir, false), 120_000);
afterAll(() => cleanUp(dir));

const preset = (o: XmlElement) => attr(child(child(o, "p:spPr"), "a:prstGeom"), "prst");
const face = (o: XmlElement) => attr(child(o, "a:latin"), "typeface");
function inspect(bytes: string, major: string, minor: string) {
  const graph = archiveOf(Uint8Array.from(Buffer.from(bytes, "base64")));
  const root = (name: string) => graph.parts.get(name)!.root!;
  const targets = (source: string, kind: string) => [...graph.relationships.get(source)!.values()]
    .filter(link => link.type === "http://schemas.openxmlformats.org/officeDocument/2006/relationships/" + kind)
    .map(link => link.target);
  expect(targets(graph.presentation, "customXml")).toEqual(["customXml/item1.xml"]);
  expect(targets("ppt/slideMasters/slideMaster1.xml", "theme")).toEqual(["ppt/theme/theme1.xml"]);
  expect([...graph.parts.keys()].filter(name => /^(customXml|ppt\/theme)\//.test(name)).sort())
    .toEqual(["customXml/item1.xml", "ppt/theme/theme1.xml"]);
  const size = child(root("ppt/presentation.xml"), "p:sldSz");
  expect([attr(size, "cx"), attr(size, "cy")]).toEqual(["12192000", "6858000"]);
  const theme = child(root("ppt/theme/theme1.xml"), "a:themeElements");
  const scheme = child(theme, "a:clrScheme"), fonts = child(theme, "a:fontScheme");
  for (const [slot, colour] of Object.entries(colours)) {
    expect(attr(child(child(scheme, "a:" + slot), "a:srgbClr"), "val")).toBe(colour);
  }
  expect([face(child(fonts, "a:majorFont")), face(child(fonts, "a:minorFont"))]).toEqual([major, minor]);
  expect(graph.slides.map(s => s.id)).toEqual([581784911, 359037837, 78335485, 61682650, 466369328, 595781198, 964306707]);
  const slides = graph.slides.map(({ name }) => child(child(root(name), "p:cSld"), "p:spTree"));
  const text = slides.map((tree, i) => children(tree, "p:sp").map(shape => {
    const nv = child(child(shape, "p:nvSpPr"), "p:cNvSpPr");
    expect(children(nv, "a:spLocks")).toEqual([]);
    const paragraphs = children(child(shape, "p:txBody"), "a:p");
    const runs = paragraphs.flatMap(p => children(p, "a:r"));
    const content = runs.map(r => child(r, "a:t").children.join(""));
    const expected = content[0] === "Décision" ? major : minor;
    for (const run of runs) expect(face(child(run, "a:rPr"))).toBe(expected);
    if (i !== 2 && i !== 3) {
      expect(attr(metadata(shape), "name")).toBe("deck-" + idOf(shape));
      for (const p of paragraphs) expect(face(child(child(p, "a:pPr"), "a:defRPr"))).toBe(expected);
    }
    return content;
  }));
  expect(text).toStrictEqual([
    [["Décision"], ["Voir "]], [["le plan (https://example.org/plan)"]],
    [["Area"], ["Regroupement", "Beta"], ["Regroupement", "Alpha"], ["Build"]],
    [["Area"], ["Regroupement", "Beta"], ["Objectif", "Alpha"], ["Build"]],
    [["•"], ["Lire"], ["•"], ["Signer"], ["Coût"], ["10"]], [["Coût"], ["20"]], [["R1"]],
  ]);
  for (const [i, tree] of slides.entries()) {
    const connectors = children(tree, "p:cxnSp");
    if (i !== 2 && i !== 3) {
      expect(connectors).toHaveLength(0);
      continue;
    }
    const goal = i === 3;
    expect(children(tree, "p:sp").map(o => [idOf(o), preset(o)])).toStrictEqual([
      ["2", "rect"], [goal ? "5" : "3", "rect"], ["6", goal ? "octagon" : "rect"], [goal ? "3" : "4", "rect"],
    ]);
    expect(connectors).toHaveLength(1);
    expect(idOf(connectors[0]!)).toBe(goal ? "4" : "5");
    const objects = [...children(tree, "p:sp"), ...connectors];
    for (const row of ledger.filter(row => row.viewId === (goal ? "view-B" : "view-A"))) {
      const owner = objects.find(o => idOf(o) === row.foreignId.split(":")[1])!;
      expect(attr(metadata(owner), "name")).toBe("engram-" + row.key);
      expect(attr(metadata(owner), "descr")).toBe("[engram:" + row.key + "]");
    }
    expect(preset(connectors[0]!)).toBe("straightConnector1");
    expect(glue(connectors[0]!)).toStrictEqual([["6", goal ? "6" : "3"], [goal ? "5" : "3", "1"]]);
  }
  return { theme, slides };
}

it("pptx-packed-mixed keeps ordered fragments and native G4 drawings across two approved themes", () => {
  const aptos = consume(dir, { request });
  const inter = consume(dir, { request: { ...request, themePin: pin } });
  const first = inspect(aptos.bytes, "Aptos Display", "Aptos"), next = inspect(inter.bytes, "Inter", "Inter");
  expect(first.theme).not.toEqual(next.theme);
  expect(first.slides).not.toEqual(next.slides);
  for (const deck of [aptos, inter]) expect(deck.reads[0].changeList.baselines).toStrictEqual(baselines);
}, 30_000);
