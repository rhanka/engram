import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { canonicalBytes, digestOfPreimage, sha256Hex } from "../../src/ontology-guardian/canonical.js";
import slide from "./slide-16x9.v1.json";
import { mixed } from "./pptx-request-decks.js";
import { section as prepared } from "./pptx-theme-fixture.js";

export function scratch() {
  mkdirSync(".tmp", { recursive: true });
  return mkdtempSync(resolve(".tmp/pptx-"));
}
export function cleanUp(dir: string) {
  rmSync(dir, { recursive: true, force: true });
}

export const light = { id: "sent-tech.light", version: "1.0.1",
  contentDigest: "3313df86a0f55fd814b5727114c6054d7dc4c2c1354f8974361a0168754062e0" };
export const dark = { id: "sent-tech.dark", version: "1.0.1",
  contentDigest: "e5864ef0cd73273f851e2ab757ab942a12e25eaf0338a84f1e5f3018d8db676e" };

// Keep the gate's two diagrams, but give them nominal DS references and a padded v1 scene.
export function section(id: string, node: "goal" | "grouping") {
  const { envelope, shapes, frame } = prepared(id, node);
  const { semanticSubgraph: model, viewDocument: view } = envelope;
  model.entities = Object.fromEntries(Object.values<any>(model.entities).map(e =>
    ["entity:" + e.id, { ...e, id: "entity:" + e.id }]));
  const r = model.relations.r;
  model.relations = { "relation:r": { ...r, id: "relation:r",
    endpoints: r.endpoints.map((e: any) => ({ ...e, target: "entity:" + e.target })) } };
  view.entityOccurrences.n.entity = "entity:Alpha";
  view.entityOccurrences.m.entity = "entity:Beta";
  view.relationOccurrences.link.relation = "relation:r";
  const { pin, body: { notationPin, layout } } = slide.input.shapes;
  const grouping = { shape: "frame-dashed-tab", layer: "grouping" };
  const body = {
    conformance: "conformant", notationPin, layout,
    source: { entry: envelope.pin.sourcePin.commitOid, documentId: "doc", revision: "3",
      documentDigest: "a".repeat(64), projectionDigest: "b".repeat(64) },
    nodes: {
      m: { entity: "entity:Beta", ...grouping },
      n: { entity: "entity:Alpha", ...(node === "goal" ? { shape: "rect-chamfered", layer: "motivation" } : grouping) },
    },
    edges: { link: { relation: "relation:r", source: "n", target: "m" } },
    contentBounds: { x: -10, y: -5, width: 224, height: 112 },
    placement: { ...shapes, scene: { x: -26, y: -21, width: 256, height: 144 } },
  };
  return { envelope, frame, ranks: [{ recordRef: "entity:Other", highWater: -1, live: [] }],
    shapes: { pin, body, contentDigest: digestOfPreimage({ pin, body }) } };
}

const [title, one, two, decision, sources] = mixed.composition.pages;
export const request = {
  ...mixed, diagrams: { B: section("B", "goal"), A: section("A", "grouping") }, themePin: light,
  composition: { pages: [
    { ...title, blocks: [title.blocks[0], { ...title.blocks[1], splitPoints: [5] }] },
    one, two,
    { ...decision, blocks: [decision.blocks[0], { ...decision.blocks[1], rows: [["10"], ["20"]], splitPoints: [1] }] },
    sources,
  ] },
} as const;

export const baselines = (["A", "B"] as const).map(sectionId => {
  const { envelope, ranks } = request.diagrams[sectionId];
  const semantic = canonicalBytes(envelope.semanticSubgraph), view = canonicalBytes(envelope.viewDocument);
  return { sectionId, viewId: "view-" + sectionId, semantic, view, documentDigest: "a".repeat(64),
    projectionDigest: "b".repeat(64), semanticDigest: sha256Hex(semantic), viewDigest: digestOfPreimage([envelope.viewDocument, ranks]) };
});

// Fixed occurrence keys for [viewId, recordRef, 0]. Group, area and edge label take no ledger rows.
export const ledger = ([
  ["view-A", "entity:Beta", "k1e2pjhlrunjhpe4od75ep4ztvlq", "78335485:3"],
  ["view-A", "entity:Alpha", "k1pie23kpd3oct7pbukzii5if6dr", "78335485:4"],
  ["view-A", "relation:r", "k1zgeqm2254s2ej5m2xp6oqt7pyu", "78335485:6"],
  ["view-B", "entity:Beta", "k1ald5az36j7psskscppsudf3ho5", "61682650:3"],
  ["view-B", "relation:r", "k1jy53d2k72w7e5xc4ihao7vp5m4", "61682650:5"],
  ["view-B", "entity:Alpha", "k1pbzlfpyaukwd6cvk2g5rwzvimf", "61682650:6"],
] as const).map(([viewId, recordRef, key, foreignId]) => ({ viewId, recordRef, key, foreignId, n: 0, retired: false }));
