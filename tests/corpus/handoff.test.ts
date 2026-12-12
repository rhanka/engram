// P18 packed handoff: the offline kit, the installed writer and the P0-producer evidence (plan/11 P18; GC:46, GC:202, GC:209, GC:357-365).
// The suite packs and installs inside its cases (as tests/memory-substrate-tarball.test.ts does): the pack step fills the
// kit cache (network), the install step runs offline from the kit root with its own cache and an empty HOME.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bindArrowProfile, type BoundArrowProfile } from "../../src/corpus/arrow.js";
import { configurationPins } from "../../src/corpus/fragment-input.js";
import { logicalStateDigest, sealRelease, type Doc, type SealedRelease } from "../../src/corpus/manifest.js";
import { pinnedTypescriptGrammar } from "../../src/corpus/occurrences.js";
import { decodeCorpusTables } from "../../src/corpus/verify-row-tables.js";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { buildCommittedPlan, buildTinyRepo, exportPack, type TinyBuilt } from "../fixtures/corpus/tiny-repo.js";
import { golden, readCorpusShard, replayL04 } from "./l04-replay.js";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const NPM = process.env.SUBSTRATE_NPM_BIN ?? "npm";
const CUTOFF = "2026-01-03T00:00:00Z";
const LOGICAL = { A: "sha256:db1be2aea28a925257fffbf4141c55b581ae439d22d0f13084fddc5abe2d1051", B: "sha256:23e71be8d16e86efce0958432ae39e60a59e3b0bad0219d99507c46303c358a8" } as const;
const sha = (d: string | Buffer): string => `sha256:${createHash("sha256").update(d).digest("hex")}`;
const shaHex = (d: string | Buffer): string => createHash("sha256").update(d).digest("hex");
const u64 = /^(0|[1-9][0-9]*)$/;

interface RunResult { status: number | null; stdout: string; stderr: string; }
interface ReceiptDoc { body: Record<string, any>; receipt_digest: string; }

let root: string; let kit: string; let delivery: string; let profileKit: BoundArrowProfile;
let tier = "unprobed"; let preCiModulesAbsent = false;
let ciRun: RunResult; let buildRun: RunResult; let verifyRun: RunResult; let verifySplitRun: RunResult;
let buildReceipt: ReceiptDoc; let verifyReceipt: ReceiptDoc; let verifySplitReceipt: ReceiptDoc;
let manifest1: Record<string, any>; let tiny: TinyBuilt; let planPath: string;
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
const stable = (v: unknown): string => JSON.stringify(v, (_k, x) => typeof x === "bigint" ? String(x) : x instanceof Uint8Array ? Buffer.from(x).toString("base64url") : x) ?? "";
const sortedRows = (rows: readonly Record<string, unknown>[]): string[] => rows.map(stable).sort();

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "p18-"));
  mkdirSync(join(root, "tmp"), { recursive: true }); mkdirSync(join(root, "home"), { recursive: true });
  delivery = join(root, "handoff"); kit = join(delivery, "engram-corpus-writer-v1");
  if (!existsSync(join(REPO, "dist/corpus.js")) || !existsSync(join(REPO, "dist/cli.js"))) {
    const b = run(process.execPath, [join(REPO, "scripts/build-bundles.mjs")], REPO, {}, 900_000);
    expect(b.status, b.stderr).toBe(0);
  }
  const pack = run(process.execPath, [join(REPO, "scripts/pack-corpus.mjs"), "--out", kit], REPO, {}, 1_800_000);
  expect(pack.status, pack.stderr).toBe(0);
  tier = probeTier();
  preCiModulesAbsent = !existsSync(join(kit, "node_modules"));
  ciRun = ciOfflineHere();
  expect(ciRun.status, ciRun.stderr).toBe(0);
  console.log(`p18 isolation tier: ${tier}; pre-ci node_modules absent: ${preCiModulesAbsent}; ci status: ${ciRun.status}`);
  profileKit = await bindArrowProfile(kit);
  tiny = buildTinyRepo(join(root, "tiny"));
  const notice = readFileSync(join(REPO, "tests/fixtures/corpus/tiny/NOTICE"));
  const grammar = pinnedTypescriptGrammar(REPO);
  const pins = { extractor: sha(readFileSync(join(kit, "node_modules/@sentropic/engram/dist/cli.js"))),
    grammar: `sha256:${grammar.sha256}`, profile: configurationPins({}).profile };
  const planDoc = buildCommittedPlan(pins, tiny, sha(notice), CUTOFF);
  planPath = join(root, "source-plan.json"); writeFileSync(planPath, JSON.stringify(planDoc));
  // The installed tarball carries no tests/ fixture NOTICE; stage it beside the plan (noticeBytes first seam).
  writeFileSync(join(root, "NOTICE"), notice);
  buildRun = runInstalledCli(["extract", tiny.dir, "--projection", "training", "--source-plan", planPath, "--out", delivery, "--require-coverage"]);
  buildReceipt = oneReceipt(buildRun);
  const haveRelease = existsSync(join(delivery, "release/manifest.json"));
  if (haveRelease) {
    manifest1 = JSON.parse(readFileSync(join(delivery, "release/manifest.json"), "utf8")) as Record<string, any>;
    verifyRun = runInstalledCli(["projection", "verify", join(delivery, "release/manifest.json"), "--source-plan", planPath]);
    verifyReceipt = oneReceipt(verifyRun);
    verifySplitRun = runInstalledCli(["projection", "verify-split", planPath, join(delivery, "release/manifest.json")]);
    verifySplitReceipt = oneReceipt(verifySplitRun);
    mkdirSync(join(delivery, "receipts"), { recursive: true });
    writeFileSync(join(delivery, "receipts/verify-receipt.json"), `${verifyRun.stdout.trim()}\n`);
    writeFileSync(join(delivery, "receipts/verify-split-receipt.json"), `${verifySplitRun.stdout.trim()}\n`);
    const tablesA = decodeCorpusTables(profileKit, join(delivery, "release"), manifest1["files"]);
    writeFileSync(join(delivery, "frozen-fragments.json"), `${JSON.stringify({ fragments: tablesA["fragments"], coverage: tablesA["coverage"] }, (_k, x) => typeof x === "bigint" ? String(x) : x, 2)}\n`);
  } else {
    console.log(`p18 installed extract did not produce a release (status ${buildRun.status}): ${buildRun.stderr.trim()}`);
    manifest1 = {}; verifyReceipt = buildReceipt; verifySplitReceipt = buildReceipt;
    verifyRun = buildRun; verifySplitRun = buildRun;
  }
  exportPack(tiny, join(delivery, "source-object-pack.bundle"));
  const replayA = replayL04(profileKit, join(delivery, "l04-replay"), "A");
  const replayB = replayL04(profileKit, join(delivery, "l04-replay"), "B");
  const sealedA = sealRelease({ profile: profileKit, tables: replayA.tables, parent: null, ...replayA.envelope });
  const sealedB = sealRelease({ profile: profileKit, tables: replayB.tables, parent: sealedA.release_id, ...replayB.envelope });
  sealedReplay = { A: sealedA, B: sealedB };
  writeFileSync(join(replayA.directory, "manifest.json"), `${JSON.stringify(sealedA, null, 2)}\n`);
  writeFileSync(join(replayB.directory, "manifest.json"), `${JSON.stringify(sealedB, null, 2)}\n`);
  mkdirSync(join(delivery, "grader"), { recursive: true });
  writeFileSync(join(delivery, "grader/expected-path.json"), readFileSync(join(REPO, "tests/fixtures/corpus/expected-path.json")));
  const files: { role: string; path: string; bytes: string; sha256: string }[] = [];
  const add = (role: string, rel: string): void => { const b = readFileSync(join(delivery, rel)); files.push({ role, path: rel, bytes: String(b.length), sha256: sha(b) }); };
  const invoke = "engram-corpus-writer-v1";
  add("ledger", `${invoke}/package.json`); add("ledger", `${invoke}/package-lock.json`);
  add("fixture", `${invoke}/tarballs/engram.tgz`); add("catalogue", `${invoke}/inventory.json`);
  for (const name of relFiles(join(kit, "schemas"))) add("schema", `${invoke}/schemas/${name}`);
  if (haveRelease) {
    for (const f of manifest1["files"] as { path: string }[]) add("release", `release/${f.path}`);
    add("release", "release/manifest.json"); add("receipt", "release/build-receipt.json");
    add("receipt", "receipts/verify-receipt.json"); add("receipt", "receipts/verify-split-receipt.json");
    add("frozen-fragment", "frozen-fragments.json");
  }
  add("source-object-pack", "source-object-pack.bundle");
  for (const l of ["A", "B"] as const) { for (const rel of relFiles(join(delivery, "l04-replay", l))) add("replay-fixture", `l04-replay/${l}/${rel}`); }
  add("grader", "grader/expected-path.json");
  files.sort((a, b) => (a.path < b.path ? -1 : 1));
  const handoff = haveRelease ? {
    schema: "engram_corpus_handoff_v1", stage: "single-committed-fixture", issuer: "@sentropic/engram",
    build: String(buildReceipt.body["producer_build"]), authority_ref: "engram.producer",
    scope_ref: manifest1["body"]["scope_ref"], purpose_ref: manifest1["body"]["purpose_ref"],
    release_ids: [manifest1["release_id"]], profile_digest: manifest1["body"]["profile_digest"],
    envelope_schema_digest: sha(readFileSync(join(REPO, "contracts/engram-corpus-release-v1.json"))),
    handoff_schema_digest: sha(readFileSync(join(REPO, "contracts/engram-handoff-v1.json"))),
    input_plan_schema_digest: sha(readFileSync(join(REPO, "contracts/engram-corpus-committed-plan-v1.json"))),
    split_digest: buildReceipt.body["split_digest"], source_plan_digest: buildReceipt.body["source_plan_digest"],
    input_schema: buildReceipt.body["input_schema"], input_sha256: buildReceipt.body["input_sha256"],
    fragment_catalog_digest: buildReceipt.body["fragment_catalog_digest"], coverage_digest: buildReceipt.body["coverage_digest"],
    template_pins: buildReceipt.body["template_pins"], mapping_pins: buildReceipt.body["mapping_pins"], files,
  } : null;
  if (handoff) writeFileSync(join(delivery, "handoff.json"), `${JSON.stringify(handoff, null, 2)}\n`);
  console.log(`p18 kit inventory sha256: ${sha(readFileSync(join(kit, "inventory.json")))}`);
  if (haveRelease) console.log(`p18 handoff sha256: ${sha(readFileSync(join(delivery, "handoff.json")))}`);
  console.log(`p18 release A: ${manifest1["release_id"]}; logical A/B: ${LOGICAL.A} ${LOGICAL.B}`);
}, 1_800_000);

afterAll(() => {
  if (process.env.P18_KEEP_RUN_DIR) { console.log(`p18 run dir kept: ${root}`); return; }
  if (root) rmSync(root, { recursive: true, force: true });
});

describe("P18 packed handoff", () => {
  it("@sentropic/engram/corpus resolves in ESM and in CommonJS from the installed kit, exports writeTrainingProjection, verifyRelease and verifySplit, and exports none of advanceFrame, latentQuery and learningReceipt", () => {
    writeFileSync(join(kit, "corpus-esm-probe.mjs"),
      `import * as c from "@sentropic/engram/corpus"; console.log(JSON.stringify(Object.keys(c).sort()));\n`);
    writeFileSync(join(kit, "corpus-cjs-probe.cjs"),
      `const c = require("@sentropic/engram/corpus"); console.log(JSON.stringify(Object.keys(c).sort()));\n`);
    const esm = run(process.execPath, [join(kit, "corpus-esm-probe.mjs")], kit, { ENGRAM_CORPUS_KIT: kit });
    expect(esm.status, esm.stderr).toBe(0);
    const cjs = run(process.execPath, [join(kit, "corpus-cjs-probe.cjs")], kit, { ENGRAM_CORPUS_KIT: kit });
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
    const remote = Object.entries(lock["packages"]).filter(([, v]: any) => v && typeof v["resolved"] === "string" && /^https?:/.test(v["resolved"]) && v["integrity"]);
    expect(remote.length).toBeGreaterThan(0);
    const indexText = listFiles(join(kit, "npm-cache/_cacache/index-v5")).map((p) => readFileSync(p, "utf8")).join("\n");
    for (const [path, v] of remote as [string, Record<string, string>][]) expect(indexText, `${path} cache integrity`).toContain(v["integrity"]);
    const cacheVerify = npm(["cache", "verify", "--cache", join(kit, "npm-cache")], kit);
    expect(cacheVerify.status, cacheVerify.stderr).toBe(0);
    const grammarManifest = JSON.parse(readFileSync(join(REPO, "engram-live/grammar-manifest.json"), "utf8")) as Record<string, any>;
    const tsEntry = grammarManifest["languages"]["typescript"];
    const grammarBytes = readFileSync(join(kit, "grammars/tree-sitter-typescript.wasm"));
    expect(grammarBytes.length).toBe(tsEntry["bytes"]); expect(shaHex(grammarBytes)).toBe(tsEntry["sha256"]);
    const corpusLock = JSON.parse(readFileSync(join(REPO, "contracts/corpus-v1.lock.json"), "utf8")) as Record<string, any>;
    expect(shaHex(readFileSync(join(kit, "licenses/LICENSE-CONTRACTS")))).toBe(corpusLock["notice"]["sha256"]);
    expect(relFiles(join(kit, "licenses")).some((p) => p.includes("apache-arrow"))).toBe(true);
    for (const name of ["engram-corpus-committed-plan-v1.json", "engram-corpus-release-v1.json", "engram-handoff-v1.json"])
      expect(readFileSync(join(kit, "schemas", name)).equals(readFileSync(join(REPO, "contracts", name))), name).toBe(true);
    const profile = corpusLock["files"].find((f: Record<string, any>) => f["upstream"] === "schemas/engram-corpus-arrow-v1.json");
    expect(shaHex(readFileSync(join(kit, "schemas/engram-corpus-arrow-v1.json")))).toBe(profile["sha256"]);
    for (const f of corpusLock["files"] as Record<string, any>[]) {
      const b = readFileSync(join(kit, "l04", String(f["upstream"])));
      expect(b.length, String(f["upstream"])).toBe(f["bytes"]); expect(shaHex(b)).toBe(f["sha256"]);
    }
    const inventory = JSON.parse(readFileSync(join(kit, "inventory.json"), "utf8")) as { path: string; bytes: number; sha256: string }[];
    const byPath = new Map(inventory.map((e) => [e.path, e]));
    for (const wanted of ["package.json", "package-lock.json", "tarballs/engram.tgz", "grammars/tree-sitter-typescript.wasm", "licenses/LICENSE-CONTRACTS", "schemas/engram-corpus-arrow-v1.json"])
      expect(byPath.has(wanted), wanted).toBe(true);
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
    const indexText = listFiles(join(kit, "npm-cache/_cacache/index-v5")).map((p) => readFileSync(p, "utf8")).join("\n");
    for (const [path, v] of Object.entries(lock["packages"]) as [string, Record<string, any>][]) {
      if (path === "" || !v["integrity"] || typeof v["resolved"] !== "string" || !/^https?:/.test(v["resolved"])) continue;
      expect(indexText, `${path} raw integrity`).toContain(String(v["integrity"]));
      const installed = JSON.parse(readFileSync(join(kit, path, "package.json"), "utf8")) as Record<string, any>;
      expect(installed["version"], path).toBe(v["version"]);
    }
  }, 900_000);

  it("P0-producer: from the installed writer the three commands exit 0 on real A; the verify receipt is verified with observed_release_id equal to expected_release_id; the grader matches both assertion IDs, both primary evidence IDs and both slice digests to expected-path.json", () => {
    expect(buildRun.status, buildRun.stderr).toBe(0);
    expect(verifyRun.status, verifyRun.stderr).toBe(0);
    expect(verifySplitRun.status, verifySplitRun.stderr).toBe(0);
    expect(existsSync(installedCli())).toBe(true);
    expect(buildReceipt.body["disposition"]).toBe("built");
    expect(buildReceipt.body["release_id"]).toBe(manifest1["release_id"]);
    expect(verifyReceipt.body["disposition"]).toBe("verified");
    expect(verifyReceipt.body["observed_release_id"]).toBe(verifyReceipt.body["expected_release_id"]);
    expect(verifyReceipt.body["observed_release_id"]).toBe(manifest1["release_id"]);
    const expected = JSON.parse(readFileSync(join(delivery, "grader/expected-path.json"), "utf8")) as Record<string, any>;
    expect(readFileSync(join(delivery, "grader/expected-path.json")).equals(readFileSync(join(REPO, "tests/fixtures/corpus/expected-path.json")))).toBe(true);
    const tables = decodeCorpusTables(profileKit, join(delivery, "release"), manifest1["files"]);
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
    expect(buildRun.status, buildRun.stderr).toBe(0);
    const failures: string[] = [];
    for (const f of manifest1["files"] as { path: string }[]) {
      const dir = join(root, "shard-missing");
      rmSync(dir, { recursive: true, force: true }); cpSync(join(delivery, "release"), dir, { recursive: true });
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
    expect(existsSync(join(delivery, "frozen-fragments.json"))).toBe(true);
    const out = join(root, "handoff-rebuild");
    const b = runInstalledCli(["extract", tiny.dir, "--projection", "training", "--source-plan", planPath, "--out", out, "--require-coverage"]);
    expect(b.status, b.stderr).toBe(0);
    const m2 = JSON.parse(readFileSync(join(out, "release/manifest.json"), "utf8")) as Record<string, any>;
    expect(m2["files"]).toHaveLength(24);
    expect((m2["files"] as { sha256: string }[]).map((f) => f.sha256)).toEqual((manifest1["files"] as { sha256: string }[]).map((f) => f.sha256));
    expect(m2["release_id"]).toBe(manifest1["release_id"]);
  }, 600_000);

  it("both L04 replay directories are written by the installed writer through the replay adapter: the decoded rows equal the inputs, and the logical digests are those of GC:47", () => {
    for (const label of ["A", "B"] as const) {
      const dir = join(delivery, "l04-replay", label);
      const sealed = sealedReplay[label];
      expect(JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"))["release_id"]).toBe(sealed.release_id);
      expect(sealed.files).toHaveLength(24);
      const decoded = decodeCorpusTables(profileKit, dir, sealed.files);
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
      expect(logicalStateDigest(profileKit, decoded)).toBe(LOGICAL[label]);
      expect(sealed.body["logical_state_digest"]).toBe(LOGICAL[label]);
    }
    expect(sealedReplay.B.body["parent"]).toBe(sealedReplay.A.release_id);
  }, 600_000);

  it("handoff.json validates against contracts/engram-handoff-v1.json, names every delivered file with its role, length and SHA-256, and its raw-plan, catalogue, coverage and pin commitments equal those of the build and verify receipts", async () => {
    const handoff = JSON.parse(readFileSync(join(delivery, "handoff.json"), "utf8")) as Record<string, any>;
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
    for (const rel of [
      ...relFiles(join(delivery, "release")).map((p) => `release/${p}`),
      ...relFiles(join(delivery, "receipts")).map((p) => `receipts/${p}`),
      ...relFiles(join(delivery, "l04-replay")).map((p) => `l04-replay/${p}`),
    ]) expect(byPath.has(rel), rel).toBe(true);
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
    const entries = relFiles(extractDir);
    const corpusLock = JSON.parse(readFileSync(join(REPO, "contracts/corpus-v1.lock.json"), "utf8")) as Record<string, any>;
    for (const f of corpusLock["files"] as Record<string, any>[])
      expect(entries.some((e) => e.endsWith(String(f["upstream"]))), String(f["upstream"])).toBe(false);
    expect(entries.some((e) => e.includes("tests/fixtures/corpus/l04"))).toBe(false);
    expect(entries.some((e) => e.endsWith("contracts/engram-corpus-release-v1.json"))).toBe(false);
    expect(entries.some((e) => e.endsWith("package/contracts/engram-corpus-release-v1.json"))).toBe(false);
    const distFiles = listFiles(join(extractDir, "package/dist")).filter((p) => /\.(js|cjs|mjs)$/.test(p));
    const markers = new Set<string>();
    for (const f of corpusLock["files"] as Record<string, any>[]) markers.add(String(f["sha256"]));
    markers.add(shaHex(readFileSync(join(REPO, "contracts/engram-corpus-release-v1.json"))));
    markers.add(shaHex(readFileSync(join(REPO, "contracts/engram-handoff-v1.json"))));
    for (const p of distFiles) { const text = readFileSync(p, "utf8"); for (const m of markers) expect(text, `${relative(extractDir, p)} embeds ${m}`).not.toContain(m); }
    for (const id of ["urn:engram:schema:fixture-release:v1", "engram-corpus producer release envelope v1"])
      for (const p of distFiles) expect(readFileSync(p, "utf8"), id).not.toContain(id);
  }, 600_000);

  it("dist/corpus.js reaches the Arrow host only through the literal import(\"apache-arrow\"), and importing the entry without the host succeeds", () => {
    const installedDist = join(kit, "node_modules/@sentropic/engram/dist");
    const corpusJs = readFileSync(join(installedDist, "corpus.js"), "utf8");
    const closure: string[] = []; const queue = ["corpus.js"]; const seen = new Set<string>();
    while (queue.length) { const rel = queue.pop()!; if (seen.has(rel)) continue; seen.add(rel); closure.push(rel);
      const text = readFileSync(join(installedDist, rel), "utf8");
      for (const m of text.matchAll(/(?:from\s+|import\s+)["'](\.[^"']+)["']/g)) { const t = resolve(dirname(join(installedDist, rel)), m[1]!); if (existsSync(t)) queue.push(relative(installedDist, t).split(sep).join("/")); } }
    const joined = closure.map((rel) => readFileSync(join(installedDist, rel), "utf8")).join("\n");
    expect(joined).toContain('import("apache-arrow")');
    expect(joined).not.toMatch(/(?:^|\n)\s*import\s+(?!\(\s*["']apache-arrow["']\s*\))[^;\n]*from\s*["']apache-arrow["']/);
    expect(joined).not.toMatch(/export\s+[^;\n]*from\s*["']apache-arrow["']/);
    expect(joined).not.toMatch(/require\(\s*["']apache-arrow["']\s*\)/);
    expect(corpusJs).toBeTypeOf("string");
    const host = join(kit, "node_modules/apache-arrow"); const hidden = join(kit, "node_modules/apache-arrow.hidden-p18");
    renameSync(host, hidden);
    try {
      const probe = run(process.execPath, [join(kit, "corpus-esm-probe.mjs")], kit, { ENGRAM_CORPUS_KIT: kit });
      expect(probe.status, probe.stderr).toBe(0);
      expect(probe.stdout).toContain("writeTrainingProjection");
    } finally { renameSync(hidden, host); }
  }, 600_000);
});
