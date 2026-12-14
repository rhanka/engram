// C05 terminal exclusion (plan/11 C05; GC:242, GC:285, GC:289, GC:390): the lease is revoked after candidate
// selection, and a withdrawn support is excluded from the fresh resolution, the cached reuse and the old pin
// alike — zero selections and zero disclosed bytes on each. A revocable live input opens only under GraphLM's
// recorded dependent-state invalidation acknowledgment; that acknowledgment is the open merge gate, so the
// fixtures here seal one and the suite builds no GraphLM answer of its own.
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { cacheKey, close, hop, openAuthority, openPinned, resolveBytes, type CorpusClock, type CorpusReadPort,
  type HopResolution, type PinnedHandle } from "../../src/corpus/leases.js";
import { publish, type CorpusHead } from "../../src/corpus/publish.js";
import { corpusHeadPath, readCorpusHead } from "../../src/storage/corpus-head.js";
import { ACK_DOMAIN, ACK_SCHEMA, EligibilityError, discloseManaged, materialize, openManaged, reuse, revokeLease,
  selectCandidates, withdraw, type ManagedResult } from "../../src/corpus/eligibility.js";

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

function stagedManifest(root: string, name: string, releaseId: string, logical: string, purpose = "pilot"): string {
  const dir = join(root, "releases", name);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "manifest.json");
  writeFileSync(path, `${JSON.stringify({ producer: "@sentropic/engram", release_label: name, release_id: releaseId,
    body: { schema: "engram_corpus_release_v1", scope_ref: "graphlm", purpose_ref: purpose, logical_state_digest: logical } })}\n`);
  return path;
}
const seed = (root: string) => ({ a: stagedManifest(root, "a", RELEASE_A, LOGICAL_A),
  b: stagedManifest(root, "b", RELEASE_B, LOGICAL_B) });
const headsOf = (root: string): string => corpusHeadPath(root, "graphlm", "pilot");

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

const request = () => ({
  scope_ref: "graphlm", purpose_ref: "pilot", field_view_digest: digest("field-view"),
  valid_as_of_ms: "1700000000000", system_cursors: [{ authority: "git", cursor: "7" }],
  policy_digest: digest("policy"), scorer_digest: digest("scorer"), frame_root: digest("frame"),
});
function openOn(headPath: string, tag: "a" | "b", clock: TestClock): PinnedHandle {
  return openPinned({ headPath, request: request(), port: port(tag), authority: openAuthority(), clock, ttlMs: 60_000 });
}
function refused(action: () => unknown, suffix: string): void {
  let failure: unknown;
  try { action(); } catch (error) { failure = error; }
  expect(failure).toBeInstanceOf(EligibilityError);
  expect(failure).toMatchObject({ code: `corpus-eligibility-${suffix}` });
}
/** The closed acknowledgment body GraphLM records, before it is sealed with its receipt. */
const ackBody = (over: Record<string, unknown> = {}) => ({ schema: ACK_SCHEMA, authority: "GraphLM",
  scope_ref: "graphlm", purpose_ref: "pilot", dependent_manifests: DEPENDENTS, ...over });
const sealed = (body: unknown) => ({ body, receipt_digest: canonicalDigest(ACK_DOMAIN, body) });
/** GraphLM's recorded acknowledgment of one pin: pin_ref is the very digest that names the handle. */
const acknowledgment = (pinRef: string, over: Record<string, unknown> = {}) => sealed(ackBody({ pin_ref: pinRef, ...over }));
const revocable = (handle: PinnedHandle, over: Record<string, unknown> = {}) =>
  ({ revocable: true, acknowledgment: acknowledgment(handle.handle_id, over) });
const candidates = (handle: PinnedHandle): [HopResolution, HopResolution] =>
  [hop(handle, "entry", ASSERT_CALLS), hop(handle, "entry", ASSERT_USES)];

describe("C05 terminal exclusion", () => {
  it("revokes the lease after candidate selection and discloses no byte of the selection afterwards", async () => {
    const root = workdir(); const { a } = seed(root); const heads = headsOf(root);
    await publish(a, null, "op-a1", { headsRoot: root });
    const handle = openOn(heads, "a", clockFrom(0));
    const managed = openManaged({ handle, binding: revocable(handle) });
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
    // A lease that dies under the resolver, here through C04's own close, is terminal on the same shapes.
    const doomed = openOn(heads, "a", clockFrom(0));
    const dying = openManaged({ handle: doomed, binding: revocable(doomed) });
    const [doomedCalls] = candidates(doomed);
    const doomedCache = materialize(dying, doomedCalls);
    close(doomed);
    expect(materialize(dying, doomedCalls)).toMatchObject({ status: "error", error: "revoked",
      disclosed_bytes: "0", selected: [] });
    expect(reuse(dying, doomedCache.cache_key as string, "cached")).toMatchObject({ status: "error",
      error: "revoked", disclosed_bytes: "0", selected: [] });
  });

  it("discloses zero withdrawn bytes on the fresh path, and keeps the independent support", async () => {
    const root = workdir(); const { a } = seed(root); const heads = headsOf(root);
    await publish(a, null, "op-a1", { headsRoot: root });
    const handle = openOn(heads, "a", clockFrom(0));
    const managed = openManaged({ handle, binding: revocable(handle) });
    const [calls, uses] = candidates(handle);
    expect(selectCandidates(managed, [calls, uses]).selected).toEqual([ASSERT_CALLS, ASSERT_USES]);
    // The withdrawal of one selected support names the dependent manifests to invalidate and rebuild.
    expect(withdraw(managed, ASSERT_CALLS)).toEqual(DEPENDENTS);
    expect(materialize(managed, calls)).toEqual({ status: "error", coverage: "unknown", error: "withdrawn",
      path: "fresh", handle_id: handle.handle_id, selected: [], evidence_id: null, cache_key: null,
      disclosed_bytes: "0", invalidate: DEPENDENTS });
    expect(discloseManaged(managed, calls)).toMatchObject({ status: "error", error: "withdrawn",
      disclosed_bytes: "0" });
    expect(materialize(managed, uses)).toMatchObject({ status: "ok", disclosed_bytes: "7",
      evidence_id: "ev-a-uses" });
    // A later selection is narrowed to the surviving support, and the withdrawal is idempotent.
    expect(selectCandidates(managed, [calls, uses]).selected).toEqual([ASSERT_USES]);
    expect(withdraw(managed, ASSERT_CALLS)).toEqual(DEPENDENTS);
    // The ledger excludes the support by either of its IDs, and a withdrawal names one.
    expect(withdraw(managed, "ev-a-uses")).toEqual(DEPENDENTS);
    expect(materialize(managed, uses)).toMatchObject({ status: "error", error: "withdrawn" });
    refused(() => withdraw(managed, ""), "bad-withdrawal");
  });

  it("discloses zero withdrawn bytes on the cached path, and drops the entry", async () => {
    const root = workdir(); const { a } = seed(root); const heads = headsOf(root);
    await publish(a, null, "op-a1", { headsRoot: root });
    const handle = openOn(heads, "a", clockFrom(0));
    const managed = openManaged({ handle, binding: revocable(handle) });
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
    refused(() => reuse(managed, cached.cache_key as string, "cached"), "unmaterialized");
    refused(() => reuse(managed, cacheKey(handle, "never-materialized"), "pin"), "unmaterialized");
  });

  it("discloses zero withdrawn bytes on the old pin while the other support stays resolvable", async () => {
    const root = workdir(); const { a, b } = seed(root); const heads = headsOf(root);
    await publish(a, null, "op-a1", { headsRoot: root });
    const handle = openOn(heads, "a", clockFrom(0));
    const managed = openManaged({ handle, binding: revocable(handle) });
    const [calls, uses] = candidates(handle);
    const cachedCalls = materialize(managed, calls), cachedUses = materialize(managed, uses);
    // A later release is published; this reader stays pinned on A@1, which is the old pin of GC:285.
    await publish(b, head(RELEASE_A, "1"), "op-b2", { headsRoot: root });
    expect(readCorpusHead(heads)).toMatchObject({ release_id: RELEASE_B, generation: "2" });
    expect(handle.pin).toMatchObject({ release_id: RELEASE_A, generation: "1" });
    expect(withdraw(managed, ASSERT_CALLS)).toEqual(DEPENDENTS);
    // The exclusion holds on the old pin even though its fence is unchanged and its lease is still live.
    expect(reuse(managed, cachedCalls.cache_key as string, "pin")).toEqual({ status: "error", coverage: "unknown",
      error: "withdrawn", path: "pin", handle_id: handle.handle_id, selected: [], evidence_id: null,
      cache_key: null, disclosed_bytes: "0", invalidate: DEPENDENTS });
    expect(reuse(managed, cachedUses.cache_key as string, "pin")).toMatchObject({ status: "ok", path: "pin",
      evidence_id: "ev-a-uses", disclosed_bytes: "7" });
    expect(handle.pin).toMatchObject({ release_id: RELEASE_A, generation: "1" });
  });

  it("requires GraphLM's acknowledgment of dependent-state invalidation for a revocable live input", async () => {
    const root = workdir(); const { a, b } = seed(root); const heads = headsOf(root);
    await publish(a, null, "op-a1", { headsRoot: root });
    const handle = openOn(heads, "a", clockFrom(0));
    // No recorded acknowledgment, no managed handoff of a revocable live input.
    refused(() => openManaged({ handle, binding: { revocable: true } }), "unacknowledged");
    refused(() => openManaged({ handle, binding: { revocable: true, acknowledgment: null } }), "unacknowledged");
    refused(() => openManaged({ handle, binding: { revocable: "yes" as unknown as boolean } }), "binding");
    const managed = openManaged({ handle, binding: revocable(handle) });
    expect(managed.manifests).toEqual(DEPENDENTS);
    // The record is closed, sealed, and scoped to the very pin it authorizes.
    refused(() => openManaged({ handle, binding: revocable(handle, { purpose_ref: "train" }) }), "acknowledgment");
    refused(() => openManaged({ handle, binding: revocable(handle, { scope_ref: "elsewhere" }) }), "acknowledgment");
    refused(() => openManaged({ handle, binding: revocable(handle, { dependent_manifests: [...DEPENDENTS].reverse() }) }), "acknowledgment");
    refused(() => openManaged({ handle, binding: revocable(handle, { dependent_manifests: [DEPENDENTS[0], DEPENDENTS[0]] }) }), "acknowledgment");
    refused(() => openManaged({ handle, binding: revocable(handle, { dependent_manifests: [] }) }), "acknowledgment");
    refused(() => openManaged({ handle, binding: revocable(handle, { dependent_manifests: ["not-a-digest"] }) }), "acknowledgment");
    refused(() => openManaged({ handle, binding: revocable(handle, { schema: "engram_corpus_ack_v0" }) }), "acknowledgment");
    refused(() => openManaged({ handle, binding: revocable(handle, { authority: " " }) }), "acknowledgment");
    refused(() => openManaged({ handle, binding: { revocable: true, acknowledgment: { body: (acknowledgment(handle.handle_id) as { body: unknown }).body, receipt_digest: digest("nope") } } }), "acknowledgment");
    refused(() => openManaged({ handle, binding: { revocable: true, acknowledgment: (acknowledgment(handle.handle_id) as { body: unknown }).body } }), "acknowledgment");
    // pin_ref is required: without it one acknowledgment would satisfy every pin of this scope and purpose.
    refused(() => openManaged({ handle, binding: { revocable: true, acknowledgment: sealed(ackBody()) } }), "acknowledgment");
    refused(() => openManaged({ handle, binding: revocable(handle, { pin_ref: "not-a-digest" }) }), "acknowledgment");
    // A second pin of the same scope and purpose, minted by the same GraphLM: its acknowledgment opens nothing.
    await publish(b, head(RELEASE_A, "1"), "op-b2", { headsRoot: root });
    const other = openOn(heads, "b", clockFrom(0));
    expect(other.pin).toMatchObject({ scope_ref: handle.pin.scope_ref, purpose_ref: handle.pin.purpose_ref });
    expect(other.handle_id).not.toBe(handle.handle_id);
    let crossed: unknown;
    try { openManaged({ handle, binding: { revocable: true, acknowledgment: acknowledgment(other.handle_id) } }); }
    catch (error) { crossed = error; }
    expect(crossed).toMatchObject({ code: "corpus-eligibility-acknowledgment" });
    // The refusal names both the pin it was minted for and the pin of this handle.
    expect((crossed as Error).message).toContain(other.handle_id);
    expect((crossed as Error).message).toContain(handle.handle_id);
    // A correct acknowledgment still opens, and still names the manifests to invalidate.
    expect(openManaged({ handle, binding: revocable(handle) }).manifests).toEqual(DEPENDENTS);
    // An owned, redistributable input is not revocable: no acknowledgment, and no invalidation set.
    const owned = openManaged({ handle, binding: { revocable: false } });
    expect(owned.manifests).toEqual([]);
    expect(withdraw(owned, ASSERT_CALLS)).toEqual([]);
    expect(materialize(owned, candidates(handle)[0])).toMatchObject({ status: "error", error: "withdrawn",
      disclosed_bytes: "0", invalidate: [] });
    // A closed handle opens no managed resolver at all.
    const dead = openOn(heads, "a", clockFrom(0));
    dead.closed = true;
    refused(() => openManaged({ handle: dead, binding: revocable(dead) }), "closed");
  });
});
