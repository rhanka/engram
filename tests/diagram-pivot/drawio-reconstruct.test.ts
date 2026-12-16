// C1 review r2 (MAJOR): the round trip must RECONSTRUCT. A drawio file is
// imported by rebuilding the document from its drawn cells, then comparing
// canonical bytes; a codec that echoed the carrier it also holds fails here.
// The last case is why the reconstruction is load bearing: on a file whose
// carrier is intact and whose cells were tampered, the carrier's own baseline
// still matches the originals, so only the rebuilt document catches the edit.
import { describe, expect, it } from "vitest";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import type { CarrierSemanticSubgraph, CarrierViewDocument } from "../../src/diagram-pivot/carrier-projection.js";
import { importDrawioFile } from "../../src/diagram-pivot/drawio/decode.js";
import { exportDrawioFiles } from "../../src/diagram-pivot/drawio/files.js";
import type { BaselineBytes, CodecRequest } from "../../src/diagram-pivot/port.js";
import { envelope } from "./carrier-json-fixtures.js";
import { VIEW } from "./diff-fixtures.js";
import { cellById, editXml, KEY_ALPHA, KEY_BETA, KEY_LINK, FRAME, SECTION, request, setAttr } from "./drawio-fixtures.js";
import { bindingsOf, reconstruct } from "./drawio-reconstruct.js";
import type { CellDocument } from "./drawio-reconstruct.js";

/** The document the drawn cells carry: only the records the picture shows,
 * each addressed by the occurrence its key names. Nothing drawn, nothing said. */
function drawnSemanticSubgraph(): CarrierSemanticSubgraph {
  return {
    entities: [{ id: "entity:alpha", name: "Alpha" }, { id: "entity:beta", name: "Beta" }],
    relations: [{
      id: "relation:link", name: "links",
      ends: [{ role: "source", entity: "entity:alpha" }, { role: "target", entity: "entity:beta" }],
    }],
  };
}

function drawnViewDocument(): CarrierViewDocument {
  return {
    viewId: VIEW,
    nodes: [`occurrence:${KEY_ALPHA}`, `occurrence:${KEY_BETA}`],
    edges: [{
      occurrence: `occurrence:${KEY_LINK}`, relation: "relation:link",
      ends: [
        { role: "source", occurrence: `occurrence:${KEY_ALPHA}` },
        { role: "target", occurrence: `occurrence:${KEY_BETA}` },
      ],
    }],
  };
}

function requestFrom(value: Record<string, unknown>): CodecRequest {
  return request({ diagrams: { [SECTION]: { envelope: value, ranks: [], frame: FRAME } } });
}

function drawnBytes(): Uint8Array {
  const written = exportDrawioFiles(requestFrom(envelope({
    semanticSubgraph: drawnSemanticSubgraph(), viewDocument: drawnViewDocument(),
  })));
  if (written.status !== "ok") throw new Error(`drawn export: ${JSON.stringify(written)}`);
  return written.files[0]!.bytes;
}

/** The re-export input: the recovered baseline's document, and everything the
 * picture can express (objects, refs, keys, binding, geometry) from its cells. */
function reexport(recovered: BaselineBytes, document: CellDocument): Uint8Array {
  const rewritten = exportDrawioFiles(requestFrom({
    semanticSubgraph: JSON.parse(recovered.semantic) as unknown,
    viewDocument: JSON.parse(recovered.view) as unknown,
    documentDigest: recovered.documentDigest, projectionDigest: recovered.projectionDigest,
    ...bindingsOf(document), objects: document.objects,
  }));
  expect(rewritten.status, JSON.stringify(rewritten)).toBe("ok");
  if (rewritten.status !== "ok") throw new Error("unreachable");
  return rewritten.files[0]!.bytes;
}

describe("drawio: reconstruction from the cells (C1 r2 MAJOR)", () => {
  it("rebuilds the document from the cells read by the import, byte-equal", () => {
    const bytes = drawnBytes();
    const read = importDrawioFile({ codec: "drawio", bytes });
    expect(read.status, JSON.stringify(read.diagnostics)).toBe("clean");
    const document = reconstruct(bytes, VIEW);
    expect(canonicalBytes(document.semanticSubgraph)).toBe(canonicalBytes(drawnSemanticSubgraph()));
    expect(canonicalBytes(document.viewDocument)).toBe(canonicalBytes(drawnViewDocument()));
  });

  it("re-exports from the recovered baseline to the first export's bytes", () => {
    const bytes = drawnBytes();
    const read = importDrawioFile({ codec: "drawio", bytes });
    if (read.status !== "clean" && read.status !== "changed") throw new Error(`import: ${read.status}`);
    const recovered = read.changeList.baselines[0]!;
    expect(reexport(recovered, reconstruct(bytes, VIEW))).toEqual(bytes);
  });

  it("still returns the intact carrier of a tampered file, which reconstruction catches", () => {
    const bytes = drawnBytes();
    const tampered = editXml(bytes, (root) => {
      setAttr(cellById(root, "f-alpha"), "value", "Alpha (tampered)");
      setAttr(cellById(root, "f-link"), "target", "f-alpha");
    });
    const read = importDrawioFile({ codec: "drawio", bytes: tampered });
    expect(read.status, JSON.stringify(read.diagnostics)).toBe("changed");
    if (read.status !== "changed") throw new Error("unreachable");
    // The import itself reads the cells, not the carrier: both edits are named.
    expect(read.changeList.changes).toContainEqual({
      sectionId: SECTION, key: KEY_LINK, kind: "reconnected", ref: "relation:link",
      role: "target", before: KEY_BETA, after: KEY_ALPHA,
    });
    expect(read.changeList.changes).toContainEqual({
      sectionId: SECTION, key: KEY_ALPHA, kind: "renamed", ref: "entity:alpha",
      field: "name", before: "Alpha", after: "Alpha (tampered)",
    });
    // ... yet the carrier it also holds still returns the untouched document:
    // these are the r2 assertions, and they pass on a file that draws otherwise.
    const recovered = read.changeList.baselines[0]!;
    expect(recovered.semantic).toBe(canonicalBytes(drawnSemanticSubgraph()));
    expect(recovered.view).toBe(canonicalBytes(drawnViewDocument()));
    const document = reconstruct(tampered, VIEW);
    expect(canonicalBytes(document.semanticSubgraph)).not.toBe(canonicalBytes(drawnSemanticSubgraph()));
    expect(canonicalBytes(document.viewDocument)).not.toBe(canonicalBytes(drawnViewDocument()));
    expect(reexport(recovered, document)).not.toEqual(bytes);
  });
});
