import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, it } from "vitest";
import { advanceFrame } from "../../src/corpus/frame-commit.js";
import { recoverFrame } from "../../src/corpus/frame-recovery.js";
import { openManaged, revokeLease, withdraw } from "../../src/corpus/eligibility.js";
import { digestFor } from "../../src/corpus/identity.js";
import { encodeSessionHandoff } from "../../src/corpus/index.js";
import { managedLatentQuery, type ManagedLatentEdge } from "../../src/corpus/latent-lease.js";
import { hop, openAuthority, openPinned } from "../../src/corpus/leases.js";
import { createWireValidator, type WireEnvelope } from "../../src/corpus/wire.js";
import { canonicalBytes } from "../../src/ontology-guardian/canonical-core.js";
import { createSqliteSessionFrontJournalV1 } from "../../src/session-front/journal.js";
import { corpusHeadPath, writeCorpusHead } from "../../src/storage/corpus-head.js";

const asset = (path: string) => readFileSync(new URL(`../fixtures/corpus/l04/${path}`, import.meta.url));
const digest = (seed: unknown) => digestFor("engram/w07-fixture/v1", seed);
const sha256 = (bytes: string | Buffer) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const producer = "engram-w07-fixture";
const scope = "w07-session-fixture";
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
  const scorer = { scorerDigest: digest("scorer"), encoderDigest: digest("encoder"), score: () => 0.25 };
  const headPath = corpusHeadPath(root, scope, purpose);
  mkdirSync(dirname(headPath), { recursive: true });
  const head = { release_id: view.release, generation: "1", operation_id: "fixture-head", payload_digest: digest("head") };
  writeCorpusHead(headPath, head);
  const pin = { scope_ref: scope, purpose_ref: purpose, field_view_digest: view.fieldViewDigest,
    valid_as_of_ms: view.validTimeMs, system_cursors: view.systemCursors, policy_digest: policyDigest,
    scorer_digest: scorer.scorerDigest, frame_root: frameRoot };
  const ids = [digest("candidate-a"), digest("candidate-b")].sort();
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
  const limits = { k: 3, visits: "8", bytes: "16", deadlineMs: "200" };
  const make = (changes = {}) => request(queryDomain, {
    ...view, prefixFence: "2", depth: 1, scorerDigest: scorer.scorerDigest, encoderDigest: scorer.encoderDigest,
    addressF32Le: Buffer.alloc(512).toString("base64url"), relationBiases: [], frontier: ["entry"], limits, ...changes,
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
  const wrongScorer = make({ scorerDigest: digest("foreign-scorer") });
  const laterPrefix = make({ prefixFence: "3" });
  const deadline = make({ limits: { ...limits, deadlineMs: "0" } });
  const emptyReply = run(read, []);
  const truncatedReply = run(byteCapped);
  const wrongScorerReply = run(wrongScorer);
  const laterPrefixReply = run(laterPrefix);
  const deadlineReply = run(deadline);
  const withheldLogicalId = ids[0]!;
  withdraw(managed, digest(withheldLogicalId));
  const withdrawnReply = run(read, edges.filter((edge) => edge.logicalId !== withheldLogicalId));
  revokeLease(managed);
  const revokedReply = run(read);
  return {
    prefix: [7, 11], suffixes, withheldLogicalId,
    messages: { read, readReply, withdrawnReply, emptyReply, byteCapped, truncatedReply, wrongScorer,
      wrongScorerReply, laterPrefix, laterPrefixReply, deadline, deadlineReply, revokedReply },
  };
}

it("emits a labelled GraphLM session fixture from Engram journal and managed-read receipts", async () => {
  const tempRoot = process.env.TMPDIR ?? ".tmp/tmpdir";
  mkdirSync(tempRoot, { recursive: true });
  const root = mkdtempSync(join(tempRoot, "w07-"));
  try {
    const frame = await frameCapture(root);
    const query = queryCapture(root, String(frame.messages.successorReply.body.committedRoot));
    const vectors = JSON.parse(asset("fixtures/memory/wire-vectors.json").toString("utf8"));
    const excludedFrameRoots = [vectors.frame.messages.genesisReply, vectors.frame.messages.successorReply]
      .map((entry) => entry.envelope.body.committedRoot as string);
    const attestation = { engramCommit: "d7db503895956cc65a3a5ba2ca2d98913a3aeb2f", releaseManifestDigest: digest("fixture-release"), transportDigest: digest("fixture-transport") };
    const input = { provenance: "fixture" as const, frame, query, attestation, excludedFrameRoots };
    const result = encodeSessionHandoff(input);
    const path = join(root, "handoff.json");
    writeFileSync(path, result.bytes);
    const raw = readFileSync(path);
    expect(result.digest).toBe(sha256(raw));
    const bundle = JSON.parse(raw.toString("utf8"));
    expect(bundle).toMatchObject({ schema: "graphlm_session_handoff_v1", producer, provenance: "fixture" });
    expect(producer).not.toBe(vectors.frame.messages.genesis.envelope.body.producer);
    expect(Buffer.from(bundle.frame.artifactBytesBase64url, "base64url")).toEqual(frame.artifact);
    for (const [family, messages] of [["frame", frame.messages], ["query", query.messages]] as const) {
      expect(Object.keys(bundle[family].messages).sort()).toEqual(Object.keys(messages).sort());
      for (const [name, envelope] of Object.entries(messages)) {
        expect(envelope.body.producer).toBe(producer);
        expect(bundle[family].messages[name]).toEqual({ envelope, canonicalPreimage: canonicalBytes(envelope.body) });
      }
    }
    const { genesisReply, successorReply, racingConflict, retryConflict } = frame.messages;
    const genesisRoot = genesisReply.body.committedRoot;
    const successorRoot = successorReply.body.committedRoot;
    expect(genesisRoot).not.toBe(successorRoot);
    expect(excludedFrameRoots).not.toContain(genesisRoot);
    expect(excludedFrameRoots).not.toContain(successorRoot);
    expect(successorReply.body).toMatchObject({ committedParent: genesisRoot, toolReceiptDigest: digest("fixture-tool-result") });
    expect([racingConflict.body.status, retryConflict.body.status]).toEqual(["conflict", "conflict"]);
    expect(bundle.query.context).toEqual({
      prefixFence: "2", scorerDigest: query.messages.read.body.scorerDigest, prefix: query.prefix,
      prefixDigest: sha256(canonicalBytes(query.prefix)), suffixes: query.suffixes, withheldLogicalId: query.withheldLogicalId,
      expectedSelection: query.messages.readReply.body.selected,
    });
    const expected = [
      ["readReply", "ok", null, "16"], ["withdrawnReply", "ok", null, "8"], ["emptyReply", "empty", null, "0"],
      ["truncatedReply", "truncated", null, "8"], ["wrongScorerReply", "error", "wrong-scorer", "0"],
      ["laterPrefixReply", "error", "later-prefix", "0"], ["deadlineReply", "error", "deadline", "0"],
      ["revokedReply", "error", "revoked-lease", "0"],
    ];
    for (const [name, status, error, bytes] of expected) {
      expect(bundle.query.messages[name!].envelope.body).toMatchObject({ status, error, bytes });
    }
    const attestationBody = { producerId: producer, ...attestation, evolMilestones: ["EVOL-13", "EVOL-14"] };
    const { externalAttestation, ...payload } = bundle;
    expect(externalAttestation).toEqual({ ...attestationBody,
      attestationDigest: `sha256:${createHash("sha256").update("graphlm/external-session-attestation/v1\0")
        .update(canonicalBytes({ ...attestationBody, provenance: "fixture",
          payloadDigest: sha256(canonicalBytes(payload)), roots: [genesisRoot, successorRoot] })).digest("hex")}` });
    expect(() => encodeSessionHandoff({ ...input, excludedFrameRoots: [String(genesisRoot)] })).toThrow(/root/i);
    expect(() => encodeSessionHandoff({ ...input, frame: { ...frame, replay: frame.artifact } })).toThrow(/replay/i);
    expect(() => encodeSessionHandoff({ ...input, provenance: "host-capture" })).toThrow(/fixture/i);
    expect(() => encodeSessionHandoff({ ...input, query: { ...query,
      messages: { ...query.messages, readReply: query.messages.emptyReply } } })).toThrow(/readReply/);
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});
