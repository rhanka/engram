import frameSchema from "../../tests/fixtures/corpus/l04/schemas/session-handoff-v1.json" with { type: "json" };
import querySchema from "../../tests/fixtures/corpus/l04/schemas/latent-query-v1.json" with { type: "json" };
import learningSchema from "../../tests/fixtures/corpus/l04/schemas/learning-receipt-v1.json" with { type: "json" };
import { canonicalBytes } from "../ontology-guardian/canonical-core.js";
import { digestFor } from "./identity.js";
import { checkSessionFrame, framePairs } from "./session-handoff-frame.js";
import { isDigest, matchFields, requireMatch, same, sessionHeader, sha256 } from "./session-handoff-wire.js";
import { createWireValidator, type CheckedWire, type WireEnvelope } from "./wire.js";

const queryPairs = [
  ["read", "readReply", "ok", null], ["read", "withdrawnReply", "ok", null], ["read", "emptyReply", "empty", null],
  ["byteCapped", "truncatedReply", "truncated", null], ["wrongScorer", "wrongScorerReply", "error", "wrong-scorer"],
  ["laterPrefix", "laterPrefixReply", "error", "later-prefix"], ["deadline", "deadlineReply", "error", "deadline"],
  ["read", "revokedReply", "error", "revoked-lease"],
] as const;

type Selection = { logicalId: string; score: number };

/** A producer's claim. The receiver verifies the capture and pin independently. */
export interface SessionHandoffCapture {
  readonly provenance: "fixture" | "host-capture";
  readonly frame: {
    readonly artifact: Uint8Array;
    readonly replay: Uint8Array;
    readonly messages: Readonly<Record<(typeof framePairs)[number][0 | 1], WireEnvelope>>;
  };
  readonly query: {
    readonly prefix: readonly number[];
    readonly suffixes: readonly string[];
    readonly withheldLogicalId: string;
    readonly messages: Readonly<Record<(typeof queryPairs)[number][0 | 1], WireEnvelope>>;
  };
  /** Additional roots known to the receiver, such as roots from its local stores. */
  readonly excludedFrameRoots: readonly string[];
  readonly attestation: { readonly engramCommit: string; readonly releaseManifestDigest: string; readonly transportDigest: string };
}

const schemas: Readonly<Record<string, unknown>> = {
  "schemas/session-handoff-v1.json": frameSchema,
  "schemas/latent-query-v1.json": querySchema,
  "schemas/learning-receipt-v1.json": learningSchema,
};
// The L04 schema files use two-space JSON and a final newline. W01 checks the exact byte pins.
let pinnedValidator: ReturnType<typeof createWireValidator>;

/** Encode a capture claim and return canonical bytes and their SHA-256 for receiver verification. */
export function encodeSessionHandoff(capture: SessionHandoffCapture) {
  requireMatch(capture?.frame?.messages && capture?.query?.messages && capture?.attestation, "missing capture fields");
  const { frame, query, provenance, excludedFrameRoots, attestation } = capture;
  const validate = pinnedValidator ??= createWireValidator((path) => Buffer.from(JSON.stringify(schemas[path], null, 2) + "\n"));
  const { messages, artifact, roots } = checkSessionFrame(validate, frame, excludedFrameRoots);
  const { body: header } = messages.genesis.envelope;
  const producer = header.producer as string;
  requireMatch(provenance === "fixture" || (provenance === "host-capture" && !/fixture/i.test(producer)),
    "fixture producer requires fixture provenance");
  const { prefix, suffixes, withheldLogicalId } = query;
  const { prefixFence, scorerDigest } = validate("query", "request", query.messages.read).envelope.body;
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
    const req = validate("query", "request", query.messages[request]);
    const rep = validate("query", "receipt", query.messages[reply]);
    requireMatch(typeof req.envelope.body.frameRoot === "string" && roots.includes(req.envelope.body.frameRoot), "invalid query frame root");
    requireMatch(matchFields(req.envelope.body, header, sessionHeader) && matchFields(req.envelope.body, rep.envelope.body, [
      ...sessionHeader, "release", "frameRoot", "validTimeMs", "systemCursors", "fieldViewDigest", "prefixFence", "depth", "scorerDigest", "encoderDigest",
    ]), "query header mismatch");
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

  const prefixDigest = sha256(canonicalBytes(prefix.slice(0, Number(prefixFence))));
  const payload = {
    schema: "graphlm_session_handoff_v1", producer, provenance,
    frame: { messages, artifactBytesBase64url: artifact.toString("base64url") },
    query: { messages: queryMessages, context: { prefixFence, scorerDigest, expectedSelection, withheldLogicalId, prefix, prefixDigest, suffixes } },
  };
  const { engramCommit, releaseManifestDigest, transportDigest } = attestation;
  requireMatch(typeof engramCommit === "string" && engramCommit.length === 40 && /^[a-f0-9]{40}$/.test(engramCommit) &&
    isDigest(releaseManifestDigest) && isDigest(transportDigest), "invalid attestation metadata");
  const metadata = { producerId: producer, engramCommit, releaseManifestDigest, transportDigest, evolMilestones: ["EVOL-13", "EVOL-14"] };
  const externalAttestation = { ...metadata, attestationDigest: digestFor("graphlm/external-session-attestation/v1", {
    ...metadata, provenance, payloadDigest: sha256(canonicalBytes(payload)), roots,
  }) };
  const bytes = Buffer.from(canonicalBytes({ ...payload, externalAttestation }));
  return { bytes, digest: sha256(bytes) };
}
