// Neutral fixtures for the carrier-json codec (E3): one section over the P5
// baseline corpus, with the gate script and tamper faults over its file.
import { canonicalBytes, digestOfPreimage, sha256Hex } from "../../src/ontology-guardian/canonical.js";
import type { GateCorpus } from "../../src/diagram-pivot/gate.js";
import type { TamperFault } from "../../src/diagram-pivot/gate.js";
import type { BaselineBytes, CodecRequest } from "../../src/diagram-pivot/port.js";
import type { Change } from "../../src/diagram-pivot/port-change.js";
import {
  FRAME, KEY_ALPHA, SECTION, VIEW, ledger, placements, semanticSubgraph, tuples, untouched, viewDocument,
} from "./diff-fixtures.js";

export { FRAME, KEY_ALPHA, SECTION, VIEW };
export const ROWS = Object.freeze(["R01", "R02", "R03"]);
const DOC = "1".repeat(64);
const PROJECTION = "2".repeat(64);
export const BOX_BEFORE: readonly [number, number, number, number] = [10, 20, 100, 40];
export const BOX_AFTER: readonly [number, number, number, number] = [30, 25, 100, 40];

/** G2's scripted move: the tool moves Alpha and changes nothing else. */
export const MOVE: Change = {
  sectionId: SECTION, key: KEY_ALPHA, kind: "moved", ref: "entity:alpha",
  before: { box: BOX_BEFORE }, after: { box: BOX_AFTER },
};

export function envelope(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    semanticSubgraph: semanticSubgraph(),
    viewDocument: viewDocument(),
    documentDigest: DOC,
    projectionDigest: PROJECTION,
    tuples: tuples(),
    ledger: ledger(),
    placements: placements(),
    objects: untouched(),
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

/** G2: the tool moves one shape and saves, changing nothing else. */
export function scriptMove(bytes: Uint8Array): Uint8Array | undefined {
  const body = decodeBody(bytes);
  const alpha = body.objects.find((object) => object.foreignId === "f-alpha");
  if (alpha === undefined) return undefined;
  alpha.placement = { box: [...BOX_AFTER] };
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
    script: { bytes: scriptMove, changes: [MOVE] }, tamper: tamperWith, ...overrides,
  };
}
