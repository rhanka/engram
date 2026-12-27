import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect } from "vitest";
import { advanceFrame } from "../../src/corpus/frame-commit.js";
import { recoverFrame } from "../../src/corpus/frame-recovery.js";
import { openManaged, revokeLease, selectCandidates, withdraw } from "../../src/corpus/eligibility.js";
import { digestFor } from "../../src/corpus/identity.js";
import type { SessionHandoffCapture } from "../../src/corpus/index.js";
import { managedLatentQuery, type ManagedLatentEdge } from "../../src/corpus/latent-lease.js";
import { hop, openAuthority, openPinned } from "../../src/corpus/leases.js";
import { createWireValidator, type WireEnvelope } from "../../src/corpus/wire.js";
import { canonicalBytes } from "../../src/ontology-guardian/canonical-core.js";
import { createSqliteSessionFrontJournalV1 } from "../../src/session-front/journal.js";
import { corpusHeadPath, writeCorpusHead } from "../../src/storage/corpus-head.js";

export const asset = (path: string) => readFileSync(new URL(`../fixtures/corpus/l04/${path}`, import.meta.url));
export const digest = (seed: unknown) => digestFor("engram/w07-fixture/v1", seed);
export const sha256 = (bytes: string | Uint8Array) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
export const producer = "engram-w07-fixture";
export const scope = "w07-session-fixture";
const purpose = "conformance";
const policyDigest = digest("fixture-policy");
const header = { schemaMajor: 1, producer, scope, purpose, policyDigest, requiredFeatures: [] };
const frameDomain = "graphlm/session-handoff/v1";
const queryDomain = "graphlm/latent-query/v1";
const request = (domain: string, fields: Record<string, unknown>): WireEnvelope => {
  const body = { ...header, ...fields, kind: "request" as const };
  return { domain, body, bodyDigest: digestFor(domain, body) };
};
const validate = createWireValidator(asset);

async function frameCapture(root: string) {
  const artifact = Buffer.from("W07 fixture artifact");
  const range = { blobDigest: sha256(artifact), begin: "4", end: "11", sliceDigest: sha256(artifact.subarray(4, 11)) };
  const binding = {
    producer, scope, purpose, policyDigest, task: "w07-task", branch: "w07-branch",
    journal: { tenantId: "fixture-tenant", workspaceId: "fixture-workspace", derivedWorktreeId: "fixture-tree",
      sessionPseudoId: "w07-session", mandateId: "w07-mandate" },
  };
  const delta = { bindings: [], plan: [], nextStep: null, decisions: [], artifacts: [range],
    lastTool: { operationId: "fixture-tool", receiptDigest: null, intentDigest: digest("tool-intent") } };
  const genesis = request(frameDomain, {
    operation: "advanceFrame", task: binding.task, branch: binding.branch, operationId: "fixture-genesis",
    expectedParent: null, observedEventIds: [], visibleThrough: "0", delta,
  });
  const events = {
    async readVisibleThrough() { return 0n; },
    async readEvent() { return null; },
    async readArtifact() { return artifact; },
  };
  const storePath = join(root, "journal.sqlite");
  const open = () => createSqliteSessionFrontJournalV1(storePath);
  const advance = (input: WireEnvelope) => advanceFrame(validate, input, binding, events, open());
  function bytes(result: Awaited<ReturnType<typeof advanceFrame>>) {
    if (!result.ok) throw new Error(result.error.code);
    return Buffer.from(result.value.receiptBytes);
  }
  const genesisBytes = bytes(await advance(genesis));
  const genesisReply = JSON.parse(genesisBytes.toString("utf8")) as WireEnvelope;
  const toolDigest = digest("fixture-tool-result");
  let effects = 0;
  const tool = {
    async reconcile() {
      return effects ? { status: "applied" as const, receiptDigest: toolDigest } : { status: "absent" as const };
    },
    async execute() { effects += 1; },
  };
  const recover = () => recoverFrame(validate, genesis, binding, events, open(), tool);
  const successor = request(frameDomain, {
    ...genesis.body, operationId: digestFor("engram-corpus/frame-tool-completion/v1", genesis.bodyDigest),
    expectedParent: genesisReply.body.committedRoot, delta: { ...delta, lastTool: { ...delta.lastTool, receiptDigest: toolDigest } },
  });
  const successorBytes = bytes(await recover());
  expect(bytes(await recover())).toEqual(successorBytes);
  expect(effects).toBe(1);
  const replay = bytes(await advance(genesis));
  expect(replay).toEqual(genesisBytes);
  const racingWriter = request(frameDomain, { ...successor.body, operationId: "fixture-racer" });
  const conflictingRetry = request(frameDomain, { ...genesis.body, expectedParent: genesisReply.body.committedRoot });
  return {
    artifact, replay,
    messages: {
      genesis, genesisReply, successor, successorReply: JSON.parse(successorBytes.toString("utf8")) as WireEnvelope,
      racingWriter, racingConflict: JSON.parse(bytes(await advance(racingWriter)).toString("utf8")) as WireEnvelope,
      conflictingRetry, retryConflict: JSON.parse(bytes(await advance(conflictingRetry)).toString("utf8")) as WireEnvelope,
    },
  };
}

function queryCapture(root: string, frameRoot: string) {
  const view = { ...header, release: digest("release"), frameRoot, validTimeMs: "10", systemCursors: [{ authority: "fixture-authority", cursor: "1" }],
    fieldViewDigest: digest("field-view") } as const;
  const ids = ["candidate-a", "candidate-b", "candidate-c"].map(digest).sort();
  const scorer = { scorerDigest: digest("scorer"), encoderDigest: digest("encoder"),
    score: (address: Readonly<Float32Array>, id: string) => address[0]! * (id === ids[2] ? 2 : 1) };
  const headPath = corpusHeadPath(root, scope, purpose);
  mkdirSync(dirname(headPath), { recursive: true });
  const head = { release_id: view.release, generation: "1", operation_id: "fixture-head", payload_digest: digest("head") };
  writeCorpusHead(headPath, head);
  const pin = { scope_ref: scope, purpose_ref: purpose, field_view_digest: view.fieldViewDigest,
    valid_as_of_ms: view.validTimeMs, system_cursors: view.systemCursors, policy_digest: policyDigest,
    scorer_digest: scorer.scorerDigest, frame_root: frameRoot };
  const port = {
    ...head, ...pin, alias: () => null,
    bytes: (id: string) => ({ offset: "0", length: "8", digest: digest(id) }),
    hop: (from: string, id: string) => from === "entry" && ids.includes(id)
      ? { to_id: "destination", evidence_id: digest(id) } : null,
  };
  const handle = openPinned({ headPath, request: pin, port, authority: openAuthority() });
  const opened = openManaged({ handle, binding: { revocable: false } });
  if (opened.status !== "open") throw new Error(opened.detail);
  const { managed } = opened;
  const edges: ManagedLatentEdge[] = [...ids].reverse().map((logicalId) => ({
    logicalId, next: "destination", prefix: 1n, predicate: "example", direction: "forward",
    support: hop(handle, "entry", logicalId),
  }));
  const binding = { hasMemoryIdentity: true, managed, view, prefixFence: 2n, encoderDigest: scorer.encoderDigest };
  const limits = { k: 3, visits: "8", bytes: "24", deadlineMs: "200" };
  const address = Buffer.alloc(512);
  address.writeFloatLE(0.25);
  const make = (changes = {}) => request(queryDomain, {
    ...view, prefixFence: "2", depth: 1, scorerDigest: scorer.scorerDigest, encoderDigest: scorer.encoderDigest,
    addressF32Le: address.toString("base64url"), relationBiases: [], frontier: ["entry"], limits, ...changes,
  });
  const run = (input: WireEnvelope, snapshot = edges) => managedLatentQuery(validate, input, {
    ...binding, adjacency: new Map([["entry", snapshot]]),
  }, scorer, () => 0n).envelope;
  const read = make();
  const readReply = run(read);
  const suffixes = ["w07-suffix-a", "w07-suffix-b"];
  for (const suffix of suffixes) {
    expect(run(read, [...edges, { ...edges[0]!, next: suffix, prefix: 3n }])).toEqual(readReply);
  }
  const byteCapped = make({ limits: { ...limits, bytes: "8" } });
  const capTwo = make({ limits: { ...limits, bytes: "16" } });
  const capTwoReply = run(capTwo);
  const wrongScorer = make({ scorerDigest: digest("foreign-scorer") });
  const laterPrefix = make({ prefixFence: "3" });
  const deadline = make({ limits: { ...limits, deadlineMs: "0" } });
  const emptyReply = run(read, []);
  const truncatedReply = run(byteCapped);
  const wrongScorerReply = run(wrongScorer);
  const laterPrefixReply = run(laterPrefix);
  const deadlineReply = run(deadline);
  const withheldLogicalId = ids[0]!;
  expect(withdraw(managed, digest(withheldLogicalId)).status).toBe("ok");
  const eligible = selectCandidates(managed, edges.map(({ support }) => support));
  expect(eligible.selected).toEqual([ids[2], ids[1]]);
  const withdrawnReply = run(read, edges.filter(({ support }) => eligible.selected.includes(support.assertion_id)));
  revokeLease(managed);
  const revokedReply = run(read);
  return {
    capTwo, capTwoReply, prefix: [7, 11, 13], suffixes, withheldLogicalId,
    messages: { read, readReply, withdrawnReply, emptyReply, byteCapped, truncatedReply, wrongScorer,
      wrongScorerReply, laterPrefix, laterPrefixReply, deadline, deadlineReply, revokedReply },
  };
}

const attestation = {
  engramCommit: "d7db503895956cc65a3a5ba2ca2d98913a3aeb2f",
  releaseManifestDigest: digest("fixture-release"), transportDigest: digest("fixture-transport"),
};
export async function sessionHandoffFixture(root: string) {
  mkdirSync(root, { recursive: true });
  const frame = await frameCapture(root);
  const { capTwo, capTwoReply, ...query } = queryCapture(root, String(frame.messages.successorReply.body.committedRoot));
  const capture: SessionHandoffCapture = { provenance: "fixture", frame, query, attestation, excludedFrameRoots: [] };
  const twoOfThree: SessionHandoffCapture = { ...capture, query: { ...query, messages: { ...query.messages, byteCapped: capTwo, truncatedReply: capTwoReply } } };
  return { capture, twoOfThree };
}
