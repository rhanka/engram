import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
export type CorpusLockFile = { upstream: string; vendored: string; bytes: number; blob: string; sha256: string }; export type CorpusLock = { lock: string; rights: unknown; origin: string; content_pin: string; notice: { upstream: string; source_commit: string; bytes: number; blob: string; sha256: string }; files: CorpusLockFile[] }; export type CorpusInventoryEntry = { path: string; bytes: number; sha256: string };
export class CorpusAssetError extends Error { constructor(public readonly code: string, path: string, detail: string) { super(`${path}: ${detail} [${code}]`); this.name = "CorpusAssetError"; } }
const sha256 = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex"); const EXPECTED_UPSTREAMS = ["schemas/engram-corpus-arrow-v1.json","schemas/fixture-release-v1.json","schemas/source-plan-v1.json","fixtures/graph/rows.json","fixtures/graph/expected.json","schemas/session-handoff-v1.json","schemas/latent-query-v1.json","schemas/learning-receipt-v1.json","fixtures/memory/wire-vectors.json"];
function inside(root: string, rel: string): string {
const base = resolve(root), abs = resolve(root, rel), back = relative(base, abs);
if (back === "" || back === ".." || back.startsWith(`..${sep}`)) throw new CorpusAssetError("corpus-path-escape", rel, "path leaves its root");
let realBase: string; try { realBase = realpathSync(base); } catch (error) { if (error instanceof CorpusAssetError) throw error; throw new CorpusAssetError("corpus-path-escape", rel, "root is not resolvable"); }
let cur = abs; let first = true;
for (;;) {
try {
const rb = relative(realBase, realpathSync(cur));
if (rb === ".." || rb.startsWith(`..${sep}`)) throw new CorpusAssetError("corpus-path-escape", rel, "path leaves its root");
if (rb === "") { if (first) throw new CorpusAssetError("corpus-path-escape", rel, "path leaves its root"); return abs; }
return abs;
} catch (error) {
if (error instanceof CorpusAssetError) throw error;
const parent = dirname(cur); if (parent === cur) throw new CorpusAssetError("corpus-path-escape", rel, "path leaves its root");
cur = parent; first = false;
}
}
}
function checkBytes(label: string, bytes: Buffer, want: { bytes: number; sha256: string }): CorpusInventoryEntry { if (bytes.length !== want.bytes || sha256(bytes) !== want.sha256) throw new CorpusAssetError("corpus-asset-mismatch", label, `wanted ${want.bytes} bytes ${want.sha256}`); return { path: label, bytes: bytes.length, sha256: sha256(bytes) }; }
export function loadLock(repoRoot: string): CorpusLock {
try {
const lock = JSON.parse(readFileSync(join(repoRoot, "contracts/corpus-v1.lock.json"), "utf8")) as CorpusLock;
if (!Array.isArray((lock as unknown as { files: unknown }).files) || lock.files.length !== 9 || lock.notice?.upstream !== "LICENSE-CONTRACTS") throw new CorpusAssetError("corpus-lock-invalid", "contracts/corpus-v1.lock.json", "wanted nine files and the notice");
for (const f of lock.files) { if (f.vendored !== `tests/fixtures/corpus/l04/${f.upstream}`) throw new CorpusAssetError("corpus-lock-invalid", f.upstream, "vendored path must mirror the upstream"); if (f.upstream.includes("fixtures/corpus")) throw new CorpusAssetError("corpus-lock-invalid", f.upstream, "GraphLM fixtures/corpus is never vendored"); if (f.upstream.includes("..") || !/^(schemas\/[^/]+\.json|fixtures\/graph\/[^/]+\.json|fixtures\/memory\/[^/]+\.json)$/.test(f.upstream)) throw new CorpusAssetError("corpus-lock-invalid", f.upstream, "unlicensed upstream"); }
if (lock.notice.upstream.includes("fixtures/corpus")) throw new CorpusAssetError("corpus-lock-invalid", lock.notice.upstream, "GraphLM fixtures/corpus is never vendored");
const ups = lock.files.map((f) => f.upstream).sort(), want = [...EXPECTED_UPSTREAMS].sort();
if (ups.length !== want.length || ups.some((u, i) => u !== want[i])) throw new CorpusAssetError("corpus-lock-invalid", "contracts/corpus-v1.lock.json", "wanted exactly the nine upstream files");
return lock;
} catch (error) { if (error instanceof CorpusAssetError) throw error; throw new CorpusAssetError("corpus-lock-invalid", "contracts/corpus-v1.lock.json", String(error)); }
}
export function verifyContractAssets(repoRoot: string): CorpusInventoryEntry[] {
const lock = loadLock(repoRoot);
const entries = [...lock.files, { ...lock.notice, vendored: `tests/fixtures/corpus/l04/${lock.notice.upstream}` }];
return entries.map((entry) => { let bytes: Buffer; try { bytes = readFileSync(inside(repoRoot, entry.vendored)); } catch (error) { if (error instanceof CorpusAssetError) throw error; throw new CorpusAssetError("corpus-asset-missing", entry.vendored, String(error)); } return checkBytes(entry.vendored, bytes, entry); });
}
function stageFile(repoRoot: string, kitDir: string, source: string, kitPath: string, out: CorpusInventoryEntry[], want?: { bytes: number; sha256: string }): void {
const target = inside(kitDir, kitPath); mkdirSync(dirname(target), { recursive: true }); copyFileSync(inside(repoRoot, source), target);
const bytes = readFileSync(target); if (want && (bytes.length !== want.bytes || sha256(bytes) !== want.sha256)) throw new CorpusAssetError("corpus-asset-mismatch", kitPath, `staged ${source} digest differs from the lock`);
out.push({ path: kitPath, bytes: bytes.length, sha256: sha256(bytes) });
}
export function stageKitTree(args: { repoRoot: string; kitDir: string; extra?: { source: string; kitPath: string }[] }): CorpusInventoryEntry[] {
verifyContractAssets(args.repoRoot); const lock = loadLock(args.repoRoot); const out: CorpusInventoryEntry[] = [];
for (const f of lock.files) stageFile(args.repoRoot, args.kitDir, f.vendored, `l04/${f.upstream}`, out, f);
const profile = lock.files.find((f) => f.upstream === "schemas/engram-corpus-arrow-v1.json")?.vendored ?? ""; stageFile(args.repoRoot, args.kitDir, profile, "schemas/engram-corpus-arrow-v1.json", out, lock.files.find((f) => f.upstream === "schemas/engram-corpus-arrow-v1.json"));
for (const name of readdirSync(join(args.repoRoot, "contracts")).sort()) if (/^engram-.*\.json$/.test(name)) stageFile(args.repoRoot, args.kitDir, `contracts/${name}`, `schemas/${name}`, out);
stageFile(args.repoRoot, args.kitDir, `tests/fixtures/corpus/l04/${lock.notice.upstream}`, `licenses/${lock.notice.upstream}`, out, lock.notice);
for (const pair of args.extra ?? []) stageFile(args.repoRoot, args.kitDir, pair.source, pair.kitPath, out);
writeFileSync(inside(args.kitDir, "inventory.json"), `${JSON.stringify(out, null, 2)}\n`); return out;
}
/** PD-06: an asset enters the kit inventory only after its bytes equal the pinned entry, so a mismatch is refused first. */
export function stageKitAsset(kitDir: string, kitPath: string, bytes: Buffer, want: { bytes: number; sha256: string }): CorpusInventoryEntry {
const entry = checkBytes(kitPath, bytes, want); const target = inside(kitDir, kitPath); mkdirSync(dirname(target), { recursive: true }); writeFileSync(target, bytes);
const inventory = JSON.parse(readFileSync(inside(kitDir, "inventory.json"), "utf8")) as CorpusInventoryEntry[];
writeFileSync(inside(kitDir, "inventory.json"), JSON.stringify([...inventory.filter((item) => item.path !== kitPath), entry], null, 2).concat("\n")); return entry;
}
export function readKitAsset(kitRoot: string, assetPath: string): Buffer {
let inventory: CorpusInventoryEntry[]; try { inventory = JSON.parse(readFileSync(inside(kitRoot, "inventory.json"), "utf8")) as CorpusInventoryEntry[]; if (!Array.isArray(inventory)) throw new Error("inventory is not an array"); for (const item of inventory) { const entry = item as unknown as { path?: unknown; bytes?: unknown; sha256?: unknown }; if (typeof entry?.path !== "string" || typeof entry?.sha256 !== "string" || typeof entry?.bytes !== "number") throw new Error("inventory entry is malformed"); } } catch (error) { if (error instanceof CorpusAssetError) throw error; throw new CorpusAssetError("corpus-inventory-invalid", "inventory.json", String(error)); }
const want = inventory.find((item) => item.path === assetPath); if (!want) throw new CorpusAssetError("corpus-asset-unknown", assetPath, "no inventory entry");
let bytes: Buffer; try { bytes = readFileSync(inside(kitRoot, assetPath)); } catch (error) { if (error instanceof CorpusAssetError) throw error; throw new CorpusAssetError("corpus-asset-missing", assetPath, String(error)); }
checkBytes(assetPath, bytes, want); return bytes;
}
export function readKitAssetFromEnv(assetPath: string): Buffer {
const kitRoot = process.env.ENGRAM_CORPUS_KIT; if (!kitRoot) throw new CorpusAssetError("corpus-kit-unset", assetPath, "ENGRAM_CORPUS_KIT is not set"); return readKitAsset(kitRoot, assetPath);
}
