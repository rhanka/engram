import { randomUUID } from "node:crypto";
import { closeSync, fsyncSync, mkdirSync, openSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
export class CorpusHeadError extends Error {
  constructor(readonly code: string, detail: string) { super(`${detail} [${code}]`); this.name = "CorpusHeadError"; }
}
function writeFailure(path: string, error: unknown, headRenamed: boolean): never {
  const code = headRenamed ? "corpus-head-uncertain" : "corpus-head-unwritable";
  const detail = headRenamed ? "publication durability could not be confirmed" : "nothing was committed";
  throw new CorpusHeadError(code, `${path}: ${detail} (${(error as NodeJS.ErrnoException)?.code ?? String(error)})`);
}
// The fence or a failed attempt may already have created unsynced directories.
function syncDirectory(dir: string, ancestors = false): void {
  if (ancestors && dirname(dir) !== dir) syncDirectory(dirname(dir), true);
  const fd = openSync(dir, "r");
  try { fsyncSync(fd); } finally { closeSync(fd); }
}
export function syncVisibleReceipt(path: string): void {
  try { syncDirectory(dirname(path), true); }
  catch (error) { writeFailure(path, error, true); }
}
export function writeDurable(path: string, document: unknown, phase: "request" | "head" | "receipt"): void {
  const dir = dirname(path), temp = `${path}.${process.pid}.${randomUUID()}.tmp`;
  let renamed = false;
  try {
    mkdirSync(dir, { recursive: true });
    syncDirectory(dirname(dir), true);
    const fd = openSync(temp, "w");
    try { writeFileSync(fd, `${JSON.stringify(document)}\n`); fsyncSync(fd); } finally { closeSync(fd); }
    renameSync(temp, path);
    renamed = true;
    syncDirectory(dir);
  } catch (error) {
    try { if (!renamed) rmSync(temp, { force: true }); } catch { /* preserve the write failure */ }
    writeFailure(path, error, phase === "receipt" || (phase === "head" && renamed));
  }
}
