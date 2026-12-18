import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { expect, it, vi } from "vitest";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { refuse } from "../../src/diagram-pivot/check-internal.js";
import { toPivot } from "../../src/diagram-pivot/to-pivot.js";
import { changes } from "../../src/diagram-pivot/pptx/changes.js";
import type { Diagram } from "../../src/diagram-pivot/pptx/contracts.js";
import { readArchive } from "../../src/diagram-pivot/pptx/read-archive.js";
import { makeDeckAdapter, type ReadVariantShapes } from "../../src/diagram-pivot/pptx/variant.js";
import { makeEncode } from "../../src/diagram-pivot/pptx/verify.js";
import { page, prepared } from "./pptx-deck-fixtures.js";
import { texts } from "./pptx-edge-fixture.js";
import { attr, child, children, slot, style } from "./pptx-node-fixture.js";
import { extract } from "./pptx-read-fixtures.js";
import { adapter, colours, digest, erdSection, fixture, missing, pin, read, refused, section, unsupported } from "./pptx-theme-fixture.js";

const sections = [section(), section("application", "application-component")];
const encode = makeEncode(extract, "none", "theme.pptx");
const hash = (text: string) => createHash("sha256").update(text).digest("hex");

function build(deck: ReturnType<typeof adapter>, inputs = sections, write = encode) {
  if ("status" in deck.style) return deck.style;
  const diagrams = new Map<string, Diagram>();
  for (const input of inputs) {
    const diagram = deck.variant(input);
    if ("status" in diagram) return diagram;
    diagrams.set(input.envelope.metadata.label, diagram);
  }
  const plan = [...diagrams.keys()].map(sectionId => page([{ ...slot, sectionId }], 0, sectionId));
  return write(plan, diagrams, deck.style, false);
}

it.each([["Inter", "Inter"], ["Aptos Display", "Aptos"]])("encodes both slides with %s / %s", (major, minor) => {
  const body = fixture();
  body.faces = { "--st-font-display": major, "--st-font-sans": minor };
  const selected = { ...pin, contentDigest: digest(body) };
  const deck = adapter(body, selected, [{ pin: selected, body }]);
  const result = build(deck), again = build(deck);
  assert(result.status === "ok" && again.status === "ok", JSON.stringify(result.status === "refused" && result));
  const bytes = result.files[0]!.bytes;
  expect(bytes.slice(0, 4)).toEqual(new Uint8Array([80, 75, 3, 4]));
  expect(Buffer.from(bytes).equals(again.files[0]!.bytes)).toBe(true);
  const graph = readArchive(bytes);
  assert(graph.status === "ok");
  const theme = child(graph.parts.get("ppt/theme/theme1.xml")!.root!, "a:themeElements");
  const scheme = child(theme, "a:clrScheme"), fonts = child(theme, "a:fontScheme");
  for (const [key, value] of Object.entries(colours)) {
    expect(attr(child(child(scheme, "a:" + key), "a:srgbClr"), "val")).toBe(value);
  }
  expect(attr(child(child(fonts, "a:majorFont"), "a:latin"), "typeface")).toBe(major);
  expect(attr(child(child(fonts, "a:minorFont"), "a:latin"), "typeface")).toBe(minor);
  expect(graph.slides.map(({ name }) => {
    const tree = child(child(graph.parts.get(name)!.root!, "p:cSld"), "p:spTree");
    const alpha = children(tree, "p:sp").find(sp => texts(sp).includes("Alpha"))!;
    for (const p of children(child(alpha, "p:txBody"), "a:p")) {
      expect(attr(child(child(child(p, "a:r"), "a:rPr"), "a:latin"), "typeface")).toBe(minor);
    }
    return attr(child(child(child(alpha, "p:spPr"), "a:solidFill"), "a:srgbClr"), "val");
  })).toEqual(["FEF4B9", "D2EAFC"]);
  const imported = changes(extract(graph), result.state);
  assert(imported.status === "clean");
  expect(imported.changeList.changes).toEqual([]);
  expect(imported.changeList.baselines).toMatchObject([...sections].reverse().map(({ envelope, ranks }) => ({
    sectionId: envelope.metadata.label, semanticDigest: hash(canonicalBytes(envelope.semanticSubgraph)),
    viewDigest: hash(canonicalBytes([envelope.viewDocument, ranks])),
  })));
});

const make = (reader: ReadVariantShapes) =>
  makeDeckAdapter(toPivot, reader, [{ pin, body: fixture() }], pin, style.sizeEMU, "en");

it("stops before encode on a conflicting section in either order", () => {
  const write = vi.fn(encode);
  const path = "shapes.paint";
  for (const evidence of [
    { themePin: { ...pin, version: "2" } },
    { claims: [{ group: "layers", role: "business", kind: "value", value: "FFFFFF", path }] },
    { claims: [{ group: "fonts", role: "minorFont", kind: "value", value: "Arial", path }] },
    { claims: [{ group: "fonts", role: "majorFont", kind: "token", value: "--st-font-sans", path }] },
    { claims: [{ group: "colours", role: "dk1", kind: "token", value: "--st-missing", path }] },
  ] as const) {
    const deck = make(shapes => ({ status: "ok", placement: shapes as typeof sections[number]["shapes"],
      ...(shapes === sections[0]!.shapes ? evidence : {}) }));
    for (const order of [sections, [...sections].reverse()]) {
      refused(build(deck, order, write), "themePin" in evidence ? "shapes.themePin" : path);
    }
  }
  expect(write).not.toHaveBeenCalled();
});

it("passes through reader, rank and projection refusals and checks the requested frame and view", () => {
  const input = section(), { variant } = adapter();
  refused(variant({ ...input, shapes: undefined }), "shapes", missing);
  refused(variant({ ...input, frame: "other" }), "frame", "codec-frame-unsupported");
  refused(variant({ ...input, shapes: { ...input.shapes, viewId: "other" } }), "shapes.viewId");
  refused(variant({ ...input, shapes: { ...input.shapes, geometry: { ...input.shapes.geometry, view: "other" } } }),
    "shapes.geometry.view");
  refused(variant({ ...input, envelope: null }), "");
  refused(variant({ ...input, envelope: { ...input.envelope, extra: undefined } }), "envelope");
  refused(variant({ ...input, ranks: ["z", "a"].map(recordRef => ({ recordRef, live: [], highWater: -1 })) }),
    "ranks[1].recordRef");
  refused(variant({ ...input, ranks: [{ recordRef: "Alpha", live: [1], highWater: 1 }] }),
    "ranks[0].live", "codec-occurrence-repeated");
  refused(variant({ ...input, ranks: [{ recordRef: "Alpha", live: [], highWater: 0 }] }),
    "ranks[Alpha]", "codec-occurrence-unresolved");
  const failure = refuse([{ kind: "refused", path: "shapes.pin.id", code: unsupported, message: "fixture" }]);
  refused(make(() => failure).variant(input), "shapes.pin.id", unsupported);
});

it("binds a detached style and exact role IDs once and preserves the original section", () => {
  const body = fixture(), selected = { ...pin }, size = { ...style.sizeEMU };
  const reader: ReadVariantShapes = shapes => ({
    status: "ok", placement: shapes as typeof sections[number]["shapes"], themePin: pin,
    claims: [
      { path: "shapes.face", group: "fonts", role: "majorFont", kind: "token", value: "--st-font-display" },
      { path: "shapes.paint", group: "layers", role: "business", kind: "value", value: "FEF4B9" },
      { path: "shapes.ink", group: "colours", role: "dk1", kind: "value", value: "0F172A" },
    ],
  });
  const { style: resolved, variant } = makeDeckAdapter(toPivot, reader, [{ pin, body }], selected, size, "fr");
  body.fonts.majorFont = "unknown";
  selected.id = "unknown";
  size.width = 1;
  expect(resolved).toMatchObject({ sizeEMU: { width: 12192000 }, locale: "fr", theme: { majorFont: "Inter" } });
  expect(variant(section())).toStrictEqual(prepared("business", { node: "business-actor" }));
});

it("keeps the ERD row anchors and uses the resolved lt1 for entity tables", () => {
  const body = fixture(), input = erdSection();
  body.rgb[body.colours.lt1!] = "FEFEFE";
  const selected = { ...pin, contentDigest: digest(body) };
  const deck = adapter(body, selected, [{ pin: selected, body }]);
  expect(deck.variant(input)).toMatchObject({ erd: input.shapes.erd });
  const result = build(deck, [input]);
  assert(result.status === "ok", JSON.stringify(result.status === "refused" && result));
  const graph = readArchive(result.files[0]!.bytes);
  assert(graph.status === "ok");
  const tree = child(child(graph.parts.get(graph.slides[0]!.name)!.root!, "p:cSld"), "p:spTree");
  const alpha = children(tree, "p:sp").find(sp => texts(sp).includes("Alpha"))!;
  expect(attr(child(child(child(alpha, "p:spPr"), "a:solidFill"), "a:srgbClr"), "val")).toBe("FEFEFE");
});
