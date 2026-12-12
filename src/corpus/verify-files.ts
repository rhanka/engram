// Corpus physical verification: catalogue and file checks before open (plan/11 P15).
import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { Footer } from "apache-arrow/fb/footer";
import { ByteBuffer } from "flatbuffers";
import type { BoundArrowProfile } from "./arrow.js";
import type { CorpusShard } from "./shards.js";
import { VerifyFilesError, checkBatches, checkSchema, fail } from "./verify-structure.js";
export { VerifyFilesError } from "./verify-structure.js";
const DECIMAL = /^(0|[1-9][0-9]*)$/;
function escapes(base: string, target: string): boolean {
  const back = relative(base, target);
  return back === "" || back === ".." || back.startsWith(`..${sep}`) || isAbsolute(back);
}
function checkCataloguePath(releaseDir: string, entry: CorpusShard): void {
  const shown = String(entry.path);
  if (typeof entry.path !== "string" || entry.path.length === 0) { fail("corpus-verify-path", shown, "catalogue path is empty"); }
  const base = resolve(releaseDir);
  if (escapes(base, resolve(base, entry.path))) { fail("corpus-verify-path", shown, "path escapes the release"); }
  try {
    if (escapes(realpathSync(base), realpathSync(resolve(base, entry.path)))) { fail("corpus-verify-path", shown, "path escapes the release"); }
  } catch (error) {
    if (error instanceof VerifyFilesError) { throw error; }
  }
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
    if (differs || entry.schema_version !== profile.descriptor.schemaMajor) { fail("corpus-verify-catalogue", String(entry.path), `entry ${index} differs`); }
  }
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
function parseFooter(bytes: Buffer, start: number, path: string): Footer {
  try {
    return Footer.getRootAsFooter(new ByteBuffer(bytes.subarray(start)));
  } catch {
    fail("corpus-verify-footer", path, "footer is unparseable");
  }
}
function verifyShard(profile: BoundArrowProfile, releaseDir: string, entry: CorpusShard): void {
  let bytes: Buffer;
  try {
    bytes = readFileSync(resolve(releaseDir, entry.path));
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    fail("corpus-verify-missing", entry.path, `missing or unreadable (${detail})`);
  }
  const lengthOk = DECIMAL.test(entry.bytes) ? BigInt(entry.bytes) === BigInt(bytes.length) : false;
  if (!lengthOk) { fail("corpus-verify-length", entry.path, `bytes ${entry.bytes}, actual ${bytes.length}`); }
  const digest = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
  if (digest !== entry.sha256) { fail("corpus-verify-sha256", entry.path, `sha256 ${entry.sha256}, actual ${digest}`); }
  const start = footerStart(bytes, entry.path);
  const footer = parseFooter(bytes, start, entry.path);
  const table = profile.byName.get(entry.role)!;
  let total: bigint;
  try {
    checkSchema(entry.path, footer, table, profile);
    total = checkBatches(entry.path, bytes, start, footer, table, profile.descriptor.format.maxBatchRows);
  } catch (error) {
    if (error instanceof VerifyFilesError) { throw error; }
    const detail = error instanceof Error ? error.message : String(error);
    fail("corpus-verify-message", entry.path, `structure is unparseable (${detail})`);
  }
  const rowsOk = DECIMAL.test(entry.rows) ? BigInt(entry.rows) === total : false;
  if (!rowsOk) { fail("corpus-verify-rows", entry.path, `rows ${entry.rows}, actual ${total}`); }
}
export function verifyCorpusFiles(profile: BoundArrowProfile, releaseDir: string, files: readonly CorpusShard[]): void {
  for (const entry of files) {
    checkCataloguePath(releaseDir, entry);
  }
  checkCatalogue(profile, files);
  for (const entry of files) {
    verifyShard(profile, releaseDir, entry);
  }
}
