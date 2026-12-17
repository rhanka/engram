import assert from "node:assert/strict";
import { expect, it, vi } from "vitest";
import { CODEC_STATE_FORMAT } from "../../src/diagram-pivot/codes.js";
import { checkedExport } from "../../src/diagram-pivot/gate-check.js";
import { compareCodePoints } from "../../src/diagram-pivot/order.js";
import type { CodecState } from "../../src/diagram-pivot/port.js";
import { openState } from "../../src/diagram-pivot/state.js";
import * as allocation from "../../src/diagram-pivot/pptx/bindings.js";
import * as opc from "../../src/diagram-pivot/pptx/opc.js";
import { PPTX_STATE } from "../../src/diagram-pivot/pptx/prior.js";
import { makeEncode } from "../../src/diagram-pivot/pptx/verify.js";
import { page, prepared } from "./pptx-deck-fixtures.js";
import { repack, rewrite } from "./pptx-gate-edits.js";
import { archiveOf, baselines, diagrams, encode, exportDeck, importFile, ledger, plan } from "./pptx-gate-fixtures.js";
import { slot, style } from "./pptx-node-fixture.js";
import { extract } from "./pptx-read-fixtures.js";

function body(state: CodecState) {
  const result = openState(state, PPTX_STATE);
  assert(result.status === "ok");
  return result.body;
}

function refused(result: ReturnType<typeof encode>) {
  assert(result.status === "refused");
  expect(Object.keys(result).sort()).toEqual(["diagnostics", "status"]);
  expect(result.diagnostics.length).toBeGreaterThan(0);
  expect(checkedExport(result)).toEqual({ ok: false, diagnostics: result.diagnostics });
  return result.diagnostics;
}

it("repeats one identical deck, original headers, complete sorted bindings and estimated report", () => {
  const first = exportDeck(plan, diagrams, style, false);
  const second = exportDeck(plan, diagrams, style, false);
  expect(first.files).toHaveLength(1);
  const [file] = first.files;
  expect(file!.name).toBe("fixture.pptx");
  expect(file!.mediaType).toBe("application/vnd.openxmlformats-officedocument.presentationml.presentation");
  expect(file!.bytes).toBeInstanceOf(Uint8Array);
  expect(second).toStrictEqual(first);
  expect(first.report).toMatchObject({ formalPivot: "full", fit: "estimated" });
  expect(first.report.dispositions).toHaveLength(6);
  const bindings = [...ledger("A"), ...ledger("B")].sort((a, b) => compareCodePoints(a.foreignId, b.foreignId));
  expect(body(first.state)).toEqual({
    format: CODEC_STATE_FORMAT, baselines: baselines.map(({ semantic, view, ...header }) => header),
    keys: [], bindings, recordBindings: Object.fromEntries(bindings.map(row => [row.foreignId, row.recordRef])),
  });
  expect(importFile({ codec: "pptx", bytes: file!.bytes, state: first.state })).toMatchObject({
    status: "clean", changeList: { baselines, changes: [] },
  });
});

it("opens state for this codec and version before any allocation", () => {
  const { state } = exportDeck(plan, diagrams, style, false);
  const pools = vi.spyOn(allocation, "preparePools");
  try {
    for (const patch of [{ digest: "0".repeat(64) }, { codec: "drawio" }, { version: "0.2.0" }]) {
      const diagnostics = refused(encode(plan, diagrams, style, false, { ...state, ...patch }));
      expect(diagnostics[0]?.code).toBe("version" in patch ? "codec-state-version" : "codec-state-invalid");
    }
    expect(pools).not.toHaveBeenCalled();
  } finally { pools.mockRestore(); }
});

it("keeps live and retired IDs through replacement and another re-export on the same slide", () => {
  const original = exportDeck(plan, diagrams, style, false);
  const changedPlan = [plan[0]!, page([{ ...slot, sectionId: "C" }], 0, "A")];
  const changed = new Map([["C", prepared("C")], ["B", diagrams.get("B")!]]);
  const next = exportDeck(changedPlan, changed, style, false, original.state);
  const again = exportDeck(changedPlan, changed, style, false, next.state);
  expect(again).toStrictEqual(next);
  const retired = ledger("A").map(row => ({ ...row, retired: true }));
  const { bindings, recordBindings } = body(again.state);
  expect(bindings).toHaveLength(9);
  expect(bindings.filter(row => row.retired)).toEqual(retired);
  expect(bindings.filter(row => row.viewId === "view-B")).toEqual(ledger("B"));
  expect(new Set(bindings.map(row => row.foreignId)).size).toBe(9);
  for (const row of bindings) expect(recordBindings[row.foreignId]).toBe(row.recordRef);
  const read = extract(archiveOf(again.files[0]!.bytes));
  expect(read).toMatchObject({ status: "ok", retired });
  refused(encode(plan, diagrams, style, false, again.state));
});

it("blocks substituted packages even when all requested primaries survive", () => {
  const original = exportDeck(plan, diagrams, style, false);
  const renamed = repack(original.files[0]!.bytes, page => {
    page.objects = page.objects.map(o => rewrite(o, node => node.name === "a:t" && node.children[0] === "Alpha"
      ? { ...node, children: ["Edited"] } : node));
  });
  expect(importFile({ codec: "pptx", bytes: renamed }).status).toBe("changed");
  const different = exportDeck(plan, new Map(diagrams).set("B", prepared("B")), style, false);
  const remaining = new Map([["B", diagrams.get("B")!]]);
  const one = plan.slice(0, 1);
  const lost = exportDeck(one, remaining, style, false);
  const pack = vi.spyOn(opc, "pack");
  try {
    pack.mockReturnValueOnce(renamed);
    expect(refused(encode(plan, diagrams, style, false))[0]?.message).toContain("cleanly");
    pack.mockReturnValueOnce(different.files[0]!.bytes);
    expect(refused(encode(plan, diagrams, style, false))[0]?.message).toContain("baseline");
    pack.mockReturnValueOnce(lost.files[0]!.bytes);
    expect(refused(encode(one, remaining, style, false, original.state))[0]?.message).toContain("binding");
  } finally { pack.mockRestore(); }
});

it("withholds files even for a conflict with zero edits, an unverified read or a thrown error", () => {
  for (const mode of ["conflict", "unverified", "throw"]) {
    const faulty = makeEncode(graph => {
      if (mode === "throw") throw Error("reader failed");
      if (mode === "unverified") return { status: "unverified", diagnostics: [] };
      const read = extract(graph);
      assert(read.status === "ok");
      const [first, ...rest] = read.sections;
      const conflict = { kind: "changed", code: "codec-carrier-conflict", message: "conflict" } as const;
      const item = { ...first!, diagnostics: [conflict] };
      return { ...read, sections: [item, ...rest] };
    }, "full", "fixture.pptx");
    refused(faulty(plan, diagrams, style, false));
  }
});

it("closes unverified geometry as a port refusal without files, state or report", () => {
  const diagram = diagrams.get("A")!;
  const geometry = { ...diagram.geometry, digest: "0".repeat(64) };
  const stale = new Map(diagrams).set("A", { ...diagram, geometry });
  expect(refused(encode(plan, stale, style, false))).toMatchObject([
    { kind: "unverified", code: "codec-carrier-mismatch", path: "geometry[0].digest" },
  ]);
  expect(refused(encode(plan, diagrams, style, true))[0]?.code).toBe("codec-strict");
});
