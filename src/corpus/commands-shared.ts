// Shared helpers of the corpus commands (plan/11 P17 split by responsibility): install root, strict reads, receipt emission.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseStrictJson } from "./identity.js";
import type { SealedRelease } from "./manifest.js";
import { BUILD_DOMAIN, POLICY_SCHEMA, SPLITS, VERIFY_DOMAIN, buildBody, receiptText, verifyBody, type BoilerplatePolicy, type ReceiptBody, type SealedReceipt } from "./receipts.js";
import { parseSealedReceipt, sealReceipt } from "./receipt-rules.js";
export interface CommandResult { exitCode: number; receipt: SealedReceipt; }
export type Checks = Record<string, string>;
const HERE = dirname(fileURLToPath(import.meta.url));
const DIGEST = /^sha256:[0-9a-f]{64}$/;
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
/** An observed value enters a receipt only when it has the shape that field declares; otherwise it stays null. */
export function observedDigest(value: unknown, field: string, diagnostics: string[]): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" && DIGEST.test(value)) return value;
  diagnostics.push(`${field}: observed ${String(JSON.stringify(value))} is not a sha256 digest`);
  return null;
}
export function observedText(value: unknown, field: string, diagnostics: string[]): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" && value.length > 0) return value;
  diagnostics.push(`${field}: observed ${String(JSON.stringify(value))} is not a nonempty string`);
  return null;
}
/** Exactly one receipt leaves a command: an unsealable body is replaced by a minimal closed refusal, never by silence. */
export function sealFirst(seal: () => SealedReceipt, fallback: (detail: string) => SealedReceipt): SealedReceipt {
  try { return seal(); } catch (e) { return fallback(`receipt: the body could not be sealed (${msg(e)})`); }
}
/** The exit code is derived from the final sealed receipt, never from the intended disposition: a sealing
 * failure on the success path substitutes a refused receipt, and a refused receipt never exits 0. (B2) */
export function finalizeResult(seal: () => SealedReceipt, fallback: (detail: string) => SealedReceipt,
  succeeded: (body: ReceiptBody) => boolean): CommandResult {
  const receipt = sealFirst(seal, fallback);
  return { exitCode: succeeded(receipt.body) ? 0 : 1, receipt };
}
export const refusedVerify = (build: string, seen: Partial<ReceiptBody>, diagnostics: string[]): SealedReceipt =>
  sealReceipt(verifyBody(build, { ...seen, disposition: "refused", diagnostics }), VERIFY_DOMAIN);
export const refusedSplit = (build: string, diagnostics: string[]): SealedReceipt =>
  sealReceipt(verifyBody(build, { command: "projection verify-split", inputs: { source_plan: null, release_manifest: null },
    policy: null, result: "fail", splits: Object.fromEntries(SPLITS.map((s) => [s, { connected_components: null, supervision_units: null }])),
    violations: [], disposition: "refused", diagnostics }), VERIFY_DOMAIN, true);
export const refusedBuild = (build: string, seen: Partial<ReceiptBody>, diagnostics: string[]): SealedReceipt =>
  sealReceipt(buildBody(build, { ...seen, disposition: "refused", diagnostics }), BUILD_DOMAIN);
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
/** The contract owner's policy input (RULINGS §6.1): the identity is read from the document and the digest is the
 * sha256 of the exact file bytes, so a reformatted but equivalent file is a different policy, not the same one.
 * GraphLM owns the content: every other top-level field is accepted uninterpreted, covered by that digest, so the
 * reader enforces the identity it carries and never the shape of a document it does not own. The version bound is
 * non-negative, not positive: Engram must not narrow what the contract owner did not state. */
export function readBoilerplatePolicy(path: string): BoilerplatePolicy {
  const bytes = readBytes(path, "policy");
  const doc = parseStrictJson(decodeText(bytes, "policy")) as Record<string, unknown>;
  const isObject = typeof doc === "object" && doc !== null && !Array.isArray(doc);
  const policyId = isObject ? doc["policyId"] : undefined;
  const version = isObject ? doc["version"] : undefined;
  const ok = isObject && doc["schema"] === POLICY_SCHEMA
    && typeof policyId === "string" && policyId.length > 0 && policyId.trim() === policyId
    && typeof version === "number" && Number.isSafeInteger(version) && version >= 0;
  if (!ok) throw new Error(`policy: expected a ${POLICY_SCHEMA} document whose identity is {schema,policyId,version}:`
    + " policyId a trimmed nonempty string, version a non-negative safe integer; the other top-level fields belong to GraphLM and are not interpreted");
  return { policyId: policyId as string, version: version as number, sha256: sha256(bytes) };
}
export function emitCommandResult(r: CommandResult): void {
  process.stdout.write(`${receiptText(r.receipt)}\n`);
  for (const d of r.receipt.body.diagnostics) console.error(d);
  if (r.exitCode !== 0) process.exitCode = r.exitCode;
}
