// RED E3 level 2 (r5 §8): the real carrier-json codec passes G1 to G3 at
// pivot full and qualifies with both directions; export then import returns
// the original document byte-equal with an empty change list (r3 line 73).
import { describe, expect, it } from "vitest";
import { CARRIER_JSON_DESCRIPTOR, CARRIER_JSON_ONTOLOGY } from "../../src/diagram-pivot/carrier-json/codec.js";
import { qualifyCodec } from "../../src/diagram-pivot/codec-registry.js";
import { exportFiles } from "../../src/diagram-pivot/export.js";
import { runGate } from "../../src/diagram-pivot/gate.js";
import type { GateSubject } from "../../src/diagram-pivot/gate.js";
import { importFile } from "../../src/diagram-pivot/import.js";
import { baselines, corpus, envelope, FRAME, objects, request, ROWS, SECTION } from "./carrier-json-fixtures.js";
import { KEY_ALPHA, KEY_BETA, KEY_LINK, untouched } from "./diff-fixtures.js";

function subject(): GateSubject {
  return { descriptor: CARRIER_JSON_DESCRIPTOR, ontology: CARRIER_JSON_ONTOLOGY, codec: { exportFiles, importFile } };
}

function withEnvelope(overrides: Record<string, unknown>) {
  return request({ diagrams: { [SECTION]: { envelope: envelope(overrides), ranks: [], frame: FRAME } } });
}

describe("carrier-json: the gate on a real codec (E3 RED 1)", () => {
  it("passes G1 to G3 and qualifies at pivot full with import and export", () => {
    const verdict = runGate(subject(), corpus());
    expect(verdict.status, JSON.stringify(verdict.diagnostics)).toBe("ok");
    expect(verdict.pivot).toBe("full");
    expect(verdict.directions).toContain("import");
    expect(verdict.directions).toContain("export");
    expect(verdict.cases.map((entry) => [entry.case, entry.status])).toEqual([
      ["G1", "passed"], ["G2", "passed"], ["G3", "passed"],
    ]);
    const qualified = qualifyCodec(subject(), corpus());
    expect(qualified.status).toBe("ok");
    if (qualified.status !== "ok") throw new Error("unreachable");
    expect(qualified.codec.pivot).toBe("full");
    expect(qualified.codec.directions).toContain("import");
    expect(qualified.codec.directions).toContain("export");
    expect(qualified.codec.id).toBe("carrier-json");
    expect(qualified.codec.ontology).toEqual([...ROWS]);
  });

  it("claims only R06 R11 R27 at pivot full", () => {
    expect(CARRIER_JSON_ONTOLOGY).toEqual(["R06", "R11", "R27"]);
    expect(CARRIER_JSON_DESCRIPTOR.pivot).toBe("full");
  });

  it("declares a descriptor the registry accepts at full in both directions", () => {
    expect(CARRIER_JSON_DESCRIPTOR).toMatchObject({
      id: "carrier-json", contract: "engram.codec-port/0.1", pivot: "full", needsShapes: false, repeats: false,
    });
    expect(CARRIER_JSON_DESCRIPTOR.directions).toContain("import");
    expect(CARRIER_JSON_DESCRIPTOR.directions).toContain("export");
  });
});

describe("carrier-json: export then import (E3 RED 5)", () => {
  it("returns the original document byte-equal with an empty change list", () => {
    const written = exportFiles(request());
    expect(written.status, JSON.stringify(written)).toBe("ok");
    if (written.status !== "ok") throw new Error("unreachable");
    expect(written.files).toHaveLength(1);
    expect(written.report.formalPivot).toBe("full");
    const read = importFile({ codec: "carrier-json", bytes: written.files[0]!.bytes });
    expect(read.status, JSON.stringify(read.diagnostics)).toBe("clean");
    if (read.status !== "clean" && read.status !== "changed") throw new Error("unreachable");
    expect(read.changeList.changes).toEqual([]);
    expect(read.changeList.baselines).toEqual(baselines());
    expect(read.changeList.codec).toBe("carrier-json");
    // The sealed state names the same baselines the file carries.
    const withState = importFile({ codec: "carrier-json", bytes: written.files[0]!.bytes, state: written.state });
    expect(withState.status).toBe("clean");
  });

  it("derives the ledger and placements when the envelope omits them", () => {
    const keyOfRef: Record<string, string> = {
      "entity:alpha": KEY_ALPHA, "entity:beta": KEY_BETA, "relation:link": KEY_LINK,
    };
    const objects = untouched().map((object) => ({
      ...object,
      foreignId: `carrier:${keyOfRef[object.ref!]}`,
      tag: `carrier:${keyOfRef[object.ref!]}`,
      ends: object.ends?.map((end) => ({ role: end.role, foreignId: `carrier:${keyOfRef[end.foreignId === "f-alpha" ? "entity:alpha" : "entity:beta"]}` })),
    }));
    const derived = request({
      diagrams: { "section-1": { envelope: envelope({ ledger: undefined, placements: undefined, objects }), ranks: [], frame: "engram-scene-px/1" } },
    });
    const written = exportFiles(derived);
    expect(written.status, JSON.stringify(written)).toBe("ok");
    if (written.status !== "ok") throw new Error("unreachable");
    const read = importFile({ codec: "carrier-json", bytes: written.files[0]!.bytes });
    expect(read.status, JSON.stringify(read.diagnostics)).toBe("clean");
    if (read.status !== "clean" && read.status !== "changed") throw new Error("unreachable");
    expect(read.changeList.baselines).toEqual(baselines());
  });

  it("refuses an unknown codec and a malformed request closed", () => {
    const unknown = exportFiles(request({ codec: "drawio" }));
    expect(unknown.status).toBe("refused");
    const read = importFile({ codec: "drawio", bytes: new TextEncoder().encode("{}") });
    expect(read.status).toBe("refused");
    expect(read.changeList).toBeNull();
  });

  it("refuses null tuples viewDocument ledger", () => {
    for (const overrides of [
      { tuples: null }, { viewDocument: null }, { semanticSubgraph: null },
      { ledger: null, placements: undefined }, { objects: null }, { placements: null },
    ]) {
      expect(exportFiles(withEnvelope(overrides)).status, JSON.stringify(overrides)).toBe("refused");
    }
  });

  it("refuses malformed requests closed", () => {
    for (const bad of [null, {}, { codec: "carrier-json" }, { codec: "carrier-json", diagrams: {} },
      { codec: "carrier-json", diagrams: { [SECTION]: { envelope: envelope(), ranks: [] } } }]) {
      expect(exportFiles(bad as never).status).toBe("refused");
    }
  });

  it("refuses an omitted scene object", () => {
    const kept = objects().filter((object) => object.foreignId !== "f-beta");
    expect(exportFiles(withEnvelope({ objects: kept })).status).toBe("refused");
  });

  it("refuses a misbound scene object", () => {
    const moved = objects().map((object) => (object.foreignId === "f-alpha" ? { ...object, foreignId: "f-unknown" } : object));
    expect(exportFiles(withEnvelope({ objects: moved })).status).toBe("refused");
  });

  it("refuses a styled object on export", () => {
    const styled = objects().map((object) => (object.foreignId === "f-alpha" ? { ...object, style: "bold" } : object));
    expect(exportFiles(withEnvelope({ objects: styled })).status).toBe("refused");
  });
});
