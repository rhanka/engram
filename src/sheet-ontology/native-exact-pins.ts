// P4 §1: the exact native pin lookup — exact to artefact id, source version PATCH and digest, and never a
// same-major fallback (§6 P4). It reads the table derived in metamodel-pins, so the historical pin stays
// beside its canonical coordinate and no digest literal lives here (§4). Reuses P1 format-version; zero
// `node:*` imports and no ambient hash: the caller injects the SYNCHRONOUS host port (H2). A claim is
// admitted only after its namespace and every digest — declared, or recomputed from the original bytes —
// agree with the registered pin (§1).
import { parseFormatVersion, type FormatVersionTuple } from "./format-version.js";
import { NATIVE_EXACT_PINS, type NativeExactPin } from "./metamodel-pins.js";
import type { SheetCryptoPort } from "./types.js";

/** A pin as a document or a qualified ref states it, before any verification (§1). */
export interface NativePinClaim { readonly metamodel: string; readonly ref: string; readonly namespace?: string; readonly contentDigest?: string; readonly artifactDigest?: string }
/** The original bytes a claim is verified against: the content preimage and the declaration artefact (§1). */
export interface NativePinBytes { readonly content?: string; readonly declaration?: string }
/** Closed refusals: no such tuple, a sibling PATCH, a foreign namespace, a digest that disagrees. */
export type NativePinRefusalCode = "unknown-native-pin" | "patch-mismatch" | "namespace-mismatch" | "digest-mismatch";
export type NativeExactPinResolution = { readonly ok: true; readonly pin: NativeExactPin } | { readonly ok: false; readonly code: NativePinRefusalCode };

const refused = (code: NativePinRefusalCode): NativeExactPinResolution => Object.freeze({ ok: false, code });
const tupleOf = (version: string): FormatVersionTuple | null => { const parsed = parseFormatVersion(version); return parsed.ok ? parsed.tuple : null; };
const sharedMinor = (a: FormatVersionTuple | null, b: FormatVersionTuple | null): boolean => a !== null && b !== null && a[0] === b[0] && a[1] === b[1];
/** A miss is a PATCH mismatch only where a registered pin shares the claimed MAJOR.MINOR — never a lookup. */
const missCode = (claim: NativePinClaim): NativePinRefusalCode =>
  NATIVE_EXACT_PINS.some((pin) => pin.metamodel === claim.metamodel && sharedMinor(tupleOf(claim.ref), tupleOf(pin.ref))) ? "patch-mismatch" : "unknown-native-pin";
/** Both the declared digest and the digest of the original bytes must equal the registered one (§1). */
const digestRefused = (declared: string | undefined, original: string | undefined, expected: string, crypto: SheetCryptoPort): boolean =>
  (declared !== undefined && declared !== expected) || (original !== undefined && crypto.sha256Hex(original) !== expected);

/**
 * §1 lookup before validation: the exact (metamodel, ref) slot, then its namespace, then its digests. A
 * refusal carries no pin, so a caller can never admit a sibling PATCH from a miss; a port that throws or is
 * absent refuses as a digest that cannot be established. Frozen result, closed codes, never a throw.
 */
export function resolveNativeExactPin(claim: NativePinClaim, crypto: SheetCryptoPort, bytes: NativePinBytes = {}): NativeExactPinResolution {
  if (claim === null || typeof claim !== "object") return refused("unknown-native-pin");
  const pin = NATIVE_EXACT_PINS.find((candidate) => candidate.metamodel === claim.metamodel && candidate.ref === claim.ref);
  if (pin === undefined) return refused(missCode(claim));
  if (claim.namespace !== undefined && claim.namespace !== pin.namespace) return refused("namespace-mismatch");
  try {
    return digestRefused(claim.contentDigest, bytes.content, pin.contentDigest, crypto) || digestRefused(claim.artifactDigest, bytes.declaration, pin.artifactDigest, crypto)
      ? refused("digest-mismatch") : Object.freeze({ ok: true, pin });
  } catch { return refused("digest-mismatch"); }
}
