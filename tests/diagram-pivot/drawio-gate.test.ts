// RED C1 level 1 (r2 §6 C1, r4 §7.4): the gate qualifies drawio at G1 to G3
// on generated XML, claiming only the ontology rows the corpus really proves
// (R06 label, R11 identity, R27 canonical bytes, as E3 does for carrier-json).
import { describe, expect, it } from "vitest";
import { canonicalBytes, sha256Hex } from "../../src/ontology-guardian/canonical.js";
import { DRAWIO_DESCRIPTOR, DRAWIO_ONTOLOGY } from "../../src/diagram-pivot/drawio/codec.js";
import { qualifyCodec } from "../../src/diagram-pivot/codec-registry.js";
import * as entry from "../../src/diagram-pivot/codecs.js";
import { exportDrawioFiles } from "../../src/diagram-pivot/drawio/files.js";
import { extractDrawio, importDrawioFile } from "../../src/diagram-pivot/drawio/decode.js";
import { runGate } from "../../src/diagram-pivot/gate.js";
import type { GateSubject } from "../../src/diagram-pivot/gate.js";
import { corpus, objects, request, ROWS } from "./drawio-fixtures.js";
import { baselines as carrierBaselines, envelope } from "./carrier-json-fixtures.js";
import { SECTION, semanticSubgraph, viewDocument } from "./diff-fixtures.js";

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
  // These assertions read the baseline the carrier itself holds; the return path
  // through the drawn cells is reconstructed in `drawio-reconstruct.test.ts` (r2).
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
    const recovered = read.changeList.baselines[0]!;
    const expectedSemantic = canonicalBytes(semanticSubgraph());
    const expectedView = canonicalBytes(viewDocument());
    expect(new TextEncoder().encode(recovered.semantic)).toEqual(new TextEncoder().encode(expectedSemantic));
    expect(new TextEncoder().encode(recovered.view)).toEqual(new TextEncoder().encode(expectedView));
    expect(recovered.semanticDigest).toBe(sha256Hex(expectedSemantic));
    const extracted = extractDrawio(written.files[0]!.bytes);
    expect(extracted.status).toBe("ok");
    if (extracted.status !== "ok") throw new Error("unreachable");
    expect(new TextEncoder().encode(extracted.carrier.semantic)).toEqual(new TextEncoder().encode(expectedSemantic));
    expect(new TextEncoder().encode(extracted.carrier.view)).toEqual(new TextEncoder().encode(expectedView));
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

  it("refuses export when a graphical occurrence cell is missing (B2)", () => {
    const incomplete = objects().filter((object) => object.foreignId !== "f-link");
    const written = exportDrawioFiles(request({
      diagrams: { [SECTION]: { envelope: envelope({ objects: incomplete }), ranks: [], frame: "engram-scene-px/1" } },
    }));
    expect(written.status).toBe("refused");
    if (written.status !== "refused") throw new Error("unreachable");
    expect(written.diagnostics.map((entry) => entry.code)).toContain("codec-loss-missing");
  });

  it("refuses additional endpoint roles and explicit null endpoints before export (M2)", () => {
    const extraRole = objects().map((object) => (object.foreignId === "f-link"
      ? { ...object, ends: [...(object.ends ?? []), { role: "owner", foreignId: "f-alpha" }] }
      : object));
    const nullEnd = objects().map((object) => (object.foreignId === "f-link"
      ? { ...object, ends: [{ role: "source", foreignId: null }, { role: "target", foreignId: "f-beta" }] }
      : object));
    for (const badObjects of [extraRole, nullEnd]) {
      const written = exportDrawioFiles(request({
        diagrams: { [SECTION]: { envelope: envelope({ objects: badObjects }), ranks: [], frame: "engram-scene-px/1" } },
      }));
      expect(written.status).toBe("refused");
      if (written.status !== "refused") throw new Error("unreachable");
      expect(written.diagnostics.length).toBeGreaterThan(0);
      expect(written.diagnostics[0]?.kind).toBe("refused");
    }
  });
});
