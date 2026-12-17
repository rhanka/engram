import assert from "node:assert/strict";
import { expect, it } from "vitest";
import { diff } from "../../src/diagram-pivot/diff.js";
import { readArchive } from "../../src/diagram-pivot/pptx/read-archive.js";
import { shapeOwners } from "../../src/diagram-pivot/pptx/shape-ids.js";
import { textShape } from "../../src/diagram-pivot/pptx/text.js";
import { slot } from "./pptx-node-fixture.js";
import { deck, drawing, edit, extract } from "./pptx-read-fixtures.js";

const original = drawing();
const { record } = original;
const { ids, carrier, sectionId, slideId } = record;
const a = ids.keyOf.a!, e = ids.keyOf.e!;
const fid = (key: string) => slideId + ":" + ids.primary[key];
const bytes = deck([original]);

function read(input: Uint8Array) {
  const graph = readArchive(input);
  assert(graph.status === "ok");
  return extract(graph);
}

function inspect(input: Uint8Array) {
  const result = read(input);
  assert(result.status === "ok", JSON.stringify(result));
  const { section, found, observation } = result.sections[0]!;
  const changes = diff({ codec: "pptx", sections: [section], observation });
  assert(changes.changeList, JSON.stringify(changes.diagnostics));
  return { objects: observation.objects, found, changes: changes.changeList.changes };
}

it("inverts fractional placements and flipped routes exactly and counts only primaries", () => {
  const { objects, found, changes } = inspect(bytes);
  expect(changes).toEqual([]);
  expect(objects).toHaveLength(3);
  expect(found).toHaveLength(3);
  for (const { key, foreignId, recordRef } of carrier.ledger) {
    expect(objects).toContainEqual(expect.objectContaining({
      foreignId, tag: foreignId, ref: recordRef, placement: carrier.placements[key], style: record.styles[key],
    }));
    expect(found).toContainEqual({ key, sectionId, approximations: record.approximations[key] });
  }
  expect(objects.map(o => o.text)).toEqual(["Alpha", "Beta", "Build"]);
  const unnamed = inspect(deck([drawing("caption", 333, false, new Set(), false)]));
  expect(unnamed.objects.find(o => o.ref === "r")?.text).toBeUndefined();
  expect(unnamed.changes).toEqual([]);
});

it("reads only slide runs, excludes captions and merges edited labels into their connector", () => {
  const result = inspect(edit(bytes, xml => xml.replace(">Goal<", ">Changed type<")
    .replace(">Alpha<", ">A</a:t></a:r><a:r><a:t> 東京<")
    .replace(">Realization<", ">Other type<").replace(">Build<", ">Deploy<")));
  expect(result.changes).toHaveLength(2);
  expect(result.changes).toEqual(expect.arrayContaining([
    expect.objectContaining({ key: a, kind: "renamed", before: "Alpha", after: "A 東京" }),
    expect.objectContaining({ key: e, kind: "renamed", before: "Build", after: "Deploy" }),
  ]));
});

it("reports native style and EMU edits for boxes and connectors", () => {
  const written = record.writtenEMU[a]!;
  assert("box" in written);
  const x = written.box.x + 1;
  const { objects, changes } = inspect(edit(bytes, xml => xml.replace(`x="${written.box.x}"`, `x="${x}"`)
    .replace("E05555", "00AA00").replace('flipH="1"', 'flipH="0"').replace('val="dash"', 'val="solid"')));
  expect(changes.map(c => [c.key, c.kind])).toEqual(expect.arrayContaining([
    [a, "restyled"], [a, "moved"], [e, "restyled"], [e, "moved"],
  ]));
  const placement = carrier.placements[a]!;
  assert("box" in placement);
  expect(objects[0]!.placement).toEqual({
    box: [x * record.inverse.scale + record.inverse.dx, ...placement.box.slice(1)],
  });
});

it("keeps missing primaries absent so the diff reports deletion", () => {
  const result = inspect(edit(bytes, xml => xml.replace(/<p:sp>.*?<\/p:sp>/g,
    shape => shape.includes(">Alpha<") ? "" : shape)));
  expect(result.found).toHaveLength(2);
  expect(result.changes).toEqual([{ sectionId, key: a, kind: "deleted", ref: "Alpha" }]);
});

it("uses the binding and both bare markers for tagless primaries", () => {
  const noTags = edit(bytes, xml => xml.replaceAll(/<p:tags[^>]*\/>/g, ""));
  expect(inspect(noTags).changes).toEqual([]);
  for (const changed of ["Text 17", "engram-" + a + ":erd-row"]) {
    const withoutPrimary = edit(noTags, xml => xml.replace("engram-" + a, changed));
    expect(read(withoutPrimary).status).toBe("unverified");
  }
});

it("uses namespace URIs and local glue IDs after slide edits", () => {
  const changed = edit(bytes, xml => xml.replaceAll("xmlns:a=", "xmlns:draw=")
    .replaceAll("<a:", "<draw:").replaceAll("</a:", "</draw:")
    .replace(/<draw:endCxn id="\d+"/, `<draw:endCxn id="${ids.primary[a]}"`));
  expect(inspect(changed).changes).toMatchObject([{ kind: "reconnected", key: e, role: "target", after: a }]);
});

it("resolves ERD row IDs to owners and reports both roles when an end detaches", () => {
  const table = drawing("tables", 321, true);
  const input = deck([table]);
  const { keyOf, primary } = table.record.ids;
  const source = "321:" + primary[keyOf.a!], target = "321:" + primary[keyOf.b!];
  const before = inspect(input);
  expect(before.found).toHaveLength(3);
  expect(before.changes).toEqual([]);
  expect(before.objects.find(o => o.ref === "r")?.ends).toEqual([
    { role: "source", foreignId: source }, { role: "target", foreignId: target },
  ]);
  const after = inspect(edit(input, xml => xml.replace(/<a:stCxn[^>]*\/>/, "")));
  expect(after.objects.find(o => o.ref === "r")?.ends).toEqual([
    { role: "source", foreignId: null }, { role: "target", foreignId: target },
  ]);
  expect(after.changes).toMatchObject([{ kind: "detached", role: "source", before: keyOf.a }]);
});

it("retains tag identity and multiplicity when a primary is copied on the slide", () => {
  const copy = inspect(edit(bytes, xml => {
    const shape = xml.match(/<p:sp>.*?<\/p:sp>/g)!.find(s => s.includes(">Alpha<"))!;
    return xml.replace("</p:spTree>", shape.replace(`id="${ids.primary[a]}"`, 'id="99"') + "</p:spTree>");
  }));
  expect(copy.objects.at(-1)).toMatchObject({ foreignId: "321:99", tag: fid(a), ref: "Alpha" });
  expect(copy.found.filter(f => f.key === a)).toHaveLength(2);
  expect(copy.changes).toEqual([{ sectionId, key: "local:321:99", of: a, kind: "duplicate", ref: "Alpha", foreignId: "321:99" }]);
});

function text(id: number, name?: string) {
  const boxEMU = slot.boxEMU;
  const item = textShape({ blockId: "block", boxEMU, range: [0, 1], runs: [{ text: "X" }] },
    { boxEMU, typeface: "Arial", fontSizePt: 10, lineHeightPt: 12, maxLines: 2 }, id, name);
  assert(item.status === "ok");
  return item.object;
}

it("ignores only unbound deck text, preserves Text <id> and refuses to guess between slots", () => {
  const mixed = { ...original, objects: [...original.objects, text(98, "deck-98")] };
  const second = drawing("other", slideId, false, new Set(shapeOwners(ids).keys()));
  const two = read(deck([mixed, second]));
  assert(two.status === "ok");
  expect(two.sections.map(s => s.observation.objects.length)).toEqual([3, 3]);
  const extra = { ...mixed, objects: [...mixed.objects, text(99)] };
  expect(inspect(deck([extra])).changes).toMatchObject([{ key: "local:321:99", kind: "unsupported" }]);
  expect(read(deck([extra, second])).status).toBe("unverified");
  expect(inspect(edit(bytes, xml => xml.replace("engram-" + a, "deck-" + ids.primary[a]))).changes).toEqual([]);
});
