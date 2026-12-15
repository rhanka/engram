/** F8 — packed profile compatibility: the tarball ships both profile generations, keeps the 0.30.0 export surface under its exact conditions, and a declared asset index resolves without shadowing. Closed codes, no throw, no source proxy. */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
/** Offline pack destination; the worktree `.tmp/` is the only scratch area this lot writes. */
export const PACK_TMP = join(ROOT, ".tmp", "pack-profile-compat");
/** Frozen 0.30.0 condition matrix (§5 "keep existing exports"): subpath → each declared `branch`, or `branch/role` when nested. */
export const PACK_LEGACY_CONDITIONS = Object.freeze({
  ".": "types import require", "./llm-mesh": "types import", "./memory-tools": "types import", "./time-reference": "types import require",
  "./memory-substrate": "types import", "./mcp-memory": "types import", "./session-front-contracts": "types import", "./registry/manifest": "types import",
  "./registry/definitions": "types import", "./profile-bundle": "types import", "./archi": "types import", "./extraction-batch": "types import",
  "./archi-mermaid": "types import", "./lineage-registry": "types import", "./h2a-lineage": "types import", "./dreaming": "types import",
  "./corpus": "types import require", "./sheet-ontology": "import/types import/default require/types require/default", "./sheet-ontology/browser": "types import",
});
export const PACK_LEGACY_EXPORTS = Object.freeze(Object.keys(PACK_LEGACY_CONDITIONS));
const isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const sha256 = (text) => createHash("sha256").update(text ?? "", "utf8").digest("hex");
const refuse = (code) => Object.freeze({ ok: false, code });
const digestOf = (read, path) => { try { return sha256(read(path)); } catch { return ""; } };
/** Every `[branch, role, target]` triple of an export entry; a nested condition map keeps its parent branch. */
const targets = (node, branch = null) => Object.entries(node).flatMap(([key, value]) => typeof value === "string"
  ? [[branch ?? key, key, value]] : isRecord(value) ? targets(value, key) : [[null, key, String(value)]]);
/** The condition spelling of one entry, e.g. `types import require` or `import/types import/default`. */
export const entryConditions = (entry) => targets(isRecord(entry) ? entry : {}).map(([branch, role]) => (branch === role ? branch : `${branch}/${role}`)).join(" ");
const suffix = (branch, role) => (branch === "require" ? (role === "types" ? ".d.cts" : ".cjs") : role === "types" ? ".d.ts" : ".js");
/** Verify a packed manifest, its delivered distribution targets and a declared asset/index table. `packedFiles` is the tarball listing, `read` returns packed text. */
export function verifyPackedProfileCompat(input = {}) {
  const { manifest, packedFiles, read, assets = [], index = [], legacySubpaths = PACK_LEGACY_EXPORTS } = input ?? {};
  if (!isRecord(manifest) || !isRecord(manifest.exports) || !Array.isArray(manifest.files) || !Array.isArray(packedFiles) || typeof read !== "function" || ![assets, index, legacySubpaths].every(Array.isArray)) return refuse("invalid-input");
  if (legacySubpaths.some((subpath) => !Object.hasOwn(manifest.exports, subpath))) return refuse("missing-legacy-export");
  const shipped = new Set(packedFiles);
  for (const [subpath, entry] of Object.entries(manifest.exports)) {
    const pairs = targets(isRecord(entry) ? entry : {});
    if (pairs.length === 0 || pairs.some(([branch]) => branch === null) || !pairs.some(([, role]) => role === "types")) return refuse("declaration-missing");
    if (Object.hasOwn(PACK_LEGACY_CONDITIONS, subpath) && entryConditions(entry) !== PACK_LEGACY_CONDITIONS[subpath]) return refuse("declaration-missing");
    for (const [branch, role, target] of pairs) {
      const path = target.startsWith("./dist/") ? target.slice(2) : "";
      if (path === "" || !target.endsWith(suffix(branch, role)) || !shipped.has(path)) return refuse("declaration-missing");
    }
  }
  for (const { path, sha256: digest } of assets) if (!shipped.has(path)) return refuse("asset-missing"); else if (digest !== undefined && digestOf(read, path) !== digest) return refuse("digest-drift");
  const refs = index.map(({ ref }) => ref), paths = index.map(({ path }) => path), shadowed = new Set(refs).size !== refs.length || new Set(paths).size !== paths.length;
  if (shadowed || index.some(({ path }) => !shipped.has(path))) return refuse("index-shadowed");
  return Object.freeze({ ok: true, declarations: "packed", assets: assets.length });
}
/** Pack this checkout into `.tmp/` (offline, no lifecycle scripts), extract it, and verify the delivered bytes. */
export function runPackedProfileCompat(options) { const { assets = [], index = [], legacySubpaths = PACK_LEGACY_EXPORTS } = options ?? {};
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
