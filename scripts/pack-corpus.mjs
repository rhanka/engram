#!/usr/bin/env node
// Offline corpus writer kit (plan/11 P18; GC:359-365, PD-02, PD-06, PD-11): packs the receiving
// branch build into engram-corpus-writer-v1/ (generated manifest with file:tarballs/engram.tgz and
// apache-arrow 21.2.0, lockfile v3, populated npm cache, pinned grammar, licences with
// LICENSE-CONTRACTS, three engram schemas plus Arrow profile, nine L04 files, inventory.json).
// The cache-filling install needs the network; the shipped kit installs offline (npm ci --offline).
// Usage: node scripts/pack-corpus.mjs [--out <kitDir>]   (dist/ must be built)
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const optAt = argv.indexOf("--out");
const OUT = resolve(optAt >= 0 && argv[optAt + 1] ? argv[optAt + 1] : join(ROOT, "engram-corpus-writer-v1"));
const NPM = process.env.SUBSTRATE_NPM_BIN ?? "npm";
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const copyChecked = (from, to, want) => { const bytes = readFileSync(from); if (want && (bytes.length !== want.bytes || sha256(bytes) !== want.sha256)) throw new Error(`corpus kit asset mismatch: ${from}`); mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, bytes); return bytes; };
const runNpm = (args, cwd) => execFileSync(NPM, args, { cwd, stdio: "inherit", env: { ...process.env, TMPDIR: process.env.TMPDIR ?? join(OUT, ".tmp") } });
if (!existsSync(join(ROOT, "dist/corpus.js")) || !existsSync(join(ROOT, "dist/cli.js"))) throw new Error("dist/corpus.js and dist/cli.js are required; run npm run build first");
const pkg = readJson(join(ROOT, "package.json"));
mkdirSync(join(OUT, "tarballs"), { recursive: true });
const staging = join(OUT, ".pack-staging"); mkdirSync(staging, { recursive: true });
try {
  const packed = execFileSync(NPM, ["pack", "--ignore-scripts", "--silent", "--pack-destination", staging, "--cache", join(staging, "npm-cache")], { cwd: ROOT, encoding: "utf8", env: { ...process.env, TMPDIR: process.env.TMPDIR ?? join(staging, "tmp") } });
  const tarballName = packed.split("\n").map((l) => l.trim()).filter((l) => l.endsWith(".tgz")).pop();
  if (!tarballName) throw new Error("npm pack printed no tarball name");
  cpSync(join(staging, tarballName), join(OUT, "tarballs/engram.tgz"));
} finally { rmSync(staging, { recursive: true, force: true }); }
writeFileSync(join(OUT, "package.json"), `${JSON.stringify({ name: "engram-corpus-writer-v1", version: pkg.version, private: true, description: "Offline Engram corpus writer kit (plan/11 P18): packed @sentropic/engram plus apache-arrow 21.2.0, schemas, grammar and licences.", engines: { node: ">=20" }, dependencies: { "@sentropic/engram": "file:tarballs/engram.tgz", "apache-arrow": "21.2.0" } }, null, 2)}\n`);
// Online install: generates lockfile v3 and populates ./npm-cache for every
// remote package and integrity in that lock. node_modules is not shipped.
runNpm(["install", "--ignore-scripts", "--no-audit", "--no-fund", "--cache", join(OUT, "npm-cache")], OUT);
rmSync(join(OUT, "npm-cache/_logs"), { recursive: true, force: true });
const lock = readJson(join(OUT, "package-lock.json"));
if (lock.lockfileVersion !== 3) throw new Error("kit lockfile is not v3");
const licenseFile = (dir) => readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile() && /^(licen[cs]e|copying|notice)(\.|$)/i.test(e.name)).map((e) => join(dir, e.name)).sort();
const topPackages = [];
for (const e of readdirSync(join(OUT, "node_modules"), { withFileTypes: true })) {
  if (e.name === ".bin" || e.name.startsWith(".")) continue;
  if (e.name.startsWith("@")) { for (const s of readdirSync(join(OUT, "node_modules", e.name), { withFileTypes: true })) if (s.isDirectory()) topPackages.push([`${e.name}/${s.name}`, join(OUT, "node_modules", e.name, s.name)]); }
  else if (e.isDirectory()) topPackages.push([e.name, join(OUT, "node_modules", e.name)]);
}
mkdirSync(join(OUT, "licenses"), { recursive: true });
for (const [name, dir] of topPackages.sort()) { const files = licenseFile(dir); if (files.length) writeFileSync(join(OUT, "licenses", `${name.replace(/^@/, "").replaceAll("/", "-")}.txt`), files.map((f) => readFileSync(f, "utf8").trim()).filter(Boolean).join("\n---\n")); }
rmSync(join(OUT, "node_modules"), { recursive: true, force: true });
const grammarManifest = readJson(join(ROOT, "engram-live/grammar-manifest.json"));
const ts = grammarManifest.languages?.typescript;
if (!ts) throw new Error("grammar-manifest has no typescript entry");
copyChecked(join(ROOT, ts.sourcePath), join(OUT, "grammars/tree-sitter-typescript.wasm"), ts);
const corpusLock = readJson(join(ROOT, "contracts/corpus-v1.lock.json"));
for (const f of corpusLock.files) {
  copyChecked(join(ROOT, f.vendored), join(OUT, "l04", f.upstream), f);
  if (f.upstream === "schemas/engram-corpus-arrow-v1.json") copyChecked(join(ROOT, f.vendored), join(OUT, "schemas/engram-corpus-arrow-v1.json"), f);
}
for (const name of readdirSync(join(ROOT, "contracts")).filter((n) => /^engram-.*\.json$/.test(n)).sort())
  copyChecked(join(ROOT, "contracts", name), join(OUT, "schemas", name));
copyChecked(join(ROOT, "tests/fixtures/corpus/l04/LICENSE-CONTRACTS"), join(OUT, "licenses/LICENSE-CONTRACTS"), corpusLock.notice);
// Per-file inventory (cache bulk excluded; its integrity is committed by the
// lock and checked with npm cache verify). Inventory never lists itself.
const inventory = [];
const walk = (dir) => { for (const e of readdirSync(dir, { withFileTypes: true })) { const p = join(dir, e.name), rel = relative(OUT, p).split(sep).join("/"); if (e.isDirectory()) { if (rel !== "npm-cache") walk(p); } else if (e.isFile() && rel !== "inventory.json") { const b = readFileSync(p); inventory.push({ path: rel, bytes: b.length, sha256: sha256(b) }); } } };
walk(OUT); inventory.sort((a, b) => (a.path < b.path ? -1 : 1));
writeFileSync(join(OUT, "inventory.json"), `${JSON.stringify(inventory, null, 2)}\n`);
const inventoryBytes = readFileSync(join(OUT, "inventory.json"));
console.log(`engram-corpus-writer-v1: ${OUT}`);
console.log(`tarball sha256: ${sha256(readFileSync(join(OUT, "tarballs/engram.tgz")))}`);
console.log(`kit inventory sha256: ${sha256(inventoryBytes)} (${inventory.length} files)`);
