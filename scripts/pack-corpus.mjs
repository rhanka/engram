#!/usr/bin/env node
// Offline corpus writer kit and packed handoff (plan/11 P18; GC:46-48, GC:209, GC:357-365; PD-02, PD-06, PD-11, PD-16).
// `--kit` packs the receiving build into <out>/engram-corpus-writer-v1/ (manifest, lockfile v3, a cache entry per remote
// package, grammar, licences of the whole tree, engram schemas, Arrow profile, the nine L04 files, the inventory);
// `--replays` writes and validates both L04 replay releases with the packed writer alone; `--assemble` installs that kit
// offline, writes release A with the packed writer into its own staging path, publishes it once, and delivers GC:363
// (release, receipts, frozen fragments, object pack, grader, both L04 replays, handoff.json reconciled against the
// delivered files). The cache-filling install needs the network; `--writer` prints the derived installed writer's path.
// Usage: pack-corpus.mjs --kit|--replays|--assemble|--writer --out <d> [--engram-version x.y.z] [--input t --plan f --policy f
//   --grammar <lang>=<path> ... --grammar-lock f]
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { replayL04Releases } from "./corpus-l04-replay.mjs";
import { isOwnedCommittedPlan, packPilot } from "./pack-corpus-pilot.mjs";
import { files, need, packKit, readJson, reconcileKit, sha, writeJson } from "./corpus-kit.mjs";
import { isExactEngramVersion } from "./corpus-kit-registry.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const arg = (name) => { const at = argv.indexOf(`--${name}`); return at >= 0 && argv[at + 1] && !argv[at + 1].startsWith("--") ? resolve(argv[at + 1]) : undefined; };
/** A repeatable option, verbatim: `--grammar rust=<path>` keeps its `language=path` shape and resolves the path part. */
const repeated = (name) => argv.flatMap((token, at) => token !== `--${name}` || !argv[at + 1] || argv[at + 1].startsWith("--") ? []
  : [argv[at + 1].replace(/^([a-z]+)=(.+)$/, (_spec, language, path) => `${language}=${resolve(path)}`)]);
const OUT = arg("out") ?? join(ROOT, "engram-corpus-handoff");
const KIT = join(OUT, "engram-corpus-writer-v1");
const WORK = join(OUT, ".pack-work");
const NPM = process.env.SUBSTRATE_NPM_BIN ?? "npm";
const run = (command, args, cwd, extra) => execFileSync(command, args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "inherit"], env: { ...process.env, TMPDIR: join(WORK, "tmp"), ...extra } });
// The L04 graph both replays are written from and held to (GC:47).
const GOLDEN = join(ROOT, "tests/fixtures/corpus/l04/fixtures/graph/expected.json");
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
      splits: split === undefined ? ["train", "validation"] : [split], expectedSha256: value("input-sha256"),
      grammarFiles: repeated("grammar"), grammarLockFile: arg("grammar-lock") });
    console.log(`handoff sha256: ${result.sha256}; release ids: ${result.release_ids.join(", ")}`);
    return;
  }
  reconcileKit(KIT);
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
  rmSync(join(KIT, "node_modules"), { recursive: true, force: true }); rmSync(WORK, { recursive: true, force: true }); reconcileKit(KIT);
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
const versionAt = argv.indexOf("--engram-version");
const version = versionAt === -1 ? undefined : argv[versionAt + 1];
if (versionAt !== -1) {
  if (!argv.includes("--kit") || ["--writer", "--replays", "--assemble"].some((mode) => argv.includes(mode))) {
    throw new Error("--engram-version requires --kit");
  }
  if (!isExactEngramVersion(version)) {
    throw new Error("--engram-version requires an exact SemVer version");
  }
}
if (argv.includes("--writer")) console.log(await installedWriter());
else if (argv.includes("--replays")) await replays();
else if (argv.includes("--assemble")) await assemble();
else packKit({ root: ROOT, kit: KIT, work: WORK, npm: NPM, run, version });
