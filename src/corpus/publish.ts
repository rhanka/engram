import { loadManifest, msg, sha256 } from "./commands-shared.js";
import { digestFor } from "./identity.js";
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
const closed = (b: PublishReceiptBody): boolean => Object.keys(b).sort().join(",") === KEYS && b.schema === PUBLISH_SCHEMA && typeof b.authority === "string" && b.authority.length > 0 && b.authority.trim() === b.authority
  && isCorpusSegment(b.scope_ref) && isCorpusSegment(b.purpose_ref) && isCorpusOperationId(b.operation_id) && isCorpusDigest(b.payload_digest) && isCorpusDigest(b.target_logical_digest)
  && (b.expected_head === null || isHead(b.expected_head)) && (b.committed_head === null || isHead(b.committed_head)) && (b.status === "published" || b.status === "conflict") && (b.status === "published") === (b.committed_head !== null);
const identity = (b: PublishReceiptBody): string => [b.authority, b.scope_ref, b.purpose_ref, b.operation_id, b.payload_digest, b.target_logical_digest, b.expected_head === null ? "absent" : `${b.expected_head.release_id}@${b.expected_head.generation}`].join("\u0000");
function parseStored(doc: Record<string, unknown>, what: string): SealedPublishReceipt {
  const body = doc["body"] as PublishReceiptBody | undefined;
  if (Object.keys(doc).sort().join(",") !== "body,receipt_digest" || !body || !closed(body)) return fail("corpus-publish-receipt", `stored ${what} is not a sealed publish receipt`);
  const receipt = seal(body); if (doc["receipt_digest"] !== receipt.receipt_digest) return fail("corpus-publish-receipt", `stored ${what} receipt_digest does not bind its body`);
  return receipt;
}
function committed(b: PublishReceiptBody, current: StoredCorpusHead | null): boolean {
  const at = b.committed_head; if (at === null || current === null) return false;
  const gen = BigInt(current.generation), mine = BigInt(at.generation);
  return gen > mine || (gen === mine && current.release_id === at.release_id && current.operation_id === b.operation_id && current.payload_digest === b.payload_digest);
}
export async function publish(manifestPath: string, expectedHead: CorpusHead | null, operationId: string, options: PublishOptions): Promise<SealedPublishReceipt> {
  if (!isCorpusOperationId(operationId)) fail("corpus-publish-operation", `operation id ${JSON.stringify(operationId)} is refused`);
  if (!(expectedHead === null || isHead(expectedHead))) fail("corpus-publish-expectation", "expected head must be absent or a closed {release_id, generation}");
  const authority = options?.authority ?? DEFAULT_PUBLISH_AUTHORITY;
  if (typeof authority !== "string" || authority.length === 0 || authority.trim() !== authority) fail("corpus-publish-authority", "authority must be a trimmed nonempty string");
  if (typeof options?.headsRoot !== "string" || options.headsRoot.length === 0) fail("corpus-publish-root", "headsRoot is required");
  let manifest: ReturnType<typeof loadManifest>;
  try { manifest = loadManifest(manifestPath); }
  catch (error) { return fail("corpus-publish-manifest", `${manifestPath}: ${msg(error)}`); }
  const { release_id: releaseId, body } = manifest.envelope;
  const scope = body?.scope_ref, purpose = body?.purpose_ref, logical = body?.logical_state_digest;
  if (!isCorpusDigest(releaseId) || !isCorpusSegment(scope) || !isCorpusSegment(purpose) || !isCorpusDigest(logical)) fail("corpus-publish-manifest", "manifest must bind release_id, body.scope_ref, body.purpose_ref and body.logical_state_digest");
  const headPath = corpusHeadPath(options.headsRoot, scope, purpose), next = BigInt(expectedHead?.generation ?? "0") + 1n;
  if (next > 18446744073709551615n) fail("corpus-publish-generation", "next generation overflows UInt64");
  const target: CorpusHead = { release_id: releaseId, generation: String(next) };
  const base = { schema: PUBLISH_SCHEMA, authority, scope_ref: scope, purpose_ref: purpose, operation_id: operationId, payload_digest: sha256(manifest.bytes), expected_head: expectedHead, target_logical_digest: logical };
  const record = seal({ ...base, committed_head: target, status: "published" }), conflict = (): SealedPublishReceipt => seal({ ...base, committed_head: null, status: "conflict" });
  return withCorpusHeadFence(headPath, () => {
    const current = readCorpusHead(headPath);
    const pending = readCorpusRequest(headPath);
    const request = pending === null ? null : parseStored(pending, "publication request");
    // Secure the previous commit's receipt before replacing its recovery request.
    if (request && committed(request.body, current) && readCorpusOperation(headPath, request.body.operation_id) === null) writeCorpusOperation(headPath, request.body.operation_id, request);
    const stored = readCorpusOperation(headPath, operationId);
    if (stored !== null) { const receipt = parseStored(stored, "operation receipt"); return identity(receipt.body) === identity(record.body) ? receipt : conflict(); }
    if (request?.body.operation_id === operationId && identity(request.body) !== identity(record.body)) return conflict();
    if (!sameHead(current, expectedHead)) return conflict();
    writeCorpusRequest(headPath, record);
    writeCorpusHead(headPath, { ...target, operation_id: operationId, payload_digest: base.payload_digest });
    writeCorpusOperation(headPath, operationId, record);
    return record;
  }, { timeoutMs: options.timeoutMs });
}
