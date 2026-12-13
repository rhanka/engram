// RFC 8785 canonical JSON + SHA-256, browser half. Same API as `./canonical.js`, resolved in place of it
// by the browser build of the sheet ontology (`tsup.config.ts`).
//
// B2: a bundle inlined into a Sheets page may reach no `node:` module (H3) and carries NO SHA-256 of its
// own. The digests its module graph computes while evaluating are library constants: they are precomputed
// with `node:crypto` by `scripts/gen-sheet-browser-data.mjs` into `./constant-digests.generated.js`, and
// this seam serves them by identity (`./constant-fingerprint.js`). Any other preimage is a runtime input,
// which only the validated host port of `createSheetOntologyBrowser` may hash — so a miss refuses closedly
// rather than inventing a digest. The constants are re-proved against the Node computation by
// tests/sheet-ontology-browser-digests.test.ts.
//
// NB1: the 64-bit fingerprint is an INDEX, never a proof. A row maps (fingerprint, length) to the id of the
// library constant that owns the digest; a hit is served only after that constant is re-serialized with
// this same canonical serializer and the supplied preimage is exactly equal to it. A preimage of the same
// fingerprint and length that differs by one character therefore reaches the host port, as on a miss.
import { canonicalBytes } from "./canonical-core.js";
import { BROWSER_CONSTANT_DIGESTS } from "./constant-digests.generated.js";
import { constantFingerprint } from "./constant-fingerprint.js";

export { canonicalBytes, tryCanonicalBytes, parseCanonicalJsonObject } from "./canonical-core.js";

interface ConstantDigest {
  /** Name of the library constant whose preimage this digest was computed over. */
  readonly id: string;
  readonly digest: string;
}

/** The precomputed digests of the library constants, indexed by `fingerprint:length` — an index only. */
const CONSTANT_DIGESTS = new Map<string, ConstantDigest>(
  BROWSER_CONSTANT_DIGESTS.map(([fingerprint, bytes, id, digest]) => [`${fingerprint}:${bytes}`, { id, digest }]),
);

/** Re-serialization of one library constant, memoized per constant id: the proof an index hit must pass. */
const CONSTANT_PREIMAGES = new Map<string, () => string>();

const PORT_MISSING = "sheet-crypto-port-missing: the browser entry hashes no arbitrary preimage (B2); library constants are "
  + "precomputed at build time, and every runtime digest goes through the host port of createSheetOntologyBrowser";

/** Index of a preimage string: hash-free, so it locates a row and never decides that the row applies. */
function indexOf(bytes: string): string {
  return `${constantFingerprint(bytes)}:${bytes.length}`;
}

/** SHA-256 of a library constant, rendered as 64 lowercase hex digits; anything else is the host port's. */
export function sha256Hex(bytes: string): string {
  const row = CONSTANT_DIGESTS.get(indexOf(bytes));
  const reserialize = row === undefined ? undefined : CONSTANT_PREIMAGES.get(row.id);
  if (row !== undefined && reserialize !== undefined && reserialize() === bytes) return row.digest;
  throw new Error(PORT_MISSING);
}

/**
 * Digest of a LIBRARY CONSTANT preimage, named by `id`: exactly `sha256Hex(canonicalBytes(preimage))`, and
 * the only shape this half serves from its precomputed table. The constant is registered here so the index
 * hit can re-serialize it (lazily, memoized per id) and prove exact equality before answering; a value the
 * generated table does not list is never registered, so it reaches the host port like any runtime input.
 */
export function constantDigest(id: string, preimage: unknown): string {
  const bytes = canonicalBytes(preimage);
  const row = CONSTANT_DIGESTS.get(indexOf(bytes));
  if (row !== undefined && row.id === id && !CONSTANT_PREIMAGES.has(id)) {
    let once: string | undefined;
    CONSTANT_PREIMAGES.set(id, () => (once ??= canonicalBytes(preimage)));
  }
  return sha256Hex(bytes);
}

/** Digest of a preimage value: SHA-256 over its RFC 8785 canonical bytes. */
export function digestOfPreimage(preimage: unknown): string {
  return sha256Hex(canonicalBytes(preimage));
}

/**
 * TEST SEAM (NB1): plants one index row, so a real collision between two different preimages of the same
 * fingerprint and length can be exercised against a real constant id. `src/sheet-ontology-browser.ts` never
 * re-exports it, and the shipped bundle drops it while nothing imports it; the returned disposer restores
 * the row it replaced.
 */
export function plantConstantDigestRow(fingerprint: string, bytes: number, id: string, digest: string): () => void {
  const key = `${fingerprint}:${bytes}`;
  const previous = CONSTANT_DIGESTS.get(key);
  CONSTANT_DIGESTS.set(key, { id, digest });
  return () => {
    if (previous === undefined) CONSTANT_DIGESTS.delete(key);
    else CONSTANT_DIGESTS.set(key, previous);
  };
}
