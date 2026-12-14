// Neutral fixtures for the P5 RED tests: one verified baseline carrier (P1) and
// the observations a codec's extract returns of it. No customer, employer or
// licensed-standard content.
import { sealCarrier } from "../../src/diagram-pivot/carrier.js";
import type { CarrierInput, CarrierSemanticSubgraph, CarrierViewDocument, PivotCarrier } from "../../src/diagram-pivot/carrier.js";
import type { DiffSection } from "../../src/diagram-pivot/diff.js";
import { occurrenceKey } from "../../src/diagram-pivot/keys.js";
import type { LedgerEntry } from "../../src/diagram-pivot/ledger.js";
import type { ObservedObject } from "../../src/diagram-pivot/observation.js";
import type { Placement } from "../../src/diagram-pivot/port-change.js";
import type { Rank } from "../../src/diagram-pivot/port.js";

const DOC = "1".repeat(64);
const PROJECTION = "2".repeat(64);
export const SECTION = "section-1";
export const VIEW = "view-neutral";
export const FRAME = "engram-scene-px/1";
export const OBSERVATION_FORMAT = "engram.diagram-observation/0.1.0";

function keyOf(recordRef: string): string {
  const derived = occurrenceKey({ viewId: VIEW, recordRef, n: 0 });
  if (derived.status !== "ok") throw new Error("fixture key");
  return derived.key;
}

export const KEY_ALPHA = keyOf("entity:alpha");
export const KEY_BETA = keyOf("entity:beta");
export const KEY_LINK = keyOf("relation:link");

export function semanticSubgraph(): CarrierSemanticSubgraph {
  return {
    entities: [
      { id: "entity:alpha", name: "Alpha" },
      { id: "entity:beta", name: "Beta" },
      { id: "entity:gamma", name: "Gamma" },
    ],
    relations: [
      {
        id: "relation:link",
        name: "links",
        ends: [{ role: "source", entity: "entity:alpha" }, { role: "target", entity: "entity:beta" }],
      },
    ],
  };
}

export const NODE_ALPHA = `occurrence:${KEY_ALPHA}`;
const NODE_BETA = "entity:beta";

export function viewDocument() {
  return {
    viewId: VIEW,
    nodes: [NODE_ALPHA, NODE_BETA],
    edges: [
      {
        occurrence: "occurrence:r-1",
        relation: "relation:link",
        ends: [
          { role: "source", occurrence: NODE_ALPHA },
          { role: "target", occurrence: NODE_BETA },
        ],
      },
    ],
  } satisfies CarrierViewDocument;
}

export function placements(): Record<string, Placement> {
  return {
    [KEY_ALPHA]: { box: [10, 20, 100, 40] },
    [KEY_BETA]: { box: [200, 20, 100, 40] },
    [KEY_LINK]: { waypoints: [[110, 40], [200, 40]] },
  };
}

export function ledger(): LedgerEntry[] {
  return [
    { foreignId: "f-alpha", key: KEY_ALPHA, viewId: VIEW, recordRef: "entity:alpha", n: 0, retired: false },
    { foreignId: "f-beta", key: KEY_BETA, viewId: VIEW, recordRef: "entity:beta", n: 0, retired: false },
    { foreignId: "f-link", key: KEY_LINK, viewId: VIEW, recordRef: "relation:link", n: 0, retired: false },
  ];
}

export function tuples(): readonly { key: string; viewId: string; recordRef: string; n: number }[] {
  return [
    { key: KEY_ALPHA, viewId: VIEW, recordRef: "entity:alpha", n: 0 },
    { key: KEY_BETA, viewId: VIEW, recordRef: "entity:beta", n: 0 },
    { key: KEY_LINK, viewId: VIEW, recordRef: "relation:link", n: 0 },
  ];
}

const RANKS: readonly Rank[] = [];

/** The sealed baseline carrier of `section-1`: the bytes a `full` codec wrote. */
export function baselineCarrier(overrides: Partial<CarrierInput> = {}): PivotCarrier {
  const sealed = sealCarrier({
    codec: "carrier-json",
    viewId: VIEW,
    frame: FRAME,
    documentDigest: DOC,
    projectionDigest: PROJECTION,
    semanticSubgraph: semanticSubgraph(),
    viewDocument: viewDocument(),
    ranks: RANKS,
    tuples: tuples(),
    ledger: ledger(),
    placements: placements(),
    ...overrides,
  });
  if (sealed.status !== "ok") throw new Error(`fixture carrier: ${JSON.stringify(sealed.diagnostics)}`);
  return sealed.carrier;
}

export function section(carrier: unknown = baselineCarrier(), styles?: Record<string, string>): DiffSection {
  return styles === undefined
    ? { sectionId: SECTION, carrier }
    : { sectionId: SECTION, carrier, styles };
}

export function alpha(overrides: Partial<ObservedObject> = {}): ObservedObject {
  return { foreignId: "f-alpha", tag: "f-alpha", ref: "entity:alpha", text: "Alpha", placement: { box: [10, 20, 100, 40] }, ...overrides };
}

export function beta(overrides: Partial<ObservedObject> = {}): ObservedObject {
  return { foreignId: "f-beta", tag: "f-beta", ref: "entity:beta", text: "Beta", placement: { box: [200, 20, 100, 40] }, ...overrides };
}

export function link(overrides: Partial<ObservedObject> = {}): ObservedObject {
  return {
    foreignId: "f-link",
    tag: "f-link",
    ref: "relation:link",
    placement: { waypoints: [[110, 40], [200, 40]] },
    ends: [{ role: "source", foreignId: "f-alpha" }, { role: "target", foreignId: "f-beta" }],
    ...overrides,
  };
}

export function untouched(): ObservedObject[] {
  return [alpha(), beta(), link()];
}

/** The observation document `diff` reads: shape per r1 §"Extract". */
export function observation(objects: readonly ObservedObject[], overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    format: OBSERVATION_FORMAT,
    codec: "carrier-json",
    sectionId: SECTION,
    viewId: VIEW,
    frame: FRAME,
    objects,
    ...overrides,
  };
}
