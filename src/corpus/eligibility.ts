// C05 terminal exclusion (plan/11 C05; GC:242, GC:285, GC:289, GC:390): the lease is revoked after candidate
// selection, and a withdrawn support is excluded from the fresh resolution, the cached reuse and the old pin
// alike — zero selections and zero disclosed bytes on every surface. A revocable live input opens only under
// GraphLM's recorded dependent-state invalidation acknowledgment; without it no managed handover happens.
import { digestFor } from "./identity.js";
import { cacheKey, checkLease, disclose, resolveBytes, LeaseError, type HopResolution,
  type LeaseStage, type PinnedHandle } from "./leases.js";
import { isCorpusDigest } from "../storage/corpus-head.js";
export const ACK_SCHEMA = "engram_corpus_dependent_state_ack_v1", ACK_DOMAIN = "engram-corpus/dependent-state-ack/v1";
export type ManagedPath = "select" | "fresh" | "cached" | "pin";
export type ManagedError = "revoked" | "withdrawn";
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
/** The scope's terminal ledger: a withdrawal is shared by every pin of the scope, and is never undone. */
export interface Withdrawal { readonly withdrawn: Set<string> }
export interface RevocableBinding { readonly revocable: boolean; readonly acknowledgment?: unknown }
export interface ManagedHandle { readonly handle: PinnedHandle; readonly binding: RevocableBinding;
  readonly manifests: readonly string[]; readonly withdrawal: Withdrawal; readonly cache: Map<string, CachedSupport>;
  revoked: boolean }
export interface OpenManaged { readonly handle: PinnedHandle; readonly binding: RevocableBinding; readonly withdrawal?: Withdrawal }
export class EligibilityError extends Error {
  constructor(readonly code: string, detail: string) { super(`${detail} [${code}]`); this.name = "EligibilityError"; }
}
const refuse = (code: string, detail: string): never => { throw new EligibilityError(`corpus-eligibility-${code}`, detail); };
/** The three C04 refusals a host cannot recover from: none of them may reach a caller as a partial read. */
const TERMINAL = /^corpus-lease-(authority|closed|expired)$/;
const text = (v: unknown): v is string => typeof v === "string" && v.length > 0;
const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const ACK_KEYS = "authority,dependent_manifests,pin_ref,purpose_ref,schema,scope_ref";
export function createWithdrawal(): Withdrawal { return { withdrawn: new Set() }; }
/** GraphLM's acknowledgment: a closed, sealed record scoped to the very pin it authorizes, named by pin_ref. */
function acknowledged(raw: unknown, handle: PinnedHandle): readonly string[] {
  const pin = handle.pin;
  if (raw === undefined || raw === null) return refuse("unacknowledged", `${pin.purpose_ref} carries no recorded dependent-state invalidation acknowledgment`);
  if (!record(raw) || Object.keys(raw).sort().join(",") !== "body,receipt_digest") return refuse("acknowledgment", "an acknowledgment is exactly {body, receipt_digest}");
  const body = record(raw["body"]) ? raw["body"] : refuse("acknowledgment", "an acknowledgment carries a body object");
  if (Object.keys(body).sort().join(",") !== ACK_KEYS || body["schema"] !== ACK_SCHEMA) refuse("acknowledgment", `an acknowledgment body is the closed ${ACK_SCHEMA} record`);
  const authority = body["authority"];
  if (!text(authority) || authority.trim() !== authority) refuse("acknowledgment", "an acknowledgment names the authority that recorded it");
  if (body["scope_ref"] !== pin.scope_ref || body["purpose_ref"] !== pin.purpose_ref)
    refuse("acknowledgment", `the acknowledgment is scoped to ${String(body["scope_ref"])}/${String(body["purpose_ref"])}, not ${pin.scope_ref}/${pin.purpose_ref}`);
  const pinRef = body["pin_ref"];
  if (!isCorpusDigest(pinRef)) refuse("acknowledgment", "an acknowledgment binds pin_ref to the digest of the very pin it authorizes");
  if (pinRef !== handle.handle_id) refuse("acknowledgment", `the acknowledgment is minted for pin ${pinRef}, not ${handle.handle_id}`);
  const list = body["dependent_manifests"];
  if (!Array.isArray(list) || list.length === 0 || !list.every(isCorpusDigest)) refuse("acknowledgment", "an acknowledgment names the dependent manifests it authorizes invalidating");
  const manifests = list as string[];
  if (manifests.some((m, i) => i > 0 && !((manifests[i - 1] as string) < m))) refuse("acknowledgment", "the dependent manifests are sorted and unique");
  if (raw["receipt_digest"] !== digestFor(ACK_DOMAIN, body)) refuse("acknowledgment", "the acknowledgment digest does not bind its body");
  return manifests;
}
export function openManaged(input: OpenManaged): ManagedHandle {
  const { handle, binding } = input;
  if (typeof handle !== "object" || handle === null || handle.closed === true) refuse("closed", "a closed checked handle opens no managed resolver");
  if (!record(binding) || typeof binding.revocable !== "boolean") refuse("binding", "a binding declares whether its source is revocable");
  const manifests = binding.revocable ? acknowledged(binding.acknowledgment, handle) : [];
  return { handle, binding, manifests, revoked: false, cache: new Map(), withdrawal: input.withdrawal ?? createWithdrawal() };
}
/** A revoked, closed or expired lease is terminal on every surface, and discloses nothing (GC:285). */
const leaseHeld = (managed: ManagedHandle, stage: LeaseStage): boolean => {
  if (managed.revoked) return false;
  try { checkLease(managed.handle, stage); return true; } catch (error) {
    if (error instanceof LeaseError && TERMINAL.test(error.code)) return false;
    throw error;
  }
};
const withdrawn = (managed: ManagedHandle, support: Support): boolean =>
  managed.withdrawal.withdrawn.has(support.assertion_id) || managed.withdrawal.withdrawn.has(support.evidence_id);
const exclusion = (managed: ManagedHandle, support: Support | null, stage: LeaseStage): ManagedError | null =>
  !leaseHeld(managed, stage) ? "revoked" : support !== null && withdrawn(managed, support) ? "withdrawn" : null;
const base = (managed: ManagedHandle, path: ManagedPath): ManagedResult => ({ status: "ok", coverage: "complete",
  error: null, path, handle_id: managed.handle.handle_id, selected: [], evidence_id: null, cache_key: null,
  disclosed_bytes: "0", invalidate: [] });
const zero = (managed: ManagedHandle, path: ManagedPath, error: ManagedError): ManagedResult =>
  ({ ...base(managed, path), status: "error", coverage: "unknown", error, invalidate: managed.manifests });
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
/** A cached reuse, or an old pin's reuse: an excluded support's entry is dropped, not merely refused. */
export function reuse(managed: ManagedHandle, key: string, path: "cached" | "pin"): ManagedResult {
  const held = managed.cache.get(key) ?? refuse("unmaterialized", `no cache entry is held under ${String(key)}`);
  const result = guarded(managed, path, held, path === "cached" ? "cache" : "disclosure",
    () => ({ ...base(managed, path), evidence_id: held.evidence_id, cache_key: key, disclosed_bytes: held.byte_length }));
  if (result.status === "error") managed.cache.delete(key);
  return result;
}
/** Withdraw one support: terminal for every pin of the scope, and it names the manifests to invalidate. A
 * held entry stays until its next reuse, which reports the withdrawal and then drops it. */
export function withdraw(managed: ManagedHandle, support: string): readonly string[] {
  if (!text(support)) refuse("bad-withdrawal", "a withdrawal names one assertion or evidence ID");
  managed.withdrawal.withdrawn.add(support);
  return managed.manifests;
}
/** Revoke the lease after candidate selection: terminal here, and gone from the authority that issued it. */
export function revokeLease(managed: ManagedHandle): void {
  managed.revoked = true;
  managed.handle.authority.leases.delete(managed.handle.lease.lease_id);
}
