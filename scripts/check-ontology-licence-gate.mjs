#!/usr/bin/env node
// MIT provenance & licence tripwire gate G-LIC-7 (K2c). Node 20+, zero Python, TMPDIR under .tmp/.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parse as parseYaml } from "yaml";
import { checkContentAndStructureRules, isPlaceholder, isSectorSlug, sha256Hex } from "./licence-gate-rules.mjs";
import { validateAgainstSchema } from "./validate-json-schema.mjs";

const ALLOWED_BASES = new Set(["free-regime/engram-authored", "public-legislation-or-regulator-open-text/engram-structured"]);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const defaultSchemaPath = join(repoRoot, "engram-ontologies/schemas/ontology-catalogue.v1.schema.json");

function walkFiles(dir, base = dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name), rel = full.slice(base.length + 1).replace(/\\/g, "/");
    if (statSync(full).isDirectory()) walkFiles(full, base, out);
    else out.push({ path: rel, bytes: readFileSync(full) });
  }
  return out;
}

function parseFile(file) {
  const text = Buffer.from(file.bytes).toString("utf8");
  try {
    if (file.path.endsWith(".yaml") || file.path.endsWith(".yml")) return { ...file, parsed: parseYaml(text) };
    if (file.path.endsWith(".json") || file.path.endsWith(".jsonld")) return { ...file, parsed: JSON.parse(text) };
  } catch { /* unparseable file remains byte-scanned by H1/H5 */ }
  return file;
}

function validateProv(record, schema, opts) {
  const findings = [], push = (message) => findings.push({ code: "LIC_PROVENANCE_MISSING", heuristic: "H6", path: opts.path, message });
  const provSchema = { $defs: schema.$defs ?? {}, ...(schema.$defs?.provenanceRecord ?? {}) };
  const res = validateAgainstSchema(provSchema, record);
  if (!res.ok) { for (const e of res.errors) push(`Provenance schema invalid: ${e}`); return findings; }
  const signed = opts.requireSigned;
  if (opts.expectedId && record.ontologyId !== opts.expectedId) push(`ontologyId "${record.ontologyId}" != "${opts.expectedId}"`);
  if (opts.expectedVer && record.ontologyVersion !== opts.expectedVer) push(`ontologyVersion "${record.ontologyVersion}" != "${opts.expectedVer}"`);
  if (!record.attester.trim() || (signed && isPlaceholder(record.attester))) push("Missing or placeholder attester");
  if (!record.attestedAt.trim() || (signed ? (isPlaceholder(record.attestedAt) || !ISO_DATE_RE.test(record.attestedAt)) : (!isPlaceholder(record.attestedAt) && !ISO_DATE_RE.test(record.attestedAt)))) push("Missing, unsigned, or invalid attestedAt");
  if (opts.isSector) {
    if (!ALLOWED_BASES.has(record.sourceBasis)) push(`Forbidden sourceBasis "${record.sourceBasis}"`);
    const cr = record.cleanRoomAttestation;
    if (!cr.noVerbatimStandardDefinitions || !cr.noLicensedCodeLists || !cr.noLicensedMessageSchemas || !cr.emptyMetamodelOrCleanRoomDomain) push("cleanRoomAttestation flags must all be true");
  }
  if (opts.requireAudit || (opts.minMods > 0 && !record.codeAudit)) {
    const a = record.codeAudit;
    if (!a) push("Missing required codeAudit block");
    else if (a.moduleCount < opts.minMods || !a.auditor.trim() || !a.auditedAt.trim() || !a.finding.trim() || (signed && (isPlaceholder(a.auditor) || isPlaceholder(a.auditedAt) || !ISO_DATE_RE.test(a.auditedAt)))) push("Incomplete or unsigned codeAudit");
  }
  return findings;
}

export function runLicenceGateOnFiles(rawFiles, catalogueSchema, opts = {}) {
  const files = rawFiles.map(parseFile), byPath = new Map(files.map((f) => [f.path, f]));
  const profilePaths = new Set(files.filter((f) => f.path.startsWith("profiles/")).map((f) => f.path));
  const sectorSlugs = new Set(opts.sectorSlugs ?? []), provBySlug = new Map(), excBySlug = new Map(), findings = [];
  const catFile = byPath.get("registry/catalogue.v1.json");
  if (!catFile) {
    if (profilePaths.size > 0) findings.push({ code: "LIC_PROVENANCE_MISSING", heuristic: "H6", path: "registry/catalogue.v1.json", message: "Missing catalogue manifest for profile files" });
  } else {
    const cat = catFile.parsed ?? {}, indexed = new Set();
    for (const ont of cat.ontologies ?? []) for (const ed of ont.editions ?? []) {
      const slug = ont.pinId;
      for (const ref of ed.files ?? []) {
        if (!ref.path.startsWith("profiles/")) continue;
        indexed.add(ref.path);
        const f = byPath.get(ref.path);
        if (!f || sha256Hex(f.bytes) !== ref.sha256) findings.push({ code: "LIC_PROVENANCE_MISSING", heuristic: "H6", path: ref.path, message: !f ? "Indexed profile missing" : "Profile sha256 mismatch" });
      }
      const pf = byPath.get(ed.provenanceRef?.path);
      if (!pf) { findings.push({ code: "LIC_PROVENANCE_MISSING", heuristic: "H6", path: ed.provenanceRef?.path ?? "registry/provenance/", message: "Missing provenance file" }); continue; }
      if (sha256Hex(pf.bytes) !== ed.provenanceRef.sha256) findings.push({ code: "LIC_PROVENANCE_MISSING", heuristic: "H6", path: ed.provenanceRef.path, message: "Provenance sha256 mismatch" });
      const provDoc = pf.parsed ?? JSON.parse(Buffer.from(pf.bytes).toString("utf8"));
      const srcSlug = slug === "reference-standard" ? "refstd" : slug;
      const minMods = files.filter((f) => f.path.startsWith(`src/${srcSlug}/`)).length;
      const sector = isSectorSlug(slug, sectorSlugs) || provDoc?.sourceBasis === "public-legislation-or-regulator-open-text/engram-structured";
      if (sector) sectorSlugs.add(slug);
      findings.push(...validateProv(provDoc, catalogueSchema, { path: ed.provenanceRef.path, expectedId: ed.id, expectedVer: ed.ontologyVersion, isSector: sector, requireAudit: minMods > 0 || (slug === "reference-standard" && files.some((f) => f.path.startsWith("dist/refstd/"))), minMods, requireSigned: (opts.requireSignedAttestation ?? false) || (sector && ed.lifecycle === "published") }));
      provBySlug.set(slug, provDoc); excBySlug.set(slug, provDoc.heuristicExceptions ?? []);
    }
    for (const rel of profilePaths) if (!indexed.has(rel)) findings.push({ code: "LIC_PROVENANCE_MISSING", heuristic: "H6", path: rel, message: "Unindexed profile file under profiles/" });
  }
  findings.push(...checkContentAndStructureRules(files, sectorSlugs, provBySlug, excBySlug, opts));
  return { ok: findings.length === 0, findings };
}

export function runLicenceGateOnTarball(tarballPath, opts = {}) {
  const baseTmp = join(repoRoot, ".tmp/tmpdir");
  mkdirSync(baseTmp, { recursive: true });
  const stage = mkdtempSync(join(baseTmp, "lic-unpack-"));
  try {
    execFileSync("tar", ["-xzf", tarballPath, "-C", stage]);
    const pkgDir = existsSync(join(stage, "package")) ? join(stage, "package") : stage;
    const schema = JSON.parse(readFileSync(opts.schemaPath ?? defaultSchemaPath, "utf8"));
    return runLicenceGateOnFiles(walkFiles(pkgDir), schema, opts);
  } finally { rmSync(stage, { recursive: true, force: true }); }
}

function main() {
  const args = process.argv.slice(2), get = (f) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : undefined; };
  const schema = JSON.parse(readFileSync(get("--schema") ?? defaultSchemaPath, "utf8"));
  const extraPath = get("--extra-marker-hashes");
  const opts = {
    sectorSlugs: get("--sector-slugs")?.split(",").filter(Boolean),
    requireSignedAttestation: args.includes("--require-signed") || process.env.ENGRAM_REQUIRE_LICENCE_ATTESTATION === "1",
    extraMarkerHashes: extraPath ? new Set(JSON.parse(readFileSync(extraPath, "utf8"))) : undefined,
  };
  let result;
  if (get("--root")) result = runLicenceGateOnFiles(walkFiles(resolve(get("--root"))), schema, opts);
  else if (get("--tarball")) result = runLicenceGateOnTarball(resolve(get("--tarball")), opts);
  else {
    const baseTmp = join(repoRoot, ".tmp/tmpdir"); mkdirSync(baseTmp, { recursive: true });
    const packDir = mkdtempSync(join(baseTmp, "lic-pack-"));
    try {
      const packed = JSON.parse(execFileSync("npm", ["pack", "--offline", "--ignore-scripts", "--pack-destination", packDir, "--json"], { cwd: join(repoRoot, "engram-ontologies"), encoding: "utf8" }));
      result = runLicenceGateOnTarball(join(packDir, packed[0].filename), opts);
    } finally { rmSync(packDir, { recursive: true, force: true }); }
  }
  if (args.includes("--json")) console.log(JSON.stringify(result, null, 2));
  else if (result.ok) console.log("check-ontology-licence-gate: OK (G-LIC-7)");
  else console.error(result.findings.map((f) => `${f.code} [${f.heuristic}] ${f.path}: ${f.message}`).join("\n"));
  if (!result.ok) process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
