// P18 packed handoff: the offline kit, the installed writer and the P0-producer evidence (plan/11 P18; GC:46, GC:202, GC:209, GC:357-365).
// The kit, the two L04 replay releases and the delivery are assembled by `scripts/pack-corpus.mjs` (production): the
// replays by its `--replays` adapter, through the writer primitives of the packed bundle; the install of the kit runs
// offline from its own cache with its own HOME (the pack step fills the cache and needs the network; PD-11 tier printed
// by the case). This suite assembles nothing itself.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, existsSync, mkdirSync, mkdtempSync, cpSync, openSync, readFileSync, readdirSync, readSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { serialize } from "node:v8";
import ts from "typescript";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { licenceSlug, readLicenceAllowlist, reconcileLicences, writeLicences } from "../../scripts/corpus-kit-licences.mjs";
import { validateL04Replays } from "../../scripts/corpus-l04-replay.mjs";
import type { BoundArrowProfile } from "../../src/corpus/arrow.js";
import { configurationPins } from "../../src/corpus/fragment-input.js";
import type { Doc, SealedRelease } from "../../src/corpus/manifest.js";
import { pinnedTypescriptGrammar } from "../../src/corpus/occurrences.js";
import type { CorpusShard } from "../../src/corpus/shards.js";
import { buildCommittedPlan, buildTinyRepo, type TinyBuilt } from "../fixtures/corpus/tiny-repo.js";
import { golden, readCorpusShard } from "./l04-replay.js";
import { fixture as dreamHandoffFixture } from "./dream-handoff-fixture.js";
import { fixtureDigests, readHandoffSchemas } from "./handoff-schemas.js";
import { sessionHandoffFixture } from "./session-handoff-fixture.js";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const NPM = process.env.SUBSTRATE_NPM_BIN ?? "npm";
const CUTOFF = "2026-01-03T00:00:00Z";
// The versioned boilerplate policy is the contract owner's separate input to verify-split (RULINGS §6.1).
const POLICY = join(REPO, "tests/fixtures/corpus/boilerplate-policy-test.json");
const LOGICAL = { A: "sha256:db1be2aea28a925257fffbf4141c55b581ae439d22d0f13084fddc5abe2d1051", B: "sha256:23e71be8d16e86efce0958432ae39e60a59e3b0bad0219d99507c46303c358a8" } as const;
const sha = (d: string | Buffer): string => `sha256:${createHash("sha256").update(d).digest("hex")}`;
const shaHex = (d: string | Buffer): string => createHash("sha256").update(d).digest("hex");
/** A file's digest read in fixed-size chunks: the inventory, the delivery and the kit cache are verified file by file,
 *  and buffering whole files to hash them (up to 10 MB here, 75 MB of dist) is heap a test worker cannot afford. */
function digestFile(path: string, algorithm = "sha256", encoding: "hex" | "base64" = "hex"): string {
  const hash = createHash(algorithm); const chunk = Buffer.allocUnsafe(1 << 20); const fd = openSync(path, "r");
  try {
    let read = readSync(fd, chunk, 0, chunk.length, null);
    while (read > 0) { hash.update(chunk.subarray(0, read)); read = readSync(fd, chunk, 0, chunk.length, null); }
  } finally { closeSync(fd); }
  return hash.digest(encoding);
}
const shaOfFile = (path: string): string => `sha256:${digestFile(path)}`;
const u64 = /^(0|[1-9][0-9]*)$/;
/** The release id the committed L04 graph pins for a label (GC:47); the fixture manifest carries it beside the envelope. */
const pinnedReleaseId = (label: "A" | "B"): string => (golden.releases[label].manifest as unknown as { release_id: string }).release_id;

interface RunResult { status: number | null; stdout: string; stderr: string; }
interface ReceiptDoc { body: Record<string, any>; receipt_digest: string; }
interface InstalledWriter {
  writeCorpusShards: (profile: unknown, directory: string, tables: unknown) => CorpusShard[];
  sealRelease: (input: Record<string, unknown>) => SealedRelease;
  bindArrowProfile: (kitRoot?: string) => Promise<BoundArrowProfile>;
  logicalStateDigest: (profile: unknown, tables: unknown) => string;
  decodeCorpusTables: (profile: unknown, directory: string, files: readonly CorpusShard[]) => Record<string, Record<string, unknown>[]>;
}

// B3: the replay adapter's shard writer is bound to the packed bundle's own implementation. The suite keeps the
// installed writer's surface for the reads it performs; both replay directories are written by the production adapter.
const WRITER = {} as { api: InstalledWriter };

let root: string; let kit: string; let delivery: string; let profileKit: BoundArrowProfile;
let tier = "unprobed"; let preCiModulesAbsent = false;
let ciRun: RunResult; let verifyRun: RunResult; let verifySplitRun: RunResult; let assemblyRun: RunResult;
let buildReceipt: ReceiptDoc; let verifyReceipt: ReceiptDoc; let verifySplitReceipt: ReceiptDoc;
let manifest1: Record<string, any>; let handoff: Record<string, any>; let tiny: TinyBuilt; let planPath: string;
let replayManifests: Record<"A" | "B", Record<string, any>>;
const installedCli = (): string => join(kit, "node_modules/.bin/engram");

function run(command: string, args: string[], cwd: string, env: Record<string, string | undefined> = {}, timeout = 600_000): RunResult {
  // 16 MB, not 128: spawnSync allocates its whole maxBuffer up front, so a generous ceiling is a per-call allocation the
  // worker pays for every child (npm, the packer, the installed CLI), and no child here prints more than a receipt.
  const r = spawnSync(command, args, { cwd, encoding: "utf8", maxBuffer: 16 * 1024 * 1024, timeout,
    env: { ...process.env, TMPDIR: join(root, "tmp"), HOME: join(root, "home"), ...env } });
  return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}
function npm(args: string[], cwd: string, timeout = 900_000): RunResult {
  return run(NPM, args, cwd, { npm_config_cache: join(root, "npm-cache-shared") }, timeout);
}
/** The production packer: `--kit`, `--replays`, `--assemble` and `--writer` (the packed bundle's writer surface). */
function packer(args: string[], timeout = 1_800_000): RunResult {
  return run(process.execPath, [join(REPO, "scripts/pack-corpus.mjs"), ...args], REPO, {}, timeout);
}
function oneReceipt(r: RunResult): ReceiptDoc { return JSON.parse(r.stdout.trim()) as ReceiptDoc; }
function listFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  const walk = (d: string): void => { for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name); if (e.isDirectory()) walk(p); else if (e.isFile() || e.isSymbolicLink()) out.push(p); } };
  walk(dir); return out;
}
const relFiles = (base: string): string[] => listFiles(base).map((p) => relative(base, p).split(sep).join("/")).sort();
/** M2: the forms prohibited content can take inside a bundle. A raw byte match alone is blind to a minified or
 *  serialized copy and to a copy inlined into a JSON string, so each form is a witness. */
function witnessForms(bytes: Buffer): { form: string; bytes: Buffer }[] {
  const forms = [{ form: "raw bytes", bytes }];
  const text = bytes.toString("utf8");
  if (!Buffer.from(text, "utf8").equals(bytes)) return forms;
  try {
    forms.push({ form: "serialized JSON", bytes: Buffer.from(JSON.stringify(JSON.parse(text))) });
  } catch { /* not JSON: its minified and escaped forms still apply */ }
  const minified = text.replace(/\s+/g, "");
  if (minified.length > 0) forms.push({ form: "minified text", bytes: Buffer.from(minified) });
  if (text.length > 0) forms.push({ form: "escaped string", bytes: Buffer.from(JSON.stringify(text).slice(1, -1)) });
  return forms;
}
/** M2: the metafiles of the packaging build itself (tsup.config.ts writes one per esbuild build beside the output
 *  directory). The package manifest's `files` allowlist is not evidence of what the bundler read, and neither is a
 *  second esbuild run over one entry: these are the graphs of the builds that wrote the shipped bundles. */
const METAFILES = join(REPO, ".metafiles");
interface BuildMetafile { name: string; inputs: string[]; outputs: string[]; }
function buildMetafiles(): BuildMetafile[] {
  if (!existsSync(METAFILES)) return [];
  return readdirSync(METAFILES).filter((name) => name.endsWith(".json")).sort().map((name) => {
    const metafile = JSON.parse(readFileSync(join(METAFILES, name), "utf8")) as
      { inputs?: Record<string, unknown>; outputs?: Record<string, unknown> };
    return { name,
      inputs: Object.keys(metafile.inputs ?? {}).map((path) => path.split(sep).join("/")).sort(),
      outputs: Object.keys(metafile.outputs ?? {}).map((path) => path.split(sep).join("/").replace(/^dist\//, "")).sort() };
  });
}
/** M2: the discriminating witness, from a real esbuild run in a child process — never in the vitest worker: an entry that
 *  imports a prohibited file is reported by the predicate instead of being waved through. */
function childBundlerInputs(entry: string): string[] {
  const probe = join(root, "bundler-probe.mjs");
  writeFileSync(probe, `import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
const [repo, entry, outdir] = process.argv.slice(2);
const require = createRequire(${JSON.stringify(join(REPO, "package.json"))});
const { build } = await import(pathToFileURL(require.resolve("esbuild")).href);
const result = await build({ absWorkingDir: repo, entryPoints: [entry], outdir, bundle: true, write: false, metafile: true,
  platform: "node", packages: "external", logLevel: "silent" });
console.log(JSON.stringify(Object.keys(result.metafile?.inputs ?? {})));
`);
  const probed = run(process.execPath, [probe, REPO, entry, join(root, "bundler-out")], REPO);
  if (probed.status !== 0) throw new Error(`bundler probe failed: ${probed.stderr}`);
  return (JSON.parse(probed.stdout.trim().split("\n").pop() as string) as string[]).map((path) => path.split(sep).join("/")).sort();
}
/** A bundled source is prohibited when it leaves the repository or sits in the contract, test or live-grammar trees. */
const PROHIBITED_INPUT = /^(contracts|tests|engram-live)\//;
const prohibitedInput = (path: string): boolean => path.startsWith("..") || PROHIBITED_INPUT.test(path);
function ciOfflineHere(): RunResult {
  const args = ["ci", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", "--cache", join(kit, "npm-cache")];
  if (tier === "tier1-unshare-net") return run("unshare", ["--map-root-user", "--net", "--", NPM, ...args], kit, {}, 900_000);
  return run(NPM, args, kit, { npm_config_offline: "true" }, 900_000);
}
function probeTier(): string {
  const r = run("unshare", ["--map-root-user", "--net", "--", "true"], root, {}, 30_000);
  return r.status === 0 ? "tier1-unshare-net" : "tier2-npm_config_offline-partial";
}
function runInstalledCli(args: string[]): RunResult {
  return run(process.execPath, [join(kit, "node_modules/@sentropic/engram/dist/cli.js"), ...args], root,
    { ENGRAM_CORPUS_KIT: kit }, 600_000);
}
/** The entry probes live under node_modules: the kit inventory and the handoff name the packed files, so no probe may
 *  sit beside them (B4). The install cases remove node_modules, so each probe case writes them again. */
let handoffProbeData: Buffer;
function probesDir(): string {
  const probes = join(kit, "node_modules/.p18-probes");
  mkdirSync(probes, { recursive: true });
  writeFileSync(join(probes, "handoffs.bin"), handoffProbeData);
  const check = `
const { schemas, session, dream } = deserialize(readFileSync(${JSON.stringify(join(probes, "handoffs.bin"))}));
assert.throws(() => c.encodeSessionHandoff({ frame: { artifact: Buffer.of(1), messages: { genesis: null } }, query: { messages: {} }, attestation: {}, excludedFrameRoots: [] }, schemas), /Wire domain/);
for (const [result, digest] of [
  [c.encodeSessionHandoff(session, schemas), "${fixtureDigests.session}"],
  [c.encodeDreamHandoff(dream, schemas), "${fixtureDigests.dream}"],
]) {
  assert.equal(createHash("sha256").update(result.bytes).digest("hex"), digest);
  assert.equal(result.digest, "sha256:" + digest);
}
console.log(JSON.stringify(Object.keys(c).sort()));
`;
  writeFileSync(join(probes, "esm.mjs"), `import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { deserialize } from "node:v8";
import * as c from "@sentropic/engram/corpus";
${check}`);
  writeFileSync(join(probes, "cjs.cjs"), `const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { deserialize } = require("node:v8");
const c = require("@sentropic/engram/corpus");
${check}`);
  return probes;
}
const stable = (v: unknown): string => JSON.stringify(v, (_k, x) => typeof x === "bigint" ? String(x) : x instanceof Uint8Array ? Buffer.from(x).toString("base64url") : x) ?? "";
const sortedRows = (rows: readonly Record<string, unknown>[]): string[] => rows.map(stable).sort();
/** The kit as packed: every file except the cache bulk (committed by the lock and `npm cache verify`), the installed
 *  modules and the inventory that names them. */
const kitPacked = (): string[] => relFiles(kit).filter((p) => p !== "inventory.json" && !p.startsWith("npm-cache/") && !p.startsWith("node_modules/"));
const deliveredFiles = (): string[] => relFiles(delivery).filter((p) => p !== "handoff.json"
  && !p.startsWith("engram-corpus-writer-v1/npm-cache/") && !p.startsWith("engram-corpus-writer-v1/node_modules/"));

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "p18-"));
  mkdirSync(join(root, "tmp"), { recursive: true }); mkdirSync(join(root, "home"), { recursive: true });
  delivery = join(root, "handoff"); kit = join(delivery, "engram-corpus-writer-v1");
  if (!existsSync(join(REPO, "dist/corpus.js")) || !existsSync(join(REPO, "dist/cli.js")) || buildMetafiles().length === 0) {
    // The packaging build leaves the bundles and their metafiles together; either one missing means the evidence and the
    // bytes could disagree, so the production build runs here — in a child process, the worker bundles nothing.
    const b = run(process.execPath, [join(REPO, "scripts/build-bundles.mjs")], REPO, {}, 900_000);
    expect(b.status, b.stderr).toBe(0);
  }
  expect(buildMetafiles().length, "the packaging build wrote no metafile evidence").toBeGreaterThan(0);
  // B1: the kit is packed by the production packer, not by this harness.
  const pack = packer(["--kit", "--out", delivery]);
  expect(pack.status, pack.stderr).toBe(0);
  tier = probeTier();
  preCiModulesAbsent = !existsSync(join(kit, "node_modules"));
  ciRun = ciOfflineHere();
  expect(ciRun.status, ciRun.stderr).toBe(0);
  const { capture: session } = await sessionHandoffFixture(join(root, "session-capture"));
  const schemas = readHandoffSchemas((path) => readFileSync(join(kit, "l04", path)));
  handoffProbeData = serialize({ schemas, session, dream: dreamHandoffFixture() });
  console.log(`p18 isolation tier: ${tier}; pre-ci node_modules absent: ${preCiModulesAbsent}; ci status: ${ciRun.status}`);
  tiny = buildTinyRepo(join(root, "tiny"));
  const notice = readFileSync(join(REPO, "tests/fixtures/corpus/tiny/NOTICE"));
  const grammar = pinnedTypescriptGrammar(REPO);
  const pins = { extractor: sha(readFileSync(join(kit, "node_modules/@sentropic/engram/dist/cli.js"))),
    grammar: `sha256:${grammar.sha256}`, profile: configurationPins({}).profile };
  const planDoc = buildCommittedPlan(pins, tiny, sha(notice), CUTOFF);
  planPath = join(root, "source-plan.json"); writeFileSync(planPath, JSON.stringify(planDoc));
  // The installed tarball carries no tests/ fixture NOTICE; stage it beside the plan (noticeBytes first seam).
  writeFileSync(join(root, "NOTICE"), notice);
  // B3: the writer surface of the packed bundle, derived by the packer from the installed bytes and executed here.
  const derived = packer(["--writer", "--out", delivery], 120_000);
  expect(derived.status, derived.stderr).toBe(0);
  const writerPath = derived.stdout.trim().split("\n").pop() as string;
  expect(writerPath.startsWith(join(kit, "node_modules"))).toBe(true);
  WRITER.api = (await import(/* @vite-ignore */ pathToFileURL(writerPath).href)) as unknown as InstalledWriter;
  profileKit = await WRITER.api.bindArrowProfile(kit);
  // B1: both replay releases are produced by the delivery's own replay adapter — `pack-corpus.mjs --replays` — through
  // the packed bundle's writer. This suite assembles neither directory, and `--assemble` validates both again.
  const replayRun = packer(["--replays", "--out", delivery], 900_000);
  expect(replayRun.status, replayRun.stderr).toBe(0);
  expect(replayRun.stdout).toContain(`l04 replay A: ${pinnedReleaseId("A")}`);
  expect(replayRun.stdout).toContain(`l04 replay B: ${pinnedReleaseId("B")}`);
  replayManifests = { A: {}, B: {} };
  for (const label of ["A", "B"] as const) replayManifests[label] = JSON.parse(readFileSync(join(delivery, "l04-replay", label, "manifest.json"), "utf8")) as Record<string, any>;
  // B1: release A, the receipts, the frozen fragments, the object pack, the grader mount and handoff.json are the
  // production assembly of the delivery; it refuses an incomplete delivery, validates both replays and removes the
  // kit's modules again.
  assemblyRun = packer(["--assemble", "--out", delivery, "--input", tiny.dir, "--plan", planPath, "--policy", POLICY]);
  expect(assemblyRun.status, assemblyRun.stderr).toBe(0);
  buildReceipt = JSON.parse(readFileSync(join(delivery, "release/build-receipt.json"), "utf8")) as ReceiptDoc;
  verifyReceipt = JSON.parse(readFileSync(join(delivery, "receipts/verify-receipt.json"), "utf8")) as ReceiptDoc;
  verifySplitReceipt = JSON.parse(readFileSync(join(delivery, "receipts/verify-split-receipt.json"), "utf8")) as ReceiptDoc;
  manifest1 = JSON.parse(readFileSync(join(delivery, "release/manifest.json"), "utf8")) as Record<string, any>;
  handoff = JSON.parse(readFileSync(join(delivery, "handoff.json"), "utf8")) as Record<string, any>;
  // The delivered kit ships no modules: install it again offline for the CLI cases below.
  const relink = ciOfflineHere();
  expect(relink.status, relink.stderr).toBe(0);
  verifyRun = runInstalledCli(["projection", "verify", join(delivery, "release/manifest.json"), "--source-plan", planPath]);
  verifySplitRun = runInstalledCli(["projection", "verify-split", planPath, join(delivery, "release/manifest.json"), "--policy", POLICY]);
  console.log(`p18 kit inventory sha256: ${sha(readFileSync(join(kit, "inventory.json")))}`);
  console.log(`p18 handoff sha256: ${sha(readFileSync(join(delivery, "handoff.json")))}`);
  console.log(`p18 release A: ${manifest1["release_id"]}; logical A/B: ${LOGICAL.A} ${LOGICAL.B}`);
}, 1_800_000);

afterAll(() => {
  if (process.env.P18_KEEP_RUN_DIR) { console.log(`p18 run dir kept: ${root}`); return; }
  if (root) rmSync(root, { recursive: true, force: true });
}, 300_000);

describe("P18 packed handoff", () => {
  it("@sentropic/engram/corpus resolves in ESM and CommonJS and exposes the public corpus API", () => {
    const probes = probesDir();
    const esm = run(process.execPath, [join(probes, "esm.mjs")], kit, { ENGRAM_CORPUS_KIT: kit });
    expect(esm.status, esm.stderr).toBe(0);
    const cjs = run(process.execPath, [join(probes, "cjs.cjs")], kit, { ENGRAM_CORPUS_KIT: kit });
    expect(cjs.status, cjs.stderr).toBe(0);
    for (const out of [esm.stdout, cjs.stdout]) {
      const keys = JSON.parse(out.trim().split("\n").pop() ?? "[]") as string[];
      for (const name of ["writeTrainingProjection", "verifyRelease", "verifySplit", "groundBackend", "encodeSessionHandoff", "encodeDreamHandoff", "HandoffSchemaError"]) expect(keys).toContain(name);
      for (const forbidden of ["advanceFrame", "latentQuery", "learningReceipt"]) expect(keys).not.toContain(forbidden);
    }
    const decl = readFileSync(join(kit, "node_modules/@sentropic/engram/dist/corpus.d.ts"), "utf8");
    for (const name of ["writeTrainingProjection", "verifyRelease", "verifySplit", "groundBackend", "encodeSessionHandoff", "encodeDreamHandoff", "HandoffSchemas", "HandoffSchemaError"]) expect(decl).toContain(name);
  });

  it("the kit holds its package.json and lockfile v3 with file:tarballs/engram.tgz and apache-arrow at exactly 21.2.0, the cache entry of every remote package and integrity of that lock, the grammar assets, the licences with LICENSE-CONTRACTS, the three engram schemas and the Arrow profile, the nine L04 files, and the per-file inventory", () => {
    const kitPkg = JSON.parse(readFileSync(join(kit, "package.json"), "utf8")) as Record<string, any>;
    expect(kitPkg["dependencies"]).toEqual({ "@sentropic/engram": "file:tarballs/engram.tgz", "apache-arrow": "21.2.0" });
    const lock = JSON.parse(readFileSync(join(kit, "package-lock.json"), "utf8")) as Record<string, any>;
    expect(lock["lockfileVersion"]).toBe(3);
    expect(lock["packages"][""]["dependencies"]).toEqual({ "@sentropic/engram": "file:tarballs/engram.tgz", "apache-arrow": "21.2.0" });
    expect(lock["packages"]["node_modules/@sentropic/engram"]["resolved"]).toBe("file:tarballs/engram.tgz");
    expect(lock["packages"]["node_modules/apache-arrow"]["version"]).toBe("21.2.0");
    const resolved = Object.entries(lock["packages"]).filter(([path]) => path !== "") as [string, Record<string, any>][];
    const remote = resolved.filter(([, v]) => typeof v["resolved"] === "string" && /^https?:/.test(v["resolved"]));
    expect(remote.length).toBeGreaterThan(0);
    const indexText = listFiles(join(kit, "npm-cache/_cacache/index-v5")).map((p) => readFileSync(p, "utf8")).join("\n");
    for (const [path, v] of remote) expect(indexText, `${path} cache integrity`).toContain(v["integrity"]);
    const cacheVerify = npm(["cache", "verify", "--cache", join(kit, "npm-cache")], kit);
    expect(cacheVerify.status, cacheVerify.stderr).toBe(0);
    const grammarManifest = JSON.parse(readFileSync(join(REPO, "engram-live/grammar-manifest.json"), "utf8")) as Record<string, any>;
    const tsEntry = grammarManifest["languages"]["typescript"];
    const grammarBytes = readFileSync(join(kit, "grammars/tree-sitter-typescript.wasm"));
    expect(grammarBytes.length).toBe(tsEntry["bytes"]); expect(shaHex(grammarBytes)).toBe(tsEntry["sha256"]);
    const corpusLock = JSON.parse(readFileSync(join(REPO, "contracts/corpus-v1.lock.json"), "utf8")) as Record<string, any>;
    expect(shaHex(readFileSync(join(kit, "licenses/LICENSE-CONTRACTS")))).toBe(corpusLock["notice"]["sha256"]);
    expect(relFiles(join(kit, "licenses")).some((p) => p.includes("apache-arrow"))).toBe(true);
    // M5: every non-root lock entry is reconciled — a licence text of its own, or the kit manifest's justified
    // allowlist entry, whose declared licence the installed package must still match. Nothing is skipped silently.
    const allowlist = readLicenceAllowlist(join(kit, "package.json"));
    const licenceFiles = relFiles(join(kit, "licenses"));
    const uncovered: string[] = [];
    for (const [path] of resolved) {
      const installed = JSON.parse(readFileSync(join(kit, path, "package.json"), "utf8")) as { name?: string; license?: string };
      const name = installed.name ?? "";
      // The slug is the production one, not a copy of it: a test that recomputes the mapping agrees with any mapping.
      const slug = licenceSlug(path);
      if (licenceFiles.includes(`${slug}.txt`)) {
        expect(allowlist.has(name), `${path} ships a licence file yet is allowlisted`).toBe(false);
        continue;
      }
      const exempt = allowlist.get(name);
      if (!exempt) { uncovered.push(`${name} (${path})`); continue; }
      expect(exempt.reason.length, `${name} justification`).toBeGreaterThan(20);
      expect(installed.license, `${name} declared licence`).toBe(exempt.declared);
    }
    expect(uncovered).toEqual([]);
    expect([...allowlist.keys()]).toEqual(["@ai-sdk/provider-utils"]);
    // The production reconciliation reads the same tree to the same result (LICENSE-CONTRACTS is the notice, not a package).
    expect([...reconcileLicences(kit).keys()].sort()).toEqual(licenceFiles.filter((p) => p !== "LICENSE-CONTRACTS").map((p) => p.replace(/\.txt$/, "")).sort());
    for (const name of ["engram-corpus-committed-plan-v1.json", "engram-corpus-release-v1.json", "engram-handoff-v1.json"])
      expect(readFileSync(join(kit, "schemas", name)).equals(readFileSync(join(REPO, "contracts", name))), name).toBe(true);
    const profile = corpusLock["files"].find((f: Record<string, any>) => f["upstream"] === "schemas/engram-corpus-arrow-v1.json");
    expect(shaHex(readFileSync(join(kit, "schemas/engram-corpus-arrow-v1.json")))).toBe(profile["sha256"]);
    for (const f of corpusLock["files"] as Record<string, any>[]) {
      const b = readFileSync(join(kit, "l04", String(f["upstream"])));
      expect(b.length, String(f["upstream"])).toBe(f["bytes"]); expect(shaHex(b)).toBe(f["sha256"]);
    }
    const inventory = JSON.parse(readFileSync(join(kit, "inventory.json"), "utf8")) as { path: string; bytes: number; sha256: string }[];
    for (const wanted of ["package.json", "package-lock.json", "tarballs/engram.tgz", "grammars/tree-sitter-typescript.wasm", "licenses/LICENSE-CONTRACTS", "schemas/engram-corpus-arrow-v1.json"])
      expect(inventory.some((e) => e.path === wanted), wanted).toBe(true);
    // Hashed file by file: the kit holds a 20 MB tarball and a 75 MB cache, and a buffered whole file is heap the worker
    // never gets back while the case holds it.
    for (const entry of inventory) {
      expect(statSync(join(kit, entry.path)).size, entry.path).toBe(entry.bytes);
      expect(digestFile(join(kit, entry.path)), entry.path).toBe(entry.sha256);
    }
  });

  it("M5: the production reconciliation refuses, by package name, a lock entry that ships no licence file and no justified allowlist entry, and it holds an exemption to the package's own declaration", () => {
    const tree = join(root, "licence-coverage"); rmSync(tree, { recursive: true, force: true });
    const write = (path: string, text: string): void => { mkdirSync(dirname(join(tree, path)), { recursive: true }); writeFileSync(join(tree, path), text); };
    const manifest = (allowlist: Record<string, string>[]): void => write("package.json", JSON.stringify({ name: "kit", version: "0.0.0", licenceAllowlist: allowlist }));
    const refusal = (): string => { try { reconcileLicences(tree); return "accepted"; } catch (e) { return String(e); } };
    manifest([]);
    write("package-lock.json", JSON.stringify({ lockfileVersion: 3, packages: {
      "": { name: "kit", version: "0.0.0" }, "node_modules/covered": { version: "1.0.0" }, "node_modules/bare": { version: "1.0.0" } } }));
    write("node_modules/covered/package.json", JSON.stringify({ name: "covered", version: "1.0.0", license: "MIT" }));
    write("node_modules/covered/LICENSE", "MIT text\n");
    write("node_modules/bare/package.json", JSON.stringify({ name: "bare", version: "1.0.0", license: "MIT" }));
    // The omission is refused with the package's name and lock path, not skipped.
    expect(refusal()).toContain("no recognised licence file and no allowlist entry for bare (node_modules/bare)");
    // A justified exemption is accepted, and the covered package keeps its own text.
    manifest([{ package: "bare", declared: "MIT", reason: "the published tarball ships no licence file; its own package.json declares MIT" }]);
    const accepted = reconcileLicences(tree);
    expect([...accepted.keys()]).toEqual(["covered"]);
    expect(accepted.get("covered")).toContain("MIT text");
    // The exemption is bound to the installed declaration, so a package that changes licence is refused again.
    write("node_modules/bare/package.json", JSON.stringify({ name: "bare", version: "1.0.0", license: "BSD-3-Clause" }));
    expect(refusal()).toContain("bare declares BSD-3-Clause, the allowlist MIT");
    // And an exemption that is no longer needed is refused rather than kept as dead justification.
    write("node_modules/bare/package.json", JSON.stringify({ name: "bare", version: "1.0.0", license: "MIT" }));
    write("node_modules/bare/LICENCE", "MIT text\n");
    expect(refusal()).toContain("allowlisted but shipping a licence file or not installed: bare");
  });

  it("M5: licence slugs are injective — node_modules/@foo/bar and node_modules/foo-bar keep one licence text each", () => {
    // The two shapes the previous slug collapsed: `@foo/bar` → `foo-bar` and `foo-bar` → `foo-bar`, so the second
    // `texts.set()` silently overwrote the first licence and the inventory still reconciled.
    const tree = join(root, "licence-collision"); rmSync(tree, { recursive: true, force: true });
    const write = (path: string, text: string): void => { mkdirSync(dirname(join(tree, path)), { recursive: true }); writeFileSync(join(tree, path), text); };
    write("package.json", JSON.stringify({ name: "kit", version: "0.0.0", licenceAllowlist: [] }));
    write("package-lock.json", JSON.stringify({ lockfileVersion: 3, packages: {
      "": { name: "kit", version: "0.0.0" }, "node_modules/@foo/bar": { version: "1.0.0" }, "node_modules/foo-bar": { version: "1.0.0" } } }));
    write("node_modules/@foo/bar/package.json", JSON.stringify({ name: "@foo/bar", version: "1.0.0", license: "MIT" }));
    write("node_modules/@foo/bar/LICENSE", "scoped bar licence\n");
    write("node_modules/foo-bar/package.json", JSON.stringify({ name: "foo-bar", version: "1.0.0", license: "ISC" }));
    write("node_modules/foo-bar/LICENCE", "hyphen package licence\n");
    const paths = ["node_modules/@foo/bar", "node_modules/foo-bar"];
    const slugs = paths.map(licenceSlug);
    expect(slugs).toEqual(["@foo%2Fbar", "foo-bar"]);
    // The encoding is invertible, hence injective: a lock path is recoverable from its slug, so two entries cannot share
    // one licence file name. (Decoding undoes the escapes in the reverse order they were applied.)
    const decode = (slug: string): string => `node_modules/${slug.replaceAll("%2F", "/").replaceAll("%25", "%")}`;
    expect(slugs.map(decode)).toEqual(paths);
    // Both texts survive reconciliation and both files are written: neither package overwrites the other.
    const texts = reconcileLicences(tree);
    expect([...texts.keys()].sort()).toEqual(["@foo%2Fbar", "foo-bar"]);
    expect(texts.get("@foo%2Fbar")).toContain("scoped bar licence");
    expect(texts.get("foo-bar")).toContain("hyphen package licence");
    writeLicences(tree);
    expect(relFiles(join(tree, "licenses")).sort()).toEqual(["@foo%2Fbar.txt", "foo-bar.txt"]);
    expect(readFileSync(join(tree, "licenses/@foo%2Fbar.txt"), "utf8")).toContain("scoped bar licence");
    expect(readFileSync(join(tree, "licenses/foo-bar.txt"), "utf8")).toContain("hyphen package licence");
  });

  it("from the kit root, npm ci --offline --ignore-scripts --no-audit --no-fund --cache ./npm-cache succeeds with no pre-existing modules and no user npm cache, and the raw integrity of each dependency equals the install lock", () => {
    console.log(`p18 ci isolation tier: ${tier}`);
    expect(preCiModulesAbsent).toBe(true); expect(ciRun.status).toBe(0);
    rmSync(join(kit, "node_modules"), { recursive: true, force: true });
    const again = ciOfflineHere();
    expect(again.status, again.stderr).toBe(0);
    expect(existsSync(join(kit, "node_modules/@sentropic/engram/dist/corpus.js"))).toBe(true);
    const lock = JSON.parse(readFileSync(join(kit, "package-lock.json"), "utf8")) as Record<string, any>;
    // M1: every dependency the lock resolves is checked against its raw bytes, not against a substring of the cache
    // index: a remote tarball from its cache content, the local tarball from the packed file. No entry is skipped.
    const contentPath = (integrity: string): string => {
      const [algo, base64] = integrity.split("-", 2) as [string, string];
      const hex = Buffer.from(base64, "base64").toString("hex");
      return join(kit, "npm-cache/_cacache/content-v2", algo, hex.slice(0, 2), hex.slice(2, 4), hex.slice(4));
    };
    let checked = 0;
    for (const [path, v] of Object.entries(lock["packages"]) as [string, Record<string, any>][]) {
      if (path === "") continue;
      expect(typeof v["integrity"], `${path} carries a lock integrity`).toBe("string");
      const algo = String(v["integrity"]).split("-", 1)[0];
      const want = String(v["integrity"]).slice(algo.length + 1);
      if (typeof v["resolved"] === "string" && /^https?:/.test(v["resolved"])) {
        expect(digestFile(contentPath(String(v["integrity"])), algo, "base64"), `${path} cached raw bytes`).toBe(want);
      } else {
        expect(v["resolved"], `${path} is the packed local tarball`).toBe("file:tarballs/engram.tgz");
        expect(digestFile(join(kit, "tarballs/engram.tgz"), algo, "base64"), "local tarball raw bytes").toBe(want);
      }
      const installed = JSON.parse(readFileSync(join(kit, path, "package.json"), "utf8")) as Record<string, any>;
      expect(installed["version"], path).toBe(v["version"]);
      checked += 1;
    }
    expect(checked).toBe(Object.keys(lock["packages"]).length - 1);
  }, 900_000);

  it("the kit inventory names every packed file exactly once and nothing else, and handoff.json names every delivered file once and nothing else", () => {
    // B4: the inventory is reconciled against the files actually packed, in both directions.
    const inventory = (JSON.parse(readFileSync(join(kit, "inventory.json"), "utf8")) as { path: string }[]).map((e) => e.path);
    expect([...inventory].sort()).toEqual(kitPacked());
    expect(new Set(inventory).size).toBe(inventory.length);
    // and the delivery: handoff.json names every delivered file once, in both directions (M5, GC:363).
    const named = (handoff["files"] as { path: string }[]).map((f) => f.path);
    expect([...named].sort()).toEqual(deliveredFiles());
    expect(new Set(named).size).toBe(named.length);
    const kitNamed = named.filter((p) => p.startsWith("engram-corpus-writer-v1/")).map((p) => p.slice("engram-corpus-writer-v1/".length));
    // Every packed file plus the inventory that names them (a file cannot carry its own digest).
    expect(kitNamed.sort()).toEqual([...inventory, "inventory.json"].sort());
    const roles = new Map<string, string>();
    for (const f of handoff["files"] as Record<string, any>[]) roles.set(String(f["path"]), String(f["role"]));
    // The roles the reviewer found missing: grammar assets, licences and the nine L04 files.
    expect(roles.get("engram-corpus-writer-v1/grammars/tree-sitter-typescript.wasm")).toBe("fixture");
    expect(roles.get("engram-corpus-writer-v1/licenses/LICENSE-CONTRACTS")).toBe("fixture");
    expect(roles.get("engram-corpus-writer-v1/licenses/apache-arrow.txt")).toBe("fixture");
    for (const f of JSON.parse(readFileSync(join(REPO, "contracts/corpus-v1.lock.json"), "utf8"))["files"] as Record<string, any>[]) {
      const upstream = String(f["upstream"]);
      const path = upstream.startsWith("l04/") ? `engram-corpus-writer-v1/${upstream}` : `engram-corpus-writer-v1/l04/${upstream}`;
      expect(roles.get(path), upstream).toBe(/(^|\/)schemas\//.test(upstream) ? "schema" : "fixture");
    }
  });

  it("grammar resolution is bound to the installed package: a malformed pin in the package root is refused instead of falling back to an ancestor tree's manifest and bytes", async () => {
    // M4: a copy of the packed bundle inside a package root whose manifest is malformed, with a valid pin four
    // directories above it and the checkout's valid pin above that. Every ancestor fallback resolves; the resolver
    // must refuse instead.
    const fake = join(root, "fake-installed/node_modules/@sentropic/engram");
    const dist = join(kit, "node_modules/@sentropic/engram/dist");
    mkdirSync(join(fake, "dist"), { recursive: true }); mkdirSync(join(fake, "engram-live"), { recursive: true });
    writeFileSync(join(fake, "package.json"), JSON.stringify({ name: "@sentropic/engram", version: "0.0.0-p18-fake" }));
    writeFileSync(join(fake, "engram-live/grammar-manifest.json"), JSON.stringify({ languages: { typescript: { file: "tree-sitter-typescript.wasm", sourcePath: "node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm" } } }));
    // A *valid* pin and its bytes four directories above the fake module: a bounded ancestor walk reaches them, so only
    // a resolver bound to the package root itself still refuses. The checkout above carries a valid pin as well, which
    // is what an unbounded walk or `createRequire(import.meta.url)` would use.
    const ancestorWasm = Buffer.from("\0asm\x01\0\0\0p18-ancestor-grammar");
    const ancestor = join(root, "fake-installed");
    mkdirSync(join(ancestor, "engram-live"), { recursive: true });
    mkdirSync(join(ancestor, "node_modules/tree-sitter-typescript"), { recursive: true });
    writeFileSync(join(ancestor, "engram-live/grammar-manifest.json"), JSON.stringify({ languages: { typescript: { file: "tree-sitter-typescript.wasm", sourcePath: "node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm", bytes: ancestorWasm.length, sha256: shaHex(ancestorWasm) } } }));
    writeFileSync(join(ancestor, "node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm"), ancestorWasm);
    const source = readFileSync(join(dist, "corpus.js"), "utf8");
    cpSync(join(dist, "corpus.js.map"), join(fake, "dist/corpus.js.map"));
    writeFileSync(join(fake, "dist/corpus.js"), `${source.replace(/(from |import )"\.\/([^"]+)"/g, (_m, lead, name) => `${lead}"${pathToFileURL(join(dist, name)).href}"`)}\nexport { pinnedTypescriptGrammar };\n`);
    const mod = (await import(/* @vite-ignore */ pathToFileURL(join(fake, "dist/corpus.js")).href)) as { pinnedTypescriptGrammar: (p: string) => { sha256: string } };
    let thrown = "";
    try { mod.pinnedTypescriptGrammar(fake); } catch (e) { thrown = String(e); }
    // The refusal names this package root: a resolver that walked up to the checkout would name that tree instead
    // (or succeed), so the detail, not only the error code, is the discriminator.
    expect(thrown).toContain("corpus-grammar-mismatch");
    expect(thrown).toContain(fake);
    expect(thrown).toContain("no complete typescript pin");
    // The same resolver on the real installed package and on the checkout pins the manifest entry's bytes.
    const entry = JSON.parse(readFileSync(join(kit, "node_modules/@sentropic/engram/engram-live/grammar-manifest.json"), "utf8")).languages.typescript as { sha256: string; bytes: number };
    expect(pinnedTypescriptGrammar(REPO).sha256).toBe(entry.sha256);
  });

  it("B5: the installed CLI refuses a pre-created --out before anything is published, and the target stays empty", () => {
    // P17 behaviour, restored: a handoff is published once. The delivered run's own case publishes into an absent path,
    // so this is the only case that holds an --out that exists and holds nothing.
    const out = join(root, "empty-out");
    rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
    const refused = runInstalledCli(["extract", tiny.dir, "--projection", "training", "--source-plan", planPath, "--out", out, "--require-coverage"]);
    expect(refused.status, refused.stderr).not.toBe(0);
    const body = (JSON.parse(refused.stdout.trim().split("\n").pop() as string) as ReceiptDoc).body;
    expect(body["disposition"]).toBe("refused");
    expect(String(body["diagnostics"])).toContain(`${out} already exists; a handoff is published once and never replaced`);
    expect(readdirSync(out)).toEqual([]);
  });

  it("P0-producer: from the installed writer the three commands exit 0 on real A; the verify receipt is verified with observed_release_id equal to expected_release_id; the grader matches both assertion IDs, both primary evidence IDs and both slice digests to expected-path.json", () => {
    expect(assemblyRun.status, assemblyRun.stderr).toBe(0);
    expect(buildReceipt.body["disposition"]).toBe("built");
    expect(buildReceipt.body["release_id"]).toBe(manifest1["release_id"]);
    expect(verifyRun.status, verifyRun.stderr).toBe(0);
    expect(verifySplitRun.status, verifySplitRun.stderr).toBe(0);
    expect(existsSync(installedCli())).toBe(true);
    expect(verifyReceipt.body).toEqual(oneReceipt(verifyRun).body);
    expect(verifySplitReceipt.body).toEqual(oneReceipt(verifySplitRun).body);
    expect(verifyReceipt.body["disposition"]).toBe("verified");
    expect(verifyReceipt.body["observed_release_id"]).toBe(verifyReceipt.body["expected_release_id"]);
    expect(verifyReceipt.body["observed_release_id"]).toBe(manifest1["release_id"]);
    const expected = JSON.parse(readFileSync(join(delivery, "grader/expected-path.json"), "utf8")) as Record<string, any>;
    expect(readFileSync(join(delivery, "grader/expected-path.json")).equals(readFileSync(join(REPO, "tests/fixtures/corpus/expected-path.json")))).toBe(true);
    const tables = WRITER.api.decodeCorpusTables(profileKit, join(delivery, "release"), manifest1["files"] as CorpusShard[]);
    const assertions = tables["assertions"]!;
    const links = tables["assertion_evidence"]!;
    expect(assertions).toHaveLength(2);
    for (const hop of expected["hops"] as Record<string, any>[]) {
      const a = assertions.find((x) => x["assertion_id"] === hop["assertion_id"]);
      expect(a, `assertion ${hop["assertion_id"]}`).toBeDefined();
      expect(a!["subject_id"]).toBe(hop["subject_id"]); expect(a!["object_entity_id"]).toBe(hop["object_entity_id"]);
      expect(a!["predicate"]).toBe("calls"); expect(a!["fact_key"]).toBe(hop["fact_key"]); expect(a!["slot_key"]).toBeNull();
      const primary = [...links.filter((x) => x["assertion_id"] === hop["assertion_id"])].sort((x, y) => Number(x["ordinal"]) - Number(y["ordinal"]))[0];
      expect(primary?.["evidence_id"]).toBe(hop["evidence_id"]);
      const ev = tables["evidence"]!.find((x) => x["evidence_id"] === hop["evidence_id"]);
      expect(ev).toBeDefined();
      expect(String(ev!["slice_sha256"]).replace(/^sha256:/, "")).toBe(hop["slice_sha256"]);
      expect(String(ev!["start"])).toBe(hop["utf8"][0]); expect(String(ev!["end"])).toBe(hop["utf8"][1]);
    }
  });

  it("P0-producer: with each of the 24 shards removed in turn, verify exits nonzero with refused and names the missing path", () => {
    const failures: string[] = [];
    for (const f of manifest1["files"] as { path: string }[]) {
      const dir = join(root, "shard-missing");
      rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
      for (const rel of relFiles(join(delivery, "release"))) { mkdirSync(dirname(join(dir, rel)), { recursive: true }); writeFileSync(join(dir, rel), readFileSync(join(delivery, "release", rel))); }
      rmSync(join(dir, f.path));
      const r = runInstalledCli(["projection", "verify", join(dir, "manifest.json"), "--source-plan", planPath]);
      let body: Record<string, any> = {};
      try { body = oneReceipt(r).body; } catch { failures.push(`${f.path}: no receipt (${r.stderr})`); continue; }
      const named = [...(body["diagnostics"] as string[] ?? []), r.stderr].join("\n").includes(f.path);
      if (r.status === 0 || body["disposition"] !== "refused" || !named) failures.push(`${f.path}: status=${r.status} disposition=${body["disposition"]} named=${named}`);
    }
    expect(failures).toEqual([]);
  }, 900_000);

  it("P0-producer: a rebuild from the frozen fragments reproduces all 24 file hashes and the release ID", () => {
    // B2: the delivered frozen fragments are consumed, not merely observed: the rebuild writes its shards from those
    // rows with the installed writer and seals them against the delivered envelope.
    const frozen = JSON.parse(readFileSync(join(delivery, "frozen-fragments.json"), "utf8")) as { tables: Record<string, readonly Record<string, unknown>[]>; fragments: unknown[]; coverage: unknown[] };
    expect(frozen.tables["fragments"]).toHaveLength((frozen.fragments as unknown[]).length);
    expect(frozen.tables["coverage"]).toHaveLength((frozen.coverage as unknown[]).length);
    const dir = join(root, "frozen-rebuild");
    rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
    const files = WRITER.api.writeCorpusShards(profileKit, dir, frozen.tables);
    expect(files).toHaveLength(24);
    expect(files.map((f) => `${f.path} ${f.sha256}`).sort()).toEqual((manifest1["files"] as CorpusShard[]).map((f) => `${f.path} ${f.sha256}`).sort());
    for (const f of files) expect(shaHex(readFileSync(join(dir, f.path))), f.path).toBe(f.sha256.replace(/^sha256:/, ""));
    const envelope = manifest1 as Record<string, any>;
    const sealed = WRITER.api.sealRelease({ profile: profileKit, tables: frozen.tables, parent: envelope["body"]["parent"],
      producer: envelope["producer"], release_label: envelope["release_label"], cursor_by_authority: envelope["body"]["cursor_by_authority"],
      ontology: envelope["body"]["ontology"], source_plan: envelope["source_plan"], source_versions: envelope["source_versions"],
      producer_versions: envelope["producer_versions"], split_manifest: envelope["split_manifest"], policies: envelope["policies"],
      lifecycle: envelope["lifecycle"], files });
    expect(sealed.release_id).toBe(manifest1["release_id"]);
    expect(WRITER.api.logicalStateDigest(profileKit, frozen.tables)).toBe(envelope["body"]["logical_state_digest"]);
  }, 600_000);

  it("both L04 replay directories are written by the production replay adapter through the installed writer: every shard's bytes are the committed shard's, the release ids and the logical digests are those of GC:47, and the decoded rows equal the inputs", () => {
    // B1: the directories above are `--replays` output, and every read, seal and digest below is the installed
    // implementation's — this suite assembles neither replay.
    for (const label of ["A", "B"] as const) {
      const dir = join(delivery, "l04-replay", label);
      const manifest = replayManifests[label];
      const pinned = golden.releases[label].manifest;
      expect(manifest["release_id"]).toBe(pinnedReleaseId(label));
      expect(manifest["files"]).toHaveLength(24);
      for (const file of manifest["files"] as CorpusShard[]) {
        const pin = pinned.files.find((entry) => entry.path === file.path);
        expect(pin, `${label} ${file.path}`).toBeDefined();
        expect(file.sha256, `${label} ${file.path} catalogue`).toBe(pin!.sha256);
        expect(sha(readFileSync(join(dir, file.path))), `${label} ${file.path} bytes`).toBe(pin!.sha256);
      }
      const sealed = { files: manifest["files"] as CorpusShard[], body: manifest["body"] as Record<string, any> };
      const decoded = WRITER.api.decodeCorpusTables(profileKit, dir, sealed.files);
      for (const table of profileKit.tables) {
        const input = (golden.releases[label].rows as Record<string, Record<string, unknown>[]>)[table.name] ?? [];
        expect(sortedRows(decoded[table.name] ?? []), `${label}.${table.name}`).toEqual(sortedRows(input));
      }
      // Cross-check through the adapter's own shard reader (independent decode path).
      for (const table of profileKit.tables) {
        const viaAdapter = sealed.files.filter((f) => f.role === table.name)
          .flatMap((f) => readCorpusShard(profileKit, profileKit.byName.get(table.name)!, readFileSync(join(dir, f.path))));
        expect(sortedRows(viaAdapter), `${label}.${table.name} adapter`).toEqual(sortedRows(decoded[table.name] ?? []));
      }
      expect(WRITER.api.logicalStateDigest(profileKit, decoded)).toBe(LOGICAL[label]);
      expect(sealed.body["logical_state_digest"]).toBe(LOGICAL[label]);
    }
    expect(replayManifests.B["body"]["parent"]).toBe(replayManifests.A["release_id"]);
  }, 600_000);

  it("B1: the production replay validator refuses a tampered shard, a substituted release id and a substituted logical digest, so the delivery's own validation is not a file count", () => {
    const target = join(root, "tampered-replays");
    rmSync(target, { recursive: true, force: true }); cpSync(join(delivery, "l04-replay"), target, { recursive: true });
    const check = (): string => {
      try { validateL04Replays({ writer: WRITER.api, profile: profileKit, target, goldenPath: join(REPO, "tests/fixtures/corpus/l04/fixtures/graph/expected.json") }); return "accepted"; }
      catch (e) { return String(e); }
    };
    const restore = (label: "A" | "B"): void => {
      rmSync(join(target, label), { recursive: true, force: true });
      cpSync(join(delivery, "l04-replay", label), join(target, label), { recursive: true });
    };
    const edit = (label: "A" | "B", patch: (manifest: Record<string, any>) => void): void => {
      const path = join(target, label, "manifest.json");
      const manifest = JSON.parse(readFileSync(path, "utf8")) as Record<string, any>;
      patch(manifest); writeFileSync(path, JSON.stringify(manifest, null, 2));
    };
    expect(check()).toBe("accepted");
    // every shard's bytes: a single flipped byte in one shard is refused, and the catalogue names it
    const shard = join(target, "A/sources/shard-0.arrow");
    const bytes = readFileSync(shard); bytes[40] = (bytes[40]! ^ 0xff) & 0xff; writeFileSync(shard, bytes);
    expect(check()).toMatch(/A: sources\/shard-0\.arrow on disk is sha256:[0-9a-f]{64}, its catalogue sha256:/);
    restore("A");
    // the release id: a substituted id is refused, and the same shards still seal to the committed release
    edit("A", (manifest) => { manifest["release_id"] = `sha256:${"0".repeat(64)}`; });
    expect(check()).toMatch(/A: the delivered shards seal to sha256:[0-9a-f]{64}, the manifest carries sha256:0000/);
    restore("A");
    // the logical digest: a substituted digest is refused against the shards and against the pinned GC:47 release
    edit("A", (manifest) => { manifest["body"]["logical_state_digest"] = `sha256:${"1".repeat(64)}`; });
    expect(check()).toMatch(/A: the shards digest to sha256:[0-9a-f]{64}, the manifest carries sha256:1111/);
    restore("A");
  });

  it("handoff.json validates against contracts/engram-handoff-v1.json, names every delivered file with its role, length and SHA-256, and its raw-plan, catalogue, coverage and pin commitments equal those of the build and verify receipts", async () => {
    const schemaDoc = JSON.parse(readFileSync(join(REPO, "contracts/engram-handoff-v1.json"), "utf8")) as Doc;
    const { default: Ajv2020 } = await import("ajv/dist/2020.js");
    const ajv = new Ajv2020({ allErrors: true, strict: true });
    const validate = ajv.compile(schemaDoc) as (doc: unknown) => boolean;
    expect(validate(handoff), JSON.stringify(ajv.errors)).toBe(true);
    expect(handoff["handoff_schema_digest"]).toBe(sha(readFileSync(join(REPO, "contracts/engram-handoff-v1.json"))));
    const byPath = new Map((handoff["files"] as Record<string, any>[]).map((f) => [String(f["path"]), f]));
    const mustRole = (path: string, role: string): void => { expect(byPath.get(path)?.["role"], path).toBe(role); };
    mustRole("release/manifest.json", "release"); mustRole("source-object-pack.bundle", "source-object-pack");
    mustRole("frozen-fragments.json", "frozen-fragment"); mustRole("release/build-receipt.json", "receipt");
    mustRole("receipts/verify-receipt.json", "receipt"); mustRole("receipts/verify-split-receipt.json", "receipt");
    mustRole("l04-replay/A/manifest.json", "replay-fixture"); mustRole("l04-replay/B/manifest.json", "replay-fixture");
    mustRole("grader/expected-path.json", "grader");
    mustRole("engram-corpus-writer-v1/inventory.json", "catalogue"); mustRole("engram-corpus-writer-v1/package-lock.json", "ledger");
    const roles = new Map<string, number>();
    for (const f of handoff["files"] as Record<string, any>[]) {
      const rel = String(f["path"]); roles.set(String(f["role"]), (roles.get(String(f["role"])) ?? 0) + 1);
      expect(u64.test(String(f["bytes"])), rel).toBe(true);
      expect(statSync(join(delivery, rel)).size, rel).toBe(Number(f["bytes"]));
      expect(shaOfFile(join(delivery, rel)), rel).toBe(f["sha256"]);
    }
    expect(roles.get("release")).toBe(25); expect(roles.get("replay-fixture")).toBe(50);
    expect(roles.get("receipt")).toBe(3); expect(roles.get("grader")).toBe(1);
    expect(roles.get("source-object-pack")).toBe(1); expect(roles.get("frozen-fragment")).toBe(1);
    for (const field of ["input_schema", "input_sha256", "fragment_catalog_digest", "coverage_digest", "template_pins", "mapping_pins"]) {
      expect(handoff[field], field).toEqual(buildReceipt.body[field]);
      expect(handoff[field], field).toEqual(verifyReceipt.body[field]);
    }
    expect(handoff["source_plan_digest"]).toBe(buildReceipt.body["source_plan_digest"]);
    expect(handoff["source_plan_digest"]).toBe(verifyReceipt.body["plan_digest"]);
    expect(handoff["split_digest"]).toBe(buildReceipt.body["split_digest"]);
    expect(handoff["profile_digest"]).toBe(manifest1["body"]["profile_digest"]);
    expect(handoff["profile_digest"]).toBe(verifyReceipt.body["profile_digest"]);
    expect(handoff["release_ids"]).toEqual([manifest1["release_id"]]);
    expect(handoff["envelope_schema_digest"]).toBe(sha(readFileSync(join(REPO, "contracts/engram-corpus-release-v1.json"))));
    expect(handoff["input_plan_schema_digest"]).toBe(sha(readFileSync(join(REPO, "contracts/engram-corpus-committed-plan-v1.json"))));
  });

  it("the packed public tarball holds none of the nine files, of the producer schema or of an embedded copy of them under dist, and the bundler's input graph holds none of their sources", async () => {
    const extractDir = join(root, "tarball-extract"); mkdirSync(extractDir, { recursive: true });
    const tar = run("tar", ["-xzf", join(kit, "tarballs/engram.tgz"), "-C", extractDir], root);
    expect(tar.status, tar.stderr).toBe(0);
    const packageDir = join(extractDir, "package");
    const corpusLock = JSON.parse(readFileSync(join(REPO, "contracts/corpus-v1.lock.json"), "utf8")) as Record<string, any>;
    // M2: the prohibited byte sets are detected by content, whatever the file is called, whatever its extension, and in
    // every form a bundler or a serializer can give them: exact bytes, a JSON serialization, a minified copy and a copy
    // escaped into a JSON string.
    const prohibited = [
      ...(corpusLock["files"] as Record<string, any>[]).map((f) => ({ name: String(f["upstream"]), bytes: readFileSync(join(REPO, String(f["vendored"]))) })),
      { name: "LICENSE-CONTRACTS", bytes: readFileSync(join(REPO, "tests/fixtures/corpus/l04/LICENSE-CONTRACTS")) },
      { name: "contracts/engram-corpus-release-v1.json", bytes: readFileSync(join(REPO, "contracts/engram-corpus-release-v1.json")) },
      { name: "contracts/engram-handoff-v1.json", bytes: readFileSync(join(REPO, "contracts/engram-handoff-v1.json")) },
    ].map((marker) => ({ ...marker, digest: shaHex(marker.bytes), forms: witnessForms(marker.bytes) }));
    const scan = (dir: string): string[] => {
      const findings: string[] = [];
      for (const rel of relFiles(dir)) {
        const bytes = readFileSync(join(dir, rel));
        const digest = shaHex(bytes);
        for (const marker of prohibited) {
          if (digest === marker.digest) { findings.push(`${rel} is an exact copy of ${marker.name}`); continue; }
          const hit = marker.forms.find((form) => bytes.includes(form.bytes));
          if (hit) findings.push(`${rel} embeds ${marker.name} (${hit.form})`);
        }
      }
      return findings;
    };
    expect(scan(packageDir)).toEqual([]);
    // The detector is discriminating, by content and not by name or extension: a renamed exact copy, a copy embedded
    // in a non-JavaScript asset, a minified/JSON-serialized copy and a copy escaped into a JSON string are all
    // reported, an appended copy and a clean file are not.
    const sample = readFileSync(join(REPO, String((corpusLock["files"] as Record<string, any>[])[0]!["vendored"])));
    const mutated = Buffer.from(sample); mutated[10] = (mutated[10]! ^ 0xff) & 0xff;
    const renamed = join(root, "guard-renamed"); mkdirSync(join(renamed, "assets"), { recursive: true });
    writeFileSync(join(renamed, "assets/renamed.bin"), sample);
    writeFileSync(join(renamed, "assets/mutated.dat"), mutated);
    const embedded = join(root, "guard-embedded"); mkdirSync(join(embedded, "dist"), { recursive: true });
    writeFileSync(join(embedded, "dist/asset.map.json"), Buffer.concat([Buffer.from("{\"source\":\"x\",\"inlined\":\""),
      readFileSync(join(REPO, "contracts/engram-corpus-release-v1.json")), Buffer.from("\"}")]));
    const serialized = join(root, "guard-serialized"); mkdirSync(join(serialized, "dist"), { recursive: true });
    const schemaText = readFileSync(join(REPO, "contracts/engram-corpus-release-v1.json"), "utf8");
    // An ordinary minification/serialization of the same document, and the same document escaped inside a JSON string.
    writeFileSync(join(serialized, "dist/schema.minified.json"), JSON.stringify(JSON.parse(schemaText) as unknown));
    writeFileSync(join(serialized, "dist/schema.escaped.json"), JSON.stringify({ inlined: schemaText }));
    const clean = join(root, "guard-clean"); mkdirSync(join(clean, "dist"), { recursive: true });
    writeFileSync(join(clean, "README.md"), "no corpus byte set here\n");
    writeFileSync(join(clean, "dist/other.json"), JSON.stringify({ schema: "engram_corpus_release_v1", title: "different bytes" }));
    expect(scan(renamed)).toHaveLength(1); expect(scan(embedded)).toHaveLength(1); expect(scan(clean)).toEqual([]);
    expect(scan(serialized)).toEqual([
      "dist/schema.escaped.json embeds contracts/engram-corpus-release-v1.json (escaped string)",
      "dist/schema.minified.json embeds contracts/engram-corpus-release-v1.json (serialized JSON)",
    ]);
    // M2: the `files` allowlist is not evidence of the bundler's inputs, and neither is a re-run of esbuild over one
    // entry (which is what this case did before): the evidence is the metafile of every build of the packaging build
    // that wrote the shipped bundles, consumed here instead of a bundler run of the suite's own.
    const packedManifest = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8")) as Record<string, any>;
    const metafiles = buildMetafiles();
    const recorded = new Map<string, string>();
    for (const build of metafiles) for (const output of build.outputs) {
      expect(recorded.has(output), `${output} is written by two builds: ${recorded.get(output) ?? ""} and ${build.name}`).toBe(false);
      recorded.set(output, build.name);
    }
    // The evidence describes bytes that are there: every output a metafile names is a file of the build that wrote it.
    expect(recorded.size).toBeGreaterThan(100);
    for (const output of recorded.keys()) expect(existsSync(join(REPO, "dist", output)), `${output} is recorded and absent`).toBe(true);
    // Every bundle the package exports is one of them, in both formats — the corpus twins included.
    const exported = [...new Set(Object.values(packedManifest["exports"] as Record<string, unknown>).flatMap((target) =>
      typeof target === "string" ? [target] : Object.values(target as Record<string, unknown>).filter((inner): inner is string => typeof inner === "string")))];
    const exportedBundles = exported.filter((target) => target.startsWith("./dist/") && /\.(js|cjs)$/.test(target)).map((target) => target.slice("./dist/".length));
    expect(exportedBundles.length).toBeGreaterThan(10);
    expect(exportedBundles.filter((path) => !recorded.has(path)), "exported bundles with no metafile").toEqual([]);
    // The union of the builds' inputs is what the packaging build read: every entry, every production plugin, every chunk.
    const inputs = [...new Set(metafiles.flatMap((build) => build.inputs))];
    expect(inputs.length).toBeGreaterThan(50);
    expect(inputs).toContain("src/corpus/index.ts");
    expect(inputs.filter(prohibitedInput)).toEqual([]);
    // and the predicate reports a prohibited source instead of waving it through: this entry reads the producer schema.
    const witnessEntry = join(root, "input-graph-witness/probe.ts");
    mkdirSync(dirname(witnessEntry), { recursive: true });
    writeFileSync(witnessEntry, `import schema from ${JSON.stringify(join(REPO, "contracts/engram-corpus-release-v1.json"))};\nexport default schema;\n`);
    // The probe entry itself lives in the suite's temporary root, outside the repository, so its own repo-relative path
    // starts with `..`; it is the witness, not an input under test, and is set aside by exact path.
    const witnessInputs = childBundlerInputs(witnessEntry);
    const witnessSelf = witnessInputs.filter((path) => path.endsWith("input-graph-witness/probe.ts"));
    expect(witnessSelf).toHaveLength(1);
    expect(witnessInputs.filter((path) => !witnessSelf.includes(path)).filter(prohibitedInput)).toEqual(["contracts/engram-corpus-release-v1.json"]);
    // The packed manifest agrees — no contract, test, fixture or live tree it could even ship — but it is a second
    // witness, not the evidence above.
    for (const entry of packedManifest["files"] as string[]) expect(["contracts", "tests", "tests/fixtures"].includes(entry), entry).toBe(false);
    expect((packedManifest["files"] as string[]).filter((entry) => entry.startsWith("engram-live"))).toEqual(["engram-live/grammar-manifest.json"]);
  }, 600_000);

  it("both corpus entry bundles reach the Arrow host only through one literal dynamic import(\"apache-arrow\"), their parsed specifiers stay inside dist, and loading either entry without the host succeeds", () => {
    const distRoot = resolve(kit, "node_modules/@sentropic/engram/dist");
    // M3: directory containment by path boundary — `dist-evil` is not inside `dist`, and neither is a sibling reached
    // through `..` — never by string prefix.
    const containedUnder = (root: string, path: string): boolean => path === root || path.startsWith(`${root}${sep}`);
    const contained = (path: string): boolean => containedUnder(distRoot, path);
    expect(contained(join(distRoot, "corpus.js"))).toBe(true);
    expect(contained(`${distRoot}-evil/corpus.js`)).toBe(false);
    expect(contained(resolve(distRoot, "..", "corpus.js"))).toBe(false);
    interface Specifier { file: string; specifier: string; dynamic: boolean; }
    // M3: every parsed specifier is classified, and only a relative one is the bundle's to follow. A bare or scheme
    // specifier (`node:fs`, `apache-arrow`) is external; one that names an absolute filesystem path or a `file:` URL is
    // refused outright — it embeds the machine the build ran on, and "not relative" is not a reason to skip it.
    type SpecifierKind = "relative" | "external" | "absolute-path" | "file-url";
    const classify = (specifier: string): SpecifierKind =>
      specifier.startsWith("file:") ? "file-url"
        : isAbsolute(specifier) || /^[A-Za-z]:[\\/]/.test(specifier) ? "absolute-path"
          : specifier === "." || specifier === ".." || specifier.startsWith("./") || specifier.startsWith("../") ? "relative"
            : "external";
    // M3: the specifiers come from the parsed code of every reached file, not from a textual prefix test, so a computed
    // import cannot pass unread: a specifier that is not a string literal is a refusal, and every literal local target
    // is resolved and held inside dist before it is followed.
    const specifiersOf = (file: string, text: string): Specifier[] => {
      const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
      const found: Specifier[] = [];
      const literalOf = (node: ts.Node | undefined): string => {
        if (!node || !ts.isStringLiteral(node)) throw new Error(`${file}: a module specifier is not a string literal (${node ? ts.SyntaxKind[node.kind] : "none"})`);
        return node.text;
      };
      const visit = (node: ts.Node): void => {
        if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
          if (node.moduleSpecifier) found.push({ file, specifier: literalOf(node.moduleSpecifier), dynamic: false });
        } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
          found.push({ file, specifier: literalOf(node.moduleReference.expression), dynamic: false });
        } else if (ts.isCallExpression(node)) {
          const importCall = node.expression.kind === ts.SyntaxKind.ImportKeyword;
          const requireCall = ts.isIdentifier(node.expression) && node.expression.text === "require";
          if (importCall || requireCall) found.push({ file, specifier: literalOf(node.arguments[0]), dynamic: importCall });
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
      return found;
    };
    const localTarget = (root: string, file: string, specifier: string): string => {
      const target = resolve(root, dirname(file), specifier);
      if (!containedUnder(root, target)) throw new Error(`${file}: ${specifier} resolves outside the bundle: ${target}`);
      if (!existsSync(target)) throw new Error(`${file}: ${specifier} resolves to no file`);
      return target;
    };
    const walk = (root: string, entry: string, followDynamic: boolean): { files: string[]; specifiers: Specifier[]; kinds: string[] } => {
      const files = new Set<string>(); const specifiers: Specifier[] = []; const kinds: string[] = []; const queue = [entry];
      while (queue.length > 0) {
        const file = queue.pop()!; if (files.has(file)) continue; files.add(file);
        for (const found of specifiersOf(file, readFileSync(join(root, file), "utf8"))) {
          specifiers.push(found);
          const kind = classify(found.specifier);
          kinds.push(`${kind} ${found.specifier}`);
          if (kind === "absolute-path") throw new Error(`${file}: ${found.specifier} is an absolute filesystem specifier; a shipped bundle names no build machine path`);
          if (kind === "file-url") throw new Error(`${file}: ${found.specifier} is a file: URL; a shipped bundle names no build machine path`);
          if (kind === "external") continue;
          const target = localTarget(root, file, found.specifier);
          if (!found.dynamic || followDynamic) queue.push(relative(root, target).split(sep).join("/"));
        }
      }
      return { files: [...files].sort(), specifiers, kinds };
    };
    // Both entry formats the package exports: the ESM twin and the CommonJS twin.
    for (const entry of ["corpus.js", "corpus.cjs"]) {
      const staticGraph = walk(distRoot, entry, false); const allGraph = walk(distRoot, entry, true);
      expect(allGraph.files.length, `${entry} graph`).toBeGreaterThanOrEqual(staticGraph.files.length);
      // No static form reaches the host — `from`, a side-effect import, an export-from or a require, with or without a
      // subpath — and exactly one dynamic, literal import of it does.
      const arrow = (s: Specifier): boolean => s.specifier === "apache-arrow" || s.specifier.startsWith("apache-arrow/");
      expect(allGraph.specifiers.filter((s) => arrow(s) && !s.dynamic), `${entry} static Arrow reach`).toEqual([]);
      expect(allGraph.specifiers.filter(arrow).map((s) => `${s.dynamic ? "dynamic" : "static"} ${s.specifier}`), `${entry} Arrow reach`).toEqual(["dynamic apache-arrow"]);
      expect(staticGraph.files.length, `${entry} static graph`).toBeGreaterThan(0);
      // Every specifier of the graph fell into one of the four classes, and no class hid a machine path: the only
      // non-relative specifiers are the bare builtins, packages and one host import.
      expect(allGraph.kinds.filter((kind) => !/^(relative|external) /.test(kind)), `${entry} unclassified`).toEqual([]);
      // The split ESM twin is reached through relative chunk specifiers; the CJS twin is a single unsplit file.
      if (entry === "corpus.js") {
        expect(allGraph.kinds.filter((kind) => kind.startsWith("relative ")).length, `${entry} relative`).toBeGreaterThan(0);
        expect(allGraph.files.length, `${entry} graph`).toBeGreaterThan(1);
      }
    }
    // A computed import beginning with a string literal is a refusal, not a specifier to skip.
    const computed = join(root, "computed-import/probe.mjs");
    mkdirSync(dirname(computed), { recursive: true });
    writeFileSync(computed, "const name = \"chunk.js\";\nexport const loaded = () => import(\"./\" + name);\n");
    expect(() => specifiersOf(computed, readFileSync(computed, "utf8"))).toThrow(/not a string literal/);
    // M3: the two classes the walk used to skip as "not relative", each a refusal on the walk the shipped bundles take.
    // The target exists, so a walk that only checked existence would follow it happily: the refusal is about the class.
    const witnessRoot = join(root, "specifier-witness");
    mkdirSync(witnessRoot, { recursive: true });
    writeFileSync(join(witnessRoot, "chunk.js"), "export const value = 1;\n");
    const witnessEntry = (name: string, specifier: string): string => {
      writeFileSync(join(witnessRoot, name), `export const loaded = () => import(${JSON.stringify(specifier)});\n`);
      return name;
    };
    expect(() => walk(witnessRoot, witnessEntry("absolute.mjs", join(witnessRoot, "chunk.js")), true))
      .toThrow(/absolute filesystem specifier; a shipped bundle names no build machine path/);
    expect(() => walk(witnessRoot, witnessEntry("file-url.mjs", pathToFileURL(join(witnessRoot, "chunk.js")).href), true))
      .toThrow(/file: URL; a shipped bundle names no build machine path/);
    // The resolution barrier of M3, for both entry formats: with the kit's host renamed, each entry loads, the ESM
    // resolver never leaves the kit and the CommonJS resolver never leaves it either (recorded through Module).
    const barrierDir = join(root, "resolution-barrier"); mkdirSync(barrierDir, { recursive: true });
    writeFileSync(join(barrierDir, "hooks.mjs"), `export async function resolve(specifier, context, next) {
  const resolved = await next(specifier, context);
  const root = ${JSON.stringify(pathToFileURL(kit).href)};
  if (resolved.url.startsWith("file:") && resolved.url !== root && !resolved.url.startsWith(root + "/")) throw new Error("p18-barrier: " + specifier + " resolved outside the kit: " + resolved.url);
  return resolved;
}
`);
    writeFileSync(join(barrierDir, "register.mjs"), "import { register } from \"node:module\";\nregister(\"./hooks.mjs\", import.meta.url);\n");
    // The CommonJS probe sits under the kit's node_modules like the ESM probe, so `@sentropic/engram/corpus` is the
    // kit's own package (self-reference) and every resolution is held inside the kit by both resolvers.
    const probes = probesDir();
    writeFileSync(join(probes, "commonjs.cjs"), `const path = require("node:path");
const { register } = require("node:module");
const { pathToFileURL } = require("node:url");
const root = ${JSON.stringify(resolve(kit))};
register(${JSON.stringify(pathToFileURL(join(barrierDir, "hooks.mjs")).href)}, pathToFileURL(__filename).href);
const Module = require("node:module");
const resolveFilename = Module._resolveFilename;
Module._resolveFilename = function (request, parent, ...rest) {
  const resolved = resolveFilename.call(this, request, parent, ...rest);
  if (path.isAbsolute(resolved) && resolved !== root && !resolved.startsWith(root + path.sep)) throw new Error("p18-barrier: " + request + " resolved outside the kit: " + resolved);
  return resolved;
};
console.log(JSON.stringify(Object.keys(require("@sentropic/engram/corpus")).sort()));
`);
    const host = join(kit, "node_modules/apache-arrow"); const hidden = join(kit, "node_modules/apache-arrow.hidden-p18");
    renameSync(host, hidden);
    try {
      const esm = run(process.execPath, ["--import", join(barrierDir, "register.mjs"), join(probes, "esm.mjs")], kit, { ENGRAM_CORPUS_KIT: kit });
      expect(esm.status, esm.stderr).toBe(0);
      expect(esm.stdout).toContain("writeTrainingProjection");
      expect(esm.stderr).not.toContain("p18-barrier");
      const cjs = run(process.execPath, [join(probes, "commonjs.cjs")], kit, { ENGRAM_CORPUS_KIT: kit });
      expect(cjs.status, cjs.stderr).toBe(0);
      expect(cjs.stdout).toContain("writeTrainingProjection");
      expect(cjs.stderr).not.toContain("p18-barrier");
    } finally { renameSync(hidden, host); }
  }, 600_000);
});
