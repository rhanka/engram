import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { materialize, openManaged, revokeLease, withdraw } from "../../src/corpus/eligibility.js";
import { digestFor } from "../../src/corpus/identity.js";
import { ManagedLatentCapabilityError, managedLatentQuery, type ManagedLatentEdge } from "../../src/corpus/latent-lease.js";
import { hop, openAuthority, openPinned } from "../../src/corpus/leases.js";
import { corpusHeadPath, writeCorpusHead } from "../../src/storage/corpus-head.js";
import { createWireValidator, type WireEnvelope } from "../../src/corpus/wire.js";

const asset = (path: string) => readFileSync(new URL(`../fixtures/corpus/l04/${path}`, import.meta.url));
const { query } = JSON.parse(asset("fixtures/memory/wire-vectors.json").toString("utf8"));
const validate = createWireValidator(asset);
const digest = (seed: string) => digestFor("w06-test", seed);
const scratch: string[] = [];
afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function fixture() {
  const tempRoot = join(".tmp", "tmpdir");
  mkdirSync(tempRoot, { recursive: true });
  const root = mkdtempSync(join(tempRoot, "w06-"));
  scratch.push(root);
  const { domain, body } = query.messages.read.envelope;
  const { kind, prefixFence, depth, scorerDigest, encoderDigest, addressF32Le, relationBiases, frontier, limits, ...rawView } = body;
  const view = { ...rawView, scope: randomUUID(), frameRoot: digest("frame") };
  const headPath = corpusHeadPath(root, view.scope, view.purpose);
  mkdirSync(dirname(headPath), { recursive: true });
  const head = { release_id: view.release, generation: "1", operation_id: randomUUID(), payload_digest: digest("head") };
  writeCorpusHead(headPath, head);
  const pin = {
    scope_ref: view.scope, purpose_ref: view.purpose, field_view_digest: view.fieldViewDigest,
    valid_as_of_ms: view.validTimeMs, system_cursors: view.systemCursors, policy_digest: view.policyDigest,
    scorer_digest: scorerDigest, frame_root: view.frameRoot,
  };
  const a = digest("assertion-a");
  const b = digest("assertion-b");
  const evidence = new Map([[a, digest("evidence-a")], [b, digest("evidence-b")]]);
  const bytes = vi.fn((id: string) => ({ offset: "0", length: "8", digest: digest(id) }));
  const port = {
    ...head, ...pin, alias: () => null, bytes,
    hop: (from: string, id: string) => from === "dispatch" && evidence.has(id)
      ? { to_id: "Blue", evidence_id: evidence.get(id)! } : null,
  };
  const open = () => {
    const handle = openPinned({ headPath, request: pin, port, authority: openAuthority() });
    const result = openManaged({ handle, binding: { revocable: false } });
    if (result.status !== "open") throw new Error(result.detail);
    return result.managed;
  };
  const managed = open();
  const edges: ManagedLatentEdge[] = [a, b].map((logicalId) => ({
    logicalId, next: "Blue", prefix: 32n, predicate: "default_backend", direction: "forward",
    support: hop(managed.handle, "dispatch", logicalId),
  }));
  const adjacency = new Map([["dispatch", edges]]);
  const binding = { hasMemoryIdentity: true, managed, view, prefixFence: BigInt(prefixFence), encoderDigest, adjacency };
  const scorer = { scorerDigest, encoderDigest, score: vi.fn(() => 0.25) };
  const request = (changes = {}): WireEnvelope => {
    const requestBody = { ...body, ...view, ...changes };
    return { domain, body: requestBody, bodyDigest: digestFor(domain, requestBody) };
  };
  const run = (input: unknown = request(), nowMs = () => 0n) =>
    managedLatentQuery(validate, input, binding, scorer, nowMs);
  return { run, managed, scorer, bytes, edges, request, binding, open };
}

const revoked = {
  selected: [], bytes: "0", status: "error", coverage: "unknown", bindingLimit: null,
  error: "revoked-lease", revalidation: "revoked",
};

it("returns a canonical pin-bound receipt whose selections and bytes ignore the suffix", () => {
  const { run, edges, managed, bytes } = fixture();
  const result = run();
  expect(result.envelope.body).toMatchObject({
    selected: [...edges].sort((a, b) => a.logicalId.localeCompare(b.logicalId)).map((edge) => ({
      logicalId: edge.logicalId,
      evidence: [{ evidenceId: edge.support.evidence_id, handle: managed.handle.handle_id }],
    })),
    bytes: "16", visits: "2", status: "ok", coverage: "complete", revalidation: "eligible",
  });
  expect(validate("query", "receipt", result.envelope)).toEqual(result);
  for (const suffix of query.context.suffixes) {
    edges.push({ ...edges[0]!, next: suffix, prefix: 33n });
    bytes.mockClear();
    expect(run()).toEqual(result);
    expect(bytes).toHaveBeenCalledTimes(4);
  }
});

it("discloses no selections or bytes when another pin withdraws a cached neighbour before reply", () => {
  const { run, managed, edges, scorer, open } = fixture();
  const support = edges[0]!.support;
  expect(materialize(managed, support).disclosed_bytes).toBe("8");
  const other = open();
  scorer.score.mockReturnValueOnce(0.25).mockImplementationOnce(() => {
    withdraw(other, support.evidence_id);
    return 0.25;
  });
  expect(run().envelope.body).toMatchObject({ ...revoked, visits: "2" });
  scorer.score.mockClear();
  expect(run().envelope.body).toMatchObject(revoked);
  expect(scorer.score).not.toHaveBeenCalled();
});

it("discloses no selections or bytes when the lease is revoked after scoring", () => {
  const { run, managed, scorer } = fixture();
  scorer.score.mockReturnValueOnce(0.25).mockImplementationOnce(() => {
    revokeLease(managed);
    return 0.25;
  });
  expect(run().envelope.body).toMatchObject({ ...revoked, visits: "2" });
  scorer.score.mockClear();
  expect(run().envelope.body).toMatchObject({ ...revoked, visits: "0" });
  expect(scorer.score).not.toHaveBeenCalled();
});

it("refuses reads without a memory identity without invoking read or scorer ports", () => {
  const { run, binding, bytes, scorer } = fixture();
  binding.hasMemoryIdentity = false;
  expect(() => run()).toThrow(ManagedLatentCapabilityError);
  expect(bytes).not.toHaveBeenCalled();
  expect(scorer.score).not.toHaveBeenCalled();
});

it("rejects a differently issued hop even when its pin has the same identifier", () => {
  const { run, open, edges, bytes, scorer } = fixture();
  const foreign = hop(open().handle, "dispatch", edges[0]!.support.assertion_id);
  edges[0] = { ...edges[0]!, support: foreign };
  expect(run().envelope.body).toMatchObject(revoked);
  expect(bytes).not.toHaveBeenCalled();
  expect(scorer.score).not.toHaveBeenCalled();
});

it("rejects selected bytes whose digest changes after scoring even at the same length", () => {
  const { run, bytes, scorer } = fixture();
  scorer.score.mockReturnValueOnce(0.25).mockImplementationOnce(() => {
    bytes.mockReturnValue({ offset: "0", length: "8", digest: digest("changed") });
    return 0.25;
  });
  expect(run().envelope.body).toMatchObject({ ...revoked, visits: "2" });
});

it("only resolves evidence metadata for edges within the visit budget", () => {
  const { run, bytes, scorer, request } = fixture();
  const limits = query.messages.read.envelope.body.limits;
  expect(run(request({ limits: { ...limits, visits: "1" } })).envelope.body).toMatchObject({
    bytes: "8", visits: "1", status: "truncated", coverage: "partial", bindingLimit: "visits",
  });
  expect(bytes).toHaveBeenCalledTimes(2);
  expect(scorer.score).toHaveBeenCalledTimes(1);
});
