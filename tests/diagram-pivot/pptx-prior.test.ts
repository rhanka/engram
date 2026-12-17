import assert from "node:assert/strict";
import { expect, it, vi } from "vitest";
import { CODEC_STATE_FORMAT } from "../../src/diagram-pivot/codes.js";
import * as p5 from "../../src/diagram-pivot/diff.js";
import { compareCodePoints } from "../../src/diagram-pivot/order.js";
import { sealState, type CodecStateBody } from "../../src/diagram-pivot/state.js";
import { changes } from "../../src/diagram-pivot/pptx/changes.js";
import { sealCustomPart } from "../../src/diagram-pivot/pptx/custom-part.js";
import { makeImportFile } from "../../src/diagram-pivot/pptx/extract.js";
import { readArchive } from "../../src/diagram-pivot/pptx/read-archive.js";
import { deck, drawing, edit, extract } from "./pptx-read-fixtures.js";

const first = drawing("A", 323), last = drawing("Z", 321);
const records = [first.record, last.record];
const retired = drawing("gone", 322).record.carrier.ledger.map(row => ({ ...row, retired: true }));
const part = sealCustomPart(records, retired);
assert(!("status" in part));
const bytes = deck([last, first], part);
const graph = readArchive(bytes);
assert(graph.status === "ok");
const read = extract(graph);
assert(read.status === "ok");
const bindings = [...records.flatMap(r => r.carrier.ledger), ...retired]
  .sort((a, b) => compareCodePoints(a.foreignId, b.foreignId));
const recordBindings = Object.fromEntries(bindings.map(r => [r.foreignId, r.recordRef]));
const baselines = records.map(({ original: { semantic, view, ...header } }) => header);
function seal(patch: Partial<CodecStateBody> = {}) {
  const result = sealState({ codec: "pptx", version: "0.1.0", body: {
    format: CODEC_STATE_FORMAT, keys: [], bindings, recordBindings, baselines, ...patch,
  } });
  assert(result.status === "ok", JSON.stringify(result));
  return result.state;
}

it("accepts matching original headers and interleaved retired rows, and diffs only compact sections without state", () => {
  const spy = vi.spyOn(p5, "diff");
  try {
    expect(changes({ ...read, sections: [...read.sections].reverse() }, seal()).status).toBe("clean");
    expect(spy.mock.calls).toEqual(read.sections.map(({ observation, section }) =>
      [{ codec: "pptx", sections: [section], observation }]));
  } finally { spy.mockRestore(); }
  const importFile = makeImportFile(extract, changes);
  const edited = edit(bytes, xml => xml.replace(">Beta<", ">New<"));
  expect(importFile({ codec: "pptx", bytes: edited, state: seal() })).toMatchObject({
    status: "changed", changeList: { changes: [{ sectionId: "Z", kind: "renamed", after: "New" }] },
  });
});

it("opens only supported PPTX versions and refuses a broken seal", () => {
  const state = seal();
  const failed = { status: "unverified" as const, diagnostics: [] };
  expect(changes(failed, { ...state, codec: "drawio" }).status).toBe("refused");
  expect(changes(read, { ...state, version: "0.0.9" }).status).toBe("clean");
  for (const patch of [{ codec: "drawio" }, { digest: "0".repeat(64) }, { version: "0.1.1" }]) {
    expect(changes(read, { ...state, ...patch })).toMatchObject({
      status: "refused", changeList: null,
      diagnostics: [{ code: "version" in patch ? "codec-state-version" : "codec-state-invalid" }],
    });
  }
});

it("rejects every valid disagreement before P5, including missing, extra and retired record mappings", () => {
  const id = retired[0]!.foreignId;
  const { [id]: omitted, ...missing } = recordBindings;
  const spy = vi.spyOn(p5, "diff");
  try {
    const otherHeaders = (["sectionId", "viewId", "documentDigest", "projectionDigest", "semanticDigest", "viewDigest"] as const)
      .map(field => ({ baselines: [baselines[0]!, { ...baselines[1]!, [field]: "f".repeat(64) }] }));
    for (const patch of [
      ...otherHeaders, { baselines: baselines.slice(0, 1) },
      { baselines: [...baselines, { ...baselines[1]!, sectionId: "extra" }] },
      { bindings: bindings.filter(row => !row.retired) }, { bindings: bindings.slice(1) },
      { bindings: bindings.map(row => row.foreignId === id ? { ...row, retired: false } : row) },
      { recordBindings: missing }, { recordBindings: { ...recordBindings, extra: "Alpha" } },
      { recordBindings: { ...recordBindings, [id]: "other" } },
      { recordBindings: { ...recordBindings, [bindings[0]!.foreignId]: "other" } },
    ]) expect(changes(read, seal(patch))).toMatchObject({ status: "unverified", changeList: null });
    expect(spy).not.toHaveBeenCalled();
  } finally { spy.mockRestore(); }
});
