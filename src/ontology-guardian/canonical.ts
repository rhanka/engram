// RFC 8785 canonical JSON + SHA-256 (§7 canonical discipline), Node half.
// The serialization is `./canonical-core.js`; the digest is `node:crypto`.
// Every digest of the guardian and of the sheet ontology funnels through
// `sha256Hex` here, so this file is the one place a build swaps the hash:
// the browser bundle resolves `./canonical.js` to `./canonical-browser.js`
// (see `tsup.config.ts`), which serves the constant digests precomputed at
// build time and refuses any runtime preimage for the host port (B2).
import { createHash } from "node:crypto";
import { canonicalBytes } from "./canonical-core.js";

export { canonicalBytes, tryCanonicalBytes, parseCanonicalJsonObject } from "./canonical-core.js";

/** SHA-256 over exact UTF-8 bytes, rendered as 64 lowercase hex digits. */
export function sha256Hex(bytes: string): string {
  return createHash("sha256").update(bytes, "utf8").digest("hex");
}

/** Digest of a preimage value: SHA-256 over its RFC 8785 canonical bytes. */
export function digestOfPreimage(preimage: unknown): string {
  return sha256Hex(canonicalBytes(preimage));
}

/**
 * Digest of a LIBRARY CONSTANT preimage, named by `id` (NB1): SHA-256 over its RFC 8785 canonical bytes,
 * exactly `sha256Hex(canonicalBytes(preimage))`. The browser half (`./canonical-browser.ts`) serves the same
 * digest from the table it precomputes at build time, and `id` is the name of the constant a row must
 * re-serialize before that table may answer with it — so a module-load digest is declared here once, and
 * cannot reach the page as a digest looked up by an index alone.
 */
export function constantDigest(id: string, preimage: unknown): string {
  void id;
  return digestOfPreimage(preimage);
}
