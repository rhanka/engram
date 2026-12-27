import { canonicalBytes } from "../ontology-guardian/canonical-core.js";
import type { FrameArtifactRange } from "./frame-events.js";
import type { SessionHandoffCapture } from "./session-handoff.js";
import { isDigest, matchFields, requireMatch, same, sessionHeader, sha256 } from "./session-handoff-wire.js";
import type { CheckedWire, createWireValidator } from "./wire.js";

// Every non-null committed root published in L04 wire-vectors.json, including the negative receipt.
const l04Roots = [
  "sha256:0df35fc640268eebd53ea2ae3b4dac8e433503d2094cc23c697c33f947d0781f",
  "sha256:76cc2d512c936b9514974ff3578d8d8575838786241ec48ab4f8513b107b3401",
  "sha256:508c55b65d01d3b90d8f560304d0307bc36ae2836272181694bb5fb835905334",
];
export const framePairs = [
  ["genesis", "genesisReply"], ["successor", "successorReply"],
  ["racingWriter", "racingConflict"], ["conflictingRetry", "retryConflict"],
] as const;
const frameHeader = [...sessionHeader, "task", "branch"];
type Tool = { operationId: string; intentDigest?: string; receiptDigest: string | null };
type Delta = { artifacts: FrameArtifactRange[]; bindings: { range?: FrameArtifactRange }[]; lastTool: Tool | null };

export function checkSessionFrame(validate: ReturnType<typeof createWireValidator>, frame: SessionHandoffCapture["frame"], excludedRoots: readonly string[]) {
  requireMatch(Array.isArray(excludedRoots) && Array.from(excludedRoots).every(isDigest), "invalid excluded frame root");
  requireMatch(frame.artifact instanceof Uint8Array && frame.artifact.length > 0, "missing artifact bytes");
  const artifact = Buffer.from(frame.artifact);
  const blobDigest = sha256(artifact);
  const excluded = new Set([...l04Roots, ...excludedRoots]);
  const messages = {} as Record<(typeof framePairs)[number][0 | 1], CheckedWire>;
  const roots: string[] = [];
  const operations = new Map<unknown, string>();
  let cursor = 0n;
  let committedRange = false;
  const genesis = validate("frame", "request", frame.messages.genesis);
  const producer = genesis.envelope.body.producer as string;
  requireMatch(producer.trim() === producer && producer.length > 0 && !/^graphlm/i.test(producer), "invalid producer");
  const initialTool = (genesis.envelope.body.delta as Delta).lastTool;

  for (const [request, reply] of framePairs) {
    const req = messages[request] = request === "genesis" ? genesis : validate("frame", "request", frame.messages[request]);
    const rep = messages[reply] = validate("frame", "receipt", frame.messages[reply]);
    const { body, bodyDigest } = req.envelope;
    const receipt = rep.envelope.body;
    requireMatch(matchFields(body, genesis.envelope.body, frameHeader) &&
      matchFields(body, receipt, [...frameHeader, "operationId"]), `${reply} frame header mismatch`);
    requireMatch(receipt.payloadDigest === bodyDigest, `${reply} payload digest mismatch`);
    const prior = operations.get(body.operationId);
    const { artifacts, bindings, lastTool } = body.delta as Delta;
    const ranges = [...artifacts, ...bindings.flatMap(({ range }) => range ? [range] : [])];
    for (const { begin, end, sliceDigest, blobDigest: rangeBlob } of ranges) {
      requireMatch(BigInt(end) <= BigInt(artifact.length) && rangeBlob === blobDigest &&
        sha256(artifact.subarray(Number(begin), Number(end))) === sliceDigest, "artifact range digest mismatch");
    }
    if (request === "racingWriter" || request === "conflictingRetry") {
      requireMatch((request === "racingWriter" ? !prior && body.expectedParent === roots[0] : prior && prior !== bodyDigest) &&
        receipt.status === "conflict" && receipt.committedRoot === null && receipt.committedParent === null &&
        receipt.eventCursor === null && receipt.toolReceiptDigest === null && same(receipt.artifacts, []), `${reply} is not a conflict`);
      continue;
    }

    const parent = roots.at(-1) ?? null;
    const root = receipt.committedRoot;
    requireMatch(!prior && body.expectedParent === parent && receipt.status === "committed" &&
      receipt.committedParent === parent && isDigest(root) && !roots.includes(root) && !excluded.has(root),
    `${reply} has an invalid or reused frame root`);
    const eventCursor = BigInt(receipt.eventCursor as string);
    requireMatch(eventCursor > cursor && eventCursor > BigInt(body.visibleThrough as string), `${reply} cursor is not increasing`);
    requireMatch(same(receipt.artifacts, artifacts), `${reply} artifact list mismatch`);
    requireMatch(initialTool?.intentDigest && initialTool.receiptDigest === null &&
      (request === "genesis" ? receipt.toolReceiptDigest === null :
        lastTool?.operationId === initialTool.operationId && lastTool.intentDigest === initialTool.intentDigest &&
        isDigest(lastTool.receiptDigest) && receipt.toolReceiptDigest === lastTool.receiptDigest),
    `${reply} tool intent or completion mismatch`);
    committedRange ||= ranges.length > 0;
    cursor = eventCursor;
    roots.push(root);
    operations.set(body.operationId, bodyDigest);
  }
  requireMatch(committedRange, "artifact is missing a committed range");
  requireMatch(frame.replay instanceof Uint8Array &&
    Buffer.from(frame.replay).equals(Buffer.from(canonicalBytes(messages.genesisReply.envelope))), "genesis replay bytes differ");
  return { messages, artifact, roots };
}
