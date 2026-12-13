// P4 §1: exact shipped pin lookup and verification through the synchronous host hash port (H2).
import { parseFormatVersion, type FormatVersionTuple } from "./format-version.js";
import { NATIVE_EXACT_PINS, type NativeExactPin } from "./metamodel-pins.js";
import type { SheetCryptoPort } from "./types.js";

/** A pin as a document or a qualified ref states it, before any verification (§1). */
export interface NativePinClaim { readonly metamodel: string; readonly ref: string; readonly namespace?: string; readonly contentDigest?: string; readonly artifactDigest?: string }
/** The historical content projection and original declaration bytes, both required for verification. */
export interface NativePinBytes { readonly content?: string; readonly declaration?: string }
/** Closed refusals: no such tuple, a sibling PATCH, a foreign namespace, a digest that disagrees. */
export type NativePinRefusalCode = "unknown-native-pin" | "patch-mismatch" | "namespace-mismatch" | "digest-mismatch";
export type NativeExactPinResolution =
  | { readonly ok: true; readonly kind: "registry"; readonly pin: NativeExactPin }
  | { readonly ok: true; readonly kind: "verified"; readonly pin: NativeExactPin }
  | { readonly ok: false; readonly code: NativePinRefusalCode };

const refused = (code: NativePinRefusalCode): NativeExactPinResolution => Object.freeze({ ok: false, code });
const tupleOf = (version: string): FormatVersionTuple | null => { const parsed = parseFormatVersion(version); return parsed.ok ? parsed.tuple : null; };
const sharedMinor = (a: FormatVersionTuple | null, b: FormatVersionTuple | null): boolean => a !== null && b !== null && a[0] === b[0] && a[1] === b[1];
/** A miss is a PATCH mismatch only where a registered pin shares the claimed MAJOR.MINOR — never a lookup. */
const missCode = (claim: NativePinClaim): NativePinRefusalCode =>
  NATIVE_EXACT_PINS.some((pin) => pin.metamodel === claim.metamodel && sharedMinor(tupleOf(claim.ref), tupleOf(pin.ref))) ? "patch-mismatch" : "unknown-native-pin";
function digestMatches(original: unknown, declared: string | undefined, pinned: string, crypto: SheetCryptoPort): boolean {
  if (typeof original !== "string") return false;
  const computed = crypto.sha256Hex(original);
  return computed === pinned && (declared === undefined || declared === computed);
}

/** Identity-only claims resolve against the shipped registry. Admission requires both verified preimages. */
export function resolveNativeExactPin(claim: NativePinClaim, crypto: SheetCryptoPort, bytes?: NativePinBytes): NativeExactPinResolution {
  try {
    if (claim === null || typeof claim !== "object") return refused("unknown-native-pin");
    const { metamodel, ref, namespace, contentDigest, artifactDigest } = claim;
    const pin = NATIVE_EXACT_PINS.find((candidate) => candidate.metamodel === metamodel && candidate.ref === ref);
    if (pin === undefined) return refused(missCode({ metamodel, ref }));
    if (namespace !== undefined && namespace !== pin.namespace) return refused("namespace-mismatch");
    if (bytes === undefined && contentDigest === undefined && artifactDigest === undefined) {
      return Object.freeze({ ok: true, kind: "registry", pin });
    }
    if (!digestMatches(bytes?.content, contentDigest, pin.contentDigest, crypto) ||
        !digestMatches(bytes?.declaration, artifactDigest, pin.artifactDigest, crypto)) {
      return refused("digest-mismatch");
    }
    return Object.freeze({ ok: true, kind: "verified", pin });
  } catch { return refused("digest-mismatch"); }
}
