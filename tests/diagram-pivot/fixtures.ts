import type { PivotDocument } from "../../src/diagram-pivot/contract.js";
import type { CarrierInput } from "../../src/diagram-pivot/carrier.js";
import { occurrenceKey } from "../../src/diagram-pivot/keys.js";

const D_DOC = "1".repeat(64);
const D_PROJ = "2".repeat(64);
const D_GEO = "3".repeat(64);

const derivedA = occurrenceKey({ viewId: "view-main", recordRef: "ent-1", n: 0 });
if (derivedA.status !== "ok") throw new Error("failed to derive fixture occurrence key");
export const VALID_KEY_A = derivedA.key;

export function makeValidPivot(): PivotDocument {
  return {
    format: "engram.diagram-pivot/0.1.0",
    source: {
      entry: "neutral-entry",
      fingerprint: "fp-001",
      documentId: "doc-neutral-1",
      revision: "rev-1",
      references: [{ entry: "ref-entry", fingerprint: "fp-ref-1" }],
    },
    profiles: [{ id: "neutral-profile", pin: "pin-0.1.0" }],
    elements: [
      {
        entity: "ent-1",
        profile: "neutral-profile",
        type: "box",
        name: "Alpha",
        attributes: { role: "primary" },
        parts: [{ id: "part-1", name: "colA", attributes: { kind: "key" } }],
      },
      {
        entity: "ent-2",
        owner: "ref-entry",
        profile: "neutral-profile",
        type: "box",
        name: "Beta",
        attributes: {},
        parts: [],
      },
    ],
    relations: [
      {
        relation: "rel-1",
        profile: "neutral-profile",
        type: "link",
        name: "connects",
        attributes: { weight: 1 },
        ends: [
          { role: "source", entity: "ent-1", part: "part-1", multiplicity: "1", roleName: "from" },
          { role: "target", entity: "ent-2", multiplicity: "0..1", roleName: "to" },
        ],
      },
    ],
    views: [
      {
        view: "view-main",
        name: "Main",
        kind: "structural",
        nodes: [
          { occurrence: "occ-1", entity: "ent-1" },
          { occurrence: "occ-2", entity: "ent-2", parent: "occ-1" },
        ],
        edges: [
          {
            occurrence: "occ-e1",
            relation: "rel-1",
            ends: [
              { role: "source", occurrence: "occ-1" },
              { role: "target", occurrence: "occ-2" },
            ],
          },
        ],
      },
    ],
    digests: { document: D_DOC, projection: { "view-main": D_PROJ } },
    geometry: [
      {
        view: "view-main",
        frame: "engram-scene-px/1",
        origin: "scene",
        digest: D_GEO,
        boxes: {
          "occ-1": { x: 10, y: 20, width: 120, height: 60, z: 1 },
          "occ-2": { x: 200, y: 20, width: 120, height: 60 },
        },
        routes: {
          "occ-e1": [{ x: 130, y: 50 }, { x: 200, y: 50 }],
        },
      },
    ],
  };
}

export function makeCarrierInput(): CarrierInput {
  return {
    codec: "carrier-json",
    viewId: "view-main",
    frame: "engram-scene-px/1",
    documentDigest: D_DOC,
    projectionDigest: D_PROJ,
    semanticSubgraph: { entities: [{ id: "ent-1", name: "Alpha" }], relations: [] },
    viewDocument: { viewId: "view-main", nodes: ["occ-1"] },
    ranks: [],
    tuples: [{ key: VALID_KEY_A, viewId: "view-main", recordRef: "ent-1", n: 0 }],
    ledger: [
      {
        foreignId: "f-1",
        key: VALID_KEY_A,
        viewId: "view-main",
        recordRef: "ent-1",
        n: 0,
        retired: false,
      },
    ],
    placements: {
      [VALID_KEY_A]: { box: [10, 20, 120, 60] },
    },
  };
}

export function clonePivot(mutator: (doc: Record<string, unknown>) => void): unknown {
  const copy = JSON.parse(JSON.stringify(makeValidPivot())) as Record<string, unknown>;
  mutator(copy);
  return copy;
}
