import { toJsonValue, type JsonValue } from "./json-value.js";
import { deepFreeze, verifyOntologyProfilePin } from "./ontology-profile.js";
export interface ProfileVersionPin { readonly namespace: string; readonly ref: string; readonly digest: string }
export interface ProfileVersionRegistration { readonly pin: ProfileVersionPin; readonly profile: unknown; readonly baseRef?: ProfileVersionPin }
export interface ProfileVersionEntry { readonly pin: ProfileVersionPin; readonly projection: JsonValue; readonly baseRef?: ProfileVersionPin }
type Claim = Pick<ProfileVersionPin, "ref"> & Partial<ProfileVersionPin>;
type RefusalCode = "invalid-ref" | "unknown-ref" | "ambiguous-ref" | "namespace-mismatch" | "digest-mismatch" | "invalid-profile" | "base-cycle";
type Refusal = { readonly ok: false; readonly code: RefusalCode };
type Resolution = Refusal | { readonly ok: true; readonly entry: ProfileVersionEntry };
export interface ProfileVersionIndex { readonly resolve: (claim: Claim) => Resolution }
const refuse = (code: RefusalCode): Refusal => Object.freeze({ ok: false, code });
const validRef = (ref: unknown): ref is string => typeof ref === "string" && ref.trim() === ref && /^[^@#\s]+@[^@#\s]+$/.test(ref);
const validNamespace = (ns: unknown): ns is string => typeof ns === "string" && ns.length > 0 && !/\s/.test(ns);
const validPin = (pin: ProfileVersionPin): boolean =>
  validRef(pin?.ref) && validNamespace(pin.namespace) && typeof pin.digest === "string" && /^(?:sha256:)?[0-9a-f]{64}$/.test(pin.digest) && pin.digest.trim() === pin.digest && Object.keys(pin).length === 3;
/** Build a frozen index of verified profiles. Namespaces qualify refs and digests pin their exact content. */
export function buildProfileVersionIndex(registrations: readonly ProfileVersionRegistration[]):
  Refusal | { readonly ok: true; readonly index: ProfileVersionIndex } {
  try {
    const snapshot = toJsonValue(registrations);
    if (!snapshot.ok || !Array.isArray(snapshot.value)) return refuse("invalid-profile");
    const entries: ProfileVersionEntry[] = [];
    const resolve = (claim: Claim): Resolution => {
      try {
        const { ref, namespace, digest } = claim;
        if (!validRef(ref) || (namespace !== undefined && !validNamespace(namespace))) return refuse("invalid-ref");
        const [entry, duplicate] = entries.filter(({ pin }) => pin.ref === ref && (namespace === undefined || namespace === pin.namespace));
        if (duplicate) return refuse("ambiguous-ref");
        if (!entry) return refuse(entries.some(({ pin }) => pin.ref === ref) ? "namespace-mismatch" : "unknown-ref");
        if (digest !== entry.pin.digest && (digest !== undefined || ref.includes("@0."))) return refuse("digest-mismatch");
        return Object.freeze({ ok: true, entry });
      } catch { return refuse("invalid-ref"); }
    };
    for (const { pin, profile, baseRef } of snapshot.value as unknown as readonly ProfileVersionRegistration[]) {
      if (!validPin(pin) || (baseRef !== undefined && !validPin(baseRef))) return refuse("invalid-ref");
      if (entries.some((entry) => entry.pin.ref === pin.ref && entry.pin.namespace === pin.namespace)) return refuse("ambiguous-ref");
      const verified = verifyOntologyProfilePin(profile, pin.ref, pin.digest);
      if (!verified.ok) return refuse(verified.code);
      entries.push(deepFreeze({ pin, projection: verified.projection, ...(baseRef === undefined ? {} : { baseRef }) }));
    }
    for (const entry of entries) {
      const seen = new Set([entry]);
      for (let base = entry.baseRef; base !== undefined;) {
        const found = resolve(base);
        if (!found.ok) return found;
        if (seen.has(found.entry)) return refuse("base-cycle");
        seen.add(found.entry);
        base = found.entry.baseRef;
      }
    }
    return Object.freeze({ ok: true, index: Object.freeze({ resolve }) });
  } catch { return refuse("invalid-profile"); }
}
