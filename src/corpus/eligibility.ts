// C05 terminal exclusion (plan/11 C05; GC:242, GC:285, GC:289, GC:390): the lease is revoked after candidate
// selection, and a withdrawn support is excluded from the fresh resolution, the cached reuse and the old pin
// alike — zero selections and zero disclosed bytes on every surface. A revocable live input opens only under
// GraphLM's recorded dependent-state invalidation acknowledgment, and every refusal is a closed typed result,
// so no caller receives one as a throw. The terminal ledger belongs to the scope: one withdrawal excludes the
// support on every resolver of that scope, never only on the one that recorded it.
import { digestFor } from "./identity.js";
import { cacheKey, checkLease, disclose, resolveBytes, type HopResolution, type LeaseStage,
  type PinnedHandle } from "./leases.js";
import { isCorpusDigest } from "../storage/corpus-head.js";
export const ACK_SCHEMA = "engram_corpus_dependent_state_ack_v1", ACK_DOMAIN = "engram-corpus/dependent-state-ack/v1";
/** The one authority that records this acknowledgment (GraphLM rulings §11): a free string proves no provenance. */
export const ACK_AUTHORITY = "graphlm";
export type ManagedPath = "select" | "fresh" | "cached" | "pin";
/** "unregistered" closes a handle this module never opened: a copy of one is not a resolver of the scope. */
export type ManagedError = "revoked" | "withdrawn" | "unmaterialized" | "unregistered";
/** The one support a surface serves: the assertion that selected it, and the evidence its bytes live at. */
export interface Support { readonly assertion_id: string; readonly evidence_id: string }
export interface CachedSupport extends Support { readonly byte_length: string }
/** The GC:285 shape of a read: an error carries zero selections and zero disclosed bytes. */
export interface ManagedResult {
  readonly status: "ok" | "error"; readonly coverage: "complete" | "unknown"; readonly error: ManagedError | null;
  readonly path: ManagedPath; readonly handle_id: string; readonly selected: readonly string[];
  readonly evidence_id: string | null; readonly cache_key: string | null; readonly disclosed_bytes: string;
  readonly invalidate: readonly string[];
}
/** A refusal is a value: a code and a detail, never a partial read, a silent acceptance or a thrown error. */
export interface Refusal { readonly status: "refused"; readonly code: string; readonly detail: string }
/** The scope's terminal ledger: withdrawal and membership only — the set itself is never published, so a terminal withdrawal cannot be cleared back into eligibility. */
export interface Withdrawal { readonly withdraw: (id: string) => void; readonly has: (id: string) => boolean }
export interface RevocableBinding { readonly revocable: boolean; readonly acknowledgment?: unknown }
export interface ManagedHandle { readonly handle: PinnedHandle; readonly binding: RevocableBinding;
  readonly manifests: readonly string[]; readonly withdrawal: Withdrawal; readonly cache: Map<string, CachedSupport>;
  revoked: boolean }
export interface OpenManaged { readonly handle: PinnedHandle; readonly binding: RevocableBinding }
export type OpenResult = { readonly status: "open"; readonly managed: ManagedHandle } | Refusal;
export type WithdrawResult = { readonly status: "ok"; readonly invalidate: readonly string[] } | Refusal;
const refused = (code: string, detail: string): Refusal => ({ status: "refused", code: `corpus-eligibility-${code}`, detail });
const text = (v: unknown): v is string => typeof v === "string" && v.length > 0;
const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
/** Own keys are compared as sorted strings with their width: a comma-joined image lets one key stand for several. */
const exactKeys = (v: object, keys: readonly string[]): boolean => {
  const own = Reflect.ownKeys(v).map(String).sort(), want = [...keys].sort();
  return own.length === want.length && own.every((key, index) => key === want[index]);
};
const ACK_KEYS = ["authority", "dependent_manifests", "pin_ref", "purpose_ref", "schema", "scope_ref"],
  ENVELOPE_KEYS = ["body", "receipt_digest"];
const LEDGERS = new Map<string, Withdrawal>(), FACADE_OF = new WeakMap<ManagedHandle, Withdrawal>();
/** Only a handle this module opened carries a ledger: a copy that lost its registration is no resolver at all. */
const ledgerOf = (managed: ManagedHandle): Withdrawal | null => FACADE_OF.get(managed) ?? null;
/** Every resolver of one scope shares its ledger, so a withdrawal recorded by one excludes it on all of them. */
export function scopeLedger(scopeRef: string): Withdrawal {
  let held = LEDGERS.get(scopeRef);
  if (!held) { const withdrawn = new Set<string>();
    held = Object.freeze({ withdraw: (id: string): void => { withdrawn.add(id); }, has: (id: string): boolean => withdrawn.has(id) });
    LEDGERS.set(scopeRef, held); }
  return held;
}
/** GraphLM's acknowledgment: a closed, sealed record scoped to the very pin it authorizes, named by pin_ref. */
function acknowledged(raw: unknown, handle: PinnedHandle): string[] | Refusal {
  const pin = handle.pin;
  if (raw === undefined || raw === null) return refused("unacknowledged", `${pin.purpose_ref} carries no recorded dependent-state invalidation acknowledgment`);
  if (!record(raw) || !exactKeys(raw, ENVELOPE_KEYS)) return refused("acknowledgment", "an acknowledgment is exactly {body, receipt_digest}");
  const body = record(raw["body"]) ? raw["body"] : null;
  if (body === null) return refused("acknowledgment", "an acknowledgment carries a body object");
  if (!exactKeys(body, ACK_KEYS) || body["schema"] !== ACK_SCHEMA) return refused("acknowledgment", `an acknowledgment body is the closed ${ACK_SCHEMA} record`);
  const authority = body["authority"];
  if (authority !== ACK_AUTHORITY) return refused("acknowledgment", `the acknowledgment names ${typeof authority === "string" ? JSON.stringify(authority) : typeof authority}, not the recorded authority ${JSON.stringify(ACK_AUTHORITY)}`);
  if (body["scope_ref"] !== pin.scope_ref || body["purpose_ref"] !== pin.purpose_ref)
    return refused("acknowledgment", `the acknowledgment is scoped to ${String(body["scope_ref"])}/${String(body["purpose_ref"])}, not ${pin.scope_ref}/${pin.purpose_ref}`);
  const pinRef = body["pin_ref"];
  if (!isCorpusDigest(pinRef)) return refused("acknowledgment", "an acknowledgment binds pin_ref to the digest of the very pin it authorizes");
  if (pinRef !== handle.handle_id) return refused("acknowledgment", `the acknowledgment is minted for pin ${pinRef}, not ${handle.handle_id}`);
  const list = body["dependent_manifests"];
  if (!Array.isArray(list) || list.length === 0 || !list.every(isCorpusDigest)) return refused("acknowledgment", "an acknowledgment names the dependent manifests it authorizes invalidating");
  if (list.some((m, i) => i > 0 && !((list[i - 1] as string) < m))) return refused("acknowledgment", "the dependent manifests are sorted and unique");
  if (raw["receipt_digest"] !== digestFor(ACK_DOMAIN, body)) return refused("acknowledgment", "the acknowledgment digest does not bind its body");
  return list as string[];
}
/** The validated manifests are snapshotted at admission: a later mutation of the record removes no invalidation. */
export function openManaged(input: OpenManaged): OpenResult {
  let code = "closed"; try {
    const { handle, binding } = (record(input) ? input : {}) as OpenManaged;
    if (typeof handle !== "object" || handle === null || handle.closed === true) return refused("closed", "a closed checked handle opens no managed resolver");
    if (!record(handle.pin) || !text(handle.pin.scope_ref) || !text(handle.pin.purpose_ref)) return refused("closed", "a checked handle pins the scope and purpose it opens");
    code = "binding"; const isRevocable = record(binding) ? binding.revocable : undefined;
    if (typeof isRevocable !== "boolean") return refused("binding", "a binding declares whether its source is revocable");
    code = "acknowledgment"; const manifests = isRevocable ? acknowledged(binding.acknowledgment, handle) : [];
    if (!Array.isArray(manifests)) return manifests;
    const managed: ManagedHandle = { handle, binding, manifests: Object.freeze([...manifests]), revoked: false,
      cache: new Map(), withdrawal: scopeLedger(handle.pin.scope_ref) };
    FACADE_OF.set(managed, managed.withdrawal); return { status: "open", managed };
  } catch { return refused(code, "a malformed managed opening is refused, never thrown"); }
}
/** Any refusal of the C04 check is terminal on a managed surface: nothing is read, nothing is disclosed. */
const leaseHeld = (managed: ManagedHandle, stage: LeaseStage): boolean => {
  try { if (managed.revoked) return false; checkLease(managed.handle, stage); return true; } catch { return false; }
};
const withdrawn = (managed: ManagedHandle, support: Support): boolean => {
  const ledger = ledgerOf(managed);
  return ledger !== null && (ledger.has(support.assertion_id) || ledger.has(support.evidence_id));
};
/** An unregistered handle answers no question but the terminal one: it is refused before any stage is checked. */
const exclusion = (managed: ManagedHandle, support: Support | null, stage: LeaseStage): ManagedError | null =>
  ledgerOf(managed) === null ? "unregistered" : !leaseHeld(managed, stage) ? "revoked"
    : support !== null && withdrawn(managed, support) ? "withdrawn" : null;
const base = (managed: ManagedHandle, path: ManagedPath): ManagedResult => ({ status: "ok", coverage: "complete", error: null, path, handle_id: managed.handle.handle_id, selected: [], evidence_id: null, cache_key: null, disclosed_bytes: "0", invalidate: [] });
const zero = (managed: ManagedHandle, path: ManagedPath, error: ManagedError): ManagedResult => ({ ...base(managed, path), status: "error", coverage: "unknown", error, invalidate: managed.manifests });
/** The terminal check runs before the stage it guards: an excluded surface never reads and never discloses. */
const guarded = (managed: ManagedHandle, path: ManagedPath, support: Support, stage: LeaseStage,
  act: () => ManagedResult): ManagedResult => {
  const held = exclusion(managed, support, stage);
  return held !== null ? zero(managed, path, held) : act();
};
/** Candidate selection: the supports this pin may still serve, and not one byte of any of them. */
export function selectCandidates(managed: ManagedHandle, candidates: readonly HopResolution[]): ManagedResult {
  const held = exclusion(managed, null, "traversal");
  if (held !== null) return zero(managed, "select", held);
  return { ...base(managed, "select"),
    selected: candidates.filter((c) => exclusion(managed, c, "traversal") === null).map((c) => c.assertion_id) };
}
/** The byte resolution of one selected support: a served view is cached under this pin's dependent key. */
export function materialize(managed: ManagedHandle, candidate: HopResolution): ManagedResult {
  return guarded(managed, "fresh", candidate, "bytes", () => {
    const bytes = resolveBytes(managed.handle, candidate), key = cacheKey(managed.handle, candidate.evidence_id);
    managed.cache.set(key, { assertion_id: candidate.assertion_id, evidence_id: candidate.evidence_id, byte_length: bytes.byte_length });
    return { ...base(managed, "fresh"), evidence_id: candidate.evidence_id, cache_key: key, disclosed_bytes: bytes.byte_length };
  });
}
/** Final disclosure of one selected support: the last authority check before the byte count leaves. */
export function discloseManaged(managed: ManagedHandle, candidate: HopResolution): ManagedResult {
  return guarded(managed, "fresh", candidate, "disclosure", () => ({ ...base(managed, "fresh"),
    evidence_id: candidate.evidence_id, disclosed_bytes: disclose(managed.handle, candidate).byte_length }));
}
/** A cached reuse, or an old pin's reuse: an excluded entry is dropped, and a gone key is a zero-byte refusal. */
export function reuse(managed: ManagedHandle, key: string, path: "cached" | "pin"): ManagedResult {
  const stage: LeaseStage = path === "cached" ? "cache" : "disclosure", unregistered = ledgerOf(managed) === null;
  const held = unregistered ? undefined : managed.cache.get(key);
  if (held === undefined) return zero(managed, path, unregistered ? "unregistered"
    : leaseHeld(managed, stage) ? "unmaterialized" : "revoked");
  const result = guarded(managed, path, held, stage, () => ({ ...base(managed, path), evidence_id: held.evidence_id,
    cache_key: key, disclosed_bytes: held.byte_length }));
  if (result.status === "error") managed.cache.delete(key);
  return result;
}
/** Withdraw one support: terminal for every pin of the scope, and it names the manifests to invalidate. A
 * held entry stays until its next reuse, which reports the withdrawal and then drops it. */
export function withdraw(managed: ManagedHandle, support: string): WithdrawResult {
  if (!text(support)) return refused("bad-withdrawal", "a withdrawal names one assertion or evidence ID");
  const ledger = ledgerOf(managed);
  if (ledger === null) return refused("unregistered", "a managed handle that this module did not open records no withdrawal");
  ledger.withdraw(support);
  return { status: "ok", invalidate: managed.manifests };
}
/** Revoke the lease after candidate selection: terminal here, and gone from the authority that issued it. */
export function revokeLease(managed: ManagedHandle): void {
  if (ledgerOf(managed) === null) return;
  managed.revoked = true;
  managed.handle.authority.leases.delete(managed.handle.lease.lease_id);
}
