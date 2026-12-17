import assert from "node:assert/strict";
import { expect, it } from "vitest";
import { CHANGE_LIST_FORMAT } from "../../src/diagram-pivot/codes.js";
import { diff } from "../../src/diagram-pivot/diff.js";
import { changes } from "../../src/diagram-pivot/pptx/changes.js";
import type { SectionRead } from "../../src/diagram-pivot/pptx/contracts.js";
import { readArchive } from "../../src/diagram-pivot/pptx/read-archive.js";
import { deck, drawing, edit, extract } from "./pptx-read-fixtures.js";

const low = drawing("\ue000", 323), high = drawing("𐀀", 321);
const bytes = deck([high, low]);
const baselines = [low.record.original, high.record.original];

function read(input = bytes) {
  const graph = readArchive(input);
  assert(graph.status === "ok");
  const result = extract(graph);
  assert(result.status === "ok");
  return { ...result, sections: [...result.sections].reverse() };
}

it("returns clean with both original texts in code-point order", () => {
  expect(changes(read())).toEqual({
    status: "clean", diagnostics: [], changeList: { codec: "pptx", format: CHANGE_LIST_FORMAT, baselines, changes: [] },
  });
});

it("keeps a clean section and concatenates changed sections in code-point order with P5 ordering intact", () => {
  const rename = (xml: string) => xml.replace(">Alpha<", ">1<").replace(">Beta<", ">2<");
  const one = edit(bytes, rename);
  expect(changes(read(one))).toMatchObject({
    status: "changed", changeList: { baselines, changes: [{ sectionId: "𐀀" }, { sectionId: "𐀀" }] },
  });
  const both = read(edit(one, rename, "ppt/slides/slide2.xml"));
  const expected = [...both.sections].reverse().flatMap(({ section, observation }) =>
    diff({ codec: "pptx", sections: [section], observation }).changeList!.changes);
  expect(expected).toHaveLength(4);
  expect(changes(both)).toEqual({
    status: "changed", diagnostics: [], changeList: { format: CHANGE_LIST_FORMAT, codec: "pptx", baselines, changes: expected },
  });
});

it("sorts conflict diagnostics even with no accepted edit", () => {
  const result = read();
  const sections = result.sections.map((item, i) => ({ ...item, diagnostics: [{
    kind: "changed" as const, code: "codec-carrier-conflict" as const, path: i ? "z" : "a", message: "conflict",
  }] }));
  expect(changes({ ...result, sections })).toMatchObject({
    status: "changed", changeList: { changes: [] }, diagnostics: [{ path: "a" }, { path: "z" }],
  });
});

it("drops the entire list for a failed section, collects both diagnostics and gives refusal priority", () => {
  const result = read(edit(bytes, xml => xml.replace(">Alpha<", ">1<")));
  const [highRead, lowRead] = result.sections as [SectionRead, SectionRead];
  const unverified = { ...lowRead, observation: { ...lowRead.observation, codec: "other" } };
  const refused = { ...highRead, observation: { ...highRead.observation, frame: "other" } };
  expect(changes({ ...result, sections: [highRead, unverified] })).toMatchObject({ status: "unverified", changeList: null });
  expect(changes({ ...result, sections: [refused, lowRead] })).toMatchObject({ status: "refused", changeList: null });
  for (const sections of [[unverified, refused], [refused, unverified]]) {
    expect(changes({ ...result, sections })).toMatchObject({
      status: "refused", changeList: null, diagnostics: [{ path: "observation.codec" }, { path: "observation.frame" }],
    });
  }
  for (const status of ["refused", "unverified"] as const) {
    expect(changes({ status, diagnostics: [] })).toEqual({ status, diagnostics: [], changeList: null });
  }
});
