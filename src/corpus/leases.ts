// Corpus pins and recovery (plan/11 C04; GC:242, GC:389): one checked handle per open, over C03's durable pointer. commands.ts stays unchanged on purpose: its verify and extract commands never open a pin or read through a port, so there is no checked-handle bypass there to close (the closure test in tests/corpus/leases.test.ts keeps it so).
import { randomUUID } from "node:crypto";
import { basename, dirname, resolve } from "node:path";
import { digestFor } from "./identity.js";
import { isCorpusDigest, isCorpusU64, readCorpusHead } from "../storage/corpus-head.js";
import { isCorpusHeadPath } from "../storage/publication-fence.js";
export const PIN_DOMAIN = "engram-corpus/pin/v1", CACHE_KEY_DOMAIN = "engram-corpus/cache-key/v1";
export type LeaseStage = "traversal" | "materialization" | "cache" | "bytes" | "disclosure";
export interface AuthorityCursor { readonly authority: string; readonly cursor: string }
/** The pinned values of GC:242 and the fence they were resolved at: one digest binds all ten of them. */
export interface CorpusPin {
  readonly release_id: string; readonly generation: string; readonly scope_ref: string; readonly purpose_ref: string; readonly field_view_digest: string; readonly valid_as_of_ms: string; readonly system_cursors: readonly AuthorityCursor[];
  readonly policy_digest: string; readonly scorer_digest: string; readonly frame_root: string }
/** The release-side reads the host injects, declaring the complete pin they serve: openPinned authenticates every declared pin field against the pin it derived, so no relabelled field serves another release's bytes (GC rule 3). */
export interface CorpusReadPort extends CorpusPin { hop(fromId: string, assertionId: string): { to_id: string; evidence_id: string } | null;
  alias(name: string): { canonical_id: string | null } | null; bytes(evidenceId: string): { offset: string; length: string; digest: string } | null }
export interface CorpusClock { now(): number }
export interface Lease { readonly lease_id: string; readonly release_id: string; readonly generation: string; readonly epoch: string; readonly expires_at_ms: number }
/** The live leases of one host: a lease cites the epoch that issued it, and a restart ends them all. */
export interface LeaseAuthority { epoch: string; readonly leases: Map<string, Lease> }
export interface OpenRequest { scope_ref: string; purpose_ref: string; field_view_digest: string; valid_as_of_ms: string; system_cursors: readonly AuthorityCursor[]; policy_digest: string; scorer_digest: string; frame_root: string }
export interface OpenInput { headPath: string; request: OpenRequest; port: CorpusReadPort; authority: LeaseAuthority; clock?: CorpusClock; ttlMs?: number }
export interface PinnedHandle { readonly handle_id: string; readonly pin: CorpusPin; lease: Lease; readonly authority: LeaseAuthority; readonly port: CorpusReadPort; readonly clock: CorpusClock; closed: boolean }
/** Every resolution carries the one checked handle that issued it and the fence that handle pinned. */
export interface HopResolution { readonly kind: "hop"; readonly handle_id: string; readonly release_id: string; readonly generation: string; readonly from_id: string; readonly assertion_id: string; readonly to_id: string; readonly evidence_id: string }
export interface AliasResolution { readonly kind: "alias"; readonly handle_id: string; readonly release_id: string; readonly generation: string; readonly alias: string; readonly canonical_id: string | null }
export interface ByteResolution { readonly kind: "bytes"; readonly handle_id: string; readonly release_id: string; readonly generation: string; readonly evidence_id: string; readonly byte_offset: string; readonly byte_length: string; readonly byte_digest: string }
export interface Disclosure { readonly kind: "disclosure"; readonly handle_id: string; readonly release_id: string; readonly generation: string; readonly evidence_id: string; readonly byte_length: string }
export class LeaseError extends Error { constructor(readonly code: string, detail: string) { super(`${detail} [${code}]`); this.name = "LeaseError"; } }
const refuse = (code: string, detail: string): never => { throw new LeaseError(`corpus-lease-${code}`, detail); };
const text = (v: unknown): v is string => typeof v === "string" && v.length > 0; const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isI64 = (v: unknown): v is string => typeof v === "string" && /^(0|-?[1-9][0-9]*)$/.test(v) && BigInt(v) >= -9223372036854775808n && BigInt(v) <= 9223372036854775807n; const isTtl = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;
/** The port methods bound at open, the clock, and the authoritative frozen lease captured at open (handle fields are mirrors; only these are read; the exposed lease is a separate frozen copy, never this one), each issued resolution's issuing handle and snapshot, and each authority's retired releases. */
interface HandleState { readonly hop: CorpusReadPort["hop"]; readonly alias: CorpusReadPort["alias"]; readonly bytes: CorpusReadPort["bytes"]; readonly clock: CorpusClock; readonly lease_id: string; readonly lease: Lease }
const handleState = new WeakMap<PinnedHandle, HandleState>(), issuedResolutions = new WeakMap<object, { readonly handle: PinnedHandle; readonly snapshot: Record<string, unknown> }>(), retiredReleases = new WeakMap<LeaseAuthority, Set<string>>();
const stateOf = (handle: PinnedHandle): HandleState => handleState.get(handle) ?? refuse("foreign", `checked handle ${handle.handle_id} was not issued by openPinned`);
const issue = <T extends object>(handle: PinnedHandle, resolution: T): T => { issuedResolutions.set(resolution, { handle, snapshot: Object.freeze({ ...resolution } as Record<string, unknown>) }); return resolution; };
/** A fresh authority: the epoch every lease of this host cites. A restart is the crash that ends its leases. */
export function openAuthority(): LeaseAuthority { return { epoch: randomUUID(), leases: new Map() }; } export function restartAuthority(authority: LeaseAuthority): void { authority.epoch = randomUUID(); authority.leases.clear(); }
/** The eight pinned values, checked closed, with the fence the pointer was read at: no other purpose or scope opens. */
function pinOf(headPath: string, request: OpenRequest, fence: { release_id: string; generation: string }): CorpusPin {
  const full = resolve(headPath); if (basename(dirname(full)) !== request.purpose_ref) refuse("purpose", `${full} is not the ${JSON.stringify(request.purpose_ref)} purpose head`);
  if (basename(dirname(dirname(full))) !== request.scope_ref) refuse("scope", `${full} is not the ${JSON.stringify(request.scope_ref)} scope head`);
  const { field_view_digest, policy_digest, scorer_digest, frame_root, valid_as_of_ms, system_cursors } = request;
  if (![field_view_digest, policy_digest, scorer_digest, frame_root].every(isCorpusDigest)) refuse("bad-request", "the field view, the policy, the scorer and the frame root are sha256 digests");
  if (!isI64(valid_as_of_ms)) refuse("bad-request", `valid_as_of_ms ${JSON.stringify(valid_as_of_ms)} is not a canonical signed 64-bit instant`);
  if (!Array.isArray(system_cursors) || system_cursors.length === 0) refuse("bad-request", "a pin needs at least one per-authority system cursor");
  const seen = new Set<string>(); const cursors = system_cursors.map((raw): AuthorityCursor => {
    if (!record(raw) || Object.keys(raw).length !== 2 || !text(raw["authority"]) || !isCorpusU64(raw["cursor"])) refuse("bad-request", "each pinned cursor is exactly {authority, cursor} in canonical form");
    if (seen.has(raw["authority"] as string)) refuse("duplicate-authority", `authority ${String(raw["authority"])} is pinned twice`);
    seen.add(raw["authority"] as string); return { authority: raw["authority"] as string, cursor: raw["cursor"] as string };
  });
  return { release_id: fence.release_id, generation: fence.generation, scope_ref: request.scope_ref, purpose_ref: request.purpose_ref,
    field_view_digest, valid_as_of_ms, system_cursors: cursors, policy_digest, scorer_digest, frame_root };
}
const sameCompletePin = (port: CorpusReadPort, pin: CorpusPin): boolean => port.release_id === pin.release_id && port.generation === pin.generation && port.scope_ref === pin.scope_ref && port.purpose_ref === pin.purpose_ref && port.field_view_digest === pin.field_view_digest && port.valid_as_of_ms === pin.valid_as_of_ms && port.policy_digest === pin.policy_digest && port.scorer_digest === pin.scorer_digest && port.frame_root === pin.frame_root && Array.isArray(port.system_cursors) && port.system_cursors.length === pin.system_cursors.length && port.system_cursors.every((cursor, index) => { const wanted = pin.system_cursors[index]; return record(cursor) && Object.keys(cursor).length === 2 && cursor["authority"] === wanted?.authority && cursor["cursor"] === wanted?.cursor; });
/** Resolve the durable pointer once and pin it: one checked handle per pin, leased by the authority that issued it. */
export function openPinned(input: OpenInput): PinnedHandle {
  const ttlMs = input.ttlMs ?? 300_000, clock = input.clock ?? { now: () => Date.now() };
  if (!isTtl(ttlMs)) refuse("ttl", `ttlMs ${String(ttlMs)} must be a positive safe integer`); if (!record(input.request)) refuse("bad-request", "an open needs its eight pinned values");
  if (!isCorpusHeadPath(input.headPath ?? "")) refuse("path", `${String(input.headPath)} is not a corpus head path, so no pointer is read`);
  const headPath = resolve(input.headPath); const head = readCorpusHead(headPath) ?? refuse("absent", `${headPath} holds no published head to pin`);
  const pin = pinOf(headPath, input.request, head); pin.system_cursors.forEach((cursor) => Object.freeze(cursor)); Object.freeze(pin.system_cursors); Object.freeze(pin);
  if (!record(input.port) || !sameCompletePin(input.port, pin) || typeof input.port.hop !== "function" || typeof input.port.alias !== "function" || typeof input.port.bytes !== "function") refuse("port", `the read port of ${JSON.stringify(input.port?.release_id)} does not declare the complete pinned ${pin.release_id}@${pin.generation} (${pin.scope_ref}/${pin.purpose_ref})`);
  if (retiredReleases.get(input.authority)?.has(pin.release_id)) refuse("retired", `${pin.release_id} storage is retired, so it is not an eligible pin`);
  const lease: Lease = Object.freeze({ lease_id: randomUUID(), release_id: pin.release_id, generation: pin.generation, epoch: input.authority.epoch, expires_at_ms: clock.now() + ttlMs }); input.authority.leases.set(lease.lease_id, lease);
  const handle: PinnedHandle = { handle_id: digestFor(PIN_DOMAIN, pin), pin, lease: Object.freeze({ ...lease }), authority: input.authority, port: input.port, clock, closed: false };
  handleState.set(handle, { hop: input.port.hop.bind(input.port), alias: input.port.alias.bind(input.port), bytes: input.port.bytes.bind(input.port), clock, lease_id: lease.lease_id, lease }); return handle;
}
/** The handle still belongs to a live authority, and to the fence its own lease binds: the stored lease must still be field for field the frozen lease captured at open, and that captured lease is the only expiry that counts. */
function live(handle: PinnedHandle): Lease {
  if (handle.closed) refuse("closed", `checked handle ${handle.handle_id} is closed`); const state = stateOf(handle);
  if (handle.lease.lease_id !== state.lease_id) refuse("authority", `checked handle ${handle.handle_id} does not cite the lease it was issued`);
  const held = handle.authority.leases.get(state.lease_id) ?? refuse("authority", `checked handle ${handle.handle_id} was issued by an authority that is gone`);
  if (held.lease_id !== state.lease.lease_id || held.release_id !== state.lease.release_id || held.generation !== state.lease.generation || held.epoch !== state.lease.epoch || held.expires_at_ms !== state.lease.expires_at_ms || handle.authority.epoch !== state.lease.epoch) refuse("authority", `the stored lease of checked handle ${handle.handle_id} was substituted`);
  if (held.release_id !== handle.pin.release_id || held.generation !== handle.pin.generation) refuse("binding", `lease ${held.lease_id} does not bind the fence of handle ${handle.handle_id}`); return state.lease;
}
/** The terminal/authority check of GC:242, before every stage; the clock is the one thing that withdraws a live lease. */
export function checkLease(handle: PinnedHandle, stage: LeaseStage): void {
  const held = live(handle);
  if (stateOf(handle).clock.now() > held.expires_at_ms) refuse("expired", `${stage} refused: lease ${held.lease_id} of ${held.release_id} expired at ${held.expires_at_ms}`);
}
/** A resolution is usable only by the one checked handle that issued it, at the fence that handle pinned. */
const bound = (handle: PinnedHandle, resolution: { handle_id: string; release_id: string; generation: string }): void => {
  if (!record(resolution) || resolution.handle_id !== handle.handle_id) refuse("foreign", "a resolution of another checked handle is refused");
  if (resolution.release_id !== handle.pin.release_id || resolution.generation !== handle.pin.generation) refuse("binding", `a ${resolution.release_id}@${resolution.generation} resolution is not bound to ${handle.pin.release_id}@${handle.pin.generation}`);
};
/** Provenance beyond the three reproducible identifiers: the object must be one this very handle issued (two opens of one pin share a handle_id, so the issuing handle object is recorded), field for field as issued. */
const proven = (handle: PinnedHandle, resolution: { handle_id: string; release_id: string; generation: string }): void => { bound(handle, resolution);
  const issued = issuedResolutions.get(resolution) ?? refuse("binding", "a resolution this checked handle did not issue is refused"); if (issued.handle !== handle) refuse("binding", "a resolution another checked handle issued is refused");
  const snapshot = issued.snapshot; if (Object.keys(resolution).length !== Object.keys(snapshot).length || Object.entries(snapshot).some(([key, value]) => (resolution as Record<string, unknown>)[key] !== value)) refuse("binding", "a resolution field was substituted after this handle issued it"); };
const fenceOf = (handle: PinnedHandle) => ({ handle_id: handle.handle_id, release_id: handle.pin.release_id, generation: handle.pin.generation });

/** One traversal hop of the pinned release, bound to the handle. */
export function hop(handle: PinnedHandle, fromId: string, assertionId: string): HopResolution {
  checkLease(handle, "traversal"); if (!text(fromId) || !text(assertionId)) refuse("bad-request", "a hop needs a source ID and an assertion ID");
  const found = stateOf(handle).hop(fromId, assertionId) ?? refuse("unresolved", `${fromId} carries no ${assertionId} hop in ${handle.pin.release_id}`);
  return issue(handle, { kind: "hop", ...fenceOf(handle), from_id: fromId, assertion_id: assertionId, to_id: found.to_id, evidence_id: found.evidence_id });
}
/** One alias resolution of the pinned release: an unlinked alias resolves to a null canonical ID, never to a guess. */
export function alias(handle: PinnedHandle, name: string): AliasResolution {
  checkLease(handle, "materialization"); if (!text(name)) refuse("bad-request", "an alias resolution needs a name");
  const found = stateOf(handle).alias(name) ?? refuse("unresolved", `${name} is not an alias of ${handle.pin.release_id}`);
  return issue(handle, { kind: "alias", ...fenceOf(handle), alias: name, canonical_id: found.canonical_id });
}
/** A dependent cache key carries the whole pin, its fence included, so no entry survives a different view. */
export function cacheKey(handle: PinnedHandle, key: string): string {
  checkLease(handle, "cache");
  if (!text(key)) refuse("bad-request", "a dependent cache key needs a name");
  return digestFor(CACHE_KEY_DOMAIN, [handle.handle_id, key]);
}
/** The permitted byte view of one hop's evidence, resolved under the handle: the hop is re-resolved, so substituted evidence never reaches the bytes. */
export function resolveBytes(handle: PinnedHandle, resolution: HopResolution): ByteResolution {
  checkLease(handle, "bytes"); proven(handle, resolution);
  const port = stateOf(handle);
  const again = port.hop(resolution.from_id, resolution.assertion_id) ?? refuse("binding", `hop ${resolution.assertion_id} of ${resolution.from_id} no longer resolves in ${handle.pin.release_id}`);
  if (again.to_id !== resolution.to_id || again.evidence_id !== resolution.evidence_id) refuse("binding", `evidence ${resolution.evidence_id} is not the evidence hop ${resolution.assertion_id} resolved under this handle`);
  const found = port.bytes(resolution.evidence_id) ?? refuse("unresolved", `evidence ${resolution.evidence_id} has no permitted bytes`); if (!text(found.offset) || !text(found.length) || !text(found.digest)) refuse("unresolved", `evidence ${resolution.evidence_id} has no well-formed permitted bytes`);
  return issue(handle, { kind: "bytes", ...fenceOf(handle), evidence_id: resolution.evidence_id, byte_offset: found.offset, byte_length: found.length, byte_digest: found.digest });
}
/** Final disclosure: the last authority check before any byte count leaves the handle (GC:242, C05's predicate); a byte resolution's digest is re-verified against the port. */
export function disclose(handle: PinnedHandle, resolution: HopResolution | ByteResolution): Disclosure {
  checkLease(handle, "disclosure"); proven(handle, resolution);
  const port = stateOf(handle); const again = resolution.kind === "hop" ? port.hop(resolution.from_id, resolution.assertion_id) : null;
  if (resolution.kind === "hop" && (again === null || again.to_id !== resolution.to_id || again.evidence_id !== resolution.evidence_id)) refuse("binding", `evidence ${resolution.evidence_id} is not the evidence this handle resolved`);
  const found = port.bytes(resolution.evidence_id) ?? refuse("unresolved", `evidence ${resolution.evidence_id} discloses nothing`); if (!text(found.length)) refuse("unresolved", `evidence ${resolution.evidence_id} discloses no well-formed byte length`);
  if (resolution.kind === "bytes" && (found.offset !== resolution.byte_offset || found.length !== resolution.byte_length || found.digest !== resolution.byte_digest)) refuse("binding", `bytes of ${resolution.evidence_id} no longer match the resolved digest ${resolution.byte_digest}`);
  return { kind: "disclosure", ...fenceOf(handle), evidence_id: resolution.evidence_id, byte_length: found.length };
}
/** Renew for a further TTL: the same pin, a new lease, and never a resurrection by a dead authority. */
export function renewLease(handle: PinnedHandle, ttlMs: number): Lease {
  const held = live(handle); const state = stateOf(handle);
  if (!isTtl(ttlMs)) refuse("ttl", `ttlMs ${String(ttlMs)} must be a positive safe integer`);
  const renewed: Lease = Object.freeze({ ...held, lease_id: randomUUID(), expires_at_ms: state.clock.now() + ttlMs });
  handle.authority.leases.delete(held.lease_id); handle.authority.leases.set(renewed.lease_id, renewed);
  handle.lease = Object.freeze({ ...renewed }); handleState.set(handle, { ...state, lease_id: renewed.lease_id, lease: renewed }); return handle.lease;
}
/** Drop the handle: from here it resolves nothing, whatever its pin said. */
export function close(handle: PinnedHandle): void { handle.closed = true; const state = handleState.get(handle); if (state) handle.authority.leases.delete(state.lease_id); }
/** Storage is retired only after eligible leases drain: a live lease of the release refuses the retirement, and a retired release is never an eligible pin again on this authority. */
export function retireRelease(authority: LeaseAuthority, releaseId: string): void {
  const held = [...authority.leases.values()].filter((lease) => lease.release_id === releaseId).length;
  if (held > 0) refuse("live", `${releaseId} still holds ${held} eligible lease(s), so its storage is not retired yet`);
  const retired = retiredReleases.get(authority) ?? new Set<string>(); retired.add(releaseId); retiredReleases.set(authority, retired);
}
