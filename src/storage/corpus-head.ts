// Durable corpus head store (plan/11 C03; GC:238, GC:242): the head, its operation receipts and the publication request they replay from, each written temp, fsync, rename and directory fsync as one complete generation.
import { randomUUID } from "node:crypto";
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseStrictJson } from "../corpus/identity.js";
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
/** The retained publication request: the complete identity of the last attempt, durable before its head commit. */
export function corpusRequestPath(headPath: string): string { return join(dirname(resolve(headPath)), "requests", "pending.json"); }
const isMissing = (error: unknown): boolean => (error as NodeJS.ErrnoException)?.code === "ENOENT";
const corrupt = (path: string, why: string): never => { throw new CorpusHeadError("corpus-head-corrupt", `${path}: ${why}`); };
function syncDirectory(dir: string): void { const fd = openSync(dir, "r"); try { fsyncSync(fd); } finally { closeSync(fd); } }
/** Create `dir`, then make every new directory entry durable in its parent: fsyncing contents alone can lose it. */
function makeDirectories(dir: string): void {
  const made = mkdirSync(dir, { recursive: true });
  if (made === undefined) return;
  const chain: string[] = []; for (let at = resolve(dir); at !== dirname(made) && at !== dirname(at); at = dirname(at)) chain.unshift(at);
  for (const each of [dirname(made), ...chain]) syncDirectory(each);
}
/** A failure before the rename commits nothing; one after it leaves the commit durable and its outcome uncertain. */
function writeDurable(path: string, text: string): void {
  const dir = dirname(path), tmp = `${path}.${process.pid}.${randomUUID()}.tmp`;
  let renamed = false;
  try {
    makeDirectories(dir);
    const fd = openSync(tmp, "w");
    try { writeFileSync(fd, text); fsyncSync(fd); } finally { closeSync(fd); }
    renameSync(tmp, path); renamed = true;
    syncDirectory(dir);
  } catch (error) {
    try { if (!renamed) rmSync(tmp, { force: true }); } catch { /* the first failure is the one reported */ }
    throw new CorpusHeadError(renamed ? "corpus-head-uncertain" : "corpus-head-unwritable", `${path}: ${renamed ? "renamed, its directory sync did not complete" : "nothing was committed"} (${(error as NodeJS.ErrnoException)?.code ?? String(error)})`);
  }
}
function readJson(path: string): Record<string, unknown> | null {
  let text: string, doc: unknown;
  try { text = readFileSync(path, "utf8"); } catch (error) { if (isMissing(error)) return null; throw new CorpusHeadError("corpus-head-unreadable", `${path}: head store is unreadable`); }
  try { doc = parseStrictJson(text); } catch { return corrupt(path, "not strict JSON"); }
  if (typeof doc !== "object" || doc === null || Array.isArray(doc)) return corrupt(path, "expected a JSON object");
  return doc as Record<string, unknown>;
}
/** The stored head with its committing operation, or null at genesis; a torn or foreign head is refused, not reset. */
export function readCorpusHead(headPath: string): StoredCorpusHead | null {
  const doc = readJson(headPath);
  if (doc === null) return null;
  const closed = Object.keys(doc).sort().join(",") === "generation,operation_id,payload_digest,release_id";
  if (!closed || !isCorpusDigest(doc["release_id"]) || !isCorpusU64(doc["generation"]) || !isCorpusOperationId(doc["operation_id"]) || !isCorpusDigest(doc["payload_digest"])) throw new CorpusHeadError("corpus-head-corrupt", `${headPath}: closed stored-head shape is refused`);
  return doc as unknown as StoredCorpusHead;
}
export function writeCorpusHead(headPath: string, head: StoredCorpusHead): void { writeDurable(headPath, `${JSON.stringify(head)}\n`); }
export function readCorpusOperation(headPath: string, operationId: string): unknown { return readJson(corpusOperationPath(headPath, operationId)); }
export function writeCorpusOperation(headPath: string, operationId: string, doc: unknown): void { writeDurable(corpusOperationPath(headPath, operationId), `${JSON.stringify(doc)}\n`); }
export function readCorpusRequest(headPath: string): unknown { return readJson(corpusRequestPath(headPath)); }
export function writeCorpusRequest(headPath: string, doc: unknown): void { writeDurable(corpusRequestPath(headPath), `${JSON.stringify(doc)}\n`); }
