// P2 §1: immutable version-alias registry. Build is closed — every defect is a refusal code, never a
// throw; resolve admits a candidate only after the caller-supplied historical grammar check and the
// embedded pin/digest check. Reuses P1 `format-version`; zero `node:*` imports.
import { parseFormatVersion, type FormatVersionTuple } from "./format-version.js";

/** The pin part of an alias key: artefact id, exact source pin version and digest (§1). */
export interface AliasPin { readonly artifactId: string; readonly version: string; readonly digest: string }
/** The exact original identity of the historical artefact backing a canonical coordinate (§1, §4). */
export interface AliasIdentity { readonly original: string; readonly digest: string; readonly validatorId: string }
/**
 * One declaration. The key is the family, the optional namespace and the exact legacy spelling or the
 * structured tuple, plus the optional pin; the target is the canonical restricted version. `separator`
 * keeps the family notation ahead of the coordinate (`archi@1` → `@0.1.0`).
 */
export interface AliasEntry {
  readonly family: string; readonly namespace?: string; readonly legacy?: string; readonly tuple?: readonly number[]; readonly separator?: string;
  readonly target: string; readonly pin?: AliasPin; readonly identity?: AliasIdentity }
/** §1 build refusals, kept distinct so a caller can act on the defect it actually has. */
export type AliasRefusalCode = "invalid-entry" | "duplicate-key" | "multiple-targets" | "pin-conflict" | "alias-chain" | "alias-cycle" | "shadowed-coordinate";
/** A frozen binding: the exact source spelling kept beside the resolved canonical coordinate. */
export interface AliasBinding {
  readonly family: string; readonly namespace?: string; readonly spelling: string; readonly version: string; readonly versionTuple: FormatVersionTuple;
  readonly coordinate: string; readonly pin?: AliasPin; readonly digest?: string; readonly validatorId?: string; readonly original?: string }
/** A candidate as observed in a document, before any verification. */
export interface AliasCandidate { readonly family: string; readonly namespace?: string; readonly legacy?: string; readonly tuple?: readonly number[]; readonly pin?: AliasPin; readonly digest?: string }
/** Injected §1 ports: the family's historical grammar and its embedded pin/digest verifier. */
export interface AliasPorts { readonly checkGrammar: (candidate: AliasCandidate) => boolean; readonly verifyPin: (candidate: AliasCandidate, binding: AliasBinding) => boolean }
/** The admitted alias, or why it is refused. A valid unpinned document carries no digest at all. */
export type AliasResolution = ({ readonly ok: true } & AliasBinding) | { readonly ok: false; readonly code: "unknown-alias" | "grammar-failed" | "pin-mismatch" | "conflicting-fields" };
export interface AliasRegistry { readonly bindings: readonly AliasBinding[]; readonly resolve: (candidate: AliasCandidate, ports: AliasPorts) => AliasResolution; readonly with: (entries: readonly AliasEntry[]) => AliasBuildResult }
export type AliasBuildResult = { readonly ok: true; readonly registry: AliasRegistry } | { readonly ok: false; readonly code: AliasRefusalCode };

const spellingOf = (e: { legacy?: string; tuple?: readonly number[] }): string => e.legacy ?? (e.tuple ?? []).join(".");
const slotKeyOf = (family: string, namespace: string | undefined, spelling: string): string => `${family}\u0000${namespace ?? ""}\u0000${spelling}`;
const slotOf = (e: { family: string; namespace?: string; legacy?: string; tuple?: readonly number[] }): string => slotKeyOf(e.family, e.namespace, spellingOf(e));
const pinOf = (pin?: AliasPin): string => (pin === undefined ? "" : `${pin.artifactId}\u0000${pin.version}\u0000${pin.digest}`);
const digestFieldsOf = (identity: AliasIdentity | undefined) => (identity === undefined ? {} : { digest: identity.digest, validatorId: identity.validatorId, original: identity.original });

const bindingOf = (entry: AliasEntry, versionTuple: FormatVersionTuple): AliasBinding => Object.freeze({
  family: entry.family, namespace: entry.namespace, spelling: spellingOf(entry), version: entry.target, versionTuple,
  coordinate: `${entry.separator ?? ""}${entry.target}`, pin: entry.pin, ...digestFieldsOf(entry.identity),
});

/** Static lookup-time conflicts only: the declared tuple and pin identity must agree; the digest itself is the port's call. */
const conflicts = (binding: AliasBinding, candidate: AliasCandidate): boolean =>
  (candidate.tuple !== undefined && candidate.tuple.join(".") !== binding.version) || (candidate.pin !== undefined && binding.pin !== undefined && (candidate.pin.artifactId !== binding.pin.artifactId || candidate.pin.version !== binding.pin.version));

/** §1 order: lookup → historical grammar → pin/digest verification → admit. */
function resolveBinding(binding: AliasBinding | undefined, candidate: AliasCandidate, ports: AliasPorts): AliasResolution {
  if (binding === undefined) return { ok: false, code: "unknown-alias" };
  if (conflicts(binding, candidate)) return { ok: false, code: "conflicting-fields" };
  if (!ports.checkGrammar(candidate)) return { ok: false, code: "grammar-failed" };
  if ((binding.pin !== undefined || binding.digest !== undefined) && !ports.verifyPin(candidate, binding)) return { ok: false, code: "pin-mismatch" };
  return { ...binding, ok: true };
}

/**
 * Immutable alias registry (§1). The three key refusals are decided by one slot — family, namespace and
 * exact spelling: a repeated slot with another target has multiple targets, with another pin it has
 * conflicting pins, otherwise it is a duplicate key. Refusals then run cycle, chain, shadowing, because
 * a chain or cycle needs keys that survive the key checks, and a key reached as another entry's target
 * is a graph defect before it is a shadowed canonical coordinate space.
 */
export function buildAliases(entries: readonly AliasEntry[]): AliasBuildResult {
  const own = Object.freeze([...entries]);
  const slots = new Map<string, { target: string; pin: string }>();
  const nodes = new Map<string, string>();
  const bindings: AliasBinding[] = [];
  let refusal: AliasRefusalCode | null = null;
  for (const entry of own) {
    const parsed = parseFormatVersion(entry.target);
    const slot = slotOf(entry);
    const pin = pinOf(entry.pin);
    const seen = slots.get(slot);
    if (!parsed.ok || spellingOf(entry) === "") refusal ??= "invalid-entry";
    else if (seen !== undefined) refusal ??= seen.target !== entry.target ? "multiple-targets" : seen.pin !== pin ? "pin-conflict" : "duplicate-key";
    else { slots.set(slot, { target: entry.target, pin }); nodes.set(slot, slotKeyOf(entry.family, entry.namespace, entry.target)); }
    if (parsed.ok) bindings.push(bindingOf(entry, parsed.tuple));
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
    resolve: (candidate: AliasCandidate, ports: AliasPorts) => resolveBinding(frozen.find((b) => slotKeyOf(b.family, b.namespace, b.spelling) === slotOf(candidate)), candidate, ports),
    with: (more: readonly AliasEntry[]) => buildAliases([...own, ...more]),
  });
  return { ok: true, registry };
}
