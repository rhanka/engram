// C04 pins and recovery (plan/11 C04; GC:242, GC:389): the active pointer is resolved once at open into one checked
// handle, and every hop, alias and byte resolution is bound to it. One thousand interleaved A/B reads, an advancing
// clock, a cross-purpose open, a crash on either side of the swap and a rollback to a retained A are the refusals and
// the recoveries. The durable pointer is C03's store, driven through publish(); the reader itself writes nothing.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const receiptFault = vi.hoisted(() => ({ prefix: "" }));
vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs")>();
  const errno = (code: string, detail: string) => Object.assign(new Error(`${code}: ${detail}`), { code });
  return {
    ...fs,
    openSync: (...args: Parameters<typeof fs.openSync>) => {
      const path = String(args[0]);
      if (receiptFault.prefix !== "" && args[1] === "w" && path.startsWith(receiptFault.prefix))
        throw errno("ENOENT", "injected fault: receipt temp creation refused after swap");
      return fs.openSync(...args);
    },
  };
});

import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { close, alias, cacheKey, disclose, hop, openAuthority, openPinned, renewLease, resolveBytes, restartAuthority,
  retireRelease, LeaseError, CACHE_KEY_DOMAIN, PIN_DOMAIN, type CorpusClock, type CorpusReadPort,
  type Lease, type PinnedHandle } from "../../src/corpus/leases.js";
import { publish, type CorpusHead } from "../../src/corpus/publish.js";
import { corpusHeadPath, readCorpusHead } from "../../src/storage/corpus-head.js";

const REPO = process.cwd();
const sha = (bytes: string | Buffer): string => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const digest = (seed: string): string => sha(seed);
/** Independently recompute D(domain, body) the way identity.ts:5 defines it. */
const canonicalDigest = (domain: string, body: unknown): string =>
  sha(Buffer.from(`${domain}${String.fromCharCode(0)}${canonicalBytes(body)}`, "utf8"));
const RELEASE_A = digest("release-a"), RELEASE_B = digest("release-b");
const LOGICAL_A = digest("logical-a"), LOGICAL_B = digest("logical-b");
const CALLS = "calls";
const head = (release_id: string, generation: string): CorpusHead => ({ release_id, generation });

const scratch: string[] = [];
afterEach(() => { receiptFault.prefix = ""; vi.restoreAllMocks(); while (scratch.length > 0) rmSync(scratch.pop() as string, { recursive: true, force: true }); });

function workdir(): string {
  mkdirSync(join(REPO, ".tmp"), { recursive: true });
  const dir = mkdtempSync(join(REPO, ".tmp", "c04-leases-"));
  scratch.push(dir);
  return dir;
}

/** One staged release manifest. Publication binds only its identity fields; staging and verification are the caller's. */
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
const operationPath = (root: string, op: string): string => join(root, "heads", "graphlm", "pilot", "operations", `${op}.json`);

/** A release-scoped read port declaring the complete pin it serves: one release answers one release's hops, aliases and bytes, never the other's. */
function port(tag: "a" | "b", over: RequestOverrides = {}, generation = "1"): CorpusReadPort {
  const bytesOf = (evidenceId: string): { offset: string; length: string; digest: string } | null => {
    if (evidenceId === `ev-${tag}-hop`) return { offset: "0", length: tag === "a" ? "12" : "13", digest: digest(`bytes-${tag}`) };
    if (evidenceId === `ev-${tag}-other`) return { offset: "0", length: "99", digest: digest(`bytes-${tag}-other`) };
    return null;
  };
  return {
    ...request(over), release_id: tag === "a" ? RELEASE_A : RELEASE_B, generation,
    hop: (from, assertion) => from === "entry" && assertion === CALLS ? { to_id: "dispatch", evidence_id: `ev-${tag}-hop` } : null,
    alias: (name) => name === "backend" ? { canonical_id: `${tag}:dispatch` } : null,
    bytes: bytesOf,
  };
}

interface TestClock extends CorpusClock { ms: number }
const clockFrom = (ms: number): TestClock => { const clock: TestClock = { ms, now: () => clock.ms }; return clock; };

interface RequestOverrides {
  scope_ref?: string; purpose_ref?: string; field_view_digest?: string; valid_as_of_ms?: string;
  system_cursors?: { authority: string; cursor: string }[]; policy_digest?: string; scorer_digest?: string; frame_root?: string;
}
/** The eight pinned values and the read fence: every one of them is a distinct refused field. */
const request = (over: RequestOverrides = {}) => ({
  scope_ref: "graphlm", purpose_ref: "pilot", field_view_digest: digest("field-view"),
  valid_as_of_ms: "1700000000000", system_cursors: [{ authority: "git", cursor: "7" }],
  policy_digest: digest("policy"), scorer_digest: digest("scorer"), frame_root: digest("frame"), ...over,
});
function openOn(headPath: string, tag: "a" | "b", clock: TestClock, over: RequestOverrides = {},
  authority = openAuthority(), ttlMs = 60_000): PinnedHandle {
  let generation = "1";
  try { generation = readCorpusHead(headPath)?.generation ?? "1"; } catch { generation = "1"; }
  return openPinned({ headPath, request: request(over), port: port(tag, over, generation), authority, clock, ttlMs });
}
function refused(action: () => unknown, suffix: string): void {
  let failure: unknown;
  try { action(); } catch (error) { failure = error; }
  expect(failure).toBeInstanceOf(LeaseError);
  expect(failure).toMatchObject({ code: `corpus-lease-${suffix}` });
}

describe("C04 pins and recovery", () => {
  it("binds every hop, alias and byte resolution to one checked handle", async () => {
    const root = workdir(); const { a, b } = seed(root); const heads = headsOf(root);
    const authority = openAuthority(); const clock = clockFrom(0);
    await publish(a, null, "op-a1", { headsRoot: root });
    const handle = openOn(heads, "a", clock, {}, authority);
    // The handle is its pin: the eight pinned values and the fence the pointer was read at, digested once.
    expect(handle.handle_id).toBe(canonicalDigest(PIN_DOMAIN, handle.pin));
    expect(handle.pin).toEqual({ release_id: RELEASE_A, generation: "1", scope_ref: "graphlm", purpose_ref: "pilot",
      field_view_digest: digest("field-view"), valid_as_of_ms: "1700000000000",
      system_cursors: [{ authority: "git", cursor: "7" }], policy_digest: digest("policy"),
      scorer_digest: digest("scorer"), frame_root: digest("frame") });
    const calls = hop(handle, "entry", CALLS);
    expect(calls).toEqual({ kind: "hop", handle_id: handle.handle_id, release_id: RELEASE_A, generation: "1",
      from_id: "entry", assertion_id: CALLS, to_id: "dispatch", evidence_id: "ev-a-hop" });
    const back = alias(handle, "backend");
    expect(back).toEqual({ kind: "alias", handle_id: handle.handle_id, release_id: RELEASE_A, generation: "1",
      alias: "backend", canonical_id: "a:dispatch" });
    const bytes = resolveBytes(handle, calls);
    expect(bytes).toEqual({ kind: "bytes", handle_id: handle.handle_id, release_id: RELEASE_A, generation: "1",
      evidence_id: "ev-a-hop", byte_offset: "0", byte_length: "12", byte_digest: digest("bytes-a") });
    expect(disclose(handle, bytes)).toEqual({ kind: "disclosure", handle_id: handle.handle_id, release_id: RELEASE_A,
      generation: "1", evidence_id: "ev-a-hop", byte_length: "12" });
    // The same pin at the same fence is the same checked handle; the read fence is in every dependent cache key.
    expect(openOn(heads, "a", clock, {}, authority).handle_id).toBe(handle.handle_id);
    expect(cacheKey(handle, "dependent")).toBe(canonicalDigest(CACHE_KEY_DOMAIN, [handle.handle_id, "dependent"]));
    // Another pin refuses this pin's evidence, and a resolution carrying the wrong fence is refused too.
    await publish(b, head(RELEASE_A, "1"), "op-b2", { headsRoot: root });
    const onB = openOn(heads, "b", clock, {}, authority);
    refused(() => resolveBytes(onB, calls), "foreign");
    refused(() => disclose(onB, bytes), "foreign");
    refused(() => resolveBytes(onB, { ...calls, handle_id: onB.handle_id }), "binding");
    // A hop the release does not carry, a malformed request and a closed handle resolve nothing.
    refused(() => hop(handle, "dispatch", CALLS), "unresolved");
    refused(() => alias(handle, "missing"), "unresolved");
    refused(() => hop(handle, "", CALLS), "bad-request");
    refused(() => openOn(heads, "a", clock, { system_cursors: [{ authority: "git", cursor: "7" }, { authority: "git", cursor: "8" }] }), "duplicate-authority");
    refused(() => openOn(heads, "a", clock, { valid_as_of_ms: "1700000000000.5" }), "bad-request");
    refused(() => openOn(heads, "a", clock, { field_view_digest: "fv1" }), "bad-request");
    close(handle);
    refused(() => hop(handle, "entry", CALLS), "closed");
    refused(() => cacheKey(handle, "dependent"), "closed");
    expect(hop(onB, "entry", CALLS).release_id).toBe(RELEASE_B);
  });

  it("answers 1,000 interleaved A/B reads from the pin that issued them", async () => {
    const root = workdir(); const { a, b } = seed(root); const heads = headsOf(root);
    const authority = openAuthority(); const clock = clockFrom(0);
    await publish(a, null, "op-a1", { headsRoot: root });
    const onA = openOn(heads, "a", clock, {}, authority);
    await publish(b, head(RELEASE_A, "1"), "op-b2", { headsRoot: root });
    const onB = openOn(heads, "b", clock, {}, authority);
    expect(onA.pin).toMatchObject({ release_id: RELEASE_A, generation: "1" });
    expect(onB.pin).toMatchObject({ release_id: RELEASE_B, generation: "2" });
    expect(onA.handle_id).not.toBe(onB.handle_id);
    expect(cacheKey(onA, "dependent")).not.toBe(cacheKey(onB, "dependent"));
    const answered = new Map<string, number>();
    for (let i = 0; i < 1_000; i += 1) {
      const tag = i % 2 === 0 ? "a" : "b"; const handle = i % 2 === 0 ? onA : onB;
      const bytes = resolveBytes(handle, hop(handle, "entry", CALLS)); const disclosure = disclose(handle, bytes);
      const named = alias(handle, "backend");
      expect(named.canonical_id).toBe(`${tag}:dispatch`);
      expect(named.release_id).toBe(bytes.release_id);
      expect(bytes.release_id).toBe(tag === "a" ? RELEASE_A : RELEASE_B);
      expect(bytes.byte_digest).toBe(digest(`bytes-${tag}`));
      expect(disclosure.byte_length).toBe(tag === "a" ? "12" : "13");
      expect(disclosure.handle_id).toBe(handle.handle_id);
      const key = `${disclosure.handle_id} ${disclosure.release_id}`;
      answered.set(key, (answered.get(key) ?? 0) + 1);
    }
    // Half the reads per pin, and not one read answered by the other release.
    expect([...answered.entries()].sort()).toEqual([[`${onA.handle_id} ${RELEASE_A}`, 500], [`${onB.handle_id} ${RELEASE_B}`, 500]]);
    expect(alias(onB, "backend").canonical_id).toBe("b:dispatch");
  });

  it("advances the clock past the lease, refuses every stage, and renews under the authority", async () => {
    const root = workdir(); const { a } = seed(root); const heads = headsOf(root);
    const authority = openAuthority(); const clock = clockFrom(1_000);
    await publish(a, null, "op-a1", { headsRoot: root });
    const handle = openOn(heads, "a", clock, {}, authority, 500);
    const calls = hop(handle, "entry", CALLS); const bytes = resolveBytes(handle, calls);
    const key = cacheKey(handle, "dependent");
    // The pinned valid instant is world time, not this clock: an advance inside the lease moves no pin.
    clock.ms = 1_400;
    expect(hop(handle, "entry", CALLS)).toEqual(calls);
    expect(cacheKey(handle, "dependent")).toBe(key);
    // Past the lease every stage refuses before it reads, and the refusal names the stage it stopped at.
    clock.ms = 1_501;
    const stages: [string, () => unknown][] = [
      ["traversal", () => hop(handle, "entry", CALLS)],
      ["materialization", () => alias(handle, "backend")],
      ["cache", () => cacheKey(handle, "dependent")],
      ["bytes", () => resolveBytes(handle, calls)],
      ["disclosure", () => disclose(handle, bytes)],
    ];
    for (const [stage, call] of stages) {
      let failure: unknown;
      try { call(); } catch (error) { failure = error; }
      expect(failure, stage).toBeInstanceOf(LeaseError);
      expect(failure, stage).toMatchObject({ code: "corpus-lease-expired" });
      expect((failure as Error).message, stage).toContain(stage);
    }
    // A renewal by the same authority restores the reads without moving the pin.
    const issued = handle.lease.lease_id;
    const renewed = renewLease(handle, 500);
    expect(renewed.expires_at_ms).toBe(2_001);
    expect(renewed.lease_id).not.toBe(issued); expect(renewed.release_id).toBe(RELEASE_A);
    expect(handle.pin.generation).toBe("1");
    expect(hop(handle, "entry", CALLS)).toEqual(calls);
    expect(resolveBytes(handle, calls)).toEqual(bytes);
    refused(() => renewLease(handle, 0), "ttl");
    // A lease cannot be renewed by an authority that has gone.
    restartAuthority(authority);
    refused(() => renewLease(handle, 500), "authority");
    refused(() => disclose(handle, bytes), "authority");
  });

  it("refuses a cross-purpose open of the pilot head", async () => {
    const root = workdir(); const { a } = seed(root); const heads = headsOf(root);
    const authority = openAuthority(); const clock = clockFrom(0);
    await publish(a, null, "op-a1", { headsRoot: root });
    refused(() => openOn(heads, "a", clock, { purpose_ref: "train" }, authority), "purpose");
    refused(() => openOn(heads, "a", clock, { scope_ref: "elsewhere" }, authority), "scope");
    refused(() => openOn(a, "a", clock, {}, authority), "path");
    expect(authority.leases.size).toBe(0);
    const handle = openOn(heads, "a", clock, {}, authority);
    expect(handle.pin).toMatchObject({ scope_ref: "graphlm", purpose_ref: "pilot" });
    expect(authority.leases.size).toBe(1);
    expect(hop(handle, "entry", CALLS).release_id).toBe(RELEASE_A);
    // The declaration is the head's own purpose, not a caller label: a train head opens under train only.
    const train = stagedManifest(root, "train", RELEASE_B, LOGICAL_B, "train");
    await publish(train, null, "op-t1", { headsRoot: root });
    const onTrain = openOn(corpusHeadPath(root, "graphlm", "train"), "b", clock, { purpose_ref: "train" }, authority);
    expect(onTrain.pin).toMatchObject({ release_id: RELEASE_B, purpose_ref: "train" });
    refused(() => openOn(corpusHeadPath(root, "graphlm", "train"), "b", clock, {}, authority), "purpose");
  });

  it("recovers from a crash on either side of the swap", async () => {
    const root = workdir(); const { a, b } = seed(root); const heads = headsOf(root);
    const authority = openAuthority(); const clock = clockFrom(0);
    await publish(a, null, "op-a1", { headsRoot: root });
    const before = openOn(heads, "a", clock, {}, authority);
    const inFlight = hop(before, "entry", CALLS);
    // The reader host dies on this side of the swap: the authority that issued the lease is gone, so nothing
    // it holds may still disclose, and a fresh open re-reads the durable fence and re-derives the same handle.
    restartAuthority(authority);
    refused(() => hop(before, "entry", CALLS), "authority");
    refused(() => resolveBytes(before, inFlight), "authority");
    refused(() => disclose(before, { ...inFlight, kind: "bytes", byte_offset: "0", byte_length: "12",
      byte_digest: digest("bytes-a") }), "authority");
    const again = openOn(heads, "a", clock, {}, authority);
    expect(again.handle_id).toBe(before.handle_id);
    expect(again.lease.lease_id).not.toBe(before.lease.lease_id);
    expect(hop(again, "entry", CALLS).release_id).toBe(RELEASE_A);
    // The swap to B lands the durable head; its acknowledgment is lost with the crashed writer. The reader
    // pins the new generation without any receipt, and a reader already pinned stays on A (ordinary publication).
    const preSwap = openOn(heads, "a", clock, {}, authority);
    await publish(b, head(RELEASE_A, "1"), "op-b2", { headsRoot: root });
    unlinkSync(operationPath(root, "op-b2"));
    expect(readCorpusHead(heads)).toMatchObject({ release_id: RELEASE_B, generation: "2", operation_id: "op-b2" });
    const after = openOn(heads, "b", clock, {}, authority);
    expect(after.pin).toMatchObject({ release_id: RELEASE_B, generation: "2" });
    expect(resolveBytes(after, hop(after, "entry", CALLS)).byte_digest).toBe(digest("bytes-b"));
    expect(hop(preSwap, "entry", CALLS).release_id).toBe(RELEASE_A);
    // A crash after the swap: the pre-swap handle is dead, a fresh open resolves the generation that landed.
    restartAuthority(authority);
    refused(() => hop(preSwap, "entry", CALLS), "authority");
    refused(() => hop(after, "entry", CALLS), "authority");
    const post = openOn(heads, "b", clock, {}, authority);
    expect(post.handle_id).toBe(after.handle_id);
    expect(hop(post, "entry", CALLS).release_id).toBe(RELEASE_B);
  });

  it("rolls back to a retained eligible A with a higher generation", async () => {
    const root = workdir(); const { a, b } = seed(root); const heads = headsOf(root);
    const authority = openAuthority(); const clock = clockFrom(0);
    await publish(a, null, "op-a1", { headsRoot: root });
    const onA1 = openOn(heads, "a", clock, {}, authority);
    const aBytes = resolveBytes(onA1, hop(onA1, "entry", CALLS));
    await publish(b, head(RELEASE_A, "1"), "op-b2", { headsRoot: root });
    const onB = openOn(heads, "b", clock, {}, authority);
    // A is retained exactly because an eligible lease holds it: storage is retired only after leases drain.
    refused(() => retireRelease(authority, RELEASE_A), "live");
    refused(() => retireRelease(authority, RELEASE_B), "live");
    // The rollback is a new CAS to the retained A, one generation higher; it is a publish, not a rewind.
    const rolled = await publish(a, head(RELEASE_B, "2"), "op-a3", { headsRoot: root });
    expect(rolled.body).toMatchObject({ status: "published", committed_head: head(RELEASE_A, "3") });
    expect(readCorpusHead(heads)).toMatchObject({ release_id: RELEASE_A, generation: "3" });
    const onA3 = openOn(heads, "a", clock, {}, authority);
    expect(onA3.pin).toMatchObject({ release_id: RELEASE_A, generation: "3" });
    expect(onA3.handle_id).not.toBe(onA1.handle_id);
    // The same release answers the same bytes across the fence; the fence itself is in the dependent cache key.
    expect(resolveBytes(onA3, hop(onA3, "entry", CALLS)).byte_digest).toBe(aBytes.byte_digest);
    expect(cacheKey(onA3, "dependent")).not.toBe(cacheKey(onA1, "dependent"));
    expect(cacheKey(onA1, "dependent")).toBe(cacheKey(onA1, "dependent"));
    // B keeps its pinned reader until it closes, then B retires; A is retired only after its last lease drains.
    expect(resolveBytes(onB, hop(onB, "entry", CALLS)).release_id).toBe(RELEASE_B);
    close(onA1); close(onB);
    retireRelease(authority, RELEASE_B);
    refused(() => retireRelease(authority, RELEASE_A), "live");
    close(onA3);
    retireRelease(authority, RELEASE_A);
    expect(readCorpusHead(heads)).toMatchObject({ release_id: RELEASE_A, generation: "3" });
    refused(() => hop(onA3, "entry", CALLS), "closed");
    // Eligibility enforcement: retired storage is not an eligible pin, even when a later CAS points
    // the durable head at it again (C03's publish knows no leases; the pin is where eligibility bites).
    await publish(b, head(RELEASE_A, "3"), "op-b4", { headsRoot: root });
    refused(() => openOn(heads, "b", clock, {}, authority), "retired");
    await publish(a, head(RELEASE_B, "4"), "op-a5", { headsRoot: root });
    refused(() => openOn(heads, "a", clock, {}, authority), "retired");
  });

  it("refuses a read port that does not bind the pinned release", async () => {
    const root = workdir(); const { a, b } = seed(root); const heads = headsOf(root);
    const authority = openAuthority(); const clock = clockFrom(0);
    await publish(a, null, "op-a1", { headsRoot: root });
    await publish(b, head(RELEASE_A, "1"), "op-b2", { headsRoot: root });
    // Reviewer counter-example: opening B's head with A's port returned A's evidence labelled as B.
    refused(() => openOn(heads, "a", clock, {}, authority), "port");
    refused(() => openPinned({ headPath: heads, request: request(), port: { ...port("b", {}, "2"), purpose_ref: "train" }, authority, clock }), "port");
    refused(() => openPinned({ headPath: heads, request: request(), port: { ...port("b", {}, "2"), scope_ref: "elsewhere" }, authority, clock }), "port");
    expect(authority.leases.size).toBe(0);
    const onB = openOn(heads, "b", clock, {}, authority);
    expect(hop(onB, "entry", CALLS).evidence_id).toBe("ev-b-hop");
    expect(authority.leases.size).toBe(1);
  });

  it("checks expiry against the stored lease, not the handle copy", async () => {
    const root = workdir(); const { a } = seed(root); const heads = headsOf(root);
    const authority = openAuthority(); const clock = clockFrom(1_000);
    await publish(a, null, "op-a1", { headsRoot: root });
    const handle = openOn(heads, "a", clock, {}, authority, 500);
    clock.ms = 1_501;
    // Reviewer counter-example: assigning a copy with a later expiry must not bypass expiration.
    handle.lease = { ...handle.lease, expires_at_ms: 999_999 };
    refused(() => hop(handle, "entry", CALLS), "expired");
    // The captured clock is authoritative too: swapping the handle's clock mirror turns nothing back.
    (handle as unknown as { clock: CorpusClock }).clock = clockFrom(0);
    refused(() => hop(handle, "entry", CALLS), "expired");
    refused(() => cacheKey(handle, "dependent"), "expired");
    // Citing another handle's longer-lived stored lease is refused too: a handle cites only its own.
    const other = openOn(heads, "a", clock, {}, authority, 999_999);
    handle.lease = other.lease;
    refused(() => hop(handle, "entry", CALLS), "authority");
    expect(hop(other, "entry", CALLS).release_id).toBe(RELEASE_A);
    // A forged lease id cites no stored lease, so the authority refuses it.
    handle.lease = { ...handle.lease, lease_id: "forged-lease" };
    refused(() => hop(handle, "entry", CALLS), "authority");
  });

  it("refuses substituted evidence and byte digests in resolutions", async () => {
    const root = workdir(); const { a } = seed(root); const heads = headsOf(root);
    const authority = openAuthority(); const clock = clockFrom(0);
    await publish(a, null, "op-a1", { headsRoot: root });
    const handle = openOn(heads, "a", clock, {}, authority);
    const calls = hop(handle, "entry", CALLS);
    // Reviewer counter-example: substitute evidence_id in a valid hop and resolve unrelated evidence.
    refused(() => resolveBytes(handle, { ...calls, evidence_id: "ev-a-other" }), "binding");
    refused(() => resolveBytes(handle, { ...calls, to_id: "elsewhere" }), "binding");
    const mutated = hop(handle, "entry", CALLS);
    (mutated as unknown as { evidence_id: string }).evidence_id = "ev-a-other";
    refused(() => resolveBytes(handle, mutated), "binding");
    const bytes = resolveBytes(handle, calls);
    // Disclosure must verify the supplied byte digest, not ignore it.
    refused(() => disclose(handle, { ...bytes, byte_digest: digest("bytes-a-other") }), "binding");
    refused(() => disclose(handle, { ...calls, evidence_id: "ev-a-other" }), "binding");
    // A genuine bytes change under the port is caught at disclosure against the resolved digest.
    let switched = false;
    const base = port("a");
    const changing: CorpusReadPort = { ...base,
      bytes: (id) => switched ? { offset: "0", length: "99", digest: digest("bytes-switched") } : base.bytes(id) };
    const live = openPinned({ headPath: heads, request: request(), port: changing, authority, clock });
    const liveBytes = resolveBytes(live, hop(live, "entry", CALLS));
    switched = true;
    refused(() => disclose(live, liveBytes), "binding");
    // The untampered chain still discloses.
    expect(disclose(handle, bytes).byte_length).toBe("12");
  });

  it("interrupts publication either side of the swap and recovers on retry", async () => {
    const root = workdir(); const { a, b } = seed(root); const heads = headsOf(root);
    const authority = openAuthority(); const clock = clockFrom(0);
    await publish(a, null, "op-a1", { headsRoot: root });
    const before = openOn(heads, "a", clock, {}, authority);
    // Deterministic fault injection at both publication boundaries (neither relies on chmod, so both fail
    // under root as well): before the swap the fence ticket directory is a regular file, so publish() is
    // refused before its commit point; after the swap opening op-a3's receipt temporary for write is
    // refused, so the receipt write fails with the head already landed.
    const ticketDir = `${heads}.tickets`;
    rmSync(ticketDir, { recursive: true, force: true });
    writeFileSync(ticketDir, "injected fault: the ticket directory is a file\n");
    await expect(publish(b, head(RELEASE_A, "1"), "op-b2", { headsRoot: root })).rejects.toThrow(/EEXIST/);
    rmSync(ticketDir, { force: true });
    expect(readCorpusHead(heads)).toMatchObject({ release_id: RELEASE_A, generation: "1" });
    expect(existsSync(operationPath(root, "op-b2"))).toBe(false);
    restartAuthority(authority);
    refused(() => hop(before, "entry", CALLS), "authority");
    expect(hop(openOn(heads, "a", clock, {}, authority), "entry", CALLS).release_id).toBe(RELEASE_A);
    const landed = await publish(b, head(RELEASE_A, "1"), "op-b2", { headsRoot: root });
    expect(landed.body.committed_head).toEqual(head(RELEASE_B, "2"));
    // After the swap: reading op-b2's committed receipt and checking op-a3's absent receipt succeed,
    // requests/pending.json and the head.json swap to a3 land, and only creating op-a3's receipt
    // temporary (openSync(..., "w")) is refused regardless of uid; the acknowledgment is lost.
    receiptFault.prefix = `${operationPath(root, "op-a3")}.`;
    await expect(publish(a, head(RELEASE_B, "2"), "op-a3", { headsRoot: root })).rejects.toThrow(/ENOENT/);
    receiptFault.prefix = "";
    expect(readCorpusHead(heads)).toMatchObject({ release_id: RELEASE_A, generation: "3", operation_id: "op-a3" });
    expect(existsSync(operationPath(root, "op-a3"))).toBe(false);
    expect(hop(openOn(heads, "a", clock, {}, authority), "entry", CALLS).release_id).toBe(RELEASE_A);
    const recovered = await publish(a, head(RELEASE_B, "2"), "op-a3", { headsRoot: root });
    expect(recovered.body).toMatchObject({ status: "published", committed_head: head(RELEASE_A, "3") });
    expect(JSON.parse(readFileSync(operationPath(root, "op-a3"), "utf8"))).toEqual(recovered);
    expect(readCorpusHead(heads)).toMatchObject({ release_id: RELEASE_A, generation: "3" });
  });

  it("r3_port binding authenticates the complete pin, not three declared fields", async () => {
    const root = workdir(); const { a, b } = seed(root); const heads = headsOf(root);
    const authority = openAuthority(); const clock = clockFrom(0);
    await publish(a, null, "op-a1", { headsRoot: root });
    await publish(b, head(RELEASE_A, "1"), "op-b2", { headsRoot: root });
    // Reviewer counter-example verbatim: A's port relabelled with B's release_id must not serve A under B;
    // its generation (and every other pin field) still declares A, so the complete pin refuses it.
    refused(() => openPinned({ headPath: heads, request: request(), port: { ...port("a"), release_id: RELEASE_B }, authority, clock }), "port");
    // Any single pin field relabelled refuses: generation, view, cursors, policy, scorer, frame, valid instant.
    const relabelled: CorpusReadPort[] = [
      { ...port("b", {}, "2"), generation: "1" },
      { ...port("b", {}, "2"), field_view_digest: digest("other-view") },
      { ...port("b", {}, "2"), system_cursors: [{ authority: "git", cursor: "8" }] },
      { ...port("b", {}, "2"), policy_digest: digest("other-policy") },
      { ...port("b", {}, "2"), scorer_digest: digest("other-scorer") },
      { ...port("b", {}, "2"), frame_root: digest("other-frame") },
      { ...port("b", {}, "2"), valid_as_of_ms: "1700000000001" },
    ];
    for (const forged of relabelled)
      refused(() => openPinned({ headPath: heads, request: request(), port: forged, authority, clock }), "port");
    const incomplete = { ...port("b", {}, "2") } as unknown as Record<string, unknown>;
    delete incomplete["frame_root"];
    refused(() => openPinned({ headPath: heads, request: request(), port: incomplete as unknown as CorpusReadPort, authority, clock }), "port");
    expect(authority.leases.size).toBe(0);
    // The genuine complete B port opens and serves B; mutating that port object afterwards changes nothing:
    // the methods and pin fields captured at open are the ones this handle reads through.
    const genuine = port("b", {}, "2");
    const onB = openPinned({ headPath: heads, request: request(), port: genuine, authority, clock });
    (genuine as unknown as { generation: string }).generation = "9";
    (genuine as unknown as { hop: CorpusReadPort["hop"] }).hop = () => ({ to_id: "evil", evidence_id: "ev-a-hop" });
    expect(hop(onB, "entry", CALLS).evidence_id).toBe("ev-b-hop");
    expect(resolveBytes(onB, hop(onB, "entry", CALLS)).byte_digest).toBe(digest("bytes-b"));
  });

  it("r3_provenance: a resolution is usable only by the handle that issued it, even at the same pin", async () => {
    const root = workdir(); const { a } = seed(root); const heads = headsOf(root);
    const authority = openAuthority(); const clock = clockFrom(0);
    await publish(a, null, "op-a1", { headsRoot: root });
    const first = openOn(heads, "a", clock, {}, authority);
    const second = openOn(heads, "a", clock, {}, authority);
    // Same open, same pin, same handle_id: provenance must still name the issuing handle object.
    expect(second.handle_id).toBe(first.handle_id);
    const calls = hop(first, "entry", CALLS); const bytes = resolveBytes(first, calls);
    refused(() => resolveBytes(second, calls), "binding");
    refused(() => disclose(second, bytes), "binding");
    refused(() => disclose(second, calls), "binding");
    expect(resolveBytes(first, calls).evidence_id).toBe("ev-a-hop");
    expect(disclose(first, bytes).byte_length).toBe("12");
    const secondCalls = hop(second, "entry", CALLS);
    refused(() => resolveBytes(first, secondCalls), "binding");
    expect(resolveBytes(second, secondCalls).byte_digest).toBe(digest("bytes-a"));
  });

  it("r3_lease: in-place mutation of the exposed or stored lease cannot extend expiry", async () => {
    const root = workdir(); const { a } = seed(root); const heads = headsOf(root);
    const authority = openAuthority(); const clock = clockFrom(1_000);
    await publish(a, null, "op-a1", { headsRoot: root });
    const handle = openOn(heads, "a", clock, {}, authority, 500);
    clock.ms = 1_501;
    // Reviewer counter-example: the exposed lease and the stored lease are not one object, so writing
    // expires_at_ms in place (Reflect.set, which a frozen copy refuses without throwing) extends nothing.
    expect(Reflect.set(handle.lease, "expires_at_ms", 999_999)).toBe(false);
    refused(() => hop(handle, "entry", CALLS), "expired");
    const stored = authority.leases.get(handle.lease.lease_id) as Lease;
    expect(Reflect.set(stored, "expires_at_ms", 999_999)).toBe(false);
    refused(() => hop(handle, "entry", CALLS), "expired");
    refused(() => cacheKey(handle, "dependent"), "expired");
    // Replacing the stored lease under the same id with a later expiry is a substitution, refused as such.
    authority.leases.set(handle.lease.lease_id, { ...stored, expires_at_ms: 999_999 });
    refused(() => hop(handle, "entry", CALLS), "authority");
    // Restoring the genuine stored lease revives nothing by itself (the clock still rules) but renewal works.
    authority.leases.set(handle.lease.lease_id, stored);
    refused(() => hop(handle, "entry", CALLS), "expired");
    const renewed = renewLease(handle, 500);
    expect(renewed.expires_at_ms).toBe(2_001);
    expect(hop(handle, "entry", CALLS).evidence_id).toBe("ev-a-hop");
    expect(Reflect.set(handle.lease, "expires_at_ms", 0)).toBe(false);
    expect(hop(handle, "entry", CALLS).evidence_id).toBe("ev-a-hop");
  });

  it("r3_commands: no command path reaches the head or a pin except through leases", () => {
    // The r2 open point: absence of a leases import in commands.ts alone proves nothing about unchecked reads.
    // Walk the whole relative-import closure of every commands module: the durable head store, the fence,
    // the publisher and leases must be unreachable, and no reached file may read head.json or open a pin.
    const corpusDir = join(REPO, "src", "corpus");
    const entries = readdirSync(corpusDir).filter((name) => name.startsWith("commands")).sort();
    expect(entries).toEqual(["commands-extract.ts", "commands-shared.ts", "commands-verify-split.ts", "commands-verify.ts", "commands.ts"]);
    const visited = new Set<string>(); const queue = entries.map((name) => join(corpusDir, name));
    const banned = (resolved: string): boolean => resolved.endsWith(join("corpus", "leases.ts"))
      || resolved.endsWith(join("corpus", "publish.ts")) || resolved.includes(join("storage", "corpus-head"))
      || resolved.includes(join("storage", "publication-fence"));
    while (queue.length > 0) {
      const file = queue.pop() as string;
      if (visited.has(file) || !existsSync(file)) continue;
      visited.add(file);
      const text = readFileSync(file, "utf8");
      expect(text, file).not.toMatch(/readCorpusHead|openPinned|head\.json|CorpusReadPort|PinnedHandle/);
      for (const match of text.matchAll(/(?:from\s+|import\s*\(\s*)["'](\.[^"']*\.js)["']/g)) {
        const resolved = join(dirname(file), (match[1] as string).replace(/\.js$/, ".ts"));
        expect(banned(resolved), `${file} must not import ${match[1]}`).toBe(false);
        if (existsSync(resolved)) queue.push(resolved);
      }
    }
    expect(visited.size).toBeGreaterThan(entries.length);
    for (const file of visited) expect(banned(file), file).toBe(false);
  });

  it("leaves commands unchanged: no checked-handle import", () => {
    // commands.ts registers only verify and verify-split over sealed manifests; none of the command
    // modules opens a pin or reads through a port, so no CLI path can bypass a checked handle.
    const files = readdirSync(join(REPO, "src", "corpus")).filter((name) => name.startsWith("commands"));
    expect(files.length).toBeGreaterThan(0);
    for (const name of files)
      expect(readFileSync(join(REPO, "src", "corpus", name), "utf8"), name).not.toMatch(/from\s+["']\.\/leases\.js["']/);
  });
});
