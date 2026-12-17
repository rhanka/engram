import assert from "node:assert/strict";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NOTATION_TABLE } from "../../src/diagram-pivot/notation-table.js";
import * as opc from "../../src/diagram-pivot/pptx/opc.js";
import { readArchive } from "../../src/diagram-pivot/pptx/read-archive.js";
import { key } from "./pptx-binding-fixtures.js";
import { build, prepared } from "./pptx-deck-fixtures.js";
import { edit, extract } from "./pptx-read-fixtures.js";

const sectionId = "s";
const alpha = key("Alpha", "view-s"), edge = key("r", "view-s");
const diagrams = new Map([[sectionId, prepared(sectionId, { node: "goal", edge: "realization", bend: true })]]);

afterEach(() => { vi.restoreAllMocks(); });

describe("pptx-loss", () => {
  it.each(["missing", "repeated"] as const)("refuses a %s primary on the actual slide", fault => {
    const original = build(diagrams);
    assert(original.status === "ok");
    const changed = edit(original.bytes, xml => xml.replace(/<p:sp>.*?<\/p:sp>/g, shape => {
      if (!shape.includes(">Alpha<")) return shape;
      return fault === "missing" ? "" : shape + shape.replace(/id="\d+"/, 'id="99"');
    }));
    const graph = readArchive(changed);
    assert(graph.status === "ok");
    const result = extract(graph);
    assert(result.status === "ok");
    const hits = result.sections[0]!.found.filter(f => f.key === alpha);
    expect(hits).toHaveLength(fault === "missing" ? 0 : 2);
    vi.spyOn(opc, "pack").mockReturnValueOnce(changed);
    const verdict = build(diagrams);
    expect(verdict).not.toHaveProperty("bytes");
    expect(verdict).toMatchObject({
      status: "refused", diagnostics: [{ code: "codec-loss-" + fault, key: alpha }],
    });
  });

  it("refuses a stray primary even when the written carrier and ledger also include it", () => {
    const actual = new Map([[sectionId, prepared(sectionId, { node: "goal", edge: "realization", bend: true, extra: true })]]);
    const added = build(actual);
    assert(added.status === "ok");
    expect(added.read.sections[0]!.found).toHaveLength(4);
    vi.spyOn(opc, "pack").mockReturnValueOnce(added.bytes);
    expect(build(diagrams)).toMatchObject({
      status: "refused", diagnostics: [{ code: "codec-loss-stray", key: key("Other", "view-s") }],
    });
  });

  it("checks rank liveness from the request and reports each loss on its owner, excluding helpers", () => {
    const diagram = diagrams.get(sectionId)!;
    const ranks = [{ recordRef: "Alpha", live: [], highWater: 0 }];
    expect(build(new Map([[sectionId, { ...diagram, ranks }]]))).toMatchObject({
      status: "refused", diagnostics: [{ code: "codec-occurrence-unresolved" }],
    });
    const verdict = build(diagrams);
    assert(verdict.status === "ok");
    expect(verdict.report.fit).toBe("estimated");
    expect(verdict.report.dispositions).toHaveLength(3);
    expect(verdict.report.dispositions).toEqual(expect.arrayContaining([
      { sectionId, key: alpha, state: "verified", approximations: ["icon-dropped"] },
      { sectionId, key: key("Beta", "view-s"), state: "verified", approximations: [] },
      { sectionId, key: edge, state: "verified", approximations: [
        "end-approximated", "notation-collision", "route-approximated",
      ] },
    ]));
  });

  it("accounts for dropped icons on 60 of the 61 ArchiMate node types", () => {
    const types = NOTATION_TABLE.rows.filter(r => r.profile === "archimate@2" && "shape" in r).map(r => r.type);
    const all = new Map(types.map(node => [node, prepared(node, { node })]));
    expect(all.size).toBe(61);
    const verdict = build(all);
    assert(verdict.status === "ok");
    const dropped = verdict.report.dispositions.filter(d => d.approximations.includes("icon-dropped"));
    expect(dropped).toHaveLength(60);
    expect(dropped.map(d => [d.sectionId, d.key])).toEqual(types.filter(t => t !== "grouping").sort()
      .map(t => [t, key("Alpha", "view-" + t)]));
  });
});
