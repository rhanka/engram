// Kit licences (plan/11 P18; GC:209, M5). Every package the kit's lock installs carries its licence text, and a package
// that ships no licence file is refused by name unless the kit manifest justifies it in an explicit allowlist entry
// {package, declared, reason} — the installed package must still declare exactly that licence.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const LICENCE = /^(licen[cs]e|copying|notice)(\.|$)/i;
const refuse = (detail) => { throw new Error(`kit licences: ${detail}`); };
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));

/** The licence file name of a lock path, injective (M5): the lock path minus the constant `node_modules/` prefix, with
 *  `%` and `/` percent-encoded, so `node_modules/@foo/bar` → `@foo%2Fbar` and `node_modules/foo-bar` → `foo-bar` can
 *  never name the same file. The encoding is invertible (`%25` → `%` then `%2F` → `/`), so a lock path is recoverable
 *  from its slug and no two entries can collide. */
export const licenceSlug = (path) => path.replace(/^node_modules\//, "").replaceAll("%", "%25").replaceAll("/", "%2F");

function declaredLicence(pkg) {
  const value = pkg.license ?? pkg.licenses;
  if (typeof value === "string") return value;
  if (Array.isArray(value) && value.length === 1 && typeof value[0]?.type === "string") return value[0].type;
  return typeof value?.type === "string" ? value.type : undefined;
}

/** The kit manifest's allowlist: entries must be justified, and an entry that ships a licence file is itself refused. */
export function readLicenceAllowlist(manifestPath) {
  const manifest = readJson(manifestPath);
  const list = manifest.licenceAllowlist ?? [];
  if (!Array.isArray(list)) refuse(`${manifestPath}: licenceAllowlist is not a list`);
  const allowed = new Map();
  for (const entry of list) {
    if (typeof entry?.package !== "string" || typeof entry?.declared !== "string" || typeof entry?.reason !== "string" || entry.reason.trim() === "") {
      refuse(`${manifestPath}: ${JSON.stringify(entry)} is not a justified entry {package, declared, reason}`);
    }
    if (allowed.has(entry.package)) refuse(`${manifestPath}: ${entry.package} is allowlisted twice`);
    allowed.set(entry.package, entry);
  }
  return allowed;
}

/** Reconcile every non-root lock entry: its licence text, or its allowlist justification. Refuses unexplained omissions. */
export function reconcileLicences(kitRoot) {
  const allowed = readLicenceAllowlist(join(kitRoot, "package.json"));
  const lock = readJson(join(kitRoot, "package-lock.json"));
  if (lock.lockfileVersion !== 3) refuse(`${kitRoot}/package-lock.json is not lockfile v3`);
  const paths = Object.keys(lock.packages ?? {}).filter((path) => path !== "");
  if (paths.length === 0) refuse(`${kitRoot}/package-lock.json resolves no package`);
  const texts = new Map();
  const unexplained = [];
  const unused = new Set(allowed.keys());
  for (const path of paths) {
    const dir = join(kitRoot, path);
    const pkg = readJson(join(dir, "package.json"));
    if (typeof pkg.name !== "string") refuse(`${path} installs no named package`);
    const found = readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isFile() && LICENCE.test(entry.name))
      .map((entry) => join(dir, entry.name)).sort().map((file) => readFileSync(file, "utf8").trim()).filter(Boolean);
    if (found.length > 0) { texts.set(licenceSlug(path), found.join("\n---\n")); continue; }
    const exempt = allowed.get(pkg.name);
    if (!exempt) { unexplained.push(`${pkg.name} (${path})`); continue; }
    const declared = declaredLicence(pkg);
    if (declared !== exempt.declared) refuse(`${pkg.name} declares ${String(declared)}, the allowlist ${exempt.declared}`);
    unused.delete(pkg.name);
  }
  if (unexplained.length > 0) refuse(`no recognised licence file and no allowlist entry for ${unexplained.join(", ")}`);
  if (unused.size > 0) refuse(`allowlisted but shipping a licence file or not installed: ${[...unused].join(", ")}`);
  return texts;
}

/** Write one licence text per covered package; the allowlisted exemptions carry their justification in the manifest. */
export function writeLicences(kitRoot) {
  const texts = reconcileLicences(kitRoot);
  mkdirSync(join(kitRoot, "licenses"), { recursive: true });
  for (const [slug, text] of [...texts].sort(([a], [b]) => (a < b ? -1 : 1))) writeFileSync(join(kitRoot, "licenses", `${slug}.txt`), text);
  return texts;
}
