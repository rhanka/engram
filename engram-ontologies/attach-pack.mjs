import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const coordinate = (id, version) => `${id.replace(/^sentropic\.engram\./, "")}@${version}`;

function verifyBundle(directory, manifest, expectedDigest) {
  const { bundleDigest, ...body } = manifest;
  if (bundleDigest !== expectedDigest || sha256(JSON.stringify(body)) !== expectedDigest) {
    throw new Error("Bundle digest mismatch");
  }
  const files = new Map();
  for (const { path, sha256: expected } of body.files) {
    if (!/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(path) || files.has(path)) {
      throw new Error(`Invalid bundle file path: ${path}`);
    }
    const absolute = join(directory, path);
    if (!lstatSync(absolute).isFile()) throw new Error(`Not a regular bundle file: ${path}`);
    const bytes = readFileSync(absolute);
    if (sha256(bytes) !== expected) throw new Error(`File digest mismatch: ${path}`);
    files.set(path, bytes);
  }
  return files;
}

function mergeRows(base, overlay) {
  const merged = { ...base };
  for (const [type, rows] of Object.entries(overlay)) {
    merged[type] = [...(merged[type] ?? []), ...rows];
  }
  return merged;
}

export function attachPack(catalogue, packageRoot, packDir) {
  const pack = readJson(join(packDir, "manifest.json"));
  const matches = catalogue.ontologies.flatMap(({ editions }) => editions).flatMap((edition) => {
    const refs = edition.optionalPacks ?? (edition.optionalPack ? [edition.optionalPack] : []);
    return refs.filter((ref) => ref.availability === "private" &&
      pack.profile === coordinate(ref.id, ref.ontologyVersion)).map((ref) => ({ edition, ref }));
  });
  if (matches.length === 0) throw new Error("Pack is absent from the catalogue");
  if (matches.length > 1) throw new Error("Pack is ambiguous in the catalogue");
  const [{ edition, ref }] = matches;
  const baseProfile = coordinate(edition.id, edition.ontologyVersion);
  const baseDir = join(packageRoot, edition.profileDir);
  const manifestBytes = readFileSync(join(baseDir, "manifest.json"));
  if (sha256(manifestBytes) !== edition.manifestSha256) throw new Error("Base manifest digest mismatch");
  const manifest = JSON.parse(manifestBytes);
  if (ref.base.relation !== "derives-from" || ref.base.targetId !== edition.id ||
      ref.base.targetVersion !== edition.ontologyVersion ||
      ref.base.targetContentDigest !== edition.contentDigest ||
      manifest.nativePin.contentDigest !== edition.contentDigest ||
      ref.baseBundleDigest !== edition.bundleDigest ||
      pack.parentPin?.id !== edition.id || pack.parentPin?.version !== edition.ontologyVersion ||
      pack.parentPin?.contentDigest !== edition.contentDigest ||
      pack.base?.profile !== baseProfile || pack.base?.bundleDigest !== ref.baseBundleDigest) {
    throw new Error("Pack base pin mismatch");
  }
  if (![manifest, pack].every(({ files }) => files.some(({ path }) => path === "reference.json"))) {
    throw new Error("Pack attachment requires two reference inventories");
  }
  const base = JSON.parse(verifyBundle(baseDir, manifest, ref.baseBundleDigest).get("reference.json"));
  const overlay = JSON.parse(verifyBundle(packDir, pack, ref.bundleDigest).get("reference.json"));
  if (base.profile !== baseProfile || overlay.profile !== baseProfile) throw new Error("Inventory profile mismatch");
  return {
    profile: baseProfile,
    nodes: mergeRows(base.nodes, overlay.nodes),
    relations: mergeRows(base.relations, overlay.relations),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    if (process.argv.length !== 3) throw new Error("Usage: node attach-pack.mjs <pack-directory>");
    const packageRoot = new URL(".", import.meta.url);
    const catalogue = readJson(new URL("registry/catalogue.v1.json", packageRoot));
    const merged = attachPack(catalogue, fileURLToPath(packageRoot), process.argv[2]);
    process.stdout.write(`${JSON.stringify(merged, null, 2)}\n`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
