import { createHash } from "node:crypto";
import { canonicalBytes } from "../ontology-guardian/canonical-core.js";
import type { FrameArtifactRange } from "./frame-events.js";
import { digestFor } from "./identity.js";
import type { CheckedWire, createWireValidator, WireEnvelope, WireFamily } from "./wire.js";

const framePairs = [
  ["genesis", "genesisReply"], ["successor", "successorReply"],
  ["racingWriter", "racingConflict"], ["conflictingRetry", "retryConflict"],
] as const;
const queryPairs = [
  ["read", "readReply", "ok", null], ["read", "withdrawnReply", "ok", null], ["read", "emptyReply", "empty", null],
  ["byteCapped", "truncatedReply", "truncated", null], ["wrongScorer", "wrongScorerReply", "error", "wrong-scorer"],
  ["laterPrefix", "laterPrefixReply", "error", "later-prefix"], ["deadline", "deadlineReply", "error", "deadline"],
  ["read", "revokedReply", "error", "revoked-lease"],
] as const;

export interface SessionHandoffCapture {
  readonly provenance: "fixture" | "host-capture";
  readonly frame: {
    readonly artifact: Buffer;
    readonly replay: Uint8Array;
    readonly messages: Readonly<Record<(typeof framePairs)[number][0 | 1], WireEnvelope>>;
  };
  readonly query: {
    readonly prefix: readonly number[];
    readonly suffixes: readonly string[];
    readonly withheldLogicalId: string;
    readonly messages: Readonly<Record<(typeof queryPairs)[number][0 | 1], WireEnvelope>>;
  };
  /** Roots known to the caller from L04 and the consumer's local stores. */
  readonly excludedFrameRoots: readonly string[];
  readonly attestation: { readonly engramCommit: string; readonly releaseManifestDigest: string; readonly transportDigest: string };
}

type Selection = { logicalId: string; score: number };
type Delta = { artifacts: FrameArtifactRange[]; lastTool: { receiptDigest: string | null } | null };
const sha256 = (bytes: string | Uint8Array) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const same = (a: unknown, b: unknown) => canonicalBytes(a) === canonicalBytes(b);
function requireMatch(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`Session handoff: ${message}`);
}

/** Encode captured receipts and return the exact bytes and SHA-256 for consumer pinning. */
export function encodeSessionHandoff(validate: ReturnType<typeof createWireValidator>, capture: SessionHandoffCapture) {
  const { frame, query, provenance } = capture;
  const producer = frame.messages.genesis.body.producer;
  requireMatch(typeof producer === "string" && producer.length && !/^graphlm/i.test(producer), "invalid producer");
  requireMatch(provenance === "fixture" || (provenance === "host-capture" && !/fixture/i.test(producer)),
    "fixture producer requires fixture provenance");

  function checkPair(family: WireFamily, request: WireEnvelope, reply: WireEnvelope, fields: readonly string[]) {
    const req = validate(family, "request", request);
    const rep = validate(family, "receipt", reply);
    requireMatch(req.envelope.body.producer === producer && rep.envelope.body.producer === producer &&
      fields.every((field) => same(req.envelope.body[field], rep.envelope.body[field])), "receipt header mismatch");
    return [req, rep] as const;
  }

  const frameMessages: Record<string, CheckedWire> = {};
  const roots: string[] = [];
  let toolReceipts = 0;
  const operations = new Map<unknown, string>();
  const { artifact } = frame;
  requireMatch(artifact.length > 0, "missing artifact bytes");
  const blobDigest = sha256(artifact);
  for (const [request, reply] of framePairs) {
    const [req, rep] = checkPair("frame", frame.messages[request], frame.messages[reply],
      ["scope", "purpose", "policyDigest", "task", "branch", "operationId"]);
    frameMessages[request] = req;
    frameMessages[reply] = rep;
    const { body, bodyDigest } = req.envelope;
    const receipt = rep.envelope.body;
    const prior = operations.get(body.operationId);
    const parent = roots.at(-1) ?? null;
    requireMatch(receipt.payloadDigest === bodyDigest, `${reply} payload digest mismatch`);
    if (request === "genesis" || request === "successor") {
      const { artifacts, lastTool } = body.delta as Delta;
      const root = receipt.committedRoot;
      requireMatch(!prior && body.expectedParent === parent && receipt.status === "committed" &&
        receipt.committedParent === parent && typeof root === "string" && !roots.includes(root) &&
        !capture.excludedFrameRoots.includes(root), `${reply} has an invalid or reused frame root`);
      requireMatch(BigInt(receipt.eventCursor as string) > BigInt(body.visibleThrough as string) &&
        same(receipt.artifacts, artifacts) && receipt.toolReceiptDigest === (lastTool?.receiptDigest ?? null),
      `${reply} cursor, artifact or tool receipt mismatch`);
      for (const { begin, end, sliceDigest, blobDigest: rangeBlob } of artifacts) {
        requireMatch(BigInt(end) <= BigInt(artifact.length) && rangeBlob === blobDigest &&
          sha256(artifact.subarray(Number(begin), Number(end))) === sliceDigest, "artifact range digest mismatch");
      }
      roots.push(root);
      operations.set(body.operationId, bodyDigest);
      toolReceipts += Number(lastTool?.receiptDigest != null);
    } else {
      requireMatch((request === "racingWriter" ? !prior && body.expectedParent === roots[0] : prior && prior !== bodyDigest) &&
        receipt.status === "conflict" && receipt.committedRoot === null && receipt.committedParent === null &&
        receipt.eventCursor === null && receipt.toolReceiptDigest === null && same(receipt.artifacts, []), `${reply} is not a conflict`);
    }
  }
  requireMatch(toolReceipts === 1, "expected one acknowledged tool effect");
  requireMatch(Buffer.from(frame.replay).equals(Buffer.from(canonicalBytes(frameMessages.genesisReply!.envelope))),
    "genesis replay bytes differ");

  const { prefix, suffixes, withheldLogicalId } = query;
  const { prefixFence, scorerDigest } = query.messages.read.body;
  requireMatch(typeof prefixFence === "string" && typeof scorerDigest === "string" && /^(0|[1-9][0-9]*)$/.test(prefixFence) && BigInt(prefixFence) <= BigInt(prefix.length) &&
    prefix.every((value) => Number.isSafeInteger(value) && value >= 0) &&
    suffixes.length >= 2 && suffixes.every((suffix) => typeof suffix === "string") && suffixes[0] !== suffixes[1], "invalid query prefix or suffixes");
  const expectedSelection = validate("query", "receipt", query.messages.readReply).envelope.body.selected as Selection[];
  const sorted = [...expectedSelection].sort((a, b) => b.score - a.score || (a.logicalId < b.logicalId ? -1 : Number(a.logicalId > b.logicalId)));
  const afterWithdrawal = sorted.filter(({ logicalId }) => logicalId !== withheldLogicalId);
  requireMatch(sorted.length >= 2 && sorted.length - afterWithdrawal.length === 1 && same(sorted, expectedSelection),
    "readReply must contain ordered selections including the withheld neighbour");

  const queryMessages: Record<string, CheckedWire> = {};
  for (const [request, reply, status, error] of queryPairs) {
    const [req, rep] = checkPair("query", query.messages[request], query.messages[reply], [
      "scope", "purpose", "policyDigest", "release", "frameRoot", "validTimeMs", "systemCursors",
      "fieldViewDigest", "prefixFence", "depth", "scorerDigest", "encoderDigest",
    ]);
    queryMessages[request] = req;
    queryMessages[reply] = rep;
    const receipt = rep.envelope.body;
    const body = req.envelope.body;
    const limits = body.limits as { visits: string; bytes: string; deadlineMs: string; k: number };
    const selected = { readReply: sorted, withdrawnReply: afterWithdrawal, truncatedReply: sorted.slice(0, 1) };
    const expectedError = reply === "revokedReply" ? "revoked-lease" : BigInt(body.prefixFence as string) > BigInt(prefixFence)
      ? "later-prefix" : body.scorerDigest !== scorerDigest ? "wrong-scorer" : limits.deadlineMs === "0" ? "deadline" : null;
    requireMatch(receipt.requestDigest === req.envelope.bodyDigest && receipt.status === status &&
      receipt.error === error && error === expectedError && same(receipt.selected, reply in selected ? selected[reply as keyof typeof selected] : []) &&
      BigInt(receipt.visits as string) <= BigInt(limits.visits) && BigInt(receipt.bytes as string) <= BigInt(limits.bytes) &&
      (receipt.selected as Selection[]).length <= limits.k && (!error || receipt.bytes === "0") &&
      receipt.revalidation === (error === "revoked-lease" ? "revoked" : error ? "unchecked" : "eligible") &&
      receipt.coverage === (error ? "unknown" : status === "truncated" ? "partial" : "complete") &&
      receipt.bindingLimit === (status === "truncated" ? "bytes" : null), `${reply} does not match its query scenario`);
  }

  const { engramCommit, releaseManifestDigest, transportDigest } = capture.attestation;
  requireMatch(/^[a-f0-9]{7,40}$/i.test(engramCommit) &&
    [releaseManifestDigest, transportDigest].every((digest) => /^sha256:[a-f0-9]{64}$/.test(digest)), "invalid attestation metadata");
  const attestation = { producerId: producer, engramCommit, releaseManifestDigest, transportDigest, evolMilestones: ["EVOL-13", "EVOL-14"] };
  const externalAttestation = { ...attestation, attestationDigest: digestFor("graphlm/external-session-attestation/v1", attestation) };
  const prefixDigest = sha256(canonicalBytes(prefix.slice(0, Number(prefixFence))));
  const bytes = Buffer.from(canonicalBytes({
    schema: "graphlm_session_handoff_v1", producer, provenance, externalAttestation,
    frame: { messages: frameMessages, artifactBytesBase64url: artifact.toString("base64url") },
    query: { messages: queryMessages, context: { prefixFence, scorerDigest, expectedSelection, withheldLogicalId, prefix, prefixDigest, suffixes } },
  }));
  return { bytes, digest: sha256(bytes) };
}
