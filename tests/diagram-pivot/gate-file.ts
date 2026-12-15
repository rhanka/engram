// The fake file the planted codec writes, and the values it carries (P8): the
// two entities of the neutral corpus, the view, their texts and digests, the
// boxes. G1 reads it back, G2 scripts a move into a copy, G3 tampers with it.
import type { TamperFault } from "../../src/diagram-pivot/gate.js";
import { occurrenceKey } from "../../src/diagram-pivot/keys.js";
import type { CodecState } from "../../src/diagram-pivot/port.js";
import type { Change } from "../../src/diagram-pivot/port-change.js";

export const SECTION = "section-1";
export const VIEW = "view-neutral";
export const EXACT = "fake-exact";
export const ROWS = Object.freeze(["R01", "R02", "R03"]);
export const SEMANTIC = '{"entities":[{"id":"entity:alpha","name":"Alpha"},{"id":"entity:beta","name":"Beta"}],"relations":[],"types":[{"id":"type:server","name":"Server"},{"id":"type:store","name":"Store"}]}';
export const VIEW_TEXT = '{"edges":[],"nodes":["entity:alpha","entity:beta"],"viewId":"view-neutral"}';
/** The dropped fact is one TYPE: both entities and the view are kept (m3). */
export const DROPPED = '{"entities":[{"id":"entity:alpha","name":"Alpha"},{"id":"entity:beta","name":"Beta"}],"relations":[],"types":[{"id":"type:server","name":"Server"}]}';
/** One view node lost, the semantic text and its digest untouched. */
export const VIEW_LOST = '{"edges":[],"nodes":["entity:alpha"],"viewId":"view-neutral"}';

const DOC = "1".repeat(64);
const PROJECTION = "2".repeat(64);
export const SEMANTIC_DIGEST = "3".repeat(64);
export const VIEW_DIGEST = "4".repeat(64);
export const DROPPED_DIGEST = "5".repeat(64);
export const LOST_VIEW_DIGEST = "6".repeat(64);

function keyOf(recordRef: string): string {
  const derived = occurrenceKey({ viewId: VIEW, recordRef, n: 0 });
  if (derived.status !== "ok") throw new Error("fixture key");
  return derived.key;
}

export const KEY_ALPHA = keyOf("entity:alpha");
export const KEY_BETA = keyOf("entity:beta");
export const BOX_ALPHA: readonly [number, number, number, number] = [10, 20, 100, 40];
export const BOX_AFTER: readonly [number, number, number, number] = [30, 25, 100, 40];
export const BOX_BETA: readonly [number, number, number, number] = [200, 20, 100, 40];

/** G2's scripted move: the tool moves one shape and changes nothing else. */
export const MOVE: Change = {
  sectionId: SECTION,
  key: KEY_ALPHA,
  kind: "moved",
  ref: "entity:alpha",
  before: { box: BOX_ALPHA },
  after: { box: BOX_AFTER },
};

export const STATE: CodecState = { codec: EXACT, version: "0.1.0", payload: "{}", digest: "a".repeat(64) };

export interface Body {
  sectionId: string;
  viewId: string;
  semantic: string;
  view: string;
  digests: { semantic: string; view: string; document: string; projection: string };
  carrier: boolean;
  ledger: boolean;
  boxes: Record<string, readonly number[]>;
}

export function encode(body: Body): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(body));
}

// A BOM or an invalid UTF-8 byte is not a body: the decoder keeps the BOM
// (`ignoreBOM`) so the JSON text fails to parse, and rejects bad sequences.
export function decode(bytes: Uint8Array): Body | null {
  try {
    return JSON.parse(new TextDecoder("utf-8", { ignoreBOM: true, fatal: true }).decode(bytes)) as Body;
  } catch {
    return null;
  }
}

export function bodyOf(dropType: boolean): Body {
  return {
    sectionId: SECTION,
    viewId: VIEW,
    semantic: dropType ? DROPPED : SEMANTIC,
    view: VIEW_TEXT,
    digests: {
      semantic: dropType ? DROPPED_DIGEST : SEMANTIC_DIGEST,
      view: VIEW_DIGEST,
      document: DOC,
      projection: PROJECTION,
    },
    carrier: true,
    ledger: true,
    boxes: { [KEY_ALPHA]: BOX_ALPHA, [KEY_BETA]: BOX_BETA },
  };
}

export function digestOf(semantic: string): string {
  if (semantic === SEMANTIC) return SEMANTIC_DIGEST;
  return semantic === DROPPED ? DROPPED_DIGEST : "0".repeat(64);
}

/** G2: the tool moves one shape and saves, changing nothing else. */
export function scriptMove(bytes: Uint8Array): Uint8Array | undefined {
  const body = decode(bytes);
  if (body === null) return undefined;
  body.boxes = { ...body.boxes, [KEY_ALPHA]: BOX_AFTER };
  return encode(body);
}

/** G3: one tampered copy per fault the codec can plant. */
export function tamperWith(bytes: Uint8Array, fault: TamperFault): Uint8Array | undefined {
  const body = decode(bytes);
  if (body === null) return undefined;
  if (fault === "carrier-stripped") body.carrier = false;
  if (fault === "digest-altered") body.digests.semantic = "f".repeat(64);
  if (fault === "binding-removed") body.ledger = false;
  return encode(body);
}

/** The body a stored write carries, for the "never applied" proof. */
export function storedBody(bytes: Uint8Array | undefined): Body | null {
  return bytes === undefined ? null : decode(bytes);
}
