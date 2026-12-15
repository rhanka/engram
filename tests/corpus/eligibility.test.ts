// C05 terminal exclusion (plan/11 C05; GC:242, GC:285, GC:289, GC:390): the lease is revoked after candidate
// selection, and a withdrawn support is excluded from the fresh resolution, the cached reuse and the old pin
// alike — zero selections and zero disclosed bytes on each. A revocable live input opens only under GraphLM's
// recorded dependent-state invalidation acknowledgment, and every refusal is a closed typed result that no
// caller receives as a throw. Each case opens its own scope: the terminal ledger belongs to the scope, so a
// withdrawal made here is shared by every resolver of the scope and by none of another.
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { cacheKey, close, hop, openAuthority, openPinned, resolveBytes, type CorpusClock, type CorpusReadPort,
  type HopResolution, type PinnedHandle } from "../../src/corpus/leases.js";
import { publish, type CorpusHead } from "../../src/corpus/publish.js";
import { corpusHeadPath, readCorpusHead } from "../../src/storage/corpus-head.js";
import { ACK_AUTHORITY, ACK_DOMAIN, ACK_SCHEMA, discloseManaged, materialize, openManaged, reuse, revokeLease,
  scopeLedger, selectCandidates, withdraw, type ManagedHandle, type ManagedResult, type OpenManaged, type OpenResult,
  type WithdrawResult } from "../../src/corpus/eligibility.js";

const REPO = process.cwd();
const sha = (bytes: string | Buffer): string => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const digest = (seed: string): string => sha(seed);
/** Independently recompute D(domain, body) the way identity.ts:5 defines it. */
const canonicalDigest = (domain: string, body: unknown): string =>
  sha(Buffer.from(`${domain}${String.fromCharCode(0)}${canonicalBytes(body)}`, "utf8"));
const RELEASE_A = digest("release-a"), RELEASE_B = digest("release-b");
const LOGICAL_A = digest("logical-a"), LOGICAL_B = digest("logical-b");
const ASSERT_CALLS = digest("assertion-calls"), ASSERT_USES = digest("assertion-uses");
const head = (release_id: string, generation: string): CorpusHead => ({ release_id, generation });
/** The dependent manifests GraphLM acknowledges it will invalidate for this input. */
const DEPENDENTS = [digest("manifest-1"), digest("manifest-2")].sort();

const scratch: string[] = [];
afterEach(() => { while (scratch.length > 0) rmSync(scratch.pop() as string, { recursive: true, force: true }); });

function workdir(): string {
  mkdirSync(join(REPO, ".tmp"), { recursive: true });
  const dir = mkdtempSync(join(REPO, ".tmp", "c05-eligibility-"));
  scratch.push(dir);
  return dir;
}

function stagedManifest(root: string, name: string, releaseId: string, logical: string, scope: string): string {
  const dir = join(root, "releases", name);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "manifest.json");
  writeFileSync(path, `${JSON.stringify({ producer: "@sentropic/engram", release_label: name, release_id: releaseId,
    body: { schema: "engram_corpus_release_v1", scope_ref: scope, purpose_ref: "pilot", logical_state_digest: logical } })}\n`);
  return path;
}
const seed = (root: string, scope: string) => ({ a: stagedManifest(root, "a", RELEASE_A, LOGICAL_A, scope),
  b: stagedManifest(root, "b", RELEASE_B, LOGICAL_B, scope) });
const headsOf = (root: string, scope: string): string => corpusHeadPath(root, scope, "pilot");

/** One release answers two independent supports: withdrawing one leaves the other resolvable. */
function port(tag: "a" | "b"): CorpusReadPort {
  const hops: Record<string, { to_id: string; evidence_id: string }> = {
    [ASSERT_CALLS]: { to_id: "dispatch", evidence_id: `ev-${tag}-calls` },
    [ASSERT_USES]: { to_id: "route", evidence_id: `ev-${tag}-uses` },
  };
  const lengths: Record<string, string> = { [`ev-${tag}-calls`]: "12", [`ev-${tag}-uses`]: "7" };
  return {
    hop: (from, assertion) => from === "entry" ? hops[assertion] ?? null : null,
    alias: (name) => name === "backend" ? { canonical_id: `${tag}:dispatch` } : null,
    bytes: (evidenceId) => {
      const length = lengths[evidenceId];
      if (length === undefined) return null;
      return { offset: "0", length, digest: digest(`bytes-${evidenceId}`) };
    },
  };
}

interface TestClock extends CorpusClock { ms: number }
const clockFrom = (ms: number): TestClock => { const clock: TestClock = { ms, now: () => clock.ms }; return clock; };

const request = (scope: string) => ({
  scope_ref: scope, purpose_ref: "pilot", field_view_digest: digest("field-view"),
  valid_as_of_ms: "1700000000000", system_cursors: [{ authority: "git", cursor: "7" }],
  policy_digest: digest("policy"), scorer_digest: digest("scorer"), frame_root: digest("frame"),
});
function openOn(headPath: string, tag: "a" | "b", clock: TestClock, scope: string): PinnedHandle {
  const head = readCorpusHead(headPath); // the C04 read port declares the complete pin it serves
  return openPinned({ headPath, request: request(scope), port: { ...port(tag), ...request(scope), release_id: head?.release_id, generation: head?.generation } as CorpusReadPort, authority: openAuthority(), clock, ttlMs: 60_000 });
}
/** Every refusal is a value: the caller reads a code and a detail, and nothing is thrown at it. */
const opened = (input: OpenManaged): ManagedHandle => {
  const result = openManaged(input);
  if (result.status !== "open") throw new Error(`unexpected refusal: ${result.code}: ${result.detail}`);
  return result.managed;
};
function refused(result: OpenResult | WithdrawResult, code: string): void {
  expect(result.status, JSON.stringify(result)).toBe("refused");
  if (result.status !== "refused") return;
  expect(result.code).toBe(`corpus-eligibility-${code}`);
  expect(result.detail.length).toBeGreaterThan(0);
}
/** The closed acknowledgment body GraphLM records, before it is sealed with its receipt. */
const ackBody = (scope: string, over: Record<string, unknown> = {}) => ({ schema: ACK_SCHEMA,
  authority: ACK_AUTHORITY, scope_ref: scope, purpose_ref: "pilot", dependent_manifests: [...DEPENDENTS], ...over });
const sealed = (body: unknown) => ({ body, receipt_digest: canonicalDigest(ACK_DOMAIN, body) });
/** GraphLM's recorded acknowledgment of one pin: pin_ref is the very digest that names the handle. */
const acknowledgment = (scope: string, pinRef: string, over: Record<string, unknown> = {}) =>
  sealed(ackBody(scope, { pin_ref: pinRef, ...over }));
const revocable = (handle: PinnedHandle, over: Record<string, unknown> = {}) => ({ revocable: true,
  acknowledgment: acknowledgment(handle.pin.scope_ref, handle.handle_id, over) });
const candidates = (handle: PinnedHandle): [HopResolution, HopResolution] =>
  [hop(handle, "entry", ASSERT_CALLS), hop(handle, "entry", ASSERT_USES)];

describe("C05 terminal exclusion", () => {
  it("revokes the lease after candidate selection and discloses no byte of the selection afterwards", async () => {
    const root = workdir(), scope = "graphlm-c05-revoke", { a } = seed(root, scope), heads = headsOf(root, scope);
    await publish(a, null, "op-a1", { headsRoot: root });
    const handle = openOn(heads, "a", clockFrom(0), scope);
    const managed = opened({ handle, binding: revocable(handle) });
    const [calls, uses] = candidates(handle);
    // Selection happens first: both supports are eligible, and selection itself discloses no byte.
    const selection = selectCandidates(managed, [calls, uses]);
    expect(selection).toEqual({ status: "ok", coverage: "complete", error: null, path: "select",
      handle_id: handle.handle_id, selected: [ASSERT_CALLS, ASSERT_USES], evidence_id: null, cache_key: null,
      disclosed_bytes: "0", invalidate: [] });
    const cached = materialize(managed, calls);
    expect(cached).toMatchObject({ status: "ok", disclosed_bytes: "12", evidence_id: "ev-a-calls" });
    // Then the lease is revoked: terminal for this resolver, and gone from the C04 authority that issued it.
    const lease_id = handle.lease.lease_id;
    revokeLease(managed);
    expect(handle.authority.leases.has(lease_id)).toBe(false);
    let leaseFailure: unknown;
    try { resolveBytes(handle, calls); } catch (error) { leaseFailure = error; }
    expect(leaseFailure).toMatchObject({ code: "corpus-lease-authority" });
    // Every later surface is an error of the GC:285 shape: zero selections, zero disclosed bytes.
    const surfaces: [string, ManagedResult][] = [
      ["select", selectCandidates(managed, [calls, uses])],
      ["fresh", materialize(managed, uses)],
      ["fresh", discloseManaged(managed, calls)],
      ["cached", reuse(managed, cached.cache_key as string, "cached")],
    ];
    for (const [path, result] of surfaces) {
      expect(result, path).toEqual({ status: "error", coverage: "unknown", error: "revoked", path,
        handle_id: handle.handle_id, selected: [], evidence_id: null, cache_key: null, disclosed_bytes: "0",
        invalidate: DEPENDENTS });
    }
    // The cached read repeats as the same closed zero-byte refusal, never as a throw about a missing entry.
    expect(reuse(managed, cached.cache_key as string, "cached")).toEqual({ status: "error", coverage: "unknown",
      error: "revoked", path: "cached", handle_id: handle.handle_id, selected: [], evidence_id: null,
      cache_key: null, disclosed_bytes: "0", invalidate: DEPENDENTS });
    // A lease that dies under the resolver, here through C04's own close, is terminal on the same shapes.
    const doomed = openOn(heads, "a", clockFrom(0), scope);
    const dying = opened({ handle: doomed, binding: revocable(doomed) });
    const [doomedCalls] = candidates(doomed);
    const doomedCache = materialize(dying, doomedCalls);
    close(doomed);
    expect(materialize(dying, doomedCalls)).toMatchObject({ status: "error", error: "revoked",
      disclosed_bytes: "0", selected: [] });
    expect(reuse(dying, doomedCache.cache_key as string, "cached")).toMatchObject({ status: "error",
      error: "revoked", disclosed_bytes: "0", selected: [] });
  });

  it("discloses zero withdrawn bytes on the fresh path, and keeps the independent support", async () => {
    const root = workdir(), scope = "graphlm-c05-fresh", { a } = seed(root, scope), heads = headsOf(root, scope);
    await publish(a, null, "op-a1", { headsRoot: root });
    const handle = openOn(heads, "a", clockFrom(0), scope);
    const managed = opened({ handle, binding: revocable(handle) });
    const [calls, uses] = candidates(handle);
    expect(selectCandidates(managed, [calls, uses]).selected).toEqual([ASSERT_CALLS, ASSERT_USES]);
    // The withdrawal of one selected support names the dependent manifests to invalidate and rebuild.
    expect(withdraw(managed, ASSERT_CALLS)).toEqual({ status: "ok", invalidate: DEPENDENTS });
    expect(materialize(managed, calls)).toEqual({ status: "error", coverage: "unknown", error: "withdrawn",
      path: "fresh", handle_id: handle.handle_id, selected: [], evidence_id: null, cache_key: null,
      disclosed_bytes: "0", invalidate: DEPENDENTS });
    expect(discloseManaged(managed, calls)).toMatchObject({ status: "error", error: "withdrawn",
      disclosed_bytes: "0" });
    expect(materialize(managed, uses)).toMatchObject({ status: "ok", disclosed_bytes: "7",
      evidence_id: "ev-a-uses" });
    // A later selection is narrowed to the surviving support, and the withdrawal is idempotent.
    expect(selectCandidates(managed, [calls, uses]).selected).toEqual([ASSERT_USES]);
    expect(withdraw(managed, ASSERT_CALLS)).toEqual({ status: "ok", invalidate: DEPENDENTS });
    // The ledger excludes the support by either of its IDs, and a withdrawal names one.
    expect(withdraw(managed, "ev-a-uses")).toEqual({ status: "ok", invalidate: DEPENDENTS });
    expect(materialize(managed, uses)).toMatchObject({ status: "error", error: "withdrawn" });
    refused(withdraw(managed, ""), "bad-withdrawal");
  });

  it("discloses zero withdrawn bytes on the cached path, and drops the entry", async () => {
    const root = workdir(), scope = "graphlm-c05-cached", { a } = seed(root, scope), heads = headsOf(root, scope);
    await publish(a, null, "op-a1", { headsRoot: root });
    const handle = openOn(heads, "a", clockFrom(0), scope);
    const managed = opened({ handle, binding: revocable(handle) });
    const [calls] = candidates(handle);
    const cached = materialize(managed, calls);
    // The dependent cache key is C04's: it binds the checked handle, so no entry survives another pin.
    expect(cached.cache_key).toBe(cacheKey(handle, "ev-a-calls"));
    expect(reuse(managed, cached.cache_key as string, "cached")).toMatchObject({ status: "ok", path: "cached",
      evidence_id: "ev-a-calls", disclosed_bytes: "12" });
    withdraw(managed, ASSERT_CALLS);
    expect(reuse(managed, cached.cache_key as string, "cached")).toEqual({ status: "error", coverage: "unknown",
      error: "withdrawn", path: "cached", handle_id: handle.handle_id, selected: [], evidence_id: null,
      cache_key: null, disclosed_bytes: "0", invalidate: DEPENDENTS });
    // The entry is dropped, not merely refused: nothing is left to reuse, and an unknown key has no entry.
    expect(reuse(managed, cached.cache_key as string, "cached")).toEqual({ status: "error", coverage: "unknown",
      error: "unmaterialized", path: "cached", handle_id: handle.handle_id, selected: [], evidence_id: null,
      cache_key: null, disclosed_bytes: "0", invalidate: DEPENDENTS });
    expect(reuse(managed, cacheKey(handle, "never-materialized"), "pin")).toMatchObject({ status: "error",
      error: "unmaterialized", disclosed_bytes: "0", selected: [] });
  });

  it("discloses zero withdrawn bytes on the old pin while the other support stays resolvable", async () => {
    const root = workdir(), scope = "graphlm-c05-pin", { a, b } = seed(root, scope), heads = headsOf(root, scope);
    await publish(a, null, "op-a1", { headsRoot: root });
    const handle = openOn(heads, "a", clockFrom(0), scope);
    const managed = opened({ handle, binding: revocable(handle) });
    const [calls, uses] = candidates(handle);
    const cachedCalls = materialize(managed, calls), cachedUses = materialize(managed, uses);
    // A later release is published; this reader stays pinned on A@1, which is the old pin of GC:285.
    await publish(b, head(RELEASE_A, "1"), "op-b2", { headsRoot: root });
    expect(readCorpusHead(heads)).toMatchObject({ release_id: RELEASE_B, generation: "2" });
    expect(handle.pin).toMatchObject({ release_id: RELEASE_A, generation: "1" });
    // The withdrawal is made through a resolver of the newer release, never through the old pin's own.
    const newer = openOn(heads, "b", clockFrom(0), scope);
    const current = opened({ handle: newer, binding: revocable(newer) });
    expect(current.handle.handle_id).not.toBe(handle.handle_id);
    expect(withdraw(current, ASSERT_CALLS)).toEqual({ status: "ok", invalidate: DEPENDENTS });
    // The exclusion holds on the old pin even though its fence is unchanged and its lease is still live.
    expect(reuse(managed, cachedCalls.cache_key as string, "pin")).toEqual({ status: "error", coverage: "unknown",
      error: "withdrawn", path: "pin", handle_id: handle.handle_id, selected: [], evidence_id: null,
      cache_key: null, disclosed_bytes: "0", invalidate: DEPENDENTS });
    expect(reuse(managed, cachedUses.cache_key as string, "pin")).toMatchObject({ status: "ok", path: "pin",
      evidence_id: "ev-a-uses", disclosed_bytes: "7" });
    expect(handle.pin).toMatchObject({ release_id: RELEASE_A, generation: "1" });
  });

  it("requires GraphLM's acknowledgment of dependent-state invalidation for a revocable live input", async () => {
    const root = workdir(), scope = "graphlm-c05-ack", { a, b } = seed(root, scope), heads = headsOf(root, scope);
    await publish(a, null, "op-a1", { headsRoot: root });
    const handle = openOn(heads, "a", clockFrom(0), scope);
    // No recorded acknowledgment, no managed handoff of a revocable live input.
    refused(openManaged({ handle, binding: { revocable: true } }), "unacknowledged");
    refused(openManaged({ handle, binding: { revocable: true, acknowledgment: null } }), "unacknowledged");
    refused(openManaged({ handle, binding: { revocable: "yes" as unknown as boolean } }), "binding");
    const managed = opened({ handle, binding: revocable(handle) });
    expect(managed.manifests).toEqual(DEPENDENTS);
    // The record is closed, sealed, and scoped to the very pin it authorizes.
    refused(openManaged({ handle, binding: revocable(handle, { purpose_ref: "train" }) }), "acknowledgment");
    refused(openManaged({ handle, binding: revocable(handle, { scope_ref: "elsewhere" }) }), "acknowledgment");
    refused(openManaged({ handle, binding: revocable(handle, { dependent_manifests: [...DEPENDENTS].reverse() }) }), "acknowledgment");
    refused(openManaged({ handle, binding: revocable(handle, { dependent_manifests: [DEPENDENTS[0], DEPENDENTS[0]] }) }), "acknowledgment");
    refused(openManaged({ handle, binding: revocable(handle, { dependent_manifests: [] }) }), "acknowledgment");
    refused(openManaged({ handle, binding: revocable(handle, { dependent_manifests: ["not-a-digest"] }) }), "acknowledgment");
    refused(openManaged({ handle, binding: revocable(handle, { schema: "engram_corpus_ack_v0" }) }), "acknowledgment");
    refused(openManaged({ handle, binding: { revocable: true, acknowledgment: { body: (acknowledgment(scope, handle.handle_id) as { body: unknown }).body, receipt_digest: digest("nope") } } }), "acknowledgment");
    refused(openManaged({ handle, binding: { revocable: true, acknowledgment: (acknowledgment(scope, handle.handle_id) as { body: unknown }).body } }), "acknowledgment");
    // pin_ref is required: without it one acknowledgment would satisfy every pin of this scope and purpose.
    refused(openManaged({ handle, binding: { revocable: true, acknowledgment: sealed(ackBody(scope)) } }), "acknowledgment");
    refused(openManaged({ handle, binding: revocable(handle, { pin_ref: "not-a-digest" }) }), "acknowledgment");
    // A second pin of the same scope and purpose, minted by the same GraphLM: its acknowledgment opens nothing.
    await publish(b, head(RELEASE_A, "1"), "op-b2", { headsRoot: root });
    const other = openOn(heads, "b", clockFrom(0), scope);
    expect(other.pin).toMatchObject({ scope_ref: handle.pin.scope_ref, purpose_ref: handle.pin.purpose_ref });
    expect(other.handle_id).not.toBe(handle.handle_id);
    const crossed = openManaged({ handle, binding: { revocable: true, acknowledgment: acknowledgment(scope, other.handle_id) } });
    refused(crossed, "acknowledgment");
    // The refusal names both the pin it was minted for and the pin of this handle.
    expect(crossed.status === "refused" ? crossed.detail : "").toContain(other.handle_id);
    expect(crossed.status === "refused" ? crossed.detail : "").toContain(handle.handle_id);
    // A correct acknowledgment still opens, and still names the manifests to invalidate.
    expect(opened({ handle, binding: revocable(handle) }).manifests).toEqual(DEPENDENTS);
    // An owned, redistributable input is not revocable: no acknowledgment, and no invalidation set.
    const owned = opened({ handle, binding: { revocable: false } });
    expect(owned.manifests).toEqual([]);
    expect(withdraw(owned, ASSERT_CALLS)).toEqual({ status: "ok", invalidate: [] });
    expect(materialize(owned, candidates(handle)[0])).toMatchObject({ status: "error", error: "withdrawn",
      disclosed_bytes: "0", invalidate: [] });
    // The ledger belongs to the scope, so that withdrawal reaches every resolver of the scope.
    expect(materialize(managed, candidates(handle)[0])).toMatchObject({ status: "error", error: "withdrawn",
      disclosed_bytes: "0", invalidate: DEPENDENTS });
    // A closed handle opens no managed resolver at all.
    const dead = openOn(heads, "a", clockFrom(0), scope);
    dead.closed = true;
    refused(openManaged({ handle: dead, binding: revocable(dead) }), "closed");
  });
});

describe("C05 fix r1 — the review's counter-examples", () => {
  it("excludes a support withdrawn through another resolver of the same scope", async () => {
    const root = workdir(), scope = "graphlm-c05-shared", { a, b } = seed(root, scope), heads = headsOf(root, scope);
    await publish(a, null, "op-a1", { headsRoot: root });
    const older = opened({ handle: openOn(heads, "a", clockFrom(0), scope), binding: { revocable: false } });
    const [calls, uses] = candidates(older.handle);
    const cachedCalls = materialize(older, calls);
    expect(cachedCalls).toMatchObject({ status: "ok", disclosed_bytes: "12" });
    // A second release is published and its own resolver is opened on the very same scope and purpose.
    await publish(b, head(RELEASE_A, "1"), "op-b2", { headsRoot: root });
    const newer = openOn(heads, "b", clockFrom(0), scope);
    const current = opened({ handle: newer, binding: revocable(newer) });
    // The withdrawal is made through release B's resolver; the old resolver is told nothing.
    expect(withdraw(current, ASSERT_CALLS)).toEqual({ status: "ok", invalidate: DEPENDENTS });
    // The old resolver of the same scope discloses none of the withdrawn support on any path.
    expect(reuse(older, cachedCalls.cache_key as string, "pin")).toEqual({ status: "error", coverage: "unknown",
      error: "withdrawn", path: "pin", handle_id: older.handle.handle_id, selected: [], evidence_id: null,
      cache_key: null, disclosed_bytes: "0", invalidate: [] });
    expect(materialize(older, calls)).toMatchObject({ status: "error", error: "withdrawn", disclosed_bytes: "0",
      selected: [] });
    expect(selectCandidates(older, [calls, uses]).selected).toEqual([ASSERT_USES]);
    // The independent support of the old resolver still resolves in full.
    expect(materialize(older, uses)).toMatchObject({ status: "ok", disclosed_bytes: "7", evidence_id: "ev-a-uses" });
  });

  it("answers every refusal as a closed typed result, never a throw", async () => {
    const root = workdir(), scope = "graphlm-c05-refusals", { a } = seed(root, scope), heads = headsOf(root, scope);
    await publish(a, null, "op-a1", { headsRoot: root });
    const handle = openOn(heads, "a", clockFrom(0), scope);
    // An absent acknowledgment, an unsealed body and a non-boolean binding are values a caller can read.
    refused(openManaged({ handle, binding: { revocable: true } }), "unacknowledged");
    refused(openManaged({ handle, binding: { revocable: true, acknowledgment: (acknowledgment(scope, handle.handle_id) as { body: unknown }).body } }), "acknowledgment");
    refused(openManaged({ handle, binding: { revocable: 1 as unknown as boolean } }), "binding");
    const managed = opened({ handle, binding: revocable(handle) });
    const [calls] = candidates(handle);
    // A key with no held entry is the GC:285 zero shape, not a throw about the missing entry.
    expect(reuse(managed, cacheKey(handle, "never-materialized"), "cached")).toEqual({ status: "error",
      coverage: "unknown", error: "unmaterialized", path: "cached", handle_id: handle.handle_id, selected: [],
      evidence_id: null, cache_key: null, disclosed_bytes: "0", invalidate: DEPENDENTS });
    // Repeating a cached read after the terminal eviction is the same closed, zero-byte refusal.
    const cached = materialize(managed, calls);
    withdraw(managed, ASSERT_CALLS);
    expect(reuse(managed, cached.cache_key as string, "cached")).toEqual({ status: "error", coverage: "unknown",
      error: "withdrawn", path: "cached", handle_id: handle.handle_id, selected: [], evidence_id: null,
      cache_key: null, disclosed_bytes: "0", invalidate: DEPENDENTS });
    expect(reuse(managed, cached.cache_key as string, "cached")).toEqual({ status: "error", coverage: "unknown",
      error: "unmaterialized", path: "cached", handle_id: handle.handle_id, selected: [], evidence_id: null,
      cache_key: null, disclosed_bytes: "0", invalidate: DEPENDENTS });
    // A withdrawal that names nothing is refused as a value too.
    refused(withdraw(managed, ""), "bad-withdrawal");
  });

  it("refuses an acknowledgment recorded by another authority", async () => {
    const root = workdir(), scope = "graphlm-c05-authority", { a } = seed(root, scope), heads = headsOf(root, scope);
    await publish(a, null, "op-a1", { headsRoot: root });
    const handle = openOn(heads, "a", clockFrom(0), scope);
    // The reviewer's counter-example: a foreign authority name under a correctly recomputed receipt digest.
    const foreign = revocable(handle, { authority: "OtherAuthority" });
    expect(canonicalDigest(ACK_DOMAIN, foreign.acknowledgment.body)).toBe(foreign.acknowledgment.receipt_digest);
    refused(openManaged({ handle, binding: foreign }), "acknowledgment");
    // Digest integrity establishes no provenance: neither case nor a padded name is GraphLM's authority.
    refused(openManaged({ handle, binding: revocable(handle, { authority: "GraphLM" }) }), "acknowledgment");
    refused(openManaged({ handle, binding: revocable(handle, { authority: `${ACK_AUTHORITY} ` }) }), "acknowledgment");
    // The refusal names the authority it read and the one the contract records.
    const outcome = openManaged({ handle, binding: foreign });
    const detail = outcome.status === "refused" ? outcome.detail : "";
    expect(detail).toContain("OtherAuthority");
    expect(detail).toContain(ACK_AUTHORITY);
    // GraphLM's own acknowledgment still opens the input.
    expect(opened({ handle, binding: revocable(handle) }).manifests).toEqual(DEPENDENTS);
  });

  it("snapshots the acknowledged dependent manifests at admission", async () => {
    const root = workdir(), scope = "graphlm-c05-snapshot", { a } = seed(root, scope), heads = headsOf(root, scope);
    await publish(a, null, "op-a1", { headsRoot: root });
    const handle = openOn(heads, "a", clockFrom(0), scope);
    const binding = revocable(handle);
    const managed = opened({ handle, binding });
    // A caller clearing the validated array after admission does not remove a required invalidation.
    (binding.acknowledgment.body as { dependent_manifests: string[] }).dependent_manifests.length = 0;
    expect(managed.manifests).toEqual(DEPENDENTS);
    const [calls] = candidates(handle);
    expect(withdraw(managed, ASSERT_CALLS)).toEqual({ status: "ok", invalidate: DEPENDENTS });
    expect(materialize(managed, calls)).toEqual({ status: "error", coverage: "unknown", error: "withdrawn",
      path: "fresh", handle_id: handle.handle_id, selected: [], evidence_id: null, cache_key: null,
      disclosed_bytes: "0", invalidate: DEPENDENTS });
  });

  it("rejects extra envelope and body properties of an acknowledgment", async () => {
    const root = workdir(), scope = "graphlm-c05-closure", { a } = seed(root, scope), heads = headsOf(root, scope);
    await publish(a, null, "op-a1", { headsRoot: root });
    const handle = openOn(heads, "a", clockFrom(0), scope);
    const envelope = acknowledgment(scope, handle.handle_id);
    // One extra envelope property, with the receipt digest left valid, opens nothing.
    refused(openManaged({ handle, binding: { revocable: true, acknowledgment: { ...envelope, note: "extra" } } }), "acknowledgment");
    // One extra body property, sealed over the widened body, opens nothing either.
    refused(openManaged({ handle, binding: { revocable: true,
      acknowledgment: sealed(ackBody(scope, { pin_ref: handle.handle_id, note: "extra" })) } }), "acknowledgment");
    // The unsealed body alone, and a body under a stale digest, are both refused.
    refused(openManaged({ handle, binding: { revocable: true, acknowledgment: { body: envelope.body, receipt_digest: digest("stale") } } }), "acknowledgment");
    // The closed record itself still opens.
    expect(openManaged({ handle, binding: revocable(handle) })).toMatchObject({ status: "open" });
  });
});

describe("C05 fix r2 — the review's counter-examples", () => {
  it("keeps a terminal withdrawal terminal against every exposed ledger", async () => {
    const root = workdir(), scope = "graphlm-c05-irreversible", { a } = seed(root, scope), heads = headsOf(root, scope);
    await publish(a, null, "op-a1", { headsRoot: root });
    const handle = openOn(heads, "a", clockFrom(0), scope);
    const managed = opened({ handle, binding: revocable(handle) });
    const [calls, uses] = candidates(handle);
    expect(withdraw(managed, ASSERT_CALLS)).toEqual({ status: "ok", invalidate: DEPENDENTS });
    // The reviewer's attack: clear the shared set through either exposure that used to publish it.
    const exposed = scopeLedger(scope) as unknown as { withdrawn?: Set<string>; clear?: () => void };
    expect(exposed.withdrawn).toBeUndefined();
    expect(exposed.clear).toBeUndefined();
    exposed.withdrawn?.clear();
    exposed.clear?.();
    const held = managed.withdrawal as unknown as { withdrawn?: Set<string>; clear?: () => void };
    expect(held.withdrawn).toBeUndefined();
    expect(held.clear).toBeUndefined();
    held.withdrawn?.clear();
    held.clear?.();
    // Only the withdrawal and membership operations are exposed, and both report the withdrawal.
    expect(managed.withdrawal.has(ASSERT_CALLS)).toBe(true);
    expect(scopeLedger(scope).has(ASSERT_CALLS)).toBe(true);
    // Replacing the exposed withdrawal object on the resolver changes nothing either.
    (managed as unknown as { withdrawal: unknown }).withdrawal = { has: () => false, withdraw: () => undefined };
    expect(materialize(managed, calls)).toEqual({ status: "error", coverage: "unknown", error: "withdrawn",
      path: "fresh", handle_id: handle.handle_id, selected: [], evidence_id: null, cache_key: null,
      disclosed_bytes: "0", invalidate: DEPENDENTS });
    expect(selectCandidates(managed, [calls, uses]).selected).toEqual([ASSERT_USES]);
  });

  it("rejects symbol and non-enumerable acknowledgment properties", async () => {
    const root = workdir(), scope = "graphlm-c05-ownkeys", { a } = seed(root, scope), heads = headsOf(root, scope);
    await publish(a, null, "op-a1", { headsRoot: root });
    const handle = openOn(heads, "a", clockFrom(0), scope);
    const envelope = acknowledgment(scope, handle.handle_id) as { body: Record<string, unknown>; receipt_digest: string };
    // Object.keys reads neither symbol nor non-enumerable keys: both widenings must still refuse.
    refused(openManaged({ handle, binding: { revocable: true,
      acknowledgment: { ...envelope, [Symbol("note")]: "extra" } } }), "acknowledgment");
    const hiddenEnvelope = { ...envelope };
    Object.defineProperty(hiddenEnvelope, "note", { value: "extra", enumerable: false });
    refused(openManaged({ handle, binding: { revocable: true, acknowledgment: hiddenEnvelope } }), "acknowledgment");
    // The same widenings of the sealed body, added after sealing so the receipt stays the closed body's.
    const symbolBody = acknowledgment(scope, handle.handle_id) as { body: Record<string, unknown>; receipt_digest: string };
    Object.assign(symbolBody.body, { [Symbol("note")]: "extra" });
    refused(openManaged({ handle, binding: { revocable: true, acknowledgment: symbolBody } }), "acknowledgment");
    const hiddenBody = acknowledgment(scope, handle.handle_id) as { body: Record<string, unknown>; receipt_digest: string };
    Object.defineProperty(hiddenBody.body, "note", { value: "extra", enumerable: false });
    refused(openManaged({ handle, binding: { revocable: true, acknowledgment: hiddenBody } }), "acknowledgment");
    expect(openManaged({ handle, binding: revocable(handle) })).toMatchObject({ status: "open" });
  });

  it("refuses malformed admission values as results, never as throws", async () => {
    const root = workdir(), scope = "graphlm-c05-malformed", { a } = seed(root, scope), heads = headsOf(root, scope);
    await publish(a, null, "op-a1", { headsRoot: root });
    const handle = openOn(heads, "a", clockFrom(0), scope);
    const envelope = acknowledgment(scope, handle.handle_id) as { body: Record<string, unknown>; receipt_digest: string };
    // The reviewer's counter-example: JSON.stringify(1n) throws in the authority diagnostic.
    const bigBody = ackBody(scope, { pin_ref: handle.handle_id, authority: 1n });
    refused(openManaged({ handle, binding: { revocable: true,
      acknowledgment: { body: bigBody, receipt_digest: digest("seal") } } }), "acknowledgment");
    const circular: Record<string, unknown> = {};
    circular["self"] = circular;
    const circularBody = ackBody(scope, { pin_ref: handle.handle_id, authority: circular });
    refused(openManaged({ handle, binding: { revocable: true,
      acknowledgment: { body: circularBody, receipt_digest: digest("seal") } } }), "acknowledgment");
    // A throwing getter anywhere on the admission path is a refusal, not a throw.
    const evilEnvelope = { ...envelope };
    Object.defineProperty(evilEnvelope, "body", { enumerable: true, get(): unknown { throw new Error("boom"); } });
    refused(openManaged({ handle, binding: { revocable: true, acknowledgment: evilEnvelope } }), "acknowledgment");
    const evilBody = { ...envelope.body };
    Object.defineProperty(evilBody, "authority", { enumerable: true, get(): unknown { throw new Error("boom"); } });
    refused(openManaged({ handle, binding: { revocable: true,
      acknowledgment: { body: evilBody, receipt_digest: envelope.receipt_digest } } }), "acknowledgment");
    const evilBinding: Record<string, unknown> = { revocable: true };
    Object.defineProperty(evilBinding, "acknowledgment", { enumerable: true, get(): unknown { throw new Error("boom"); } });
    refused(openManaged({ handle, binding: evilBinding as { revocable: boolean } }), "acknowledgment");
    // A handle without a pin, or with a throwing pin getter, opens nothing.
    refused(openManaged({ handle: {} as PinnedHandle, binding: { revocable: false } }), "closed");
    const evilHandle = { ...handle };
    Object.defineProperty(evilHandle, "pin", { enumerable: true, get(): unknown { throw new Error("boom"); } });
    refused(openManaged({ handle: evilHandle, binding: { revocable: false } }), "closed");
    expect(openManaged({ handle, binding: revocable(handle) })).toMatchObject({ status: "open" });
  });

  it("answers revoked when the lease check fails outside LeaseError", async () => {
    const root = workdir(), scope = "graphlm-c05-clock", { a } = seed(root, scope), heads = headsOf(root, scope);
    await publish(a, null, "op-a1", { headsRoot: root });
    const clock = clockFrom(0);
    const handle = openOn(heads, "a", clock, scope);
    const managed = opened({ handle, binding: revocable(handle) });
    const [calls, uses] = candidates(handle);
    const cached = materialize(managed, calls);
    expect(cached).toMatchObject({ status: "ok", disclosed_bytes: "12" });
    clock.now = () => { throw new Error("clock boom"); };
    expect(materialize(managed, uses)).toEqual({ status: "error", coverage: "unknown", error: "revoked",
      path: "fresh", handle_id: handle.handle_id, selected: [], evidence_id: null, cache_key: null,
      disclosed_bytes: "0", invalidate: DEPENDENTS });
    expect(selectCandidates(managed, [calls, uses]).error).toBe("revoked");
    expect(reuse(managed, cached.cache_key as string, "cached")).toMatchObject({ status: "error",
      error: "revoked", disclosed_bytes: "0", selected: [] });
  });
});

describe("C05 final — the r3 review's counter-examples", () => {
  it("rf_1 refuses an envelope whose sole own key is the comma-joined key list", async () => {
    const root = workdir(), scope = "graphlm-c05-joined", { a } = seed(root, scope), heads = headsOf(root, scope);
    await publish(a, null, "op-a1", { headsRoot: root });
    const handle = openOn(heads, "a", clockFrom(0), scope);
    const valid = acknowledgment(scope, handle.handle_id) as { body: Record<string, unknown>; receipt_digest: string };
    // The reviewer's counter-example: one own key spelled "body,receipt_digest" reads as the two the contract
    // requires, and the two values themselves come in from the prototype. A set comparison has no width to lose.
    const envelope = Object.assign(Object.create(valid) as Record<string, unknown>, { "body,receipt_digest": undefined });
    expect(Reflect.ownKeys(envelope)).toEqual(["body,receipt_digest"]);
    expect(envelope["receipt_digest"]).toBe(valid.receipt_digest);
    expect(envelope["body"]).toBe(valid.body);
    refused(openManaged({ handle, binding: { revocable: true, acknowledgment: envelope } }), "acknowledgment");
    // The closed record, with its two own keys, still opens.
    expect(openManaged({ handle, binding: revocable(handle) })).toMatchObject({ status: "open" });
  });

  it("rf_2 refuses a shallow copy of a managed handle that lost its ledger membership", async () => {
    const root = workdir(), scope = "graphlm-c05-copy", { a } = seed(root, scope), heads = headsOf(root, scope);
    await publish(a, null, "op-a1", { headsRoot: root });
    const handle = openOn(heads, "a", clockFrom(0), scope);
    const managed = opened({ handle, binding: revocable(handle) });
    const [calls, uses] = candidates(handle);
    const cached = materialize(managed, calls);
    expect(withdraw(managed, ASSERT_CALLS)).toEqual({ status: "ok", invalidate: DEPENDENTS });
    // The reviewer's counter-example: a shallow copy keeps the pinned handle and the very cache, and loses only
    // the module's registration of the handle, so the withdrawn support reads as eligible again.
    const copy = { ...managed } as ManagedHandle;
    expect(copy.handle.handle_id).toBe(handle.handle_id);
    expect(materialize(copy, calls)).toMatchObject({ status: "error", error: "unregistered",
      disclosed_bytes: "0", selected: [] });
    expect(selectCandidates(copy, [calls, uses])).toMatchObject({ status: "error", error: "unregistered",
      selected: [] });
    expect(reuse(copy, cached.cache_key as string, "cached")).toMatchObject({ status: "error",
      error: "unregistered", disclosed_bytes: "0", selected: [] });
    expect(reuse(copy, cacheKey(handle, "never-materialized"), "pin")).toMatchObject({ status: "error",
      error: "unregistered", disclosed_bytes: "0" });
    // A withdrawal through the copy records nothing, so it must not report the success it used to report.
    refused(withdraw(copy, ASSERT_USES), "unregistered");
    expect(managed.withdrawal.has(ASSERT_USES)).toBe(false);
    expect(scopeLedger(scope).has(ASSERT_USES)).toBe(false);
    // And a revoked lease is revoked by the resolver that owns it, never through a copy of it.
    revokeLease(copy);
    expect(handle.authority.leases.has(handle.lease.lease_id)).toBe(true);
  });

  it("rf_3 snapshots the revocable flag once, before validation and branching", async () => {
    const root = workdir(), scope = "graphlm-c05-revocable-read", { a } = seed(root, scope), heads = headsOf(root, scope);
    await publish(a, null, "op-a1", { headsRoot: root });
    const handle = openOn(heads, "a", clockFrom(0), scope);
    // The reviewer's counter-example: a getter that answers true to the validation and false to the branch
    // admits a revocable live input under no acknowledgment at all.
    let reads = 0;
    const binding: Record<string, unknown> = {};
    Object.defineProperty(binding, "revocable", { enumerable: true, get: () => { reads += 1; return reads === 1; } });
    refused(openManaged({ handle, binding: binding as { revocable: boolean } }), "unacknowledged");
    expect(reads).toBe(1);
    // The flag that is read is the flag that branches, in the other direction too: false opens as owned.
    let laterReads = 0;
    const owned: Record<string, unknown> = {};
    Object.defineProperty(owned, "revocable", { enumerable: true,
      get: () => { laterReads += 1; return laterReads > 1; } });
    expect(openManaged({ handle, binding: owned as { revocable: boolean } })).toMatchObject({ status: "open",
      managed: { manifests: [] } });
    expect(laterReads).toBe(1);
  });
});
