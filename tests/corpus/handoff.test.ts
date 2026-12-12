// P18 packed handoff: the offline kit, the installed writer and the P0-producer evidence (plan/11 P18; GC:46, GC:202, GC:209, GC:357-365).
// The kit and the delivery are assembled by `scripts/pack-corpus.mjs` (production), the two L04 replay directories by the
// replay adapter bound to the writer primitives of the packed bundle, and the install of the kit runs offline from its own
// cache with its own HOME (the pack step fills the cache and needs the network; PD-11 tier printed by the case).
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { BoundArrowProfile } from "../../src/corpus/arrow.js";
import { configurationPins } from "../../src/corpus/fragment-input.js";
import type { Doc, SealedRelease } from "../../src/corpus/manifest.js";
import { pinnedTypescriptGrammar } from "../../src/corpus/occurrences.js";
import type { CorpusShard } from "../../src/corpus/shards.js";
import { buildCommittedPlan, buildTinyRepo, type TinyBuilt } from "../fixtures/corpus/tiny-repo.js";
import { golden, readCorpusShard, replayL04 } from "./l04-replay.js";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const NPM = process.env.SUBSTRATE_NPM_BIN ?? "npm";
const CUTOFF = "2026-01-03T00:00:00Z";
// The versioned boilerplate policy is the contract owner's separate input to verify-split (RULINGS §6.1).
const POLICY = join(REPO, "tests/fixtures/corpus/boilerplate-policy-test.json");
const LOGICAL = { A: "sha256:db1be2aea28a925257fffbf4141c55b581ae439d22d0f13084fddc5abe2d1051", B: "sha256:23e71be8d16e86efce0958432ae39e60a59e3b0bad0219d99507c46303c358a8" } as const;
const sha = (d: string | Buffer): string => `sha256:${createHash("sha256").update(d).digest("hex")}`;
const shaHex = (d: string | Buffer): string => createHash("sha256").update(d).digest("hex");
const u64 = /^(0|[1-9][0-9]*)$/;

interface RunResult { status: number | null; stdout: string; stderr: string; }
interface ReceiptDoc { body: Record<string, any>; receipt_digest: string; }
interface InstalledWriter {
  writeCorpusShards: (profile: unknown, directory: string, tables: unknown) => CorpusShard[];
  sealRelease: (input: Record<string, unknown>) => SealedRelease;
  bindArrowProfile: (kitRoot?: string) => Promise<BoundArrowProfile>;
  logicalStateDigest: (profile: unknown, tables: unknown) => string;
  decodeCorpusTables: (profile: unknown, directory: string, files: readonly CorpusShard[]) => Record<string, Record<string, unknown>[]>;
}

// B3: the replay adapter's shard writer is bound to the packed bundle's own implementation. The factory runs when the
// adapter is imported and the binding must be in place before the directories are written, so it reads WRITER lazily.
const WRITER = {} as { api: InstalledWriter };
vi.mock("../../src/corpus/shards.js", () => ({
  writeCorpusShards: (profile: unknown, directory: string, tables: unknown): CorpusShard[] =>
    WRITER.api.writeCorpusShards(profile, directory, tables),
}));

let root: string; let kit: string; let delivery: string; let profileKit: BoundArrowProfile;
let tier = "unprobed"; let preCiModulesAbsent = false;
let ciRun: RunResult; let verifyRun: RunResult; let verifySplitRun: RunResult; let assemblyRun: RunResult;
let buildReceipt: ReceiptDoc; let verifyReceipt: ReceiptDoc; let verifySplitReceipt: ReceiptDoc;
let manifest1: Record<string, any>; let handoff: Record<string, any>; let tiny: TinyBuilt; let planPath: string;
let sealedReplay: Record<"A" | "B", SealedRelease>;
const installedCli = (): string => join(kit, "node_modules/.bin/engram");

function run(command: string, args: string[], cwd: string, env: Record<string, string | undefined> = {}, timeout = 600_000): RunResult {
  const r = spawnSync(command, args, { cwd, encoding: "utf8", maxBuffer: 128 * 1024 * 1024, timeout,
    env: { ...process.env, TMPDIR: join(root, "tmp"), HOME: join(root, "home"), ...env } });
  return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}
function npm(args: string[], cwd: string, timeout = 900_000): RunResult {
  return run(NPM, args, cwd, { npm_config_cache: join(root, "npm-cache-shared") }, timeout);
}
/** The production packer: `--kit`, `--assemble` and `--writer` (the packed bundle's writer surface). */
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
function probesDir(): string {
  const probes = join(kit, "node_modules/.p18-probes");
  mkdirSync(probes, { recursive: true });
  writeFileSync(join(probes, "esm.mjs"), `import * as c from "@sentropic/engram/corpus"; console.log(JSON.stringify(Object.keys(c).sort()));\n`);
  writeFileSync(join(probes, "cjs.cjs"), `const c = require("@sentropic/engram/corpus"); console.log(JSON.stringify(Object.keys(c).sort()));\n`);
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
  if (!existsSync(join(REPO, "dist/corpus.js")) || !existsSync(join(REPO, "dist/cli.js"))) {
    const b = run(process.execPath, [join(REPO, "scripts/build-bundles.mjs")], REPO, {}, 900_000);
    expect(b.status, b.stderr).toBe(0);
  }
  // B1: the kit is packed by the production packer, not by this harness.
  const pack = packer(["--kit", "--out", delivery]);
  expect(pack.status, pack.stderr).toBe(0);
  tier = probeTier();
  preCiModulesAbsent = !existsSync(join(kit, "node_modules"));
  ciRun = ciOfflineHere();
  expect(ciRun.status, ciRun.stderr).toBe(0);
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
  const replay: Record<"A" | "B", { directory: string; tables: Record<string, unknown> }> = { A: { directory: "", tables: {} }, B: { directory: "", tables: {} } };
  sealedReplay = {} as Record<"A" | "B", SealedRelease>;
  for (const label of ["A", "B"] as const) {
    const replayed = replayL04(profileKit, join(delivery, "l04-replay"), label);
    replay[label] = { directory: replayed.directory, tables: replayed.tables as Record<string, unknown> };
    const sealed = WRITER.api.sealRelease({ profile: profileKit, tables: replayed.tables, parent: label === "A" ? null : sealedReplay.A.release_id, ...replayed.envelope });
    sealedReplay[label] = sealed;
    writeFileSync(join(replayed.directory, "manifest.json"), `${JSON.stringify(sealed, null, 2)}\n`);
  }
  // B1: release A, the receipts, the frozen fragments, the object pack, the grader mount and handoff.json are the
  // production assembly of the delivery; it refuses an incomplete delivery and removes the kit's modules again.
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
  it("@sentropic/engram/corpus resolves in ESM and in CommonJS from the installed kit, exports writeTrainingProjection, verifyRelease and verifySplit, and exports none of advanceFrame, latentQuery and learningReceipt", () => {
    const probes = probesDir();
    const esm = run(process.execPath, [join(probes, "esm.mjs")], kit, { ENGRAM_CORPUS_KIT: kit });
    expect(esm.status, esm.stderr).toBe(0);
    const cjs = run(process.execPath, [join(probes, "cjs.cjs")], kit, { ENGRAM_CORPUS_KIT: kit });
    expect(cjs.status, cjs.stderr).toBe(0);
    for (const out of [esm.stdout, cjs.stdout]) {
      const keys = JSON.parse(out.trim().split("\n").pop() ?? "[]") as string[];
      expect(keys).toContain("writeTrainingProjection"); expect(keys).toContain("verifyRelease"); expect(keys).toContain("verifySplit");
      for (const forbidden of ["advanceFrame", "latentQuery", "learningReceipt"]) expect(keys).not.toContain(forbidden);
    }
    const decl = readFileSync(join(kit, "node_modules/@sentropic/engram/dist/corpus.d.ts"), "utf8");
    for (const name of ["writeTrainingProjection", "verifyRelease", "verifySplit"]) expect(decl).toContain(name);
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
    // M5: the licences cover the whole dependency tree, nested packages included.
    const nested = resolved.filter(([path]) => path.includes("/node_modules/")).map(([path]) => path);
    expect(nested.length).toBeGreaterThan(0);
    for (const path of nested) {
      expect(relFiles(join(kit, "licenses")).length, `${path} licence`).toBeGreaterThan(0);
      const installed = JSON.parse(readFileSync(join(kit, path, "package.json"), "utf8")) as { name?: string };
      if (installed.name === undefined) continue;
      const slug = path.replace(/^node_modules\//, "").replaceAll("/node_modules/", "-node_modules-").replace(/^@/, "").replaceAll("/", "-");
      expect(relFiles(join(kit, "licenses")), `${path} licence file`).toContain(`${slug}.txt`);
    }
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
    for (const entry of inventory) {
      const b = readFileSync(join(kit, entry.path));
      expect(b.length, entry.path).toBe(entry.bytes); expect(shaHex(b), entry.path).toBe(entry.sha256);
    }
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
        const bytes = readFileSync(contentPath(String(v["integrity"])));
        expect(createHash(algo).update(bytes).digest("base64"), `${path} cached raw bytes`).toBe(want);
      } else {
        expect(v["resolved"], `${path} is the packed local tarball`).toBe("file:tarballs/engram.tgz");
        expect(createHash(algo).update(readFileSync(join(kit, "tarballs/engram.tgz"))).digest("base64"), "local tarball raw bytes").toBe(want);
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

  it("both L04 replay directories are written by the installed writer through the replay adapter: the decoded rows equal the inputs, and the logical digests are those of GC:47", () => {
    // B3: `replayL04` runs above with its shard writer bound to the packed bundle (the vi.mock above), and every read,
    // seal and digest below is the installed implementation's.
    for (const label of ["A", "B"] as const) {
      const dir = join(delivery, "l04-replay", label);
      const sealed = sealedReplay[label];
      expect(JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"))["release_id"]).toBe(sealed.release_id);
      expect(sealed.files).toHaveLength(24);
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
    expect(sealedReplay.B.body["parent"]).toBe(sealedReplay.A.release_id);
  }, 600_000);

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
      const b = readFileSync(join(delivery, rel));
      expect(b.length, rel).toBe(Number(f["bytes"])); expect(sha(b), rel).toBe(f["sha256"]);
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

  it("the packed public tarball holds none of the nine files, of the producer schema or of an embedded copy of them under dist", () => {
    const extractDir = join(root, "tarball-extract"); mkdirSync(extractDir, { recursive: true });
    const tar = run("tar", ["-xzf", join(kit, "tarballs/engram.tgz"), "-C", extractDir], root);
    expect(tar.status, tar.stderr).toBe(0);
    const packageDir = join(extractDir, "package");
    const corpusLock = JSON.parse(readFileSync(join(REPO, "contracts/corpus-v1.lock.json"), "utf8")) as Record<string, any>;
    // M2: the prohibited byte sets are detected by content, whatever the file is called and whatever its extension:
    // an exact copy by digest, an embedded copy by searching the whole bytes of the prohibited file.
    const prohibited = [
      ...(corpusLock["files"] as Record<string, any>[]).map((f) => ({ name: String(f["upstream"]), bytes: readFileSync(join(REPO, String(f["vendored"]))) })),
      { name: "LICENSE-CONTRACTS", bytes: readFileSync(join(REPO, "tests/fixtures/corpus/l04/LICENSE-CONTRACTS")) },
      { name: "contracts/engram-corpus-release-v1.json", bytes: readFileSync(join(REPO, "contracts/engram-corpus-release-v1.json")) },
      { name: "contracts/engram-handoff-v1.json", bytes: readFileSync(join(REPO, "contracts/engram-handoff-v1.json")) },
    ];
    const scan = (dir: string): string[] => {
      const findings: string[] = [];
      for (const rel of relFiles(dir)) {
        const bytes = readFileSync(join(dir, rel));
        const digest = shaHex(bytes);
        for (const marker of prohibited) {
          if (digest === shaHex(marker.bytes)) findings.push(`${rel} is an exact copy of ${marker.name}`);
          else if (bytes.includes(marker.bytes)) findings.push(`${rel} embeds ${marker.name}`);
        }
      }
      return findings;
    };
    expect(scan(packageDir)).toEqual([]);
    // The detector is discriminating, by content and not by name or extension: a renamed exact copy and a copy
    // embedded in a non-JavaScript asset are both reported, an appended copy and a clean file are not.
    const sample = readFileSync(join(REPO, String((corpusLock["files"] as Record<string, any>[])[0]!["vendored"])));
    const mutated = Buffer.from(sample); mutated[10] = (mutated[10]! ^ 0xff) & 0xff;
    const renamed = join(root, "guard-renamed"); mkdirSync(join(renamed, "assets"), { recursive: true });
    writeFileSync(join(renamed, "assets/renamed.bin"), sample);
    writeFileSync(join(renamed, "assets/mutated.dat"), mutated);
    const embedded = join(root, "guard-embedded"); mkdirSync(join(embedded, "dist"), { recursive: true });
    // A copy inlined into an asset: the raw bytes, not a JSON-escaped rendering of them.
    writeFileSync(join(embedded, "dist/asset.map.json"), Buffer.concat([Buffer.from("{\"source\":\"x\",\"inlined\":\""),
      readFileSync(join(REPO, "contracts/engram-corpus-release-v1.json")), Buffer.from("\"}")]));
    const clean = join(root, "guard-clean"); mkdirSync(clean, { recursive: true });
    writeFileSync(join(clean, "README.md"), "no corpus byte set here\n");
    expect(scan(renamed)).toHaveLength(1); expect(scan(embedded)).toHaveLength(1); expect(scan(clean)).toEqual([]);
    // The bundle inputs carry none of them either: the manifest lists no contract, test or fixture tree.
    const packedManifest = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8")) as Record<string, any>;
    for (const entry of packedManifest["files"] as string[]) expect(["contracts", "tests", "tests/fixtures"].includes(entry), entry).toBe(false);
    expect((packedManifest["files"] as string[]).filter((entry) => entry.startsWith("engram-live"))).toEqual(["engram-live/grammar-manifest.json"]);
  }, 600_000);

  it("dist/corpus.js reaches the Arrow host only through the literal import(\"apache-arrow\"), and importing the entry without the host succeeds", () => {
    const installedDist = join(kit, "node_modules/@sentropic/engram/dist");
    // M3: the complete bundle graph, static and dynamic local imports both, and every apache-arrow specifier form.
    const graph = (followDynamic: boolean): string[] => {
      const seen = new Set<string>(); const queue = ["corpus.js"];
      while (queue.length > 0) {
        const rel = queue.pop()!; if (seen.has(rel)) continue; seen.add(rel);
        const text = readFileSync(join(installedDist, rel), "utf8");
        const specifiers = [
          ...Array.from(text.matchAll(/from\s*["']([^"']+)["']/g), (m) => m[1]!),
          ...Array.from(text.matchAll(/import\s*["']([^"']+)["']/g), (m) => m[1]!),
          ...(followDynamic ? Array.from(text.matchAll(/import\(\s*["']([^"']+)["']\s*\)/g), (m) => m[1]!) : []),
          ...Array.from(text.matchAll(/require\(\s*["']([^"']+)["']\s*\)/g), (m) => m[1]!),
        ];
        for (const specifier of specifiers) {
          if (!specifier.startsWith(".")) continue;
          const target = resolve(dirname(join(installedDist, rel)), specifier);
          if (existsSync(target)) queue.push(relative(installedDist, target).split(sep).join("/"));
        }
      }
      return [...seen].sort();
    };
    const staticClosure = graph(false); const allClosure = graph(true);
    // Every static form: `from`, a side-effect `import "…"` and `require`, with or without a subpath.
    const arrowSpecifier = /((?:^|[^\w$.])(?:import|export)\s*(?:[\w*{}\s,$]+from\s*)?["']apache-arrow(?:\/[^"']*)?["']|require\(\s*["']apache-arrow(?:\/[^"']*)?["'])/;
    for (const rel of staticClosure) expect(readFileSync(join(installedDist, rel), "utf8"), `${rel} static Arrow reach`).not.toMatch(arrowSpecifier);
    const joined = allClosure.map((rel) => readFileSync(join(installedDist, rel), "utf8")).join("\n");
    expect(joined).toContain('import("apache-arrow")');
    for (const rel of allClosure) {
      const text = readFileSync(join(installedDist, rel), "utf8");
      for (const match of text.matchAll(/import\(\s*([^)]{1,40})/g)) expect(match[1]!.trim().startsWith('"') || match[1]!.trim().startsWith("'"), `${rel} non-literal dynamic import`).toBe(true);
    }
    // The resolution barrier of M3: with the kit's host renamed, the entry loads and resolution never leaves the kit.
    const barrierDir = join(root, "resolution-barrier"); mkdirSync(barrierDir, { recursive: true });
    writeFileSync(join(barrierDir, "hooks.mjs"), `export async function resolve(specifier, context, next) {\n  const resolved = await next(specifier, context);\n  if (resolved.url.startsWith("file:") && !resolved.url.startsWith(${JSON.stringify(pathToFileURL(kit).href)})) throw new Error("p18-barrier: " + specifier + " resolved outside the kit: " + resolved.url);\n  return resolved;\n}\n`);
    writeFileSync(join(barrierDir, "register.mjs"), `import { register } from "node:module";\nregister("./hooks.mjs", import.meta.url);\n`);
    const host = join(kit, "node_modules/apache-arrow"); const hidden = join(kit, "node_modules/apache-arrow.hidden-p18");
    renameSync(host, hidden);
    try {
      const probe = join(probesDir(), "esm.mjs");
      const r = run(process.execPath, ["--import", join(barrierDir, "register.mjs"), probe], kit, { ENGRAM_CORPUS_KIT: kit });
      expect(r.status, r.stderr).toBe(0);
      expect(r.stdout).toContain("writeTrainingProjection");
      expect(r.stderr).not.toContain("p18-barrier");
    } finally { renameSync(hidden, host); }
  }, 600_000);
});
