/** F8 — packed profile compatibility: the tarball ships both profile generations, keeps the 0.30.0 export surface under its existing conditions, and a declared asset index resolves without shadowing. Closed codes, no throw. */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
/** Offline pack destination; the worktree `.tmp/` is the only scratch area this lot writes. */
export const PACK_TMP = join(ROOT, ".tmp", "pack-profile-compat");
/** The export surface a candidate pack must still declare (§5 "keep existing exports"). */
export const PACK_LEGACY_EXPORTS = [".", "./llm-mesh", "./memory-tools", "./time-reference", "./memory-substrate", "./mcp-memory",
  "./session-front-contracts", "./registry/manifest", "./registry/definitions", "./profile-bundle", "./archi", "./extraction-batch",
  "./archi-mermaid", "./lineage-registry", "./h2a-lineage", "./dreaming", "./corpus", "./sheet-ontology", "./sheet-ontology/browser"];

const isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const sha256 = (text) => createHash("sha256").update(text ?? "", "utf8").digest("hex");
const refuse = (code) => Object.freeze({ ok: false, code });
const digestOf = (read, path) => { try { return sha256(read(path)); } catch { return ""; } };
/** Every `[branch, role, target]` triple of an export entry; a nested condition map keeps its parent branch. */
const targets = (node, branch = null) => Object.entries(node).flatMap(([key, value]) => typeof value === "string"
  ? [[branch ?? key, key, value]] : isRecord(value) ? targets(value, key) : [[null, key, String(value)]]);
const suffix = (branch, role) => (branch === "require" ? (role === "types" ? ".d.cts" : ".cjs") : role === "types" ? ".d.ts" : ".js");
/** Build-free declaration proxy: the source entry `stem` still exists, so a target is not stale. */
const sourceExists = (stem) => {
  const directory = join(ROOT, "src", stem.split("/")[0]);
  return existsSync(join(ROOT, "src", `${stem}.ts`)) || (existsSync(directory) && readdirSync(directory).some((name) => name.endsWith(".ts")));
};
/** Verify a packed manifest, its delivered paths and a declared asset/index table. `packedFiles` is the tarball listing, `read` returns packed text. */
export function verifyPackedProfileCompat({ manifest, packedFiles, read, assets = [], index = [], legacySubpaths = PACK_LEGACY_EXPORTS } = {}) {
  if (!isRecord(manifest) || !isRecord(manifest.exports) || !Array.isArray(manifest.files) || !Array.isArray(packedFiles) || typeof read !== "function") return refuse("invalid-input");
  const shipped = new Set(packedFiles), built = packedFiles.some((path) => path.startsWith("dist/"));
  if (legacySubpaths.some((subpath) => !Object.hasOwn(manifest.exports, subpath))) return refuse("missing-legacy-export");
  for (const entry of Object.values(manifest.exports)) {
    const pairs = targets(isRecord(entry) ? entry : {}), declared = pairs.filter(([, role]) => role === "types").map(([branch]) => branch);
    if (pairs.some(([branch]) => branch === null) || declared.length === 0) return refuse("declaration-missing");
    if (pairs.some(([branch, role]) => role !== "types" && role !== branch && !declared.includes(branch))) return refuse("declaration-missing");
    for (const [branch, role, target] of pairs) {
      const path = target.startsWith("./dist/") ? target.slice(2) : "", stem = path.replace(/^dist\//, "").replace(/\.(d\.ts|d\.cts|js|cjs)$/, "");
      if (path === "" || !target.endsWith(suffix(branch, role)) || (built ? !shipped.has(path) : !sourceExists(stem))) return refuse("declaration-missing");
    }
  }
  for (const { path, sha256: digest } of assets) if (!shipped.has(path)) return refuse("asset-missing");
  else if (digest !== undefined && digestOf(read, path) !== digest) return refuse("digest-drift");
  const refs = index.map(({ ref }) => ref), paths = index.map(({ path }) => path);
  if (new Set(refs).size !== refs.length || new Set(paths).size !== paths.length || index.some(({ path }) => !shipped.has(path))) return refuse("index-shadowed");
  return Object.freeze({ ok: true, built, declarations: built ? "packed" : "source", assets: assets.length });
}
/** Pack this checkout into `.tmp/` (offline, no lifecycle scripts), extract it, and verify the delivered bytes. */
export function runPackedProfileCompat({ assets = [], index = [], legacySubpaths = PACK_LEGACY_EXPORTS } = {}) {
  try {
    rmSync(PACK_TMP, { recursive: true, force: true }); mkdirSync(PACK_TMP, { recursive: true });
    const [report] = JSON.parse(execFileSync("npm", ["pack", "--pack-destination", PACK_TMP, "--ignore-scripts", "--json"], { cwd: ROOT, encoding: "utf8" }));
    execFileSync("tar", ["-xzf", join(PACK_TMP, report.filename), "-C", PACK_TMP]);
    const wanted = [...new Set(["package.json", ...assets.map(({ path }) => path), ...index.map(({ path }) => path)])];
    const files = new Map(wanted.flatMap((path) => (existsSync(join(PACK_TMP, "package", path)) ? [[path, readFileSync(join(PACK_TMP, "package", path), "utf8")]] : [])));
    const verified = verifyPackedProfileCompat({ manifest: JSON.parse(files.get("package.json")), packedFiles: report.files.map(({ path }) => path), read: (path) => files.get(path), assets, index, legacySubpaths });
    return verified.ok ? Object.freeze({ ...verified, files, tarball: report.filename }) : verified;
  } catch { return refuse("pack-failed"); }
}
