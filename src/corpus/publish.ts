// Corpus file-set publication (plan/11 C03; GC:238, GC:242): the fenced CAS of one (scope, purpose) head, the durable publication request it replays from and its receipt. The caller stages and verifies the files; the head rename commits.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { digestFor, parseStrictJson } from "./identity.js";
import { withCorpusHeadFence } from "../storage/publication-fence.js";
import { corpusHeadPath, isCorpusDigest, isCorpusOperationId, isCorpusSegment, isCorpusU64, readCorpusHead, readCorpusOperation, readCorpusRequest, writeCorpusHead, writeCorpusOperation, writeCorpusRequest, type CorpusHead, type StoredCorpusHead } from "../storage/corpus-head.js";
export type { CorpusHead } from "../storage/corpus-head.js";
export const PUBLISH_DOMAIN = "engram-corpus/publish-receipt/v1";
export const PUBLISH_SCHEMA = "engram_corpus_publish_receipt_v1";
export const DEFAULT_PUBLISH_AUTHORITY = "@sentropic/engram";
export interface PublishOptions { headsRoot: string; authority?: string; timeoutMs?: number }
export type PublishReceiptBody = { schema: string; authority: string; scope_ref: string; purpose_ref: string; operation_id: string; payload_digest: string; expected_head: CorpusHead | null; committed_head: CorpusHead | null; target_logical_digest: string; status: "published" | "conflict" };
export interface SealedPublishReceipt { body: PublishReceiptBody; receipt_digest: string }
export class PublishError extends Error { constructor(readonly code: string, detail: string) { super(`${detail} [${code}]`); this.name = "PublishError"; } }
const fail: (code: string, detail: string) => never = (code, detail) => { throw new PublishError(code, detail); };
const KEYS = "authority,committed_head,expected_head,operation_id,payload_digest,purpose_ref,schema,scope_ref,status,target_logical_digest";
const isHead = (v: unknown): v is CorpusHead => typeof v === "object" && v !== null && !Array.isArray(v) && Object.keys(v).length === 2 && isCorpusDigest((v as CorpusHead).release_id) && isCorpusU64((v as CorpusHead).generation);
const sameHead = (a: CorpusHead | null, b: CorpusHead | null): boolean => a === null || b === null ? a === b : a.release_id === b.release_id && a.generation === b.generation;
const seal = (body: PublishReceiptBody): SealedPublishReceipt => ({ body, receipt_digest: digestFor(PUBLISH_DOMAIN, body) });
/** The GC:238 closed body: its one key set, its domains, and a committed head exactly when it published. */
const closed = (b: PublishReceiptBody): boolean => Object.keys(b).sort().join(",") === KEYS && b.schema === PUBLISH_SCHEMA && typeof b.authority === "string" && b.authority.length > 0 && b.authority.trim() === b.authority
  && isCorpusSegment(b.scope_ref) && isCorpusSegment(b.purpose_ref) && isCorpusOperationId(b.operation_id) && isCorpusDigest(b.payload_digest) && isCorpusDigest(b.target_logical_digest)
  && (b.expected_head === null || isHead(b.expected_head)) && (b.committed_head === null || isHead(b.committed_head)) && (b.status === "published" || b.status === "conflict") && (b.status === "published") === (b.committed_head !== null);
/** The request identity a receipt persists: authority, namespace, operation, payload, expectation and target. */
const identity = (b: PublishReceiptBody): string => [b.authority, b.scope_ref, b.purpose_ref, b.operation_id, b.payload_digest, b.target_logical_digest, b.expected_head === null ? "absent" : `${b.expected_head.release_id}@${b.expected_head.generation}`].join("\u0000");
function parseStored(doc: unknown, what: string): SealedPublishReceipt {
  const env = doc as { body?: PublishReceiptBody; receipt_digest?: unknown };
  if (typeof doc !== "object" || doc === null || Array.isArray(doc) || Object.keys(doc).sort().join(",") !== "body,receipt_digest" || typeof env.body !== "object" || env.body === null || Array.isArray(env.body) || !closed(env.body as PublishReceiptBody)) return fail("corpus-publish-receipt", `stored ${what} is not a sealed publish receipt`);
  const receipt = seal(env.body as PublishReceiptBody); if (env.receipt_digest !== receipt.receipt_digest) return fail("corpus-publish-receipt", `stored ${what} receipt_digest does not bind its body`);
  return receipt;
}
/** Whether the durable head already reflects this request: its exact generation, or a later one it passed through. */
function committed(b: PublishReceiptBody, current: StoredCorpusHead | null): boolean {
  const at = b.committed_head; if (at === null || current === null) return false;
  const gen = BigInt(current.generation), mine = BigInt(at.generation);
  return gen > mine || (gen === mine && current.release_id === at.release_id && current.operation_id === b.operation_id && current.payload_digest === b.payload_digest);
}
/** Complete a receipt lost after its head commit, under the fence, before another advancement is allowed (GC:242). */
function completeLostReceipt(headPath: string, current: StoredCorpusHead | null): void {
  const doc = readCorpusRequest(headPath); if (doc === null) return;
  const request = parseStored(doc, "publication request");
  if (committed(request.body, current) && readCorpusOperation(headPath, request.body.operation_id) === null) writeCorpusOperation(headPath, request.body.operation_id, request);
}
/** GC:242: CAS the exact {release_id, generation} re-read under the fence; an exact retry returns its durable receipt even after a later advance, and another request identity or a stale expectation conflicts and commits nothing. */
export async function publish(manifestPath: string, expectedHead: CorpusHead | null, operationId: string, options: PublishOptions): Promise<SealedPublishReceipt> {
  if (!isCorpusOperationId(operationId)) fail("corpus-publish-operation", `operation id ${JSON.stringify(operationId)} is refused`);
  if (!(expectedHead === null || isHead(expectedHead))) fail("corpus-publish-expectation", "expected head must be absent or a closed {release_id, generation}");
  const authority = options?.authority ?? DEFAULT_PUBLISH_AUTHORITY;
  if (typeof authority !== "string" || authority.length === 0 || authority.trim() !== authority) fail("corpus-publish-authority", "authority must be a trimmed nonempty string");
  if (typeof options?.headsRoot !== "string" || options.headsRoot.length === 0) fail("corpus-publish-root", "headsRoot is required");
  let bytes: Buffer;
  try { bytes = readFileSync(manifestPath); } catch { return fail("corpus-publish-manifest", `${manifestPath}: manifest is missing or unreadable`); }
  const payloadDigest = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
  let envelope: { release_id?: unknown; body?: Record<string, unknown> };
  try { envelope = parseStrictJson(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as typeof envelope; }
  catch (error) { return fail("corpus-publish-manifest", `${manifestPath}: manifest is not strict UTF-8 JSON (${error instanceof Error ? error.message : String(error)})`); }
  const releaseId = envelope?.release_id, body = envelope?.body, scope = body?.["scope_ref"], purpose = body?.["purpose_ref"], logical = body?.["logical_state_digest"];
  if (!isCorpusDigest(releaseId) || !isCorpusSegment(scope) || !isCorpusSegment(purpose) || !isCorpusDigest(logical)) fail("corpus-publish-manifest", "manifest must bind release_id, body.scope_ref, body.purpose_ref and body.logical_state_digest");
  const headPath = corpusHeadPath(options.headsRoot, scope, purpose), next = BigInt(expectedHead?.generation ?? "0") + 1n;
  if (next > 18446744073709551615n) fail("corpus-publish-generation", "next generation overflows UInt64");
  const target: CorpusHead = { release_id: releaseId, generation: String(next) };
  const base = { schema: PUBLISH_SCHEMA, authority, scope_ref: scope, purpose_ref: purpose, operation_id: operationId, payload_digest: payloadDigest, expected_head: expectedHead, target_logical_digest: logical };
  const record = seal({ ...base, committed_head: target, status: "published" }), conflict = (): SealedPublishReceipt => seal({ ...base, committed_head: null, status: "conflict" });
  return withCorpusHeadFence(headPath, () => {
    const current = readCorpusHead(headPath), currentHead: CorpusHead | null = current === null ? null : { release_id: current.release_id, generation: current.generation };
    // A crash after the head commit leaves its request durable: complete that receipt before any later advancement.
    completeLostReceipt(headPath, current);
    const stored = readCorpusOperation(headPath, operationId);
    if (stored !== null) { const receipt = parseStored(stored, "operation receipt"); return identity(receipt.body) === identity(record.body) ? receipt : conflict(); }
    const earlier = readCorpusRequest(headPath);
    if (earlier !== null) { const request = parseStored(earlier, "publication request"); if (request.body.operation_id === operationId && identity(request.body) !== identity(record.body)) return conflict(); }
    if (!sameHead(currentHead, expectedHead)) return conflict();
    writeCorpusRequest(headPath, record);
    writeCorpusHead(headPath, { ...target, operation_id: operationId, payload_digest: payloadDigest });
    writeCorpusOperation(headPath, operationId, record);
    return record;
  }, { timeoutMs: options.timeoutMs });
}
