// RFC 8785 canonical JSON + SHA-256, browser half. Same API as `./canonical.js`,
// resolved in place of it by the browser build of the sheet ontology
// (`tsup.config.ts`): a bundle inlined into a Sheets page may reach no `node:`
// module (H3), so the hash is the portable, synchronous SHA-256 of `./sha256.js`.
// The pinned digests are literals in the code, which makes this substitution
// verifiable: any divergence refuses by digest mismatch, it never passes silently.
import { canonicalBytes } from "./canonical-core.js";
import { sha256Hex as portableSha256Hex } from "./sha256.js";

export { canonicalBytes, tryCanonicalBytes, parseCanonicalJsonObject } from "./canonical-core.js";

/** SHA-256 over exact UTF-8 bytes, rendered as 64 lowercase hex digits. */
export function sha256Hex(bytes: string): string {
  return portableSha256Hex(bytes);
}

/** Digest of a preimage value: SHA-256 over its RFC 8785 canonical bytes. */
export function digestOfPreimage(preimage: unknown): string {
  return sha256Hex(canonicalBytes(preimage));
}
