// P2 §1: immutable version-alias registry. Build is closed — a malformed declaration, a defective key
// graph and a throwing accessor all become refusal codes, never a throw. Every entry point (build,
// resolve, `with`) first deep-copies its untrusted argument with `snapshotPlain` and then reads only that
// fresh plain copy, so validation, ports and storage never reread the caller: an accessor is refused
// unread, and no hole, symbol key, hidden key, inherited key or Proxy value is ever admitted. On that
// snapshot, every retained field is shape-checked, not trusted from the type: identity strings are
// non-empty and carry no U+0000, tuples are arrays of safe non-negative integers, and a pin is a closed
// record whose digest matches the repository digest grammar (`sha256:` + lower-case hex), so no object-valued
// digest survives into the registry. The slot key is a JSON tuple, which is injective: no separator
// can fuse two distinct aliases. Resolve validates its arguments the same way (`invalid-candidate`) and
// admits a candidate only in the stated order: lookup → historical grammar → pin/digest verification →
// field conflicts. A binding's source tuple is its declared tuple, else the one parsed from a purely
// numeric legacy spelling ("1", "1.2", "2.3.4"); a candidate tuple against a binding with no source
// tuple is a field conflict. Reuses P1 `format-version`; zero `node:*` imports.
import { parseFormatVersion, type FormatVersionTuple } from "./format-version.js";

/** The pin part of an alias key: artefact id, exact source pin version and digest (§1). */
export interface AliasPin { readonly artifactId: string; readonly version: string; readonly digest: string }
/** The exact original identity of the historical artefact backing a canonical coordinate (§1, §4). */
export interface AliasIdentity { readonly original: string; readonly digest: string; readonly validatorId: string }
/**
 * One declaration. The key is the family, the optional namespace and the exact legacy spelling or the
 * structured tuple, plus the optional pin; the target is the canonical restricted version. A declaration
 * carrying both spellings is kept only when they agree. `separator` keeps the family notation ahead of
 * the coordinate (`archi@1` → `@0.1.0`).
 */
export interface AliasEntry {
  readonly family: string; readonly namespace?: string; readonly legacy?: string; readonly tuple?: readonly number[]; readonly separator?: string;
  readonly target: string; readonly pin?: AliasPin; readonly identity?: AliasIdentity }
/** §1 build refusals, kept distinct so a caller can act on the defect it actually has. */
export type AliasRefusalCode = "invalid-entry" | "duplicate-key" | "multiple-targets" | "pin-conflict" | "alias-chain" | "alias-cycle" | "shadowed-coordinate";
/** A frozen binding: the exact source spelling (string and/or frozen source tuple) beside the resolved coordinate. */
export interface AliasBinding {
  readonly family: string; readonly namespace?: string; readonly spelling: string; readonly sourceTuple?: readonly number[]; readonly version: string; readonly versionTuple: FormatVersionTuple;
  readonly coordinate: string; readonly pin?: AliasPin; readonly digest?: string; readonly validatorId?: string; readonly original?: string }
/** A candidate as observed in a document, before any verification. */
export interface AliasCandidate { readonly family: string; readonly namespace?: string; readonly legacy?: string; readonly tuple?: readonly number[]; readonly pin?: AliasPin; readonly digest?: string }
/** Injected §1 ports: the family's historical grammar and its embedded pin/digest verifier. */
export interface AliasPorts { readonly checkGrammar: (candidate: AliasCandidate) => boolean; readonly verifyPin: (candidate: AliasCandidate, binding: AliasBinding) => boolean }
/** The admitted alias, or why it is refused. A valid unpinned document carries no digest at all. */
export type AliasResolution = ({ readonly ok: true } & AliasBinding) | { readonly ok: false; readonly code: "unknown-alias" | "grammar-failed" | "pin-mismatch" | "conflicting-fields" | "invalid-candidate" };
export interface AliasRegistry { readonly bindings: readonly AliasBinding[]; readonly resolve: (candidate: AliasCandidate, ports: AliasPorts) => AliasResolution; readonly with: (entries: readonly AliasEntry[]) => AliasBuildResult }
export type AliasBuildResult = { readonly ok: true; readonly registry: AliasRegistry } | { readonly ok: false; readonly code: AliasRefusalCode };

const DIGEST_RE = /^sha256:[0-9a-f]+$/;
const NUMERIC_RE = /^[0-9]+(?:\.[0-9]+)*$/;
const PIN_KEYS = ["artifactId", "version", "digest"], IDENTITY_KEYS = ["original", "digest", "validatorId"];

const MAX_SNAPSHOT_DEPTH = 16;
type Snapshot = { readonly ok: true; readonly value: unknown } | { readonly ok: false };
const REFUSED: Snapshot = Object.freeze({ ok: false });

/**
 * Deep-copies an untrusted value into fresh plain data *before* anything validates it: null, boolean,
 * finite number, string, dense arrays and plain records only. A record must carry a plain prototype
 * (`Object.prototype` or null), and every own key must be a string and an enumerable data property — a
 * symbol key, a hidden key and an accessor are refused without being read (`getOwnPropertyDescriptor`
 * yields `.value`, never the getter). An array must keep the array prototype and own every index
 * `0..length-1`, so a hole is refused instead of materialised. The depth bound and the one `try` treat a
 * hostile Proxy trap as a refusal.
 */
function snapshotPlain(value: unknown, depth = 0): Snapshot {
  if (value === null || typeof value === "boolean" || typeof value === "string") return { ok: true, value };
  if (typeof value === "number") return Number.isFinite(value) ? { ok: true, value } : REFUSED;
  if (typeof value !== "object" || depth > MAX_SNAPSHOT_DEPTH) return REFUSED;
  try {
    const prototype = Object.getPrototypeOf(value);
    if (Array.isArray(value)) {
      if (prototype !== Array.prototype) return REFUSED;
      const length = (value as readonly unknown[]).length, copy: unknown[] = [];
      for (let index = 0; index < length; index++) {
        if (!Object.hasOwn(value, index)) return REFUSED;
        const item = snapshotPlain((value as readonly unknown[])[index], depth + 1); if (!item.ok) return REFUSED;
        copy.push(item.value);
      }
      return { ok: true, value: Object.freeze(copy) };
    }
    if (prototype !== Object.prototype && prototype !== null) return REFUSED;
    const copy: Record<string, unknown> = Object.create(null);
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== "string") return REFUSED;
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (descriptor === undefined || !descriptor.enumerable || descriptor.get !== undefined || descriptor.set !== undefined) return REFUSED;
      const item = snapshotPlain(descriptor.value, depth + 1); if (!item.ok) return REFUSED;
      copy[key] = item.value;
    }
    return { ok: true, value: Object.freeze(copy) };
  } catch { return REFUSED; }
}
/** A snapshot of an untrusted array, so an entry point can validate and store the copy instead of the caller's value. */
const snapshotArray = (value: unknown): readonly unknown[] | undefined => { const snapshot = snapshotPlain(value); return snapshot.ok && Array.isArray(snapshot.value) ? snapshot.value : undefined; };

// The shape checks below read only a `snapshotPlain` copy, so `every`, `in` and `Object.keys` are already
// closed over own enumerable string data keys: no hole, symbol key, hidden key or inherited key reaches them.
const guarded = <T>(run: () => T, refusal: T): T => { try { return run(); } catch { return refusal; } };
const isRecord = (value: unknown): boolean => typeof value === "object" && value !== null;
const text = (value: unknown): boolean => typeof value === "string" && value !== "" && !value.includes("\u0000");
const isDigest = (value: unknown): boolean => typeof value === "string" && DIGEST_RE.test(value);
const isComponent = (value: unknown): boolean => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const tupleWellFormed = (tuple: unknown): boolean => Array.isArray(tuple) && tuple.length > 0 && tuple.every(isComponent);
const closed = (value: unknown, keys: readonly string[]): boolean => isRecord(value) && Object.keys(value as object).length === keys.length && keys.every((key) => key in (value as object));
const pinWellFormed = (pin: unknown): boolean => pin === undefined || (closed(pin, PIN_KEYS) && text((pin as AliasPin).artifactId) && text((pin as AliasPin).version) && isDigest((pin as AliasPin).digest));
const identityWellFormed = (identity: unknown): boolean => identity === undefined || (closed(identity, IDENTITY_KEYS) && text((identity as AliasIdentity).original) && text((identity as AliasIdentity).validatorId) && isDigest((identity as AliasIdentity).digest));
const entryWellFormed = (entry: unknown): boolean => {
  if (!isRecord(entry)) return false;
  const e = entry as AliasEntry, both = e.legacy !== undefined && e.tuple !== undefined;
  return text(e.family) && (e.namespace === undefined || text(e.namespace)) && (e.separator === undefined || typeof e.separator === "string") && (e.legacy === undefined || text(e.legacy))
    && (e.tuple === undefined || tupleWellFormed(e.tuple)) && (e.legacy !== undefined || e.tuple !== undefined) && (!both || e.legacy === e.tuple!.join("."))
    && parseFormatVersion(e.target).ok && pinWellFormed(e.pin) && identityWellFormed(e.identity);
};
const candidateWellFormed = (candidate: unknown): boolean => {
  if (!isRecord(candidate)) return false;
  const c = candidate as AliasCandidate;
  return text(c.family) && (c.namespace === undefined || text(c.namespace)) && (c.legacy !== undefined || c.tuple !== undefined) && (c.legacy === undefined || text(c.legacy))
    && (c.tuple === undefined || tupleWellFormed(c.tuple)) && (c.digest === undefined || text(c.digest)) && pinWellFormed(c.pin);
};

/** The stored shapes are rebuilt from the snapshot only, so a caller's extra key never reaches a binding. */
const copyPin = (pin?: AliasPin): AliasPin | undefined => (pin === undefined ? undefined : Object.freeze({ artifactId: pin.artifactId, version: pin.version, digest: pin.digest }));
const copyTuple = (tuple?: readonly number[]): readonly number[] | undefined => (tuple === undefined ? undefined : Object.freeze([...tuple]));
const copyIdentity = (identity?: AliasIdentity): AliasIdentity | undefined => (identity === undefined ? undefined : Object.freeze({ original: identity.original, digest: identity.digest, validatorId: identity.validatorId }));
const copyEntry = (entry: AliasEntry): AliasEntry => Object.freeze({
  family: entry.family, namespace: entry.namespace, legacy: entry.legacy, tuple: copyTuple(entry.tuple), separator: entry.separator, target: entry.target, pin: copyPin(entry.pin), identity: copyIdentity(entry.identity),
});
const spellingOf = (e: { legacy?: string; tuple?: readonly number[] }): string => e.legacy ?? (e.tuple ?? []).join(".");
const slotKeyOf = (family: string, namespace: string | undefined, spelling: string): string => JSON.stringify([family, namespace ?? null, spelling]);
const slotOf = (e: { family: string; namespace?: string; legacy?: string; tuple?: readonly number[] }): string => slotKeyOf(e.family, e.namespace, spellingOf(e));
const pinOf = (pin?: AliasPin): string => JSON.stringify(pin === undefined ? null : [pin.artifactId, pin.version, pin.digest]);
const parsedTuple = (spelling: string): readonly number[] | undefined => { if (!NUMERIC_RE.test(spelling)) return undefined; const parts = spelling.split(".").map(Number); return parts.every(isComponent) ? Object.freeze(parts) : undefined; };
const sourceTupleOf = (entry: AliasEntry): readonly number[] | undefined => (entry.tuple === undefined ? parsedTuple(spellingOf(entry)) : copyTuple(entry.tuple));
const digestFieldsOf = (identity: AliasIdentity | undefined) => (identity === undefined ? {} : { digest: identity.digest, validatorId: identity.validatorId, original: identity.original });
const bindingOf = (entry: AliasEntry, versionTuple: FormatVersionTuple): AliasBinding => Object.freeze({
  family: entry.family, namespace: entry.namespace, spelling: spellingOf(entry), sourceTuple: sourceTupleOf(entry), version: entry.target, versionTuple,
  coordinate: `${entry.separator ?? ""}${entry.target}`, pin: copyPin(entry.pin), ...digestFieldsOf(entry.identity),
});

/** Field conflicts are decided last: a tuple candidate must restate the binding's own source tuple, never its target; no source tuple admits none. */
const conflicts = (binding: AliasBinding, candidate: AliasCandidate): boolean =>
  (candidate.tuple !== undefined && (binding.sourceTuple === undefined || candidate.tuple.join(".") !== binding.sourceTuple.join("."))) ||
  (candidate.pin !== undefined && binding.pin !== undefined && (candidate.pin.artifactId !== binding.pin.artifactId || candidate.pin.version !== binding.pin.version));

/** §1 order: lookup → historical grammar → pin/digest verification → field conflicts → admit; a throwing port refuses at its own stage. */
function resolveBinding(binding: AliasBinding | undefined, candidate: AliasCandidate, ports: AliasPorts): AliasResolution {
  if (binding === undefined) return { ok: false, code: "unknown-alias" };
  if (!guarded(() => ports.checkGrammar(candidate) === true, false)) return { ok: false, code: "grammar-failed" };
  const pinned = binding.pin !== undefined || binding.digest !== undefined || candidate.pin !== undefined || candidate.digest !== undefined;
  if (pinned && !guarded(() => ports.verifyPin(candidate, binding) === true, false)) return { ok: false, code: "pin-mismatch" };
  if (guarded(() => conflicts(binding, candidate), true)) return { ok: false, code: "conflicting-fields" };
  return Object.freeze({ ...binding, ok: true });
}

/** A malformed candidate is refused from its snapshot before lookup, so no accessor of a hostile value can be reached in another stage. */
const resolveCandidate = (bindings: readonly AliasBinding[], candidate: unknown, ports: AliasPorts): AliasResolution => {
  const snapshot = snapshotPlain(candidate);
  if (!snapshot.ok || !candidateWellFormed(snapshot.value)) return { ok: false, code: "invalid-candidate" };
  const own = snapshot.value as AliasCandidate;
  return resolveBinding(bindings.find((b) => slotKeyOf(b.family, b.namespace, b.spelling) === slotOf(own)), own, ports);
};

/**
 * Immutable alias registry (§1). The three key refusals are decided by one slot — family, namespace and
 * exact spelling: a repeated slot with another target has multiple targets, with another pin it has
 * conflicting pins, otherwise it is a duplicate key. Refusals then run cycle, chain, shadowing, because
 * a chain or cycle needs keys that survive the key checks, and a key reached as another entry's target
 * is a graph defect before it is a shadowed canonical coordinate space. `entries` is fresh plain data
 * owned by this module — a snapshot, or the frozen copies this build already derived from one — so the
 * caller's objects are never read here.
 */
function build(entries: readonly AliasEntry[]): AliasBuildResult {
  const raw = [...entries];
  if (!raw.every(entryWellFormed)) return { ok: false, code: "invalid-entry" };
  const own = Object.freeze(raw.map(copyEntry));
  const slots = new Map<string, { target: string; pin: string }>(), nodes = new Map<string, string>(), bindings: AliasBinding[] = [];
  let refusal: AliasRefusalCode | null = null;
  for (const entry of own) {
    const parsed = parseFormatVersion(entry.target);
    if (!parsed.ok) return { ok: false, code: "invalid-entry" };
    const slot = slotOf(entry), pin = pinOf(entry.pin), seen = slots.get(slot);
    if (seen !== undefined) refusal ??= seen.target !== entry.target ? "multiple-targets" : seen.pin !== pin ? "pin-conflict" : "duplicate-key";
    else { slots.set(slot, { target: entry.target, pin }); nodes.set(slot, slotKeyOf(entry.family, entry.namespace, entry.target)); }
    bindings.push(bindingOf(entry, parsed.tuple));
  }
  if (refusal !== null) return { ok: false, code: refusal };
  for (const [start, target] of nodes) {
    const walked = new Set([start]);
    for (let cur = nodes.get(target); cur !== undefined; cur = nodes.get(cur)) {
      if (walked.has(cur)) return { ok: false, code: "alias-cycle" };
      walked.add(cur);
    }
    if (walked.size > 1) return { ok: false, code: "alias-chain" };
  }
  if (own.some((entry) => parseFormatVersion(spellingOf(entry)).ok)) return { ok: false, code: "shadowed-coordinate" };
  const frozen = Object.freeze(bindings);
  const registry: AliasRegistry = Object.freeze({
    bindings: frozen,
    resolve: (candidate: AliasCandidate, ports: AliasPorts) => guarded<AliasResolution>(() => resolveCandidate(frozen, candidate, ports), { ok: false, code: "invalid-candidate" }),
    with: (more: readonly AliasEntry[]) => guarded<AliasBuildResult>(() => {
      const grown = snapshotArray(more);
      return grown === undefined ? { ok: false, code: "invalid-entry" } : build([...own, ...(grown as readonly AliasEntry[])]);
    }, { ok: false, code: "invalid-entry" }),
  });
  return { ok: true, registry };
}

/** §1 build: closed — a malformed declaration, a defective key graph or a throwing accessor refuses instead of throwing. */
export function buildAliases(entries: readonly AliasEntry[]): AliasBuildResult {
  return guarded<AliasBuildResult>(() => {
    const own = snapshotArray(entries);
    return own === undefined ? { ok: false, code: "invalid-entry" } : build(own as readonly AliasEntry[]);
  }, { ok: false, code: "invalid-entry" });
}
