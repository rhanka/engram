import { afterAll, beforeAll, expect, it } from "vitest";
import type { XmlElement } from "../../src/diagram-pivot/xml-read.js";
import { glue, idOf, metadata } from "./pptx-edge-fixture.js";
import { archiveOf } from "./pptx-gate-fixtures.js";
import { attr, child, children } from "./pptx-node-fixture.js";
import { consume, pack } from "./pptx-pack.mjs";
import { request, baselines, dark, scratch, cleanUp, ledger } from "./pptx-packed-mixed.js";
import { colours } from "./pptx-theme-fixture.js";

const dir = scratch();
beforeAll(() => pack(dir, false), 120_000);
afterAll(() => cleanUp(dir));

const preset = (o: XmlElement) => attr(child(child(o, "p:spPr"), "a:prstGeom"), "prst");
const face = (o: XmlElement) => attr(child(o, "a:latin"), "typeface");
function inspect(bytes: string, palette: typeof colours) {
  const graph = archiveOf(Uint8Array.from(Buffer.from(bytes, "base64")));
  const root = (name: string) => graph.parts.get(name)!.root!;
  const targets = (source: string, kind: string) => [...graph.relationships.get(source)!.values()]
    .filter(link => link.type === "http://schemas.openxmlformats.org/officeDocument/2006/relationships/" + kind)
    .map(link => link.target);
  expect(targets(graph.presentation, "customXml")).toEqual(["customXml/item1.xml"]);
  expect(targets("ppt/slideMasters/slideMaster1.xml", "theme")).toEqual(["ppt/theme/theme1.xml"]);
  expect([...graph.parts.keys()].filter(name => /^(customXml|ppt\/theme)\//.test(name)).sort())
    .toEqual(["customXml/item1.xml", "ppt/theme/theme1.xml"]);
  const master = child(root("ppt/slideMasters/slideMaster1.xml"), "p:cSld");
  const background = child(child(master, "p:bg"), "p:bgPr");
  expect(attr(child(child(background, "a:solidFill"), "a:schemeClr"), "val")).toBe("lt1");
  const size = child(root("ppt/presentation.xml"), "p:sldSz");
  expect([attr(size, "cx"), attr(size, "cy")]).toEqual(["12192000", "6858000"]);
  const theme = child(root("ppt/theme/theme1.xml"), "a:themeElements");
  const scheme = child(theme, "a:clrScheme"), fonts = child(theme, "a:fontScheme");
  for (const [slot, colour] of Object.entries(palette)) {
    expect(attr(child(child(scheme, "a:" + slot), "a:srgbClr"), "val")).toBe(colour);
  }
  expect([face(child(fonts, "a:majorFont")), face(child(fonts, "a:minorFont"))]).toEqual(["Inter", "Inter"]);
  expect(graph.slides.map(s => s.id)).toEqual([581784911, 359037837, 78335485, 61682650, 466369328, 595781198, 964306707]);
  const slides = graph.slides.map(({ name }) => child(child(root(name), "p:cSld"), "p:spTree"));
  const text = slides.map((tree, i) => children(tree, "p:sp").map(shape => {
    const nv = child(child(shape, "p:nvSpPr"), "p:cNvSpPr");
    expect(children(nv, "a:spLocks")).toEqual([]);
    const paragraphs = children(child(shape, "p:txBody"), "a:p");
    const runs = paragraphs.flatMap(p => children(p, "a:r"));
    const content = runs.map(r => child(r, "a:t").children.join(""));
    const expected = "Inter";
    for (const run of runs) expect(face(child(run, "a:rPr"))).toBe(expected);
    if (i !== 2 && i !== 3) {
      expect(attr(metadata(shape), "name")).toBe("deck-" + idOf(shape));
      const defaults = paragraphs.map(p => child(child(p, "a:pPr"), "a:defRPr"));
      for (const item of [...defaults, ...runs.map(r => child(r, "a:rPr"))]) {
        expect(face(item)).toBe(expected);
        expect(attr(child(child(item, "a:solidFill"), "a:schemeClr"), "val")).toBe("dk1");
      }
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
      ["2", "rect"], ["3", "rect"], [goal ? "6" : "4", goal ? "octagon" : "rect"], [goal ? "4" : "5", "rect"],
    ]);
    expect(connectors).toHaveLength(1);
    expect(idOf(connectors[0]!)).toBe(goal ? "5" : "6");
    const objects = [...children(tree, "p:sp"), ...connectors];
    for (const row of ledger.filter(row => row.viewId === (goal ? "view-B" : "view-A"))) {
      const owner = objects.find(o => idOf(o) === row.foreignId.split(":")[1])!;
      expect(attr(metadata(owner), "name")).toBe("engram-" + row.key);
      expect(attr(metadata(owner), "descr")).toBe("[engram:" + row.key + "]");
    }
    expect(preset(connectors[0]!)).toBe("straightConnector1");
    expect(glue(connectors[0]!)).toStrictEqual([[goal ? "6" : "4", goal ? "6" : "3"], ["3", "1"]]);
  }
  return { theme, slides };
}

it("pptx-packed-mixed keeps ordered fragments and native G4 drawings across two approved themes", () => {
  const day = consume(dir, { request });
  const night = consume(dir, { request: { ...request, themePin: dark } });
  const first = inspect(day.bytes, colours), next = inspect(night.bytes, {
    dk1: "EFF2F5", lt1: "080C10", dk2: "B2B8BF", lt2: "0F141A", accent1: "5386AC", accent2: "E89B3E",
    accent3: "EA6A68", accent4: "5ABAB9", accent5: "53AF65", accent6: "E8C35A", hlink: "4FADEF", folHlink: "2FA7F3",
  });
  expect(first.theme).not.toEqual(next.theme);
  expect(first.slides).not.toEqual(next.slides);
  for (const deck of [day, night]) expect(deck.reads[0].changeList.baselines).toStrictEqual(baselines);
}, 30_000);
