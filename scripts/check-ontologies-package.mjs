#!/usr/bin/env node
// Catalogue K0 package gate (G-TAR-CAT + G-R2-CAT + < 150 line budget). Node only.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { runLicenceGateOnTarball } from "./check-ontology-licence-gate.mjs";

export const EXPECTED_PACKAGE_NAME = "@sentropic/engram-ontologies";
export const CORE_PACKAGE_NAME = "@sentropic/engram";
export const MAX_NEW_FILE_LINES = 150;
const REGISTRY_PATH = "registry/entries.v1.json";
const SHA256_RE = /^[0-9a-f]{64}$/;
const SEMVER_RE = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;
const TAG_RE = /^ontologies-v(\d+\.\d+\.\d+)$/;
const MAX_SAFE = "9007199254740991";
const LEGACY_ALIASES = new Map([["1", "0.1.0"], ["2", "0.2.0"], ["3", "0.3.0"]]);
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const isSafeRel = (p) => typeof p === "string" && p.length > 0 && !p.startsWith("/") && !p.includes("\\")
  && !p.split("/").some((s) => s === "" || s === "." || s === "..");

function parseSemver(raw) {
  const m = typeof raw === "string" ? SEMVER_RE.exec(raw) : null;
  if (!m) return null;
  const parts = m.slice(1);
  return parts.some((d) => d.length > MAX_SAFE.length || (d.length === MAX_SAFE.length && d > MAX_SAFE))
    ? null : parts.map(Number);
}

const cmpTuple = (a, b) => (a[0] !== b[0] ? (a[0] < b[0] ? -1 : 1) : a[1] !== b[1] ? (a[1] < b[1] ? -1 : 1) : a[2] !== b[2] ? (a[2] < b[2] ? -1 : 1) : 0);

export function compareEntryVersions(left, right) {
  const a = parseSemver(LEGACY_ALIASES.get(left) ?? left);
  const b = parseSemver(LEGACY_ALIASES.get(right) ?? right);
  return a && b ? cmpTuple(a, b) : undefined;
}

export function findLatestOntologiesTag(tags) {
  const parsed = tags.map((tag) => ({ tag, tuple: TAG_RE.exec(tag) ? parseSemver(TAG_RE.exec(tag)[1]) : null })).filter((x) => x.tuple);
  parsed.sort((x, y) => cmpTuple(y.tuple, x.tuple));
  return parsed[0]?.tag ?? null;
}

function collectExportTargets(value, out = []) {
  if (typeof value === "string") out.push(value);
  else if (value && typeof value === "object") for (const v of Object.values(value)) collectExportTargets(v, out);
  return out;
}

function checkAsset(owner, path, expectedSha, shaLabel, packed, readFile, failures) {
  if (!isSafeRel(path)) return void failures.push(`${owner}: unsafe asset path "${path}"`);
  const packedSize = packed.get(path);
  if (packedSize === undefined) return void failures.push(`${owner}: missing from npm pack -> ${path}`);
  const file = readFile(path);
  if (!file) return void failures.push(`${owner}: not a regular file (missing or symlink) -> ${path}`);
  if (packedSize !== file.size) failures.push(`${owner}: packed size ${packedSize} != disk size ${file.size} -> ${path}`);
  if (typeof expectedSha !== "string" || !SHA256_RE.test(expectedSha)) failures.push(`${owner}: missing or invalid ${shaLabel} -> ${path}`);
  else if (sha256(file.bytes) !== expectedSha) failures.push(`${owner}: sha256 mismatch -> ${path} (expected ${expectedSha}, got ${sha256(file.bytes)})`);
}

export function checkCatalogueTarballClosure({ pkg, registry, packed, readFile }) {
  const failures = [];
  if (pkg?.name !== EXPECTED_PACKAGE_NAME) failures.push(`package: name "${pkg?.name}" != "${EXPECTED_PACKAGE_NAME}"`);
  for (const raw of collectExportTargets(pkg?.exports)) {
    const rel = raw.startsWith("./") ? raw.slice(2) : raw;
    if (!isSafeRel(rel) || !packed.has(rel)) failures.push(`package: export target missing from npm pack -> ${raw}`);
  }
  if (!packed.has(REGISTRY_PATH)) failures.push(`package: missing from npm pack -> ${REGISTRY_PATH}`);
  if (registry?.format !== "sentropic.registry-package/v1" || !Array.isArray(registry?.entries)) {
    return [...failures, `package: ${REGISTRY_PATH} must have format "sentropic.registry-package/v1" and entries[]`];
  }
  for (const entry of registry.entries) {
    const owner = `${entry?.kind}:${entry?.id}`;
    if (entry?.kind !== "ontology") failures.push(`${owner}: kind "${entry?.kind}" is not allowed (only "ontology")`);
    if (entry?.publisher?.packageName !== pkg?.name) failures.push(`${owner}: publisher.packageName "${entry?.publisher?.packageName}" != "${pkg?.name}"`);
    if (entry?.publisher?.packageVersion !== pkg?.version) failures.push(`${owner}: publisher.packageVersion "${entry?.publisher?.packageVersion}" != "${pkg?.version}"`);
    const compat = entry?.compatibility?.packages;
    if (!Array.isArray(compat) || !compat.some((p) => p?.name === CORE_PACKAGE_NAME && typeof p?.range === "string" && p.range.length > 0)) {
      failures.push(`${owner}: compatibility.packages must include non-empty range for ${CORE_PACKAGE_NAME}`);
    }
    for (const asset of entry?.assets ?? []) checkAsset(owner, asset?.path, asset?.sha256, "sha256", packed, readFile, failures);
    const prov = entry?.ontology?.provenance;
    if (prov?.sourceRef) checkAsset(`${owner} (provenance.sourceRef)`, prov.sourceRef, prov.sourceRevision, "sourceRevision", packed, readFile, failures);
  }
  return failures;
}

export function checkCatalogueR2(previous, current) {
  const failures = [];
  const prevByKey = new Map((previous?.entries ?? []).map((e) => [`${e.kind}:${e.id}`, e]));
  for (const curr of current?.entries ?? []) {
    const key = `${curr.kind}:${curr.id}`, prev = prevByKey.get(key);
    if (!prev) continue;
    const order = compareEntryVersions(curr.entryVersion, prev.entryVersion);
    if (order === undefined || (prev.publisher?.packageVersion !== curr.publisher?.packageVersion && order !== 1)) {
      failures.push(`${key}: publisher ${prev.publisher?.packageVersion} -> ${curr.publisher?.packageVersion} with entryVersion ${prev.entryVersion} -> ${curr.entryVersion} (cmp=${order})`);
    }
  }
  return failures;
}

export const isTagRequired = (version, envFlag) => envFlag === "1" || (version !== "0.0.0" && version !== "0.1.0");

function walkCode(dir, out = []) {
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walkCode(full, out);
    else if (name.endsWith(".ts") || name.endsWith(".mjs")) out.push(full);
  }
  return out;
}

function main() {
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const pkgRoot = join(repoRoot, "engram-ontologies");
  const pkg = JSON.parse(readFileSync(join(pkgRoot, "package.json"), "utf8"));
  const registry = JSON.parse(readFileSync(join(pkgRoot, REGISTRY_PATH), "utf8"));
  const baseTmp = join(repoRoot, ".tmp/tmpdir"); mkdirSync(baseTmp, { recursive: true });
  const packDir = mkdtempSync(join(baseTmp, "cat-pack-"));
  let rawPack, licRes;
  try {
    rawPack = execFileSync("npm", ["pack", "--offline", "--ignore-scripts", "--pack-destination", packDir, "--json"], { cwd: pkgRoot, encoding: "utf8" });
    licRes = runLicenceGateOnTarball(join(packDir, JSON.parse(rawPack)[0].filename));
  } finally { rmSync(packDir, { recursive: true, force: true }); }
  const packed = new Map(JSON.parse(rawPack)[0].files.map((f) => [f.path, f.size]));
  const readFile = (rel) => { const st = lstatSync(join(pkgRoot, rel), { throwIfNoEntry: false }); return st?.isFile() ? { size: st.size, bytes: readFileSync(join(pkgRoot, rel)) } : null; };
  const failures = [...checkCatalogueTarballClosure({ pkg, registry, packed, readFile }), ...licRes.findings.map((f) => `${f.code} [${f.heuristic}] ${f.path}: ${f.message}`)];
  const tags = execFileSync("git", ["tag", "-l", "ontologies-v*"], { cwd: repoRoot, encoding: "utf8" }).split(/\r?\n/).filter(Boolean);
  const latestTag = findLatestOntologiesTag(tags);
  if (latestTag) {
    failures.push(...checkCatalogueR2(JSON.parse(execFileSync("git", ["show", `${latestTag}:engram-ontologies/${REGISTRY_PATH}`], { cwd: repoRoot, encoding: "utf8" })), registry));
  } else if (isTagRequired(pkg.version, process.env.ENGRAM_REQUIRE_ONTOLOGIES_TAG)) {
    failures.push(`missing required ontologies-v* baseline tag for version ${pkg.version}`);
  }
  const scripts = ["check-ontologies-package.mjs", "check-ontology-licence-gate.mjs", "licence-gate-rules.mjs"].map((f) => join(repoRoot, "scripts", f));
  for (const file of [...walkCode(join(pkgRoot, "src")), ...scripts]) {
    const text = readFileSync(file, "utf8");
    const lines = (text.endsWith("\n") ? text.slice(0, -1) : text).split("\n").length;
    if (lines >= MAX_NEW_FILE_LINES) failures.push(`line budget exceeded (${lines} >= ${MAX_NEW_FILE_LINES}): ${file}`);
  }
  if (failures.length > 0) { console.error(failures.join("\n")); process.exit(1); }
  console.log(`check-ontologies-package: OK (${pkg.name}@${pkg.version}, tag=${latestTag ?? "none"})`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
