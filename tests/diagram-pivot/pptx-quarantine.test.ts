import assert from "node:assert/strict";
import { expect, it, vi } from "vitest";
import * as observations from "../../src/diagram-pivot/observation.js";
import type { Change } from "../../src/diagram-pivot/port-change.js";
import { changes, touchesQuarantine } from "../../src/diagram-pivot/pptx/changes.js";
import { extendQuarantine } from "../../src/diagram-pivot/pptx/quarantine.js";
import { readArchive } from "../../src/diagram-pivot/pptx/read-archive.js";
import { shapeOwners } from "../../src/diagram-pivot/pptx/shape-ids.js";
import { deck, drawing, edit, extract } from "./pptx-read-fixtures.js";

const first = drawing("A"), ids = first.record.ids;
const second = drawing("B", 321, false, new Set(shapeOwners(ids).keys()));
const a = ids.keyOf.a!, b = ids.keyOf.b!, e = ids.keyOf.e!;
const other = second.record.ids;
const bytes = deck([first]);
const noTags = (xml: string) => xml.replaceAll(/<p:tags[^>]*\/>/g, "");
const alias = (key: string) => "local:321:" + (ids.primary[key] ?? other.primary[key]);
const name = "engram-" + a, alt = "[engram:" + a + "]";
function read(input: Uint8Array) {
  const graph = readArchive(input);
  assert(graph.status === "ok");
  return extract(graph);
}

it("prefers tags, ignores helper markers and requires both bare markers plus binding for tagless recovery", () => {
  const strip = (xml: string) => xml.replace(name, "engram-" + b + ":erd-row").replace(alt, "[engram:" + b + ":zone]");
  expect(changes(read(edit(bytes, strip))).status).toBe("clean");
  expect(changes(read(edit(bytes, noTags))).status).toBe("clean");
  const unbound = edit(bytes, xml => noTags(xml).replace(/<p:sp>.*?<\/p:sp>/g,
    shape => shape.includes(">Alpha<") ? shape.replace('id="' + ids.primary[a] + '"', 'id="99"') : shape));
  expect(read(unbound).status).toBe("unverified");
  for (const change of [strip, (xml: string) => xml.replace(name, "Text 5"), (xml: string) => xml.replace(alt, "")]) {
    expect(read(edit(bytes, xml => change(noTags(xml)))).status).toBe("unverified");
  }
});

it("quarantines disagreement with or without tags and reports changed without false deletions", () => {
  for (const prepare of [noTags, (xml: string) => xml]) {
    for (const replace of [(xml: string) => xml.replace(name, "engram-" + b),
      (xml: string) => xml.replaceAll(a, b)]) {
      const result = read(edit(bytes, xml => prepare(replace(xml))));
      assert(result.status === "ok");
      expect(new Set(result.sections[0]!.quarantined)).toEqual(new Set([a, b, e, alias(a), alias(b), alias(e)]));
      expect(changes(result)).toMatchObject({
        status: "changed", changeList: { changes: [] }, diagnostics: [{ code: "codec-carrier-conflict", kind: "changed" }],
      });
    }
  }
});

it("follows a swapped tag even if its bare markers are absent", () => {
  const result = read(edit(bytes, xml => xml.replace(name, "").replace(alt, "")
    .replace('r:id="tag' + ids.primary[a] + '"', 'r:id="tag' + ids.primary[b] + '"')));
  expect(changes(result)).toMatchObject({
    status: "changed", diagnostics: [{ code: "codec-carrier-conflict" }], changeList: { changes: [] },
  });
});

it("quarantines an unbound primary whose tag key is unknown to the section", () => {
  const key = other.keyOf.a!;
  const index = second.tagParts.findIndex(p => p.relId === "tag" + other.primary[key]);
  const tag = second.tagParts[index]!;
  const input = deck([{
    ...first, objects: [...first.objects, second.objects[index]!], tagParts: [...first.tagParts, tag],
  }]);
  const local = new TextDecoder().decode(first.tagParts[0]!.bytes);
  // Keep B's key, ID and matching markers but claim A's section and digest.
  // "LA" encodes "X" in base32, so neither reference points to a known key.
  const result = read(edit(input, xml => xml
    .replace(/name="(SECTION|CARRIER_DIGEST)" val="[^"]+"/g, (_, field) =>
      local.match(new RegExp('name="' + field + '" val="[^"]+"'))![0])
    .replace(/(name="(?:OCCURRENCE|ENTITY)" val=")[^"]+/g, "$1LA"), tag.name));
  assert(result.status === "ok");
  expect(new Set(result.sections[0]!.quarantined)).toEqual(new Set([key, alias(key)]));
  expect(changes(result)).toMatchObject({
    status: "changed", diagnostics: [{ code: "codec-carrier-conflict" }], changeList: { changes: [] },
  });
});

it("keeps every claim when a valid tag belongs to another section on the same slide", () => {
  const otherKey = other.keyOf.a!;
  const result = read(edit(deck([first, second]), xml => xml.replace(alt, "[engram:" + b + "]")
    .replace('r:id="tag' + ids.primary[a] + '"', 'r:id="tag' + other.primary[otherKey] + '"')));
  assert(result.status === "ok");
  const keys = [a, b, e, otherKey, other.keyOf.e!];
  expect(new Set(result.sections.flatMap(s => s.quarantined))).toEqual(new Set([...keys, ...keys.map(alias)]));
  expect(changes(result)).toMatchObject({
    status: "changed", diagnostics: [{ code: "codec-carrier-conflict" }], changeList: { changes: [] },
  });
});

it("excludes copies and dependents across sections before observation, preserving unrelated edits", () => {
  const input = edit(deck([first, second]), xml => {
    const copy = xml.match(/<p:sp>.*?<\/p:sp>/g)!.find(s => s.includes(">Alpha<"))!
      .replace('id="' + ids.primary[a] + '"', 'id="99"');
    return xml.replace(name, "engram-" + e).replace(">Beta<", ">Safe<")
      .replace(/<a:stCxn id="\d+"/g, '<a:stCxn id="99"')
      .replace("</p:spTree>", copy + "</p:spTree>");
  });
  const spy = vi.spyOn(observations, "readObservation");
  try {
    const result = read(input);
    assert(result.status === "ok");
    const keys = [a, e, other.keyOf.e!];
    const blocked = new Set([...keys, ...keys.map(alias), "local:321:99"]);
    expect(new Set(result.sections.flatMap(s => s.quarantined))).toEqual(blocked);
    expect(spy).toHaveBeenCalledTimes(2);
    for (const [input] of spy.mock.calls) {
      for (const object of (input as observations.Observation).objects) {
        expect(blocked.has("local:" + object.foreignId)).toBe(false);
      }
    }
    expect(changes(result)).toMatchObject({
      status: "changed", changeList: { changes: [{ key: b, kind: "renamed", after: "Safe" }] },
    });
  } finally { spy.mockRestore(); }
});

it("follows original glue for missing objects and propagates through sealed and observed parents across sections", () => {
  const result = read(deck([first, second]));
  assert(result.status === "ok");
  const [one, two] = result.sections;
  assert(one && two);
  const child = other.keyOf.a!;
  const sections = [
    { ...one, observation: { ...one.observation, objects: [] } },
    { ...two, section: { ...two.section, parents: { [child]: a } }, observation: {
      ...two.observation, objects: two.observation.objects.map(o =>
        o.ref === "Beta" ? { ...o, parent: "321:" + other.primary[child] } : o),
    } },
  ];
  const keys = [a, e, child, other.keyOf.b!, other.keyOf.e!];
  expect(extendQuarantine(sections, [a])).toEqual(new Set([...keys, ...keys.map(alias)]));
});

it("filters all ten change variants by key and every identity reference without matching arbitrary text", () => {
  const base = { sectionId: "A", key: b, ref: "Beta" };
  const box = { box: [0, 0, 1, 1] as const };
  const direct: Change[] = [
    { ...base, kind: "renamed", field: "name", before: a, after: "ok" },
    { ...base, kind: "moved", before: box, after: box },
    { ...base, kind: "restyled" }, { ...base, kind: "deleted" }, { ...base, kind: "unsupported", reason: a },
  ];
  const references: Change[] = [
    { ...base, kind: "duplicate", of: a, foreignId: "321:99" },
    { ...base, kind: "added", text: "ok", parent: a },
    { ...base, kind: "detached", role: "source", before: a },
    { ...base, kind: "reconnected", role: "target", before: a, after: b },
    { ...base, kind: "reparented", before: null, after: a },
    { ...base, kind: "reparented", before: a, after: null },
    { ...base, kind: "reconnected", before: null, after: a, role: "target" },
  ];
  for (const change of [...direct, ...references]) {
    expect(touchesQuarantine(change, new Set([b]))).toBe(true);
    expect(touchesQuarantine(change, new Set([e]))).toBe(false);
    expect(touchesQuarantine(change, new Set([a]))).toBe(references.includes(change));
  }
  expect(touchesQuarantine(references[0]!, new Set(["local:321:99"]))).toBe(true);
});
