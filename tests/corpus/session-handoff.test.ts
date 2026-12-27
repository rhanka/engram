import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { advanceFrame } from "../../src/corpus/frame-commit.js";
import { recoverFrame } from "../../src/corpus/frame-recovery.js";
import { openManaged, revokeLease, selectCandidates, withdraw } from "../../src/corpus/eligibility.js";
import { digestFor } from "../../src/corpus/identity.js";
import { encodeSessionHandoff, type SessionHandoffCapture } from "../../src/corpus/index.js";
import { managedLatentQuery, type ManagedLatentEdge } from "../../src/corpus/latent-lease.js";
import { hop, openAuthority, openPinned } from "../../src/corpus/leases.js";
import { createWireValidator, type WireEnvelope } from "../../src/corpus/wire.js";
import { canonicalBytes } from "../../src/ontology-guardian/canonical-core.js";
import { createSqliteSessionFrontJournalV1 } from "../../src/session-front/journal.js";
import { corpusHeadPath, writeCorpusHead } from "../../src/storage/corpus-head.js";

const asset = (path: string) => readFileSync(new URL(`../fixtures/corpus/l04/${path}`, import.meta.url));
const digest = (seed: unknown) => digestFor("engram/w07-fixture/v1", seed);
const sha256 = (bytes: string | Uint8Array) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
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

const vectors = JSON.parse(asset("fixtures/memory/wire-vectors.json").toString("utf8"));
const l04Roots = [
  vectors.frame.messages.genesisReply, vectors.frame.messages.successorReply,
  vectors.negatives.frame.conflictingRetryAcknowledged,
].map(({ envelope }) => envelope.body.committedRoot as string);
const attestation = {
  engramCommit: "d7db503895956cc65a3a5ba2ca2d98913a3aeb2f",
  releaseManifestDigest: digest("fixture-release"), transportDigest: digest("fixture-transport"),
};
let root: string;
let input: SessionHandoffCapture;
let twoOfThree: SessionHandoffCapture;
const encode = (capture: SessionHandoffCapture) => encodeSessionHandoff(capture);

beforeAll(async () => {
  const tempRoot = process.env.TMPDIR ?? ".tmp/tmpdir";
  mkdirSync(tempRoot, { recursive: true });
  root = mkdtempSync(join(tempRoot, "w07-"));
  const frame = await frameCapture(root);
  const { capTwo, capTwoReply, ...query } = queryCapture(root, String(frame.messages.successorReply.body.committedRoot));
  input = { provenance: "fixture", frame, query, attestation, excludedFrameRoots: [] };
  twoOfThree = { ...input, query: { ...query, messages: { ...query.messages, byteCapped: capTwo, truncatedReply: capTwoReply } } };
});
afterAll(() => { if (root) rmSync(root, { force: true, recursive: true }); });

it("emits a labelled GraphLM session fixture from Engram journal and managed-read receipts", () => {
  const { frame, query } = input;
  const result = encode(input);
  expect(encode(input)).toEqual(result);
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
  expect(l04Roots).not.toContain(genesisRoot);
  expect(l04Roots).not.toContain(successorRoot);
  expect(successorReply.body).toMatchObject({ committedParent: genesisRoot, toolReceiptDigest: digest("fixture-tool-result") });
  expect([racingConflict.body.status, retryConflict.body.status]).toEqual(["conflict", "conflict"]);
  expect(bundle.query.context).toEqual({
    prefixFence: "2", scorerDigest: query.messages.read.body.scorerDigest, prefix: query.prefix,
    prefixDigest: sha256(canonicalBytes(query.prefix.slice(0, Number(query.messages.read.body.prefixFence)))), suffixes: query.suffixes, withheldLogicalId: query.withheldLogicalId,
    expectedSelection: query.messages.readReply.body.selected,
  });
  const expected = [
    ["readReply", "ok", null, "24"], ["withdrawnReply", "ok", null, "16"], ["emptyReply", "empty", null, "0"],
    ["truncatedReply", "truncated", null, "8"], ["wrongScorerReply", "error", "wrong-scorer", "0"],
    ["laterPrefixReply", "error", "later-prefix", "0"], ["deadlineReply", "error", "deadline", "0"],
    ["revokedReply", "error", "revoked-lease", "0"],
  ];
  for (const [name, status, error, bytes] of expected) {
    expect(bundle.query.messages[name!].envelope.body).toMatchObject({ status, error, bytes });
  }
  const { externalAttestation } = bundle;
  const metadata = { producerId: producer, ...attestation, evolMilestones: ["EVOL-13", "EVOL-14"] };
  expect(externalAttestation).toEqual({ ...metadata,
    attestationDigest: sha256(`graphlm/external-session-attestation/v1\0${canonicalBytes(metadata)}`),
  });
  expect(query.messages.readReply.body.selected).toMatchObject([
    { logicalId: [digest("candidate-a"), digest("candidate-b"), digest("candidate-c")].sort()[2], score: 0.5 },
    { score: 0.25 }, { score: 0.25 },
  ]);
  const revised = encode({ ...input, query: { ...query, suffixes: [...query.suffixes, "w07-suffix-c"] } });
  const revisedBundle = JSON.parse(revised.bytes.toString("utf8"));
  expect(revisedBundle.query.context.suffixes).toEqual([...query.suffixes, "w07-suffix-c"]);
  expect(revisedBundle.externalAttestation).toEqual(externalAttestation);
  expect(revised.digest).toBe(sha256(revised.bytes));
  expect(revised.digest).not.toBe(result.digest);
  if (process.env.W07_FIXTURE_OUT) writeFileSync(process.env.W07_FIXTURE_OUT, result.bytes);
});

function updated(envelope: WireEnvelope, fields: Record<string, unknown>): WireEnvelope {
  const body = { ...envelope.body, ...fields };
  return { ...envelope, body, bodyDigest: digestFor(envelope.domain, body) };
}

function framePair(requestName: keyof SessionHandoffCapture["frame"]["messages"], replyName: typeof requestName,
  fields: Record<string, unknown>, replyFields: Record<string, unknown> = {}): SessionHandoffCapture {
  const { frame } = input;
  const req = updated(frame.messages[requestName], fields);
  return { ...input, frame: { ...frame, messages: { ...frame.messages, [requestName]: req,
    [replyName]: updated(frame.messages[replyName], { payloadDigest: req.bodyDigest, ...replyFields }) } } };
}

function queryPair(requestName: keyof SessionHandoffCapture["query"]["messages"], replyName: typeof requestName,
  fields: Record<string, unknown>, replyFields: Record<string, unknown> = {}): SessionHandoffCapture {
  const { query } = input;
  const req = updated(query.messages[requestName], fields);
  return { ...input, query: { ...query, messages: { ...query.messages, [requestName]: req,
    [replyName]: updated(query.messages[replyName], { requestDigest: req.bodyDigest, ...replyFields }) } } };
}

it("excludes all published L04 roots with an empty caller list, including query roots", () => {
  for (const committedRoot of l04Roots) {
    expect(() => encode(framePair("successor", "successorReply", {}, { committedRoot }))).toThrow(/root/i);
    expect(() => encode(queryPair("wrongScorer", "wrongScorerReply", { frameRoot: committedRoot }, { frameRoot: committedRoot }))).toThrow(/root/i);
  }
  expect(() => encode({ ...input, excludedFrameRoots: [String(input.frame.messages.genesisReply.body.committedRoot)] })).toThrow(/root/i);
  expect(() => encode({ ...input, excludedFrameRoots: ["not-a-digest"] })).toThrow(/exclu/i);
  const frameRoot = digest("unrelated-root");
  expect(() => encode(queryPair("wrongScorer", "wrongScorerReply", { frameRoot }, { frameRoot }))).toThrow(/root/i);
});

it("checks the wire itself and rejects malformed input before dereferencing bodies", () => {
  const { frame, query } = input;
  const stub = () => { throw new Error("caller-supplied validator invoked"); };
  expect(() => Reflect.apply(encodeSessionHandoff, undefined, [stub, input])).toThrow(/capture fields/i);
  const bogus = { ...frame.messages.genesis, bodyDigest: digest("bad-body") };
  expect(() => encode({ ...input, frame: { ...frame, messages: { ...frame.messages, genesis: bogus } } })).toThrow(/wire body digest/i);
  expect(() => encode({ ...input, frame: { ...frame, messages: { ...frame.messages, genesis: null! } } })).toThrow(/wire domain/i);
  expect(() => encode({ ...input, query: { ...query, messages: { ...query.messages, read: null! } } })).toThrow(/wire domain/i);
  expect(() => encode({ ...input, query: { ...query, prefix: null! } })).toThrow(/prefix/i);
});

it("rejects L04 producers, whitespace, explicit fixture relabels and noncanonical commits", () => {
  expect(() => encode({ ...input, provenance: "host-capture" })).toThrow(/fixture/i);
  for (const producer of [vectors.frame.messages.genesis.envelope.body.producer, " graphlm-local-fixture", " "]) {
    expect(() => encode(framePair("genesis", "genesisReply", { producer }, { producer }))).toThrow(/producer/i);
  }
  for (const engramCommit of ["0123456", attestation.engramCommit.toUpperCase()]) {
    expect(() => encode({ ...input, attestation: { ...attestation, engramCommit } })).toThrow(/attestation/i);
  }
});

it("rejects frame and query variants that change their shared header or pinned view", () => {
  expect(() => encode(framePair("racingWriter", "racingConflict", { task: "unrelated" }, { task: "unrelated" }))).toThrow(/header/i);
  expect(() => encode(queryPair("wrongScorer", "wrongScorerReply", { scope: "unrelated" }, { scope: "unrelated" }))).toThrow(/header/i);
  expect(() => encode(queryPair("wrongScorer", "wrongScorerReply", { release: digest("other-release") }, { release: digest("other-release") }))).toThrow(/view/i);
  expect(() => encode(queryPair("deadline", "deadlineReply", { frontier: ["somewhere-else"] }))).toThrow(/view/i);
  const limits = { ...(input.query.messages.byteCapped.body.limits as object), visits: "9" };
  expect(() => encode(queryPair("byteCapped", "truncatedReply", { limits }))).toThrow(/view/i);
});

it("accepts a two-of-three ranked prefix when the byte cap binds", () => {
  const bundle = JSON.parse(encode(twoOfThree).bytes.toString("utf8"));
  expect(bundle.query.messages.truncatedReply.envelope.body).toMatchObject({ bytes: "16", bindingLimit: "bytes" });
  expect(bundle.query.messages.truncatedReply.envelope.body.selected).toEqual(bundle.query.context.expectedSelection.slice(0, 2));
});

it("requires a byte cap that binds and zero bytes for empty reads", () => {
  expect(() => encode(queryPair("read", "emptyReply", {}, { bytes: "1" }))).toThrow(/emptyReply/);
  const limits = input.query.messages.read.body.limits;
  expect(() => encode(queryPair("byteCapped", "truncatedReply", { limits }))).toThrow(/truncatedReply/);
  const { query } = input;
  expect(() => encode({ ...input, query: { ...query,
    messages: { ...query.messages, readReply: query.messages.emptyReply } } })).toThrow(/readReply/);
});

it("requires a monotone successor, the matching tool completion, and original replay bytes", () => {
  const { frame } = input;
  const delta = frame.messages.successor.body.delta as { lastTool: Record<string, unknown> };
  expect(() => encode(framePair("successor", "successorReply", {}, { eventCursor: frame.messages.genesisReply.body.eventCursor }))).toThrow(/cursor/i);
  for (const lastTool of [{ ...delta.lastTool, operationId: "other-tool" }, { ...delta.lastTool, intentDigest: digest("wrong-intent") }]) {
    expect(() => encode(framePair("successor", "successorReply", { delta: { ...delta, lastTool } }))).toThrow(/tool/i);
  }
  expect(() => encode(framePair("successor", "successorReply", {
    delta: { ...delta, lastTool: { ...delta.lastTool, receiptDigest: null } },
  }, { toolReceiptDigest: null }))).toThrow(/tool/i);
  expect(() => encode({ ...input, frame: { ...frame, replay: frame.artifact } })).toThrow(/replay/i);
});

it("validates all suffixes and binds the artifact to committed ranges and delta bindings", () => {
  const { query, frame } = input;
  for (const suffixes of [["a", "b", "a"], ["a", ""]]) {
    expect(() => encode({ ...input, query: { ...query, suffixes } })).toThrow(/suffix/i);
  }
  const delta = frame.messages.successor.body.delta as { artifacts: Array<Record<string, unknown>> };
  const range = { ...delta.artifacts[0], sliceDigest: digest("bad-slice") };
  expect(() => encode(framePair("successor", "successorReply", {
    delta: { ...delta, bindings: [{ type: "artifact", name: "bind", scope, value: "value", range }] },
  }))).toThrow(/artifact range/i);
  const messages = { ...frame.messages };
  for (const [req, rep] of [["genesis", "genesisReply"], ["successor", "successorReply"]] as const) {
    const pair = framePair(req, rep, { delta: { ...(messages[req].body.delta as object), artifacts: [] } }, { artifacts: [] });
    messages[req] = pair.frame.messages[req];
    messages[rep] = pair.frame.messages[rep];
  }
  expect(() => encode({ ...input, frame: { ...frame, messages, replay: Buffer.from(canonicalBytes(messages.genesisReply)) } })).toThrow(/artifact/i);
  expect(encode({ ...input, frame: { ...frame, artifact: Uint8Array.from(frame.artifact) } })).toEqual(encode(input));
});
