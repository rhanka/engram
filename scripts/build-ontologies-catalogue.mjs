#!/usr/bin/env node
// Build-time ontology catalogue and static DS view indexer (K2b). Node only; never mutates edition dirs.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parse as parseYaml } from "yaml";
import { projectOntologyView } from "./project-ontology-view.mjs";
import { assertValidSchema } from "./validate-json-schema.mjs";

const PACKAGE_NAME = "@sentropic/engram-ontologies";
const DEFAULT_CORE_PEER = ">=0.37.0 <0.39.0";
const ROLES = {
  "manifest.json": "profile-manifest", "profile.yaml": "profile-data", "profile.json": "profile-data",
  "semantics.json": "semantics", "discovery.json": "discovery", "README.md": "readme",
  "context.jsonld": "context-jsonld", "archimate.json": "archimate",
};
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const normalizeVersion = (raw) => (/^[1-9]\d*$/.test(raw) ? `${raw}.0.0` : raw);
const cmpSemver = (a, b) => {
  const [pa, pb] = [a.split(".").map(Number), b.split(".").map(Number)];
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
  return 0;
};
const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));
const readOptionalJson = (p) => (existsSync(p) ? readJson(p) : null);
const listDirs = (dir) => (existsSync(dir) ? readdirSync(dir).filter((n) => statSync(join(dir, n)).isDirectory()).sort() : []);
const packList = (pack) => Array.isArray(pack) ? pack : pack === undefined ? [] : [pack];

function listFiles(root, prefix = "") {
  return readdirSync(join(root, prefix), { withFileTypes: true }).flatMap((entry) => {
    const path = prefix + entry.name;
    return entry.isDirectory() ? listFiles(root, `${path}/`) : entry.isFile() ? [path] : [];
  });
}

function resolveLifecycle(lifecycle, meta, regEntry) {
  const ont = regEntry?.ontology;
  if (lifecycle === "deprecated") return { lifecycle, deprecatedReason: meta.deprecatedReason ?? ont?.deprecatedReason, deprecatedAt: meta.deprecatedAt ?? ont?.deprecatedAt, ...(meta.supersededBy ? { supersededBy: meta.supersededBy } : {}) };
  return lifecycle === "superseded" ? { lifecycle, supersededBy: meta.supersededBy ?? ont?.supersededBy } : { lifecycle };
}

function buildEdition({ slug, dirName, profilesRoot, provenanceRoot, outDir, entryById, editionMeta, viewSchema }) {
  const absDir = join(profilesRoot, slug, dirName);
  const profileBytes = readFileSync(join(absDir, "profile.yaml"));
  const profile = parseYaml(profileBytes.toString("utf8"));
  const rawProfileVersion = String(profile.version);
  const ontologyVersion = normalizeVersion(rawProfileVersion);
  const id = `sentropic.engram.${slug}`, regEntry = entryById.get(id);
  const meta = editionMeta[`${slug}@${rawProfileVersion}`] ?? editionMeta[`${slug}@${ontologyVersion}`] ?? {};
  const manifestPath = join(absDir, "manifest.json");
  const manifestBytes = existsSync(manifestPath) ? readFileSync(manifestPath) : null;
  const manifest = manifestBytes ? JSON.parse(manifestBytes.toString("utf8")) : null;
  const title = meta.title ?? regEntry?.name, description = meta.description ?? regEntry?.description;
  const lifecycle = meta.lifecycle ?? regEntry?.ontology?.lifecycle, entryVersion = meta.entryVersion ?? regEntry?.entryVersion;
  const contentDigest = manifest?.nativePin?.contentDigest ?? meta.contentDigest ?? regEntry?.ontology?.digests?.contentDigest;
  if (!title || !description || !lifecycle || !entryVersion || !contentDigest) throw new Error(`Missing required metadata for ${slug}@${rawProfileVersion}`);

  const manifestSha256 = manifestBytes ? sha256(manifestBytes) : meta.manifestSha256 ?? sha256(profileBytes);
  const bundleDigest = manifest?.bundleDigest ?? meta.bundleDigest;
  const optionalPack = regEntry?.extensions?.["sentropic.engram.optional-pack"];
  const editionPacks = packList(optionalPack).filter((pack) => pack?.base?.targetVersion === ontologyVersion);
  const packFields = Array.isArray(optionalPack) ? { optionalPacks: editionPacks } : { optionalPack };
  for (const pack of editionPacks) {
    if (pack.id === id || pack.base.relation !== "derives-from" || pack.base.targetId !== id ||
        pack.base.targetContentDigest !== contentDigest || pack.baseBundleDigest !== bundleDigest) {
      throw new Error(`Invalid optional pack base pin for ${id}@${ontologyVersion}`);
    }
  }
  const digests = { contentDigest, ...(manifestBytes ? { manifestSha256 } : {}), ...(bundleDigest ? { bundleDigest } : {}) };
  const provAbs = join(provenanceRoot, slug, `${ontologyVersion}.provenance.v1.json`);
  if (!existsSync(provAbs)) throw new Error(`Missing provenance file: ${provAbs}`);
  const provenanceRef = { path: `registry/provenance/${slug}/${ontologyVersion}.provenance.v1.json`, sha256: sha256(readFileSync(provAbs)) };

  const parentPin = manifest?.parentPin;
  const dependencies = meta.dependencies ?? (parentPin ? [{
    relation: "derives-from",
    targetId: parentPin.id.includes(".") ? parentPin.id : `sentropic.engram.${parentPin.id}`,
    targetVersion: normalizeVersion(String(parentPin.version)),
    targetContentDigest: parentPin.contentDigest,
  }] : []);
  const canonicalRef = meta.canonicalRef ?? regEntry?.ontology?.canonicalRef ?? `engram:${slug}@${rawProfileVersion}`;
  const lifecycleFields = resolveLifecycle(lifecycle, meta, regEntry);
  const { view, counts } = projectOntologyView({
    profile, semantics: readOptionalJson(join(absDir, "semantics.json")), discovery: readOptionalJson(join(absDir, "discovery.json")),
    meta: { id, pinId: slug, canonicalRef, title, description, ontologyVersion, rawProfileVersion, ...lifecycleFields, digests, provenanceRef, dependencies },
  });

  const viewRel = `registry/views/${slug}/${ontologyVersion}.view.v1.json`;
  const viewAbs = join(outDir, "views", slug, `${ontologyVersion}.view.v1.json`);
  const viewBytes = Buffer.from(`${JSON.stringify(view, null, 2)}\n`, "utf8");
  assertValidSchema(`view ${slug}@${ontologyVersion}`, viewSchema, JSON.parse(viewBytes.toString("utf8")));

  const files = listFiles(absDir).sort()
    .map((n) => ({ path: `profiles/${slug}/${dirName}/${n}`, role: ROLES[n] ?? "asset", sha256: sha256(readFileSync(join(absDir, n))) }));
  return {
    slug, id, title, description, viewAbs, viewBytes,
    edition: {
      id, legacyIds: meta.legacyIds ?? [slug], canonicalRef, title, description, ontologyVersion,
      ...(rawProfileVersion !== ontologyVersion ? { rawProfileVersion } : {}),
      profileDir: `profiles/${slug}/${dirName}`, ...lifecycleFields, licence: "MIT",
      contentDigest, manifestSha256, ...(bundleDigest ? { bundleDigest } : {}),
      files, dependencies,
      ...(editionPacks.length ? packFields : {}),
      registryEntry: { kind: "ontology", id, entryVersion },
      provenanceRef, viewRef: { path: viewRel, sha256: sha256(viewBytes) }, counts,
    },
  };
}

export function buildOntologiesCatalogue(options = {}) {
  const pkgRoot = join(resolve(dirname(fileURLToPath(import.meta.url)), ".."), "engram-ontologies");
  const profilesRoot = options.profilesRoot ?? join(pkgRoot, "profiles");
  const registryPath = options.registryPath ?? join(pkgRoot, "registry/entries.v1.json");
  const provenanceRoot = options.provenanceRoot ?? join(pkgRoot, "registry/provenance");
  const outDir = options.outDir ?? join(pkgRoot, "registry");
  const editionMeta = options.editionMeta ?? {};
  const pkgJson = readJson(join(pkgRoot, "package.json"));
  const catalogueSchema = readJson(join(pkgRoot, "schemas/ontology-catalogue.v1.schema.json"));
  const viewSchema = readJson(join(pkgRoot, "schemas/ontology-view.v1.schema.json"));
  const registryBytes = readFileSync(registryPath);
  const entryById = new Map((JSON.parse(registryBytes.toString("utf8")).entries ?? []).map((e) => [e.id, e]));

  const ontologies = [], pendingViews = [];
  for (const slug of listDirs(profilesRoot)) {
    const editions = listDirs(join(profilesRoot, slug)).map((dirName) => {
      const built = buildEdition({ slug, dirName, profilesRoot, provenanceRoot, outDir, entryById, editionMeta, viewSchema });
      pendingViews.push({ viewAbs: built.viewAbs, viewBytes: built.viewBytes });
      return built;
    });
    if (editions.length === 0) continue;
    editions.sort((a, b) => cmpSemver(b.edition.ontologyVersion, a.edition.ontologyVersion));
    const latest = editions[0];
    ontologies.push({ id: latest.id, pinId: slug, title: latest.title, description: latest.description, latestVersion: latest.edition.ontologyVersion, editions: editions.map((x) => x.edition), retiredVersions: [] });
  }
  const catalogue = {
    format: "sentropic.ontology-catalogue/v1", catalogueVersion: options.catalogueVersion ?? pkgJson.version,
    packageName: PACKAGE_NAME, licence: "MIT",
    corePeerRange: options.corePeerRange ?? pkgJson.peerDependencies?.["@sentropic/engram"] ?? DEFAULT_CORE_PEER,
    registryManifestPath: "registry/entries.v1.json", registryManifestSha256: sha256(registryBytes), ontologies,
  };
  const packCoordinates = new Set();
  for (const entry of entryById.values()) {
    const refs = entry.extensions?.["sentropic.engram.optional-pack"];
    if (refs === undefined) continue;
    const owner = ontologies.find(({ id }) => id === entry.id);
    if (!owner && options.profilesRoot) continue;
    const packs = packList(refs);
    if (!packs.length || packs.some((pack) => !owner?.editions.some(
      (ed) => ed.ontologyVersion === pack?.base?.targetVersion,
    ))) {
      throw new Error(`Missing optional pack base edition for ${entry.id}`);
    }
    for (const { id, ontologyVersion } of packs) {
      const coordinate = `${id}@${ontologyVersion}`;
      if (packCoordinates.has(coordinate)) throw new Error(`Duplicate optional pack: ${coordinate}`);
      packCoordinates.add(coordinate);
    }
  }
  const catBytes = Buffer.from(`${JSON.stringify(catalogue, null, 2)}\n`, "utf8");
  assertValidSchema("catalogue", catalogueSchema, JSON.parse(catBytes.toString("utf8")));
  for (const { viewAbs, viewBytes } of pendingViews) { mkdirSync(dirname(viewAbs), { recursive: true }); writeFileSync(viewAbs, viewBytes); }
  mkdirSync(outDir, { recursive: true });
  const catPath = join(outDir, "catalogue.v1.json");
  writeFileSync(catPath, catBytes);
  return { catalogue, catPath, viewCount: pendingViews.length };
}

function main() {
  const args = process.argv.slice(2);
  const get = (flag) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined; };
  const metaPath = get("--metadata-path");
  const res = buildOntologiesCatalogue({
    profilesRoot: get("--profiles-root"), registryPath: get("--registry-path"),
    provenanceRoot: get("--provenance-root"), outDir: get("--out-dir"),
    catalogueVersion: get("--catalogue-version"), corePeerRange: get("--core-peer-range"),
    editionMeta: metaPath ? JSON.parse(readFileSync(metaPath, "utf8")) : undefined,
  });
  console.log(`build-ontologies-catalogue: OK (${res.catalogue.ontologies.length} ontologies, ${res.viewCount} views)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
