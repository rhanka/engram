import assert from "node:assert/strict";
import { digestOfPreimage, sha256Hex } from "../../src/ontology-guardian/canonical.js";
import { occurrenceKey } from "../../src/diagram-pivot/keys.js";
import { compareCodePoints } from "../../src/diagram-pivot/order.js";
import { changes } from "../../src/diagram-pivot/pptx/changes.js";
import { makeImportFile } from "../../src/diagram-pivot/pptx/extract.js";
import { readArchive } from "../../src/diagram-pivot/pptx/read-archive.js";
import { makeEncode } from "../../src/diagram-pivot/pptx/verify.js";
import { page, prepared } from "./pptx-deck-fixtures.js";
import { slot, style } from "./pptx-node-fixture.js";
import { extract } from "./pptx-read-fixtures.js";

export const encode = makeEncode(extract, "full", "fixture.pptx");
export const importFile = makeImportFile(extract, changes);
export const diagrams = new Map([["B", prepared("B", { node: "goal" })], ["A", prepared("A")]]);
// Power-of-two scale keeps G2's moved box exact in scene pixels.
const boxEMU = { x: 0, y: 0, width: 3276800, height: 1638400 };
export const plan = [...diagrams.keys()].map(sectionId => page([{ ...slot, sectionId, boxEMU }], 0, sectionId));

export function exportDeck(...args: Parameters<typeof encode>) {
  const result = encode(...args);
  assert(result.status === "ok", result.status === "refused" ? JSON.stringify(result) : "");
  return result;
}

export function bytes() {
  return exportDeck(plan, diagrams, style, false).files[0]!.bytes;
}

export function archiveOf(input: Uint8Array) {
  const graph = readArchive(input);
  assert(graph.status === "ok", graph.status === "refused" ? JSON.stringify(graph) : "");
  return graph;
}

export const baselines = ["A", "B"].map(sectionId => {
  const { source: { semantic, view }, viewId, ranks } = diagrams.get(sectionId)!;
  return {
    sectionId, viewId, semantic, view, documentDigest: "a".repeat(64), projectionDigest: "b".repeat(64),
    semanticDigest: sha256Hex(semantic), viewDigest: digestOfPreimage([JSON.parse(view), ranks]),
  };
});

export function key(section: string, recordRef: string) {
  const result = occurrenceKey({ viewId: "view-" + section, recordRef, n: 0 });
  assert(result.status === "ok");
  return result.key;
}

export function slideId(section: string) {
  return 256 + (Number.parseInt(sha256Hex(JSON.stringify([section, 0])).slice(0, 8), 16) >>> 2);
}

// The group and area use IDs 1 and 2. The edge label immediately precedes its primary.
export function ledger(section: string) {
  const refs = ["Alpha", "Beta", "r"].sort((a, b) => compareCodePoints(key(section, a), key(section, b)));
  return refs.map((recordRef, i) => ({
    key: key(section, recordRef), recordRef, n: 0, retired: false, viewId: "view-" + section,
    foreignId: slideId(section) + ":" + (3 + i + Number(i >= refs.indexOf("r"))),
  }));
}
