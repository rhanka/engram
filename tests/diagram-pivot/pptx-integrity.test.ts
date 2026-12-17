import assert from "node:assert/strict";
import { expect, it, vi } from "vitest";
import { canonicalBytes, digestOfPreimage, sha256Hex } from "../../src/ontology-guardian/canonical.js";
import { verifyCarrier } from "../../src/diagram-pivot/carrier.js";
import type { BoundCarrier, SectionRecord } from "../../src/diagram-pivot/pptx/contracts.js";
import { CUSTOM_NAMESPACE, PPTX_FORMAT, sealCustomPart } from "../../src/diagram-pivot/pptx/custom-part.js";
import { makeImportFile } from "../../src/diagram-pivot/pptx/extract.js";
import * as archive from "../../src/diagram-pivot/pptx/read-archive.js";
import * as xmlCore from "../../src/diagram-pivot/xml-read-core.js";
import { element } from "../../src/diagram-pivot/pptx/xml.js";
import { writeXml } from "../../src/diagram-pivot/xml-write.js";
import { custom, deck, drawing, edit, extract } from "./pptx-read-fixtures.js";

const first = drawing("A"), second = drawing("B", 322);
const { record } = second;
const { carrier, original, ids } = record;
const key = ids.keyOf.a!;
const bytes = deck([first, second]);

function read(input: Uint8Array) {
  const graph = archive.readArchive(input);
  return graph.status === "ok" ? extract(graph) : graph;
}

// Empty the changed slide to isolate carrier checks from the digest repeated in each tag.
function resealed(patch: Partial<SectionRecord>) {
  const changed = { ...second, record: { ...record, ...patch }, objects: [], tagParts: [] };
  return read(deck([first, changed]));
}

function inner(patch: Partial<BoundCarrier>) {
  const { carrierDigest, ...body } = { ...carrier, ...patch };
  const result = { ...body, carrierDigest: digestOfPreimage(body) };
  expect(verifyCarrier(result).status).toBe("ok");
  return result;
}

it("opens all records and keeps the deck retirements once", () => {
  const retired = drawing("R", 323).record.carrier.ledger.map(row => ({ ...row, retired: true }));
  const part = sealCustomPart([record, first.record], retired);
  assert(!("status" in part));
  const result = read(deck([second, first], part));
  assert(result.status === "ok", JSON.stringify(result));
  expect(result.retired).toEqual(retired);
  expect(result.sections.map(s => s.original)).toEqual([first.record.original, original]);
  expect(resealed({}).status).toBe("ok");
});

it("requires the linked custom part, its outer digest, every inner seal and each linked tag digest", () => {
  expect(read(deck([first], null)).status).toBe("unverified");
  const path = custom(first).name;
  expect(read(edit(bytes, xml => xml.replace("retained", "corrupt"), path)).status).toBe("unverified");
  expect(resealed({ carrier: { ...carrier, carrierDigest: "0".repeat(64) } }).status).toBe("unverified");
  const tag = second.tagParts[0]!.name;
  const corrupt = edit(bytes, xml => xml.replace(/(name="CARRIER_DIGEST" val=")(.)/, (_, p, c) =>
    p + (c === "A" ? "B" : "A")), tag);
  expect(read(corrupt).status).toBe("unverified");
});

it("recomputes both original hashes, pins and compact projection, including undrawn records", () => {
  for (const field of ["semanticDigest", "viewDigest", "documentDigest", "projectionDigest"]) {
    expect(resealed({ original: { ...original, [field]: "f".repeat(64) } }).status).toBe("unverified");
  }
  const semantic = original.semantic.replace('"value":"Other"', '"value":"altered"');
  expect(semantic).not.toBe(original.semantic);
  expect(resealed({ original: { ...original, semantic, semanticDigest: sha256Hex(semantic) } }).status).toBe("unverified");
  const view = original.view.replace('["a"]', '["b"]');
  expect(view).not.toBe(original.view);
  const viewDigest = digestOfPreimage([JSON.parse(view), carrier.ranks]);
  expect(resealed({ original: { ...original, view, viewDigest } }).status).toBe("unverified");
  expect(resealed({ slot: { ...record.slot, frame: "other" } }).status).toBe("unverified");
});

it("demands complete live bindings for exactly the projected tuples", () => {
  for (const patch of [
    { ledger: carrier.ledger.slice(1) }, { tuples: carrier.tuples.slice(1) },
    { ledger: [...carrier.ledger.slice(1), { ...carrier.ledger[0]!, foreignId: "322:99" }] },
  ]) expect(resealed({ carrier: inner(patch) }).status).toBe("unverified");
  expect(resealed({ ids: { ...ids, primary: { ...ids.primary, [key]: 99 } } }).status).toBe("unverified");
});

it("checks the merged live and retired ledger even under a valid outer seal", () => {
  const retired = [{ ...carrier.ledger[0]!, foreignId: "322:99", retired: true }];
  const body = { format: PPTX_FORMAT, records: [record], retired };
  const text = canonicalBytes({ body, digest: digestOfPreimage(body) });
  const xml = writeXml(element("deck", { xmlns: CUSTOM_NAMESPACE }, [text], CUSTOM_NAMESPACE));
  assert(xml.status === "ok");
  expect(read(deck([second], { ...custom(second), bytes: xml.bytes })).status).toBe("unverified");
});

it("recomputes both transforms from the sealed scene and slot", () => {
  for (const patch of [
    { scene: { ...record.scene, x: 4 } }, { forward: { ...record.forward, dy: 1 } },
    { inverse: { ...record.inverse, dx: 1 } },
    { slot: { ...record.slot, boxEMU: { ...record.slot.boxEMU, y: 999 } } },
  ]) expect(resealed(patch).status).toBe("unverified");
});

it("compares the inverted sealed EMUs to carrier placements after resealing", () => {
  const written = record.writtenEMU[key]!;
  assert("box" in written);
  const altered = { box: { ...written.box, x: written.box.x + 1 } };
  expect(resealed({ writtenEMU: { ...record.writtenEMU, [key]: altered } }).status).toBe("unverified");
  const placements = { ...carrier.placements, [key]: { box: [0, 0, 1, 1] as const } };
  expect(resealed({ carrier: inner({ placements, geometryDigest: digestOfPreimage(placements) }) }).status).toBe("unverified");
});

it("passes the injected inflate port and consumes only the roots C4a parsed", () => {
  const inflate = vi.fn();
  const readPackage = vi.spyOn(archive, "readArchive");
  const parse = vi.spyOn(xmlCore, "readXmlPart");
  try {
    const changes = vi.fn(() => ({ status: "unverified" as const, changeList: null, diagnostics: [] }));
    const importFile = makeImportFile(extract, changes, inflate);
    importFile({ codec: "pptx", bytes });
    expect(readPackage).toHaveBeenCalledWith(bytes, inflate);
    const graph = readPackage.mock.results[0]!.value;
    assert(graph.status === "ok");
    expect(parse).toHaveBeenCalledTimes(graph.parts.size);
    expect(changes).toHaveBeenCalledWith(expect.objectContaining({ status: "ok" }), undefined);
  } finally {
    readPackage.mockRestore();
    parse.mockRestore();
  }
});

it("refuses malformed ZIP, XML and dangling links before dispatching changes", () => {
  const changes = vi.fn();
  const importFile = makeImportFile(extract, changes);
  for (const input of [bytes.slice(0, -1), edit(bytes, () => "<bad"), edit(bytes, xml => xml.replace('r:id="tag', 'r:id="lost'))]) {
    expect(importFile({ codec: "pptx", bytes: input })).toMatchObject({ status: "refused", changeList: null });
  }
  expect(changes).not.toHaveBeenCalled();
});
