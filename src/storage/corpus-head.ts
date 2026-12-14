// Durable corpus head store (plan/11 C03; GC:238, GC:242): heads/<scope>/<purpose>/head.json and the operation
// receipts beside it, written temp, fsync, rename, directory fsync so a reader sees a complete generation only.
import { randomUUID } from "node:crypto";
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
export interface CorpusHead { release_id: string; generation: string }
export interface StoredCorpusHead extends CorpusHead { operation_id: string; payload_digest: string }
export class CorpusHeadError extends Error {
  constructor(readonly code: string, detail: string) { super(`${detail} [${code}]`); this.name = "CorpusHeadError"; }
}
const DIGEST = /^sha256:[0-9a-f]{64}$/, U64 = /^(0|[1-9][0-9]*)$/;
export const isCorpusDigest = (v: unknown): v is string => typeof v === "string" && DIGEST.test(v);
export const isCorpusU64 = (v: unknown): v is string => typeof v === "string" && U64.test(v) && BigInt(v) <= 18446744073709551615n;
export const isCorpusSegment = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v !== "." && v !== ".." && !/[\\/\0]/.test(v);
export const isCorpusOperationId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(v) && !v.includes("..");
/** The fenced head path of one (scope, purpose) under a corpus root, in the C00 namespace. */
export function corpusHeadPath(root: string, scope: string, purpose: string): string { return join(resolve(root), "heads", scope, purpose, "head.json"); }
/** The replay store of one operation receipt beside its head. */
export function corpusOperationPath(headPath: string, operationId: string): string { return join(dirname(resolve(headPath)), "operations", `${operationId}.json`); }
function writeDurable(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.${randomUUID()}.tmp`;
  try {
    const fd = openSync(tmp, "w"); try { writeFileSync(fd, text); fsyncSync(fd); } finally { closeSync(fd); }
    renameSync(tmp, path);
    const dir = openSync(dirname(path), "r"); try { fsyncSync(dir); } finally { closeSync(dir); }
  } catch (error) { rmSync(tmp, { force: true }); throw error; }
}
function readJson(path: string): Record<string, unknown> | null {
  let text: string, doc: unknown;
  try { text = readFileSync(path, "utf8"); } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw new CorpusHeadError("corpus-head-unreadable", `${path}: head store is unreadable`); }
  try { doc = JSON.parse(text); } catch { throw new CorpusHeadError("corpus-head-corrupt", `${path}: not JSON`); }
  if (typeof doc !== "object" || doc === null || Array.isArray(doc)) throw new CorpusHeadError("corpus-head-corrupt", `${path}: expected a JSON object`);
  return doc as Record<string, unknown>;
}
/** The stored head with its committing operation, or null at genesis; a torn or foreign head is refused, not reset. */
export function readCorpusHead(headPath: string): StoredCorpusHead | null {
  const doc = readJson(headPath);
  if (doc === null) return null;
  const closed = Object.keys(doc).sort().join(",") === "generation,operation_id,payload_digest,release_id";
  if (!closed || !isCorpusDigest(doc["release_id"]) || !isCorpusU64(doc["generation"]) || !isCorpusOperationId(doc["operation_id"]) || !isCorpusDigest(doc["payload_digest"]))
    throw new CorpusHeadError("corpus-head-corrupt", `${headPath}: closed stored-head shape is refused`);
  return doc as unknown as StoredCorpusHead;
}
export function writeCorpusHead(headPath: string, head: StoredCorpusHead): void { writeDurable(headPath, `${JSON.stringify(head)}\n`); }
export function readCorpusOperation(headPath: string, operationId: string): unknown { return readJson(corpusOperationPath(headPath, operationId)); }
export function writeCorpusOperation(headPath: string, operationId: string, doc: unknown): void { writeDurable(corpusOperationPath(headPath, operationId), `${JSON.stringify(doc)}\n`); }
