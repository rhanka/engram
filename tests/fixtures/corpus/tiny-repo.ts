// Committed corpus fixture: deterministic Git A for the two-hop path.
// Builds only under caller-given scratch directories, never the worktree.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const TINY_DIR = join(dirname(fileURLToPath(import.meta.url)), "tiny");
export const PRODUCER = "@sentropic/engram";
export const DERIVATION = "engram-corpus-derivation/v1";
export const SCOPE = "tiny";
const IDENT = { name: "engram-corpus-fixture", email: "engram-corpus-fixture@localhost", date: "2026-01-02T00:00:00+00:00" };
const MESSAGE_A = "Committed fixture A for corpus conformance";
const MESSAGE_CONTROL = "Unrelated control file for corpus conformance";
const MESSAGE_B = "Backend retarget for corpus conformance";
const SEP = String.fromCharCode(0);

export function sha256Hex(data: string | Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}
/** Minimal RFC 8785 writer for the frozen preimages (strings, arrays, null). */
export function canon(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canon).join(",")}]`;
  throw new Error(`unsupported:${typeof value}`);
}
/** D(domain, value) = SHA-256 over domain, one NUL byte, canonical bytes. */
export function digestFor(domain: string, value: unknown): string {
  return `sha256:${sha256Hex(domain + SEP + canon(value))}`;
}
function gitEnv(): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...process.env };
  for (const k of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR"]) delete env[k];
  env.GIT_CONFIG_GLOBAL = "/dev/null"; env.GIT_CONFIG_SYSTEM = "/dev/null";
  env.GIT_AUTHOR_NAME = IDENT.name; env.GIT_AUTHOR_EMAIL = IDENT.email; env.GIT_AUTHOR_DATE = IDENT.date;
  env.GIT_COMMITTER_NAME = IDENT.name; env.GIT_COMMITTER_EMAIL = IDENT.email; env.GIT_COMMITTER_DATE = IDENT.date;
  return env;
}
function git(repo: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd: repo, encoding: "utf8", env: gitEnv() }).trim();
}
function gitBytes(repo: string, ...args: string[]): Buffer {
  return execFileSync("git", args, { cwd: repo, encoding: "buffer", env: gitEnv() }) as Buffer;
}
export interface TinyBuilt { dir: string; commit: string; tree: string; blobs: Record<string, string>; }
const SOURCES = ["src/entry.ts", "src/route.ts"];
export function buildTinyRepo(dir: string): TinyBuilt {
  mkdirSync(join(dir, "src"), { recursive: true });
  for (const name of SOURCES) cpSync(join(TINY_DIR, name), join(dir, name));
  git(dir, "init", "-q");
  git(dir, "add", ...SOURCES);
  git(dir, "commit", "-q", "-m", MESSAGE_A);
  const blobs: Record<string, string> = {};
  for (const name of SOURCES) blobs[name] = git(dir, "rev-parse", `HEAD:${name}`);
  return { dir, commit: git(dir, "rev-parse", "HEAD"), tree: git(dir, "rev-parse", "HEAD^{tree}"), blobs };
}
export function addControlFile(built: TinyBuilt): TinyBuilt {
  writeFileSync(join(built.dir, "notes.txt"), "Unrelated control file.\n");
  git(built.dir, "add", "notes.txt");
  git(built.dir, "commit", "-q", "-m", MESSAGE_CONTROL);
  const blobs: Record<string, string> = {};
  for (const name of SOURCES) blobs[name] = git(built.dir, "rev-parse", `HEAD:${name}`);
  return { ...built, commit: git(built.dir, "rev-parse", "HEAD"), tree: git(built.dir, "rev-parse", "HEAD^{tree}"), blobs };
}
const MESSAGE_MIRROR = "Mirrored route for corpus conformance";
export function addMirrorFile(built: TinyBuilt, mirrorBytes: Buffer): TinyBuilt {
  mkdirSync(join(built.dir, "src/mirror"), { recursive: true });
  writeFileSync(join(built.dir, "src/mirror/route.ts"), mirrorBytes);
  git(built.dir, "add", "src/mirror/route.ts");
  git(built.dir, "commit", "-q", "-m", MESSAGE_MIRROR);
  return { ...built, commit: git(built.dir, "rev-parse", "HEAD"), tree: git(built.dir, "rev-parse", "HEAD^{tree}"),
    blobs: { ...built.blobs, "src/mirror/route.ts": git(built.dir, "rev-parse", "HEAD:src/mirror/route.ts") } };
}
export interface TinyPair { a: TinyBuilt; b: TinyBuilt; routeABytes: Buffer; routeBBytes: Buffer; }
/** Real A then B in one repository: B edits only src/route.ts, the annotated return blue() -> green(). */
export function buildPairRepo(dir: string): TinyPair {
  const a = buildTinyRepo(dir);
  const routeABytes = gitBytes(dir, "cat-file", "blob", a.blobs["src/route.ts"] as string);
  const text = routeABytes.toString("utf8");
  if (!text.includes("return blue();")) throw new Error("pair-route: A carries no blue() annotated return");
  const routeBBytes = Buffer.from(text.replace("return blue();", "return green();"), "utf8");
  writeFileSync(join(dir, "src/route.ts"), routeBBytes);
  git(dir, "add", "src/route.ts");
  git(dir, "commit", "-q", "-m", MESSAGE_B);
  const blobs: Record<string, string> = {};
  for (const name of SOURCES) blobs[name] = git(dir, "rev-parse", `HEAD:${name}`);
  const b: TinyBuilt = { dir, commit: git(dir, "rev-parse", "HEAD"), tree: git(dir, "rev-parse", "HEAD^{tree}"), blobs };
  return { a, b, routeABytes, routeBBytes };
}
export function exportPack(built: TinyBuilt, outPath: string): void {
  git(built.dir, "bundle", "create", outPath, "HEAD");
}
export interface CalleeRange { token: string; start: number; end: number; sliceSha256: string; }
function callee(bytes: string, token: string): CalleeRange {
  const at = bytes.indexOf(`return ${token}();`);
  if (at < 0) throw new Error(`missing-call:${token}`);
  const start = at + "return ".length;
  return { token, start, end: start + token.length, sliceSha256: sha256Hex(token) };
}
export function calleeRanges(): { entry: CalleeRange; route: CalleeRange } {
  return {
    entry: callee(readFileSync(join(TINY_DIR, "src/entry.ts"), "utf8"), "dispatch"),
    route: callee(readFileSync(join(TINY_DIR, "src/route.ts"), "utf8"), "blue"),
  };
}
export interface PathInput { scope: string; subject: string; object: string; sourceRef: string; fileSha: string; start: string; end: string; role: string; occurrence: string; }
export function derivePathIds(p: PathInput): { evidence: string; fact: string; assertion: string } {
  const evidence = digestFor("engram-corpus/evidence/v1", [p.sourceRef, `sha256:${p.fileSha}`, `sha256:${p.fileSha}`, null, p.start, p.end, p.role]);
  const fact = digestFor("engram-corpus/fact/v1", [p.scope, p.subject, "calls", ["entity", p.object], []]);
  const assertion = digestFor("engram-corpus/assertion/v1", [fact, p.sourceRef, evidence, PRODUCER, DERIVATION, p.occurrence]);
  return { evidence, fact, assertion };
}
export interface ProducerPins { extractor: string; grammar: string; profile: string; }
// Committed-plan digests use GC:130 prefixed form ^sha256:[0-9a-f]{64}$; notice_sha256 is passed through prefixed.
export function buildCommittedPlan(pins: ProducerPins, built: TinyBuilt, noticeSha256: string, cutoffUtc: string): Record<string, unknown> {
  const inputs = SOURCES.map((path) => { const blob = built.blobs[path] as string; const raw = sha256Hex(gitBytes(built.dir, "cat-file", "blob", blob)); return { source_ref: `tiny:${path}`, uri: `git:${built.commit}:${path}`, tree: built.tree, blob, raw_sha256: `sha256:${raw}`, dedup_clusters: [] }; });
  return {
    schema: "engram_corpus_committed_plan_v1",
    plan: { scope_ref: SCOPE, purpose_ref: "evaluation", permitted_use: "conformance", family_id: "tiny-family", split: "train", cutoff_ref: cutoffUtc, grouping: "single", exclusions: [], inputs },
    source_versions: SOURCES.map((path) => ({ source_ref: `tiny:${path}`, source_version: built.commit, tree: built.tree, blob: built.blobs[path] })),
    notice_sha256: noticeSha256,
    cutoff_utc: cutoffUtc,
    producer_pins: pins,
  };
}
