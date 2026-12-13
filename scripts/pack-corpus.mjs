#!/usr/bin/env node
// Offline corpus writer kit and packed handoff (plan/11 P18; GC:46-48, GC:209, GC:357-365; PD-02, PD-06, PD-11, PD-16).
// `--kit` packs the receiving build into <out>/engram-corpus-writer-v1/ (manifest, lockfile v3, a cache entry per remote
// package, grammar, licences of the whole tree, engram schemas, Arrow profile, the nine L04 files, the inventory);
// `--replays` writes and validates both L04 replay releases with the packed writer alone; `--assemble` installs that kit
// offline, writes release A with the packed writer into its own staging path, publishes it once, and delivers GC:363
// (release, receipts, frozen fragments, object pack, grader, both L04 replays, handoff.json reconciled against the
// delivered files). The cache-filling install needs the network; `--writer` prints the derived installed writer's path.
// Usage: pack-corpus.mjs --kit|--replays|--assemble|--writer --out <d> [--input t --plan f --policy f]
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { replayL04Releases } from "./corpus-l04-replay.mjs";
import { writeLicences } from "./corpus-kit-licences.mjs";
import { isOwnedCommittedPlan, packPilot } from "./pack-corpus-pilot.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const arg = (name) => { const at = argv.indexOf(`--${name}`); return at >= 0 && argv[at + 1] && !argv[at + 1].startsWith("--") ? resolve(argv[at + 1]) : undefined; };
const OUT = arg("out") ?? join(ROOT, "engram-corpus-handoff");
const KIT = join(OUT, "engram-corpus-writer-v1");
const WORK = join(OUT, ".pack-work");
const NPM = process.env.SUBSTRATE_NPM_BIN ?? "npm";
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex"); const sha = (bytes) => `sha256:${sha256(bytes)}`;
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const writeJson = (path, doc) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, `${JSON.stringify(doc, null, 2)}\n`); };
const need = (path, what) => { if (!existsSync(path)) throw new Error(`${what}: ${path} is missing`); return path; };
const run = (command, args, cwd, extra) => execFileSync(command, args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "inherit"], env: { ...process.env, TMPDIR: join(WORK, "tmp"), ...extra } });
const files = (dir, base = dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => { const p = join(dir, e.name); return e.isDirectory() ? files(p, base) : [relative(base, p).split(sep).join("/")]; });
const copyChecked = (from, to, want) => { const bytes = readFileSync(from); if (want && (bytes.length !== want.bytes || sha256(bytes) !== want.sha256)) throw new Error(`corpus kit asset mismatch: ${from}`); mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, bytes); };
// The L04 graph both replays are written from and held to (GC:47), and the one licence exemption the tree needs (M5).
const GOLDEN = join(ROOT, "tests/fixtures/corpus/l04/fixtures/graph/expected.json");
const LICENCE_ALLOWLIST = [{ package: "@ai-sdk/provider-utils", declared: "Apache-2.0",
  reason: "its published tarball ships no licence file; the package declares Apache-2.0 in its own package.json, and the reconciliation refuses the exemption if that declaration changes" }];

/** The grammar is the manifest's typescript entry and nothing else of that manifest (PD-06). */
function assets() {
  const grammar = readJson(join(ROOT, "engram-live/grammar-manifest.json")).languages?.typescript;
  if (!grammar) throw new Error("grammar-manifest has no typescript entry");
  copyChecked(join(ROOT, grammar.sourcePath), join(KIT, "grammars/tree-sitter-typescript.wasm"), grammar);
  const lock = readJson(join(ROOT, "contracts/corpus-v1.lock.json"));
  for (const file of lock.files) copyChecked(join(ROOT, file.vendored), join(KIT, "l04", file.upstream), file);
  copyChecked(join(ROOT, "tests/fixtures/corpus/l04/schemas/engram-corpus-arrow-v1.json"), join(KIT, "schemas/engram-corpus-arrow-v1.json"), lock.files.find((f) => f.upstream === "schemas/engram-corpus-arrow-v1.json"));
  for (const name of readdirSync(join(ROOT, "contracts")).filter((n) => /^engram-.*\.json$/.test(n)).sort()) copyChecked(join(ROOT, "contracts", name), join(KIT, "schemas", name));
  copyChecked(join(ROOT, "tests/fixtures/corpus/l04/LICENSE-CONTRACTS"), join(KIT, "licenses/LICENSE-CONTRACTS"), lock.notice);
}
/** The packed kit except the cache bulk (committed by the lock, verified by content) and the inventory itself. */
const packed = () => files(KIT).filter((path) => path !== "inventory.json" && !path.startsWith("npm-cache/") && !path.startsWith("node_modules/")).sort();
/** B4: the inventory names every packed file, once, and each entry matches the bytes on disk, both ways. */
function reconcile() {
  const inventory = readJson(need(join(KIT, "inventory.json"), "kit inventory"));
  const named = inventory.map((entry) => entry.path); const onDisk = packed();
  const missing = onDisk.filter((path) => !named.includes(path)); const extra = named.filter((path) => !onDisk.includes(path));
  if (missing.length > 0 || extra.length > 0 || new Set(named).size !== named.length) throw new Error(`kit inventory does not name the packed files: missing [${missing}] extra [${extra}] duplicate [${named.length - new Set(named).size}]`);
  for (const entry of inventory) { const bytes = readFileSync(join(KIT, entry.path)); if (bytes.length !== entry.bytes || sha256(bytes) !== entry.sha256) throw new Error(`kit inventory: ${entry.path} does not match its bytes`); }
  return inventory;
}
function kit() {
  need(join(ROOT, "dist/corpus.js"), "dist/corpus.js (run npm run build)"); need(join(ROOT, "dist/cli.js"), "dist/cli.js (run npm run build)");
  if (existsSync(KIT)) throw new Error(`--out: ${KIT} exists; a kit is packed once`);
  rmSync(WORK, { recursive: true, force: true }); mkdirSync(join(KIT, "tarballs"), { recursive: true });
  const packedName = run(NPM, ["pack", "--ignore-scripts", "--silent", "--pack-destination", WORK, "--cache", join(WORK, "npm-cache")], ROOT)
    .split("\n").map((line) => line.trim()).filter((line) => line.endsWith(".tgz")).pop();
  if (!packedName) throw new Error("npm pack printed no tarball name");
  cpSync(join(WORK, packedName), join(KIT, "tarballs/engram.tgz"));
  writeJson(join(KIT, "package.json"), { name: "engram-corpus-writer-v1", version: readJson(join(ROOT, "package.json")).version, private: true,
    description: "Offline Engram corpus writer kit (plan/11 P18): packed @sentropic/engram plus apache-arrow 21.2.0, schemas, grammar and licences.",
    engines: { node: ">=20" }, dependencies: { "@sentropic/engram": "file:tarballs/engram.tgz", "apache-arrow": "21.2.0" },
    licenceAllowlist: LICENCE_ALLOWLIST });
  // The online install writes lockfile v3 and fills ./npm-cache; node_modules is not shipped.
  run(NPM, ["install", "--ignore-scripts", "--no-audit", "--no-fund", "--cache", join(KIT, "npm-cache")], KIT);
  rmSync(join(KIT, "npm-cache/_logs"), { recursive: true, force: true });
  if (readJson(join(KIT, "package-lock.json")).lockfileVersion !== 3) throw new Error("kit lockfile is not v3");
  // M5: one licence text per lock entry, and a refusal by name for any package that ships none without a justification.
  writeLicences(KIT); rmSync(join(KIT, "node_modules"), { recursive: true, force: true }); assets();
  const onDisk = packed();
  if (new Set(onDisk).size !== onDisk.length) throw new Error("kit inventory: a duplicate path");
  writeJson(join(KIT, "inventory.json"), onDisk.map((path) => { const bytes = readFileSync(join(KIT, path)); return { path, bytes: bytes.length, sha256: sha256(bytes) }; }));
  reconcile();
}
/** The packed bundle executed from the kit: the one writer the delivery's artefacts come from (B3). The derived module
 *  is the installed corpus bundle with its chunk specifiers made absolute and one export statement appended, because the
 *  primitives are inlined in it rather than exported; it sits under node_modules, outside the inventory, and the host
 *  `apache-arrow` then resolves from the kit. */
async function installedWriter() {
  const derived = join(KIT, "node_modules/.p18-installed-writer.mjs"); const dist = join(KIT, "node_modules/@sentropic/engram/dist");
  const source = readFileSync(need(join(dist, "corpus.js"), "installed corpus bundle"), "utf8");
  writeFileSync(derived, `${source.replace(/(from |import )"\.\/([^"]+)"/g, (_m, lead, name) => `${lead}"${pathToFileURL(join(dist, name)).href}"`)}\nexport { writeCorpusShards, sealRelease, bindArrowProfile, logicalStateDigest, decodeCorpusTables };\n`);
  return derived;
}
/** B1: both L04 replays, written and validated by delivery code with the packed writer alone (no test harness). */
async function replays() {
  need(join(KIT, "package-lock.json"), "kit lockfile (run --kit first)");
  run(NPM, ["ci", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", "--cache", join(KIT, "npm-cache")], KIT, { npm_config_offline: "true" });
  const writer = await import(pathToFileURL(await installedWriter()).href);
  const profile = await writer.bindArrowProfile(KIT);
  try {
    const validated = replayL04Releases({ writer, profile, target: join(OUT, "l04-replay"), goldenPath: GOLDEN });
    for (const label of ["A", "B"]) {
      console.log(`l04 replay ${label}: ${validated[label].release_id} logical ${validated[label].logical_state_digest}`);
    }
  } finally {
    rmSync(join(KIT, "node_modules"), { recursive: true, force: true });
  }
}
/** The role a delivered file carries in handoff.json; an unclassified file makes the assembly refuse (B4). */
function roleOf(path) {
  if (path.startsWith("engram-corpus-writer-v1/")) {
    const rest = path.slice("engram-corpus-writer-v1/".length);
    if (rest === "package.json" || rest === "package-lock.json") return "ledger";
    if (rest === "inventory.json") return "catalogue";
    return rest.startsWith("schemas/") || rest.startsWith("l04/schemas/") ? "schema" : "fixture";
  }
  if (path.startsWith("release/")) return path.endsWith("build-receipt.json") ? "receipt" : "release";
  if (path.startsWith("receipts/")) return "receipt";
  if (path.startsWith("l04-replay/")) return "replay-fixture";
  return { "frozen-fragments.json": "frozen-fragment", "source-object-pack.bundle": "source-object-pack", "grader/expected-path.json": "grader" }[path] ?? null;
}
const REQUIRED = { release: 25, receipt: 3, "replay-fixture": 50, grader: 1, "source-object-pack": 1, "frozen-fragment": 1 };
/** Every delivered file, once, with its role. The kit's cache bulk and a consumer's install are not named: `npm`
 *  rewrites cache index entries on every install, so those bytes are committed by the lock and verified by content. */
function delivered() {
  const listed = files(OUT).filter((path) => path !== "handoff.json" && !path.startsWith("engram-corpus-writer-v1/npm-cache/") && !path.startsWith("engram-corpus-writer-v1/node_modules/"));
  const entries = listed.map((path) => { const role = roleOf(path); if (role === null) throw new Error(`handoff: ${path} carries no role`);
    const bytes = readFileSync(join(OUT, path)); return { role, path, bytes: String(bytes.length), sha256: sha(bytes) }; });
  if (new Set(entries.map((entry) => entry.path)).size !== entries.length) throw new Error("handoff: a delivered path is listed twice");
  const counts = entries.reduce((all, entry) => ({ ...all, [entry.role]: (all[entry.role] ?? 0) + 1 }), {});
  for (const [role, want] of Object.entries(REQUIRED)) if (counts[role] !== want) throw new Error(`handoff: ${role} holds ${counts[role] ?? 0} files, expected ${want}`);
  return entries.sort((a, b) => (a.path < b.path ? -1 : 1));
}
async function assemble() {
  const input = arg("input"); const plan = arg("plan"); const policy = arg("policy");
  if (!input || !plan || !policy) throw new Error("--assemble needs --input <tree>, --plan <committed plan> and --policy <boilerplate policy>");
  const value = (name) => { const at = argv.indexOf(`--${name}`); const next = argv[at + 1]; return at < 0 ? undefined : next?.startsWith("--") ? "" : next ?? ""; };
  if (argv.includes("--input-sha256") || !isOwnedCommittedPlan(plan)) {
    const split = value("split");
    const result = await packPilot({ root: ROOT, input, plan, policy, out: OUT, purpose: value("purpose") ?? "graphlm-pilot",
      splits: split === undefined ? ["train", "validation"] : [split], expectedSha256: value("input-sha256") });
    console.log(`handoff sha256: ${result.sha256}; release ids: ${result.release_ids.join(", ")}`);
    return;
  }
  reconcile();
  if (existsSync(join(OUT, "release"))) throw new Error(`--out: ${OUT}/release exists; a release is published once and never replaced`);
  run(NPM, ["ci", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", "--cache", join(KIT, "npm-cache")], KIT, { npm_config_offline: "true" });
  const writer = await import(pathToFileURL(await installedWriter()).href); const cli = join(KIT, "node_modules/@sentropic/engram/dist/cli.js");
  const profile = await writer.bindArrowProfile(KIT);
  // B1: both replay releases are delivered by this assembly — written when absent, validated in every case — before
  // anything is published: every shard's sha256, the release id and the logical digest against the committed L04 graph.
  const replays = replayL04Releases({ writer, profile, target: join(OUT, "l04-replay"), goldenPath: GOLDEN });
  const stage = join(WORK, "release-stage");
  rmSync(stage, { recursive: true, force: true }); mkdirSync(WORK, { recursive: true }); // the writer refuses an occupied --out (B5)
  const command = (args) => { const text = run(process.execPath, [cli, ...args], WORK, { ENGRAM_CORPUS_KIT: KIT }).trim(); return { text, body: JSON.parse(text).body }; };
  const build = command(["extract", input, "--projection", "training", "--source-plan", plan, "--out", stage, "--require-coverage"]);
  const manifestPath = join(stage, "release/manifest.json");
  const verify = command(["projection", "verify", manifestPath, "--source-plan", plan]);
  const split = command(["projection", "verify-split", plan, manifestPath, "--policy", policy]);
  if (build.body.disposition !== "built" || verify.body.disposition !== "verified" || verify.body.observed_release_id !== verify.body.expected_release_id) throw new Error("assembly: the packed writer did not build and verify release A");
  // The release is published once, from its own staging path, never into a path the kit already occupies (B5).
  renameSync(join(stage, "release"), join(OUT, "release")); mkdirSync(join(OUT, "receipts"), { recursive: true });
  writeFileSync(join(OUT, "receipts/verify-receipt.json"), `${verify.text}\n`); writeFileSync(join(OUT, "receipts/verify-split-receipt.json"), `${split.text}\n`);
  const manifest = readJson(join(OUT, "release/manifest.json"));
  const tables = writer.decodeCorpusTables(profile, join(OUT, "release"), manifest.files);
  // The frozen fragments carry the sealed logical state, every table of it, so a rebuild from this file alone
  // reproduces the 24 shards and the release id (B2).
  writeFileSync(join(OUT, "frozen-fragments.json"), `${JSON.stringify({ tables, fragments: tables.fragments, coverage: tables.coverage }, (_k, v) => typeof v === "bigint" ? String(v) : v, 2)}\n`);
  run("git", ["bundle", "create", join(OUT, "source-object-pack.bundle"), "HEAD"], input);
  mkdirSync(join(OUT, "grader"), { recursive: true }); cpSync(join(ROOT, "tests/fixtures/corpus/expected-path.json"), join(OUT, "grader/expected-path.json"));
  rmSync(join(KIT, "node_modules"), { recursive: true, force: true }); rmSync(WORK, { recursive: true, force: true }); reconcile();
  const receipt = build.body;
  const handoff = { schema: "engram_corpus_handoff_v1", stage: "single-committed-fixture", issuer: "@sentropic/engram", build: receipt.producer_build,
    authority_ref: "engram.producer", scope_ref: manifest.body.scope_ref, purpose_ref: manifest.body.purpose_ref, release_ids: [manifest.release_id],
    profile_digest: manifest.body.profile_digest, envelope_schema_digest: sha(readFileSync(join(ROOT, "contracts/engram-corpus-release-v1.json"))),
    handoff_schema_digest: sha(readFileSync(join(ROOT, "contracts/engram-handoff-v1.json"))),
    input_plan_schema_digest: sha(readFileSync(join(ROOT, "contracts/engram-corpus-committed-plan-v1.json"))),
    split_digest: receipt.split_digest, source_plan_digest: receipt.source_plan_digest, input_schema: receipt.input_schema,
    input_sha256: receipt.input_sha256, fragment_catalog_digest: receipt.fragment_catalog_digest, coverage_digest: receipt.coverage_digest,
    template_pins: receipt.template_pins, mapping_pins: receipt.mapping_pins, files: delivered() };
  for (const field of ["input_schema", "input_sha256", "fragment_catalog_digest", "coverage_digest", "template_pins", "mapping_pins"]) if (JSON.stringify(verify.body[field]) !== JSON.stringify(handoff[field])) throw new Error(`handoff: ${field} differs from the verify receipt`);
  if (verify.body.plan_digest !== handoff.source_plan_digest || verify.body.profile_digest !== handoff.profile_digest) throw new Error("handoff: the verify commitments differ");
  writeJson(join(OUT, "handoff.json"), handoff);
  console.log(`engram-corpus-writer-v1: ${KIT}`);
  console.log(`kit inventory sha256: ${sha(readFileSync(join(KIT, "inventory.json")))} (${handoff.files.length} delivered files named)`);
  console.log(`handoff sha256: ${sha(readFileSync(join(OUT, "handoff.json")))}; release A: ${manifest.release_id}`);
  console.log(`l04 replays: A ${replays.A.release_id} / B ${replays.B.release_id} (parent A), every shard sha256 and both logical digests validated`);
}
if (argv.includes("--writer")) console.log(await installedWriter());
else if (argv.includes("--replays")) await replays();
else if (argv.includes("--assemble")) await assemble();
else kit();
