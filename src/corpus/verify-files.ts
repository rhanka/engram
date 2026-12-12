// Corpus physical verification: catalogue and file checks before open (plan/11 P15).
import { createHash } from "node:crypto";
import { type BigIntStats, closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { BoundArrowProfile } from "./arrow.js";
import type { CorpusShard } from "./shards.js";
import { VerifyFilesError, fail } from "./verify-error.js";
import { checkBatches } from "./verify-batches.js";
import { checkSchema, parseFooter } from "./verify-structure.js";

export { VerifyFilesError };

const DECIMAL = /^(0|[1-9][0-9]*)$/;
const BIG = { bigint: true } as const;

export function verifyCorpusFiles(profile: BoundArrowProfile, releaseDir: string, files: readonly CorpusShard[]): void {
  const targets = files.map((entry) => resolvedTarget(releaseDir, entry));
  checkCatalogue(profile, files);
  for (let index = 0; index < files.length; index++) {
    verifyShard(profile, targets[index]!, files[index]!);
  }
}

function errno(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : "unknown";
}

function escapes(base: string, target: string): boolean {
  const back = relative(base, target);
  return back === "" || back === ".." || back.startsWith(`..${sep}`) || isAbsolute(back);
}

/** Real path of `path`; an absent component is a missing file, anything else a refusal. */
function resolved(path: string, shown: string, what: string): string {
  try {
    return realpathSync(path);
  } catch (error) {
    const name = errno(error);
    if (name === "ENOENT" || name === "ENOTDIR") { fail("corpus-verify-missing", shown, `${what} does not exist`); }
    fail("corpus-verify-path", shown, `${what} does not resolve (${name})`);
  }
}

/** The path to open: inside the release lexically, and inside its resolved directory. */
function resolvedTarget(releaseDir: string, entry: CorpusShard): string {
  const shown = String(entry.path);
  if (typeof entry.path !== "string" || entry.path.length === 0) { fail("corpus-verify-path", shown, "catalogue path is empty"); }
  const base = resolve(releaseDir);
  const wanted = resolve(base, entry.path);
  if (escapes(base, wanted)) { fail("corpus-verify-path", shown, "path escapes the release"); }
  const parent = resolved(dirname(wanted), shown, "parent directory");
  if (escapes(resolved(base, shown, "release directory"), parent)) { fail("corpus-verify-path", shown, "path escapes the release"); }
  return join(parent, basename(wanted));
}

function checkCatalogue(profile: BoundArrowProfile, files: readonly CorpusShard[]): void {
  const expected: { role: string; shard: number; path: string }[] = [];
  for (const table of profile.tables) {
    for (let shard = 0; shard < profile.descriptor.format.shardCount; shard++) {
      expected.push({ role: table.name, shard, path: `${table.name}/shard-${shard}.arrow` });
    }
  }
  if (files.length !== expected.length) {
    const missing = expected.find((want) => !files.some((file) => file.role === want.role && file.shard === want.shard));
    const named = missing?.path ?? String(files[expected.length]?.path ?? expected[0]!.path);
    fail("corpus-verify-catalogue", named, `catalogue has ${files.length} entries, wanted ${expected.length}`);
  }
  for (let index = 0; index < expected.length; index++) {
    const entry = files[index]!;
    const want = expected[index]!;
    const differs = entry.role !== want.role || entry.shard !== want.shard || entry.path !== want.path;
    if (differs) { fail("corpus-verify-catalogue", String(entry.path), `entry ${index} is ${entry.role}/shard-${entry.shard}`); }
    if (entry.schema_version !== profile.descriptor.schemaMajor) {
      fail("corpus-verify-catalogue", String(entry.path), `entry ${index} declares schema version ${entry.schema_version}`);
    }
  }
}

/** The file bytes from one handle on the resolved target: no symlink at the end, no re-resolution. */
function readShard(target: string, entry: CorpusShard): Buffer {
  let handle: number;
  try {
    handle = openSync(target, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch (error) {
    const name = errno(error);
    if (name === "ENOENT" || name === "ENOTDIR") { fail("corpus-verify-missing", entry.path, `missing or unreadable (${name})`); }
    fail("corpus-verify-path", entry.path, `not openable inside the release (${name})`);
  }
  try {
    if (!fstatSync(handle).isFile()) { fail("corpus-verify-path", entry.path, "path is not a regular file"); }
    sameIdentity(handle, target, entry.path);
    containedDirectory(dirname(target), entry.path);
    return readFileSync(handle);
  } finally {
    closeSync(handle);
  }
}

/**
 * Refuse unless the open handle is the very object the resolved path names: the bytes a shard is
 * verified from come from that one descriptor, never from a second look at the path.
 */
export function sameIdentity(handle: number, target: string, shown: string): void {
  const opened = fstatSync(handle, BIG);
  let named: BigIntStats;
  try {
    named = lstatSync(target, BIG);
  } catch (error) {
    fail("corpus-verify-path", shown, `named path no longer resolves (${errno(error)})`);
  }
  if (opened.dev !== named.dev || opened.ino !== named.ino) {
    fail("corpus-verify-path", shown, `handle ${opened.dev}:${opened.ino} is not ${named.dev}:${named.ino}`);
  }
}

/** Refuse unless the directory the shard was contained in still resolves to itself after the open. */
export function containedDirectory(directory: string, shown: string): void {
  let again: string;
  try {
    again = realpathSync(directory);
  } catch (error) {
    fail("corpus-verify-path", shown, `parent directory no longer resolves (${errno(error)})`);
  }
  if (again !== directory) { fail("corpus-verify-path", shown, `parent directory changed under the release: ${again}`); }
}

function footerStart(bytes: Buffer, path: string): number {
  if (bytes.length < 18) { fail("corpus-verify-footer", path, `file has ${bytes.length} bytes`); }
  if (bytes.subarray(0, 6).toString() !== "ARROW1") { fail("corpus-verify-footer", path, "bad leading magic"); }
  if (bytes.subarray(bytes.length - 6).toString() !== "ARROW1") { fail("corpus-verify-footer", path, "bad trailing magic"); }
  const footerLength = bytes.readInt32LE(bytes.length - 10);
  const start = BigInt(bytes.length) - 10n - BigInt(footerLength);
  if (footerLength <= 0 || start < 8n || start >= BigInt(bytes.length - 10)) { fail("corpus-verify-footer-offset", path, `bad footer length ${footerLength}`); }
  return Number(start);
}

function verifyShard(profile: BoundArrowProfile, target: string, entry: CorpusShard): void {
  const bytes = readShard(target, entry);
  const lengthOk = DECIMAL.test(entry.bytes) && BigInt(entry.bytes) === BigInt(bytes.length);
  if (!lengthOk) { fail("corpus-verify-length", entry.path, `bytes ${entry.bytes}, actual ${bytes.length}`); }
  const digest = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
  if (digest !== entry.sha256) { fail("corpus-verify-sha256", entry.path, `sha256 ${entry.sha256}, actual ${digest}`); }
  const footer = parseFooter(entry.path, bytes, footerStart(bytes, entry.path));
  const table = profile.byName.get(entry.role)!;
  let total: bigint;
  try {
    checkSchema(entry.path, footer, table, profile);
    total = checkBatches(entry.path, bytes, footer, table, profile.descriptor.format.maxBatchRows);
  } catch (error) {
    if (error instanceof VerifyFilesError) { throw error; }
    const detail = error instanceof Error ? error.message : String(error);
    fail("corpus-verify-message", entry.path, `structure is unparseable (${detail})`);
  }
  const rowsOk = DECIMAL.test(entry.rows) && BigInt(entry.rows) === total;
  if (!rowsOk) { fail("corpus-verify-rows", entry.path, `rows ${entry.rows}, actual ${total}`); }
}
