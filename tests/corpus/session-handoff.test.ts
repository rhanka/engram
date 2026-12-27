import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { digestFor } from "../../src/corpus/identity.js";
import { encodeSessionHandoff, type SessionHandoffCapture } from "../../src/corpus/index.js";
import type { WireEnvelope } from "../../src/corpus/wire.js";
import { canonicalBytes } from "../../src/ontology-guardian/canonical-core.js";
import { asset, digest, producer, scope, sessionHandoffFixture, sha256 } from "./session-handoff-fixture.js";
import { expectSchemaRefusals, fixtureDigests, schemas } from "./handoff-schemas.js";

const vectors = JSON.parse(asset("fixtures/memory/wire-vectors.json").toString("utf8"));
const l04Roots = [
  vectors.frame.messages.genesisReply, vectors.frame.messages.successorReply,
  vectors.negatives.frame.conflictingRetryAcknowledged,
].map(({ envelope }) => envelope.body.committedRoot as string);
let root: string;
let input: SessionHandoffCapture;
let twoOfThree: SessionHandoffCapture;
const encode = (capture: SessionHandoffCapture) => encodeSessionHandoff(capture, schemas);

beforeAll(async () => {
  const tempRoot = process.env.TMPDIR ?? ".tmp/tmpdir";
  mkdirSync(tempRoot, { recursive: true });
  root = mkdtempSync(join(tempRoot, "w07-"));
  ({ capture: input, twoOfThree } = await sessionHandoffFixture(root));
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
  expect(sha256(raw)).toBe(`sha256:${fixtureDigests.session}`);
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
  const metadata = { producerId: producer, ...input.attestation, evolMilestones: ["EVOL-13", "EVOL-14"] };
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

it("checks every caller-supplied schema pin on each session handoff", () => {
  expectSchemaRefusals((provided) => encodeSessionHandoff(input, provided));
});

it("rejects L04 producers, whitespace, explicit fixture relabels and noncanonical commits", () => {
  expect(() => encode({ ...input, provenance: "host-capture" })).toThrow(/fixture/i);
  for (const producer of [vectors.frame.messages.genesis.envelope.body.producer, " graphlm-local-fixture", " "]) {
    expect(() => encode(framePair("genesis", "genesisReply", { producer }, { producer }))).toThrow(/producer/i);
  }
  const { attestation } = input;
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
