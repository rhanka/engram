// Shared helpers of the corpus commands (plan/11 P17 split by responsibility): install root, strict reads, receipt emission.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseStrictJson } from "./identity.js";
import type { SealedRelease } from "./manifest.js";
import { BUILD_DOMAIN, parseSealedReceipt, receiptText, type SealedReceipt } from "./receipts.js";
export interface CommandResult { exitCode: number; receipt: SealedReceipt; }
export type Checks = Record<string, string>;
const HERE = dirname(fileURLToPath(import.meta.url));
export const sha256 = (d: string | Buffer): string => `sha256:${createHash("sha256").update(d).digest("hex")}`;
export const msg = (e: unknown): string => e instanceof Error ? e.message : String(e);
export const decodeText = (bytes: Buffer, field: string): string => {
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { throw new Error(`${field}: bytes are not valid UTF-8`); }
};
export function install(): { root: string; cliPath: string; build: string } {
  const cliPath = [join(HERE, "cli.js"), join(HERE, "../cli.js"), join(HERE, "../cli.ts")].find((p) => existsSync(p)) ?? join(HERE, "../cli.js");
  const root = resolve(dirname(cliPath), "..");
  let build = "@sentropic/engram@unknown";
  try { const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { name?: string; version?: string };
    build = `${pkg.name ?? "@sentropic/engram"}@${pkg.version ?? "unknown"}`; } catch { /* keep the fallback build string */ }
  return { root, cliPath, build };
}
export function readBytes(path: string, field: string): Buffer {
  try { return readFileSync(path); } catch { throw new Error(`${field}: ${path} is missing or unreadable`); }
}
export function noticeBytes(inputDir: string, planDir: string, root: string): Buffer {
  for (const p of [join(planDir, "NOTICE"), join(inputDir, "NOTICE"), join(root, "tests/fixtures/corpus/tiny/NOTICE")])
    if (existsSync(p)) return readFileSync(p);
  throw new Error("notice_sha256: no NOTICE bytes found beside the plan, the input or the installed fixture");
}
export function commonDir(paths: string[]): string {
  const parts = paths.map((p) => dirname(p).split("/").filter(Boolean));
  const head = parts[0] ?? []; let n = head.length;
  for (const rest of parts.slice(1)) { let i = 0; while (i < n && rest[i] === head[i]) i++; n = i; }
  return head.slice(0, n).join("/");
}
export function loadSealed(manifestPath: string): SealedReceipt {
  const p = join(dirname(resolve(manifestPath)), "build-receipt.json");
  return parseSealedReceipt(decodeText(readBytes(p, "build-receipt.json"), "build-receipt.json"), BUILD_DOMAIN);
}
export function loadManifest(manifestPath: string): { dir: string; bytes: Buffer; envelope: SealedRelease } {
  const dir = dirname(resolve(manifestPath)); const bytes = readBytes(manifestPath, "manifest.json");
  const envelope = parseStrictJson(decodeText(bytes, "manifest.json")) as SealedRelease;
  if (typeof envelope !== "object" || envelope === null || Array.isArray(envelope)) throw new Error("manifest.json: expected a release envelope object");
  return { dir, bytes, envelope };
}
export const freshChecks = (): Checks => ({ integrity: "unevaluated", joins: "unevaluated", authority: "unevaluated", coverage: "unevaluated", split: "unevaluated", rights: "unevaluated" });
export function emitCommandResult(r: CommandResult): void {
  process.stdout.write(`${receiptText(r.receipt)}\n`);
  for (const d of r.receipt.body.diagnostics) console.error(d);
  if (r.exitCode !== 0) process.exitCode = r.exitCode;
}
