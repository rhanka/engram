// RED C1 level 1 (r2 §6 C1, r4 §7.4): the gate qualifies drawio at G1 to G3
// on generated XML, claiming only the ontology rows the corpus really proves
// (R06 label, R11 identity, R27 canonical bytes, as E3 does for carrier-json).
import { describe, expect, it } from "vitest";
import { DRAWIO_DESCRIPTOR, DRAWIO_ONTOLOGY } from "../../src/diagram-pivot/drawio/codec.js";
import { qualifyCodec } from "../../src/diagram-pivot/codec-registry.js";
import * as entry from "../../src/diagram-pivot/codecs.js";
import { exportDrawioFiles } from "../../src/diagram-pivot/drawio/files.js";
import { importDrawioFile } from "../../src/diagram-pivot/drawio/decode.js";
import { runGate } from "../../src/diagram-pivot/gate.js";
import type { GateSubject } from "../../src/diagram-pivot/gate.js";
import { corpus, request, ROWS } from "./drawio-fixtures.js";
import { baselines as carrierBaselines } from "./carrier-json-fixtures.js";

function subject(): GateSubject {
  return { descriptor: DRAWIO_DESCRIPTOR, ontology: DRAWIO_ONTOLOGY, codec: { exportFiles: exportDrawioFiles, importFile: importDrawioFile } };
}

describe("drawio: the gate on generated XML (C1 RED 1)", () => {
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
    expect(qualified.codec.id).toBe("drawio");
    expect([...qualified.codec.ontology]).toEqual([...ROWS]);
    expect([...DRAWIO_ONTOLOGY]).toEqual([...ROWS]);
  });

  it("publishes a frozen full descriptor through the codec entry, registering nothing implicitly", () => {
    expect(DRAWIO_DESCRIPTOR).toMatchObject({
      id: "drawio", contract: "engram.codec-port/0.1", pivot: "full", graphical: "unverified",
      needsShapes: false, repeats: false,
    });
    expect(DRAWIO_DESCRIPTOR.directions).toEqual(["import", "export"]);
    expect(Object.isFrozen(DRAWIO_DESCRIPTOR)).toBe(true);
    expect(Object.isFrozen(DRAWIO_ONTOLOGY)).toBe(true);
    expect(entry.DRAWIO_DESCRIPTOR).toBe(DRAWIO_DESCRIPTOR);
    const codecs = entry.createQualificationRegistry();
    expect(codecs.list()).toEqual([]);
  });
});

describe("drawio: export then import (C1 RED 1, 4)", () => {
  it("returns the original document byte-equal with an empty change list", () => {
    const written = exportDrawioFiles(request());
    expect(written.status, JSON.stringify(written)).toBe("ok");
    if (written.status !== "ok") throw new Error("unreachable");
    expect(written.files).toHaveLength(1);
    expect(written.files[0]!.name).toBe("section-1.drawio");
    expect(written.report.formalPivot).toBe("full");
    const read = importDrawioFile({ codec: "drawio", bytes: written.files[0]!.bytes });
    expect(read.status, JSON.stringify(read.diagnostics)).toBe("clean");
    if (read.status !== "clean" && read.status !== "changed") throw new Error("unreachable");
    expect(read.changeList.changes).toEqual([]);
    expect(read.changeList.baselines).toEqual(carrierBaselines());
    expect(read.changeList.codec).toBe("drawio");
    const withState = importDrawioFile({ codec: "drawio", bytes: written.files[0]!.bytes, state: written.state });
    expect(withState.status).toBe("clean");
  });

  it("gives equal bytes, state and report on two encodes", () => {
    const first = exportDrawioFiles(request());
    const second = exportDrawioFiles(request());
    expect(first.status).toBe("ok");
    expect(second.status).toBe("ok");
    if (first.status !== "ok" || second.status !== "ok") throw new Error("unreachable");
    expect(second.files[0]!.bytes).toEqual(first.files[0]!.bytes);
    expect(second.state).toEqual(first.state);
    expect(second.report).toEqual(first.report);
    const text = new TextDecoder().decode(first.files[0]!.bytes);
    expect(text.startsWith("<mxfile")).toBe(true);
    expect(text).toContain("<engram-carrier");
    expect(text).toContain('id="f-alpha"');
    expect(text).toContain('source="f-alpha"');
    expect(text).toContain('target="f-beta"');
  });

  it("refuses an unknown codec closed", () => {
    const unknown = exportDrawioFiles(request({ codec: "carrier-json" }));
    expect(unknown.status).toBe("refused");
    const read = importDrawioFile({ codec: "carrier-json", bytes: new TextEncoder().encode("<mxfile/>") });
    expect(read.status).toBe("refused");
    expect(read.changeList).toBeNull();
  });
});
