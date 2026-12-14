// Neutral fixtures for the carrier-json codec (E3): one section over the P5
// baseline corpus, with the gate script and tamper faults over its file.
// `ROWS` names the ontology rows of the 20/11 inventory this corpus proves
// through the codec, and only those. The carrier holds record and occurrence
// structure (`carrier-projection.ts`): the identities it pins stay stable across
// the round trip (R11), each drawn record carries the label the view shows, the
// relation included (R06), and both the carrier texts and the file are RFC 8785
// bytes of one content (R27). Every other row needs a fact the envelope has no
// slot for — a profile type, a typed attribute, a model containment, a port,
// foreign content, or a presentation fact of the view — so this codec leaves it
// out of scope instead of claiming a class its own corpus cannot exercise.
import { canonicalBytes, digestOfPreimage, sha256Hex } from "../../src/ontology-guardian/canonical.js";
import type { GateCorpus } from "../../src/diagram-pivot/gate.js";
import type { TamperFault } from "../../src/diagram-pivot/gate.js";
import type { ObservedObject } from "../../src/diagram-pivot/observation.js";
import type { BaselineBytes, CodecRequest } from "../../src/diagram-pivot/port.js";
import type { Change } from "../../src/diagram-pivot/port-change.js";
import {
  FRAME, KEY_ALPHA, KEY_LINK, SECTION, VIEW, ledger, placements, semanticSubgraph, tuples, untouched, viewDocument,
} from "./diff-fixtures.js";

export { FRAME, KEY_ALPHA, SECTION, VIEW };
export const ROWS = Object.freeze(["R06", "R11", "R27"]);

const DOC = "1".repeat(64);
const PROJECTION = "2".repeat(64);
export const BOX_BEFORE: readonly [number, number, number, number] = [10, 20, 100, 40];
export const BOX_AFTER: readonly [number, number, number, number] = [30, 25, 100, 40];

/** The drawn objects of the corpus: the relation shows its own label (R06). */
export function objects(): ObservedObject[] {
  return untouched().map((object) => (object.ref === "relation:link" ? { ...object, text: "links" } : object));
}

/** G2's script: the tool moves Alpha, then relabels it and the relation it
 * draws. A codec that reads no label cannot return all three entries. */
export const MOVE: Change = {
  sectionId: SECTION, key: KEY_ALPHA, kind: "moved", ref: "entity:alpha",
  before: { box: BOX_BEFORE }, after: { box: BOX_AFTER },
};
export const RENAME_ALPHA: Change = {
  sectionId: SECTION, key: KEY_ALPHA, kind: "renamed", ref: "entity:alpha",
  field: "name", before: "Alpha", after: "Alpha (renamed)",
};
export const RENAME_LINK: Change = {
  sectionId: SECTION, key: KEY_LINK, kind: "renamed", ref: "relation:link",
  field: "name", before: "links", after: "links (renamed)",
};

/** The list G2's read must return, in the change list's order: by occurrence
 * key, which sorts the relation before the entity it joins. */
export const SCRIPTED: readonly Change[] = [RENAME_LINK, MOVE, RENAME_ALPHA];

export function envelope(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    semanticSubgraph: semanticSubgraph(),
    viewDocument: viewDocument(),
    documentDigest: DOC,
    projectionDigest: PROJECTION,
    tuples: tuples(),
    ledger: ledger(),
    placements: placements(),
    objects: objects(),
    ...overrides,
  };
}

export function request(overrides: Partial<CodecRequest> = {}): CodecRequest {
  return {
    codec: "carrier-json",
    diagrams: { [SECTION]: { envelope: envelope(), ranks: [], frame: FRAME } },
    ...overrides,
  };
}

/** The baselines a canonical writer must return (R27): the pinned texts are the
 * RFC 8785 forms of values whose own member order is not code-point order (a
 * relation arrives as `id, name, ends`), so a writer that keeps the input order
 * of its members fails G1 instead of silently passing. */
export function baselines(): readonly BaselineBytes[] {
  const semantic = semanticSubgraph();
  const view = viewDocument();
  return [{
    sectionId: SECTION, viewId: VIEW, documentDigest: DOC, projectionDigest: PROJECTION,
    semanticDigest: sha256Hex(canonicalBytes(semantic)),
    viewDigest: digestOfPreimage([view, []]),
    semantic: canonicalBytes(semantic), view: canonicalBytes(view),
  }];
}

export type FileBody = Record<string, unknown> & { carrier: Record<string, unknown>; objects: Record<string, unknown>[] };

export function decodeBody(bytes: Uint8Array): FileBody {
  return JSON.parse(new TextDecoder().decode(bytes)) as FileBody;
}

export function encodeBody(body: unknown): Uint8Array {
  return new TextEncoder().encode(canonicalBytes(body));
}

/** G2: the tool makes the scripted edit and saves, changing nothing else. */
export function scriptMove(bytes: Uint8Array): Uint8Array | undefined {
  const body = decodeBody(bytes);
  const alpha = body.objects.find((object) => object.foreignId === "f-alpha");
  const link = body.objects.find((object) => object.foreignId === "f-link");
  if (alpha === undefined || link === undefined) return undefined;
  alpha.placement = { box: [...BOX_AFTER] };
  alpha.text = "Alpha (renamed)";
  link.text = "links (renamed)";
  return encodeBody(body);
}

/** G3: one tampered copy per fault the gate plants. */
export function tamperWith(bytes: Uint8Array, fault: TamperFault): Uint8Array | undefined {
  const body = decodeBody(bytes);
  if (fault === "carrier-stripped") delete body.carrier;
  if (fault === "digest-altered") body.carrier.semanticDigest = "f".repeat(64);
  if (fault === "binding-removed") delete body.carrier.ledger;
  return encodeBody(body);
}

export function corpus(overrides: Partial<GateCorpus> = {}): GateCorpus {
  return {
    rows: ROWS, request: request(), baselines: baselines(),
    script: { bytes: scriptMove, changes: SCRIPTED }, tamper: tamperWith, ...overrides,
  };
}
