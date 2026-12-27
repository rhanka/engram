import { canonicalBytes } from "../ontology-guardian/canonical-core.js";
import type { SessionHandoffCapture } from "./session-handoff.js";
import { matchFields, requireMatch, same, sessionHeader, sha256 } from "./session-handoff-wire.js";
import type { CheckedWire, createWireValidator } from "./wire.js";

export const queryPairs = [
  ["read", "readReply", "ok", null], ["read", "withdrawnReply", "ok", null], ["read", "emptyReply", "empty", null],
  ["byteCapped", "truncatedReply", "truncated", null], ["wrongScorer", "wrongScorerReply", "error", "wrong-scorer"],
  ["laterPrefix", "laterPrefixReply", "error", "later-prefix"], ["deadline", "deadlineReply", "error", "deadline"],
  ["read", "revokedReply", "error", "revoked-lease"],
] as const;
const queryHeader = [...sessionHeader, "release", "frameRoot", "validTimeMs", "systemCursors",
  "fieldViewDigest", "depth", "encoderDigest", "prefixFence", "scorerDigest"];
const variedField = { read: null, byteCapped: "limits", wrongScorer: "scorerDigest", laterPrefix: "prefixFence", deadline: "limits" };
type Selection = { logicalId: string; score: number };
type Limits = { visits: string; bytes: string; deadlineMs: string; k: number };

export function checkSessionQuery(validate: ReturnType<typeof createWireValidator>, query: SessionHandoffCapture["query"],
  frameHeader: Record<string, unknown>, roots: readonly string[]) {
  const { prefix, suffixes, withheldLogicalId } = query;
  const read = validate("query", "request", query.messages.read);
  const readReply = validate("query", "receipt", query.messages.readReply);
  const prefixFence = read.envelope.body.prefixFence as string;
  const scorerDigest = read.envelope.body.scorerDigest as string;
  requireMatch(Array.isArray(prefix) && BigInt(prefixFence) <= BigInt(prefix.length) &&
    Array.from(prefix).every((value) => Number.isSafeInteger(value) && value >= 0), "invalid query prefix");
  requireMatch(Array.isArray(suffixes) && suffixes.length >= 2 && new Set(suffixes).size === suffixes.length &&
    Array.from(suffixes).every((suffix) => typeof suffix === "string" && suffix.trim().length > 0), "invalid query suffixes");

  const expectedSelection = readReply.envelope.body.selected as Selection[];
  const sorted = [...expectedSelection].sort((a, b) => b.score - a.score || Number(a.logicalId > b.logicalId) - Number(a.logicalId < b.logicalId));
  const afterWithdrawal = sorted.filter(({ logicalId }) => logicalId !== withheldLogicalId);
  requireMatch(sorted.length >= 2 && new Set(sorted.map(({ logicalId }) => logicalId)).size === sorted.length &&
    sorted.length - afterWithdrawal.length === 1 && same(sorted, expectedSelection),
  "readReply must contain ordered selections including the withheld neighbour");

  const readBytes = BigInt(readReply.envelope.body.bytes as string);
  const messages = {} as Record<(typeof queryPairs)[number][0 | 1], CheckedWire>;
  for (const [request, reply, status, error] of queryPairs) {
    const req = messages[request] = request === "read" ? read : validate("query", "request", query.messages[request]);
    const rep = messages[reply] = reply === "readReply" ? readReply : validate("query", "receipt", query.messages[reply]);
    const { body } = req.envelope;
    const receipt = rep.envelope.body;
    requireMatch(typeof body.frameRoot === "string" && roots.includes(body.frameRoot), `${request} must use a committed frame root`);
    requireMatch(matchFields(body, frameHeader, sessionHeader) && matchFields(body, receipt, queryHeader), `${reply} query header mismatch`);
    requireMatch(matchFields(body, read.envelope.body, Object.keys(read.envelope.body).filter((key) => key !== variedField[request])),
      `${request} query view mismatch`);
    const limits = body.limits as Limits;
    const limitFields = ["k", "visits", "bytes", "deadlineMs"].filter((key) =>
      !(request === "byteCapped" && key === "bytes") && !(request === "deadline" && key === "deadlineMs"));
    requireMatch(matchFields(limits, read.envelope.body.limits as Limits, limitFields), `${request} query view limits mismatch`);
    const selection = receipt.selected as Selection[];
    const bytes = BigInt(receipt.bytes as string);
    const truncated = status === "truncated";
    const expected = reply === "readReply" ? sorted : reply === "withdrawnReply" ? afterWithdrawal :
      truncated ? sorted.slice(0, selection.length) : [];
    const scenario = {
      read: true, byteCapped: BigInt(limits.bytes) < readBytes && bytes < readBytes && selection.length < sorted.length,
      wrongScorer: body.scorerDigest !== scorerDigest, laterPrefix: BigInt(body.prefixFence as string) > BigInt(prefixFence),
      deadline: limits.deadlineMs === "0" && (read.envelope.body.limits as Limits).deadlineMs !== "0",
    };
    requireMatch(scenario[request] && receipt.requestDigest === req.envelope.bodyDigest && receipt.status === status &&
      receipt.error === error && same(selection, expected) && selection.length <= limits.k &&
      BigInt(receipt.visits as string) <= BigInt(limits.visits) && bytes <= BigInt(limits.bytes) &&
      (!(error || status === "empty") || bytes === 0n) &&
      receipt.revalidation === (error === "revoked-lease" ? "revoked" : error ? "unchecked" : "eligible") &&
      receipt.coverage === (error ? "unknown" : truncated ? "partial" : "complete") &&
      receipt.bindingLimit === (truncated ? "bytes" : null), `${reply} does not match its query scenario`);
  }
  const prefixDigest = sha256(canonicalBytes(prefix.slice(0, Number(prefixFence))));
  return { messages, context: { prefixFence, scorerDigest, expectedSelection, withheldLogicalId, prefix, prefixDigest, suffixes } };
}
