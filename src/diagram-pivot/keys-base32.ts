// engram.codec-port/0.1 — the byte derivation every key rests on (r5 §2.2, §5.1).
// A key is a prefix plus 26 characters of the unpadded lower-case RFC 4648
// base32 text of the SHA-256 of the RFC 8785 text of a tuple. Internal to the
// port: `keys` publishes the tuples, this module the encoding, so the one
// derivation is written once and every prefix (`k1`, `op1`, `ik1`) reads it.
import { canonicalBytes, digestOfPreimage } from "../ontology-guardian/canonical.js";
import type { Refused } from "./port.js";
import { invalid, refuse } from "./check-internal.js";

const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";

export type Keyed = { readonly status: "ok"; readonly key: string };

/** RFC 4648 base32, lower-case, unpadded. */
function encodeBase32(bytes: Uint8Array): string {
  let value = 0;
  let bits = 0;
  let text = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      text += BASE32[(value >>> bits) & 31];
    }
  }
  if (bits > 0) text += BASE32[(value << (5 - bits)) & 31];
  return text;
}

/** The SHA-256 of the RFC 8785 preimage, as bytes, from the shared digester. */
function digestBytes(hex: string): Uint8Array {
  if (typeof hex !== "string" || !/^[a-f0-9]{64}$/.test(hex)) throw new Error("invalid SHA-256");
  const bytes = new Uint8Array(hex.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

/** `prefix` + 26 base32 characters of the digest of the RFC 8785 preimage. */
export function deriveKey(prefix: string, preimage: readonly unknown[], hash?: (text: string) => string): Keyed | Refused {
  try {
    const hex = hash === undefined ? digestOfPreimage(preimage) : hash(canonicalBytes(preimage));
    return { status: "ok", key: `${prefix}${encodeBase32(digestBytes(hex)).slice(0, 26)}` };
  } catch {
    return refuse([invalid("", "the preimage is not a well-formed RFC 8785 value")]);
  }
}

/** Shared tuple for already checked addresses. Browser Sheet callers supply their synchronous host port. */
export function deriveOccurrenceKey(viewId: string, recordRef: string, rank: number, hash?: (text: string) => string) {
  return deriveKey("k1", [viewId, recordRef, rank], hash);
}
