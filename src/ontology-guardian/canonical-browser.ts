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
import { canonicalBytes } from "./canonical-core.js";
import { BROWSER_CONSTANT_DIGESTS } from "./constant-digests.generated.js";
import { constantFingerprint } from "./constant-fingerprint.js";

export { canonicalBytes, tryCanonicalBytes, parseCanonicalJsonObject } from "./canonical-core.js";

/** Every digest this graph computes at module load, by (fingerprint, length). */
const CONSTANT_DIGESTS = new Map<string, string>(
  BROWSER_CONSTANT_DIGESTS.map(([fingerprint, bytes, digest]) => [`${fingerprint}:${bytes}`, digest]),
);

/** SHA-256 of a library constant, rendered as 64 lowercase hex digits; anything else is the host port's. */
export function sha256Hex(bytes: string): string {
  const digest = CONSTANT_DIGESTS.get(`${constantFingerprint(bytes)}:${bytes.length}`);
  if (digest === undefined) {
    throw new Error(
      "sheet-crypto-port-missing: the browser entry hashes no arbitrary preimage (B2); library constants are "
      + "precomputed at build time, and every runtime digest goes through the host port of createSheetOntologyBrowser",
    );
  }
  return digest;
}

/** Digest of a preimage value: SHA-256 over its RFC 8785 canonical bytes. */
export function digestOfPreimage(preimage: unknown): string {
  return sha256Hex(canonicalBytes(preimage));
}
