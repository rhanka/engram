// Neutral fixtures for the P5 RED tests: one verified baseline carrier (P1) and
// the observations a codec's extract returns of it. No customer, employer or
// licensed-standard content.
import { sealCarrier } from "../../src/diagram-pivot/carrier.js";
import type { PivotCarrier } from "../../src/diagram-pivot/carrier.js";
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

function text(value: string): Record<string, unknown> {
  return { kind: "text", value };
}

export function semanticSubgraph(): Record<string, unknown> {
  return {
    documentId: "doc-neutral",
    entities: {
      "entity:alpha": { id: "entity:alpha", profile: "neutral@1", type: "record", attributes: { name: text("Alpha") } },
      "entity:beta": { id: "entity:beta", profile: "neutral@1", type: "record", attributes: { name: text("Beta") } },
      "entity:gamma": { id: "entity:gamma", profile: "neutral@1", type: "record", attributes: { name: text("Gamma") } },
    },
    relations: {
      "relation:link": {
        id: "relation:link",
        profile: "neutral@1",
        type: "link",
        endpoints: [{ role: "source", target: "entity:alpha" }, { role: "target", target: "entity:beta" }],
        attributes: { name: text("links") },
      },
    },
  };
}

export function viewDocument(): Record<string, unknown> {
  return {
    viewId: VIEW,
    entityOccurrences: {
      "occurrence:o-alpha": { id: "occurrence:o-alpha", entity: "entity:alpha" },
      "occurrence:o-beta": { id: "occurrence:o-beta", entity: "entity:beta" },
    },
    relationOccurrences: {
      "occurrence:r-1": {
        id: "occurrence:r-1",
        relation: "relation:link",
        endpoints: [
          { role: "source", occurrence: "occurrence:o-alpha" },
          { role: "target", occurrence: "occurrence:o-beta" },
        ],
      },
    },
    groups: {},
  };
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
export function baselineCarrier(rows: ReturnType<typeof tuples> = tuples()): PivotCarrier {
  const sealed = sealCarrier({
    codec: "carrier-json",
    viewId: VIEW,
    frame: FRAME,
    documentDigest: DOC,
    projectionDigest: PROJECTION,
    semanticSubgraph: semanticSubgraph(),
    viewDocument: viewDocument(),
    ranks: RANKS,
    tuples: rows,
    ledger: ledger(),
    placements: placements(),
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
