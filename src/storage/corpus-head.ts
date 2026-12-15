import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseStrictJson } from "../corpus/identity.js";
import { CorpusHeadError, syncVisibleReceipt, writeDurable } from "./corpus-head-write.js";
export { CorpusHeadError } from "./corpus-head-write.js";
export interface CorpusHead { release_id: string; generation: string }
export interface StoredCorpusHead extends CorpusHead { operation_id: string; payload_digest: string }
const DIGEST = /^sha256:[0-9a-f]{64}$/, U64 = /^(0|[1-9][0-9]*)$/;
export const isCorpusDigest = (v: unknown): v is string => typeof v === "string" && DIGEST.test(v);
export const isCorpusU64 = (v: unknown): v is string => typeof v === "string" && U64.test(v) && BigInt(v) <= 18446744073709551615n;
export const isCorpusSegment = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v !== "." && v !== ".." && !/[\\/\0]/.test(v);
export const isCorpusOperationId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(v) && !v.includes("..");
export function corpusHeadPath(root: string, scope: string, purpose: string): string { return join(resolve(root), "heads", scope, purpose, "head.json"); }
export function corpusOperationPath(headPath: string, operationId: string): string { return join(dirname(resolve(headPath)), "operations", `${operationId}.json`); }
export function corpusRequestPath(headPath: string): string { return join(dirname(resolve(headPath)), "requests", "pending.json"); }
const corrupt = (path: string, why: string): never => { throw new CorpusHeadError("corpus-head-corrupt", `${path}: ${why}`); };
function readJson(path: string): Record<string, unknown> | null {
  let text: string, doc: unknown;
  try { text = readFileSync(path, "utf8"); } catch (error) { if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return null; throw new CorpusHeadError("corpus-head-unreadable", `${path}: head store is unreadable`); }
  try { doc = parseStrictJson(text); } catch { return corrupt(path, "not strict JSON"); }
  if (typeof doc !== "object" || doc === null || Array.isArray(doc)) return corrupt(path, "expected a JSON object");
  return doc as Record<string, unknown>;
}
export function readCorpusHead(headPath: string): StoredCorpusHead | null {
  const doc = readJson(headPath);
  if (doc === null) return null;
  const closed = Object.keys(doc).sort().join(",") === "generation,operation_id,payload_digest,release_id";
  if (!closed || !isCorpusDigest(doc["release_id"]) || !isCorpusU64(doc["generation"]) || !isCorpusOperationId(doc["operation_id"]) || !isCorpusDigest(doc["payload_digest"])) return corrupt(headPath, "closed stored-head shape is refused");
  return doc as unknown as StoredCorpusHead;
}
export function writeCorpusHead(headPath: string, head: StoredCorpusHead): void { writeDurable(headPath, head, "head"); }
export function readCorpusOperation(headPath: string, operationId: string): Record<string, unknown> | null {
  const path = corpusOperationPath(headPath, operationId);
  const receipt = readJson(path);
  if (receipt !== null) syncVisibleReceipt(path);
  return receipt;
}
export function writeCorpusOperation(headPath: string, operationId: string, doc: unknown): void { writeDurable(corpusOperationPath(headPath, operationId), doc, "receipt"); }
export function readCorpusRequest(headPath: string): Record<string, unknown> | null { return readJson(corpusRequestPath(headPath)); }
export function writeCorpusRequest(headPath: string, doc: unknown): void { writeDurable(corpusRequestPath(headPath), doc, "request"); }
