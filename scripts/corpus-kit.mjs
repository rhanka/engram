import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { writeLicences } from "./corpus-kit-licences.mjs";
import { engramTarballDigests, isExactEngramVersion, packEngramTarball } from "./corpus-kit-registry.mjs";

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const sha = (bytes) => `sha256:${sha256(bytes)}`;
export const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
export const writeJson = (path, doc) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, `${JSON.stringify(doc, null, 2)}\n`); };
export const need = (path, what) => { if (!existsSync(path)) throw new Error(`${what}: ${path} is missing`); return path; };
export const files = (dir, base = dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => { const p = join(dir, e.name); return e.isDirectory() ? files(p, base) : [relative(base, p).split(sep).join("/")]; });
const copyChecked = (from, to, want) => { const bytes = readFileSync(from); if (want && (bytes.length !== want.bytes || sha256(bytes) !== want.sha256)) throw new Error(`corpus kit asset mismatch: ${from}`); mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, bytes); };
const LICENCE_ALLOWLIST = [{ package: "@ai-sdk/provider-utils", declared: "Apache-2.0",
  reason: "its published tarball ships no licence file; the package declares Apache-2.0 in its own package.json, and the reconciliation refuses the exemption if that declaration changes" }];

/** The grammar is the manifest's typescript entry and nothing else of that manifest (PD-06). */
function assets(ROOT, KIT) {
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
const packed = (KIT) => files(KIT).filter((path) => path !== "inventory.json" && !path.startsWith("npm-cache/") && !path.startsWith("node_modules/")).sort();

function readEngramManifest(bytes, path) {
  try {
    return JSON.parse(execFileSync("tar", ["-xOzf", "-", "package/package.json"], {
      input: bytes, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"],
    }));
  } catch (cause) {
    throw new Error(`kit inventory: ${path} cannot read embedded package.json`, { cause });
  }
}

/** B4: the inventory names every packed file, once, and each entry matches the bytes on disk, both ways. */
export function reconcileKit(KIT) {
  const inventory = readJson(need(join(KIT, "inventory.json"), "kit inventory"));
  const named = inventory.map((entry) => entry.path); const onDisk = packed(KIT);
  const missing = onDisk.filter((path) => !named.includes(path)); const extra = named.filter((path) => !onDisk.includes(path));
  if (missing.length > 0 || extra.length > 0 || new Set(named).size !== named.length) throw new Error(`kit inventory does not name the packed files: missing [${missing}] extra [${extra}] duplicate [${named.length - new Set(named).size}]`);
  for (const entry of inventory) {
    const { path, source, version, integrity, shasum } = entry;
    const bytes = readFileSync(join(KIT, path));
    if (bytes.length !== entry.bytes || sha256(bytes) !== entry.sha256) throw new Error(`kit inventory: ${path} does not match its bytes`);
    if (source === "registry") {
      if (!isExactEngramVersion(version)) throw new Error(`kit inventory: ${path} has an invalid registry version`);
      const digests = engramTarballDigests(bytes);
      if (digests.integrity !== integrity || digests.shasum !== shasum) throw new Error(`kit inventory: ${path} registry digests do not match its bytes`);
      const manifest = readEngramManifest(bytes, path);
      if (manifest?.name !== "@sentropic/engram") throw new Error(`kit inventory: ${path} embedded package name must be @sentropic/engram`);
      if (manifest.version !== version) throw new Error(`kit inventory: ${path} embedded package version does not match registry version ${version}`);
    } else if (path === "tarballs/engram.tgz" || source !== undefined) {
      if (source !== "local-pack" || [version, integrity, shasum].some((field) => field !== undefined)) {
        throw new Error(`kit inventory: ${path} has invalid tarball provenance`);
      }
    }
  }
  return inventory;
}
export function writeKitInventory(KIT, provenance) {
  const onDisk = packed(KIT);
  if (new Set(onDisk).size !== onDisk.length) throw new Error("kit inventory: a duplicate path");
  writeJson(join(KIT, "inventory.json"), onDisk.map((path) => {
    const bytes = readFileSync(join(KIT, path));
    return { path, bytes: bytes.length, sha256: sha256(bytes), ...(path === "tarballs/engram.tgz" ? provenance : {}) };
  }));
  reconcileKit(KIT);
}
export function packKit({ root: ROOT, kit: KIT, work: WORK, npm: NPM, run, version }) {
  if (version === undefined) {
    need(join(ROOT, "dist/corpus.js"), "dist/corpus.js (run npm run build)");
    need(join(ROOT, "dist/cli.js"), "dist/cli.js (run npm run build)");
  }
  if (existsSync(KIT)) throw new Error(`--out: ${KIT} exists; a kit is packed once`);
  rmSync(WORK, { recursive: true, force: true });
  mkdirSync(join(WORK, "tmp"), { recursive: true });
  const { bytes: tarball, provenance } = packEngramTarball({ run, npm: NPM, root: ROOT, work: WORK, version });
  if (version === undefined) {
    const members = new Set(execFileSync("tar", ["-tzf", "-"], { input: tarball, encoding: "utf8" }).split("\n"));
    for (const file of ["LICENSE-CONTRACTS", "schemas/session-handoff-v1.json", "schemas/latent-query-v1.json",
      "schemas/learning-receipt-v1.json"]) {
      const path = `package/dist/corpus-wire/${file}`;
      if (!members.has(path)) throw new Error(`corpus kit: missing ${path} from the local Engram tarball`);
    }
  }
  mkdirSync(KIT);
  mkdirSync(join(KIT, "tarballs"));
  writeFileSync(join(KIT, "tarballs/engram.tgz"), tarball);
  writeJson(join(KIT, "package.json"), { name: "engram-corpus-writer-v1", version: readJson(join(ROOT, "package.json")).version, private: true,
    description: "Offline Engram corpus writer kit (plan/11 P18): packed @sentropic/engram plus apache-arrow 21.2.0, schemas, grammar and licences.",
    engines: { node: ">=20" }, dependencies: { "@sentropic/engram": "file:tarballs/engram.tgz", "apache-arrow": "21.2.0" },
    licenceAllowlist: LICENCE_ALLOWLIST });
  // The online install writes lockfile v3 and fills ./npm-cache; node_modules is not shipped.
  run(NPM, ["install", "--ignore-scripts", "--no-audit", "--no-fund", "--cache", join(KIT, "npm-cache")], KIT);
  rmSync(join(KIT, "npm-cache/_logs"), { recursive: true, force: true });
  if (readJson(join(KIT, "package-lock.json")).lockfileVersion !== 3) throw new Error("kit lockfile is not v3");
  // M5: one licence text per lock entry, and a refusal by name for any package that ships none without a justification.
  writeLicences(KIT); rmSync(join(KIT, "node_modules"), { recursive: true, force: true }); assets(ROOT, KIT);
  writeKitInventory(KIT, provenance);
}
