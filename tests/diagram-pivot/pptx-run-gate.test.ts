import assert from "node:assert/strict";
import { expect, it, vi } from "vitest";
import { CHANGE_LIST_FORMAT, CODEC_PORT_CONTRACT } from "../../src/diagram-pivot/codes.js";
import { runGate, TAMPER_FAULTS, type GateSubject, type TamperFault } from "../../src/diagram-pivot/gate.js";
import { compareCodePoints } from "../../src/diagram-pivot/order.js";
import type { Change } from "../../src/diagram-pivot/port-change.js";
import { PPTX_STATE } from "../../src/diagram-pivot/pptx/prior.js";
import { repack, script } from "./pptx-gate-edits.js";
import {
  archiveOf, baselines, bytes, diagrams, encode, importFile, key, ledger, plan, slideId,
} from "./pptx-gate-fixtures.js";
import { style } from "./pptx-node-fixture.js";
import { extract } from "./pptx-read-fixtures.js";

const edge = { sectionId: "A", ref: "r", key: key("A", "r") };
const node = { sectionId: "B", ref: "Alpha", key: key("B", "Alpha") };
const local = (id: number) => "local:" + slideId("B") + ":" + id;
const expected: Change[] = [
  { ...edge, kind: "detached", role: "source", before: key("A", "Alpha") },
  { ...edge, kind: "reconnected", role: "target", before: key("A", "Beta"), after: key("A", "Alpha") },
  { sectionId: "A", key: key("A", "Beta"), ref: "Beta", kind: "deleted" },
  { ...node, kind: "moved", before: { box: [0, 10, 50, 60] }, after: { box: [5, 10, 50, 60] } },
  { ...node, kind: "renamed", field: "name", before: "Alpha", after: "Renamed" },
  { ...node, kind: "restyled" },
  { sectionId: "B", key: local(91), kind: "duplicate", ref: "Alpha", of: node.key, foreignId: slideId("B") + ":91" },
  { sectionId: "B", key: local(92), kind: "added", text: "Other", parent: null },
  { sectionId: "B", key: local(93), kind: "unsupported", reason: "no baseline record matches Unknown" },
];
expected.sort((a, b) => compareCodePoints(a.sectionId, b.sectionId)
  || compareCodePoints(a.key, b.key) || compareCodePoints(a.kind, b.kind));

function tamper(input: Uint8Array, fault: TamperFault) {
  return repack(input, () => {}, fault);
}

it("runs the private full G1–G3 corpus without state and exercises every fault", () => {
  const read = vi.fn(importFile);
  const rows = ["R06", "R11", "R27"];
  const subject: GateSubject = {
    descriptor: {
      id: "pptx", name: "PPTX fixture", version: PPTX_STATE.version, contract: CODEC_PORT_CONTRACT,
      needsShapes: true, directions: ["import", "export"], pivot: "full", graphical: "unverified", repeats: false,
    },
    ontology: rows,
    codec: {
      exportFiles: request => {
        const selected = new Map(Object.entries(request.diagrams).map(([id, input]) => {
          const diagram = diagrams.get(id)!;
          assert.equal(input.envelope, diagram.source);
          return [id, { ...diagram, ranks: input.ranks, frame: input.frame }];
        }));
        return encode(plan, selected, style, request.strict ?? false, request.state);
      },
      importFile: read,
    },
  };
  const inputs = Object.fromEntries([...diagrams].map(([id, diagram]) =>
    [id, { envelope: diagram.source, frame: diagram.frame, ranks: diagram.ranks }]));
  const verdict = runGate(subject, {
    request: { codec: "pptx", diagrams: inputs }, rows, baselines, script: { bytes: script, changes: expected }, tamper,
  });
  expect(verdict).toEqual({
    status: "ok", pivot: "full", directions: ["import", "export"], diagnostics: [],
    cases: [
      { case: "G1", status: "passed", diagnostics: [], changes: [] },
      { case: "G2", status: "passed", diagnostics: [], changes: expected },
      { case: "G3", status: "passed", diagnostics: [] },
    ],
  });
  expect(read.mock.results.map(r => r.value.status)).toEqual(["clean", "changed", "unverified", "unverified", "unverified"]);
  for (const [input] of read.mock.calls) expect(input).not.toHaveProperty("state");
  expect(read.mock.results[0]!.value.changeList).toEqual({
    format: CHANGE_LIST_FORMAT, codec: "pptx", baselines, changes: [],
  });
});

it("checks each G1 carrier rank table and full local ledger apart from original baseline text", () => {
  const read = extract(archiveOf(bytes()));
  assert(read.status === "ok");
  expect(read.sections.map(s => s.section.sectionId)).toEqual(["A", "B"]);
  for (const { section: { sectionId, carrier } } of read.sections) {
    expect(carrier.ranks).toEqual(diagrams.get(sectionId)!.ranks);
    expect(carrier.ledger).toEqual(ledger(sectionId));
  }
});

it("recovers exactly nine G2 changes from edited slide and tag trees", () => {
  const result = importFile({ codec: "pptx", bytes: script(bytes()) });
  expect(result).toEqual({
    status: "changed", diagnostics: [],
    changeList: { format: CHANGE_LIST_FORMAT, codec: "pptx", baselines, changes: expected },
  });
});

it.each(TAMPER_FAULTS)("G3 reads a valid package with %s as unverified", fault => {
  const input = tamper(bytes(), fault);
  expect(archiveOf(input).slides).toHaveLength(2);
  const codes = {
    "carrier-stripped": "codec-carrier-missing", "binding-removed": "codec-binding-missing",
    "digest-altered": "codec-carrier-mismatch",
  };
  expect(importFile({ codec: "pptx", bytes: input })).toMatchObject({
    status: "unverified", changeList: null, diagnostics: [{ kind: "unverified", code: codes[fault] }],
  });
});
