import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const sha = (bytes: string | Buffer) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
export const SCHEMA = "tests/fixtures/corpus/l04/schemas/source-plan-v1.json";
export const PLAN_OPTIONS = { purpose: "rehearsal", splits: ["train", "validation"] };
const cutoff = "2026-02-01T00:00:00Z";
const at = "2026-01-01T00:00:00Z";
const grammar = JSON.parse(readFileSync("engram-live/grammar-manifest.json", "utf8")).languages;
/** GraphLM pins the digest of its `toolchain/grammars.lock.json` bytes; the fixture writes its own lock the same way. */
export const GRAMMAR_DIGESTS = { typescript: `sha256:${grammar.typescript.sha256}`, rust: `sha256:${grammar.rust.sha256}` };
/** GraphLM pins the digest of its `toolchain/grammars.lock.json` bytes; the fixture writes its own lock the same way. */
export function grammarLock(dir: string) {
  const lock = { schema: "graphlm_grammars_v1", grammars: { typescript: grammar.typescript.sha256, rust: grammar.rust.sha256 } };
  const bytes = Buffer.from(`${JSON.stringify(lock, null, 2)}\n`), path = join(dir, "grammars.lock.json");
  writeFileSync(path, bytes);
  return { path, sha256: sha(bytes) };
}
const environment = {
  PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_ALLOW_PROTOCOL: "", GIT_NO_LAZY_FETCH: "1",
  GIT_AUTHOR_NAME: "Corpus fixture", GIT_COMMITTER_NAME: "Corpus fixture",
  GIT_AUTHOR_EMAIL: "corpus@example.invalid", GIT_COMMITTER_EMAIL: "corpus@example.invalid",
  GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at,
};
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, env: environment, encoding: "utf8" }).trim();

export function pilotRepos(root: string, options: { mixed?: boolean; collision?: boolean } = {}) {
  const splits = ["train", "dev", "test"] as const;
  const specs = splits.map((split) => ({ split, suffix: "", permittedUse: "rehearsal" }));
  if (options.mixed) specs.push({ split: "train", suffix: "z-peer", permittedUse: "rehearsal" },
    { split: "train", suffix: "-restricted", permittedUse: "graphlm-pilot" });
  const repositories = [], families = splits.map((split) => ({ id: `fixture-${split}`, split, repositories: [] as string[] }));
  const sources = [], cloneClusters = [];
  for (const { split, suffix, permittedUse } of specs) {
    const family = `fixture-${split}`, id = family + suffix, cwd = join(root, id), uri = `https://github.com/corpus-fixture/${id}.git`;
    const path = split === "dev" ? "main.rs" : options.mixed && !suffix && split === "train" ? "donor-private/original.ts" : "main.ts";
    const symbol = split + suffix.replace("-", "_") + "Blue";
    const content = options.collision && split !== "test"
      ? `${split === "train" ? "// @generated" : "// @generated DO NOT EDIT"}\n// Shared retained span\n`
      : split === "dev" ? "fn blue() {}\nfn entry() { blue(); }\n"
      : `function ${symbol}() {}\nfunction entry() { ${symbol}(); }\n`;
    const notice = `Offline conformance attribution for ${id}\n`;
    mkdirSync(join(cwd, path, ".."), { recursive: true });
    git(cwd, "init", "-q");
    git(cwd, "remote", "add", "origin", uri);
    writeFileSync(join(cwd, path), content);
    writeFileSync(join(cwd, "NOTICE"), notice);
    git(cwd, "add", "--", path, "NOTICE");
    git(cwd, "commit", "-qm", id);
    const commit = git(cwd, "rev-parse", "HEAD"), tree = git(cwd, "rev-parse", "HEAD^{tree}");
    const gitBlob = git(cwd, "rev-parse", `HEAD:${path}`);
    const noticeBlob = git(cwd, "rev-parse", "HEAD:NOTICE");
    repositories.push({ id, uri, commit, tree, committedAt: at, cutoff, split, family, license: "fixture-only", permittedUse,
      notices: [{ path: "NOTICE", gitBlob: noticeBlob, sha256: sha(notice), artifact: `notices/${id}/NOTICE` }], lineage: [] });
    families.find((row) => row.split === split)!.repositories.push(id);
    const sourceId = `${id}/${path}`;
    const artifact = `features/${split}/${sourceId}`;
    sources.push({ id: sourceId, repository: id, split, family, path, gitBlob, rawSha256: sha(content), sliceSha256: sha(content),
      artifact, language: split === "dev" ? "rust" : "typescript", byteRange: [0, Buffer.byteLength(content)], view: "base", cloneCluster: sourceId });
    cloneClusters.push({ id: sourceId, sources: [sourceId], matches: [] });
    writeFileSync(join(cwd, path), "worktree mutation must be ignored\n");
  }
  const profile = { cloneAlgorithm: "exact-blob-normalized-ast-token-v1", cloneLimitations: "fixture", minDeclarationTokens: 40,
    grammars: GRAMMAR_DIGESTS, grammarLockSha256: grammarLock(root).sha256, parserAdapterSha256: sha("adapter"), plannerSha256: sha("planner"),
    schemaSha256: sha(readFileSync(SCHEMA)), extractionProducer: null };
  const counts = Object.fromEntries(families.map(({ split, repositories }) =>
    [split, { families: 1, repositories: repositories.length, sources: repositories.length }]));
  return { schema: "graphlm_source_plan_v1", cutoffs: { train: cutoff, dev: cutoff, test: cutoff }, profile,
    profileSha256: sha(`${JSON.stringify(profile, null, 2)}\n`),
    byteToToken: { tokenizerRevision: "f8027fd0eaeea54caa13c31d31b9fdc459c38b49", tokenizerSha256: "sha256:9ca9acddb6525a194ec8ac7a87f24fbba7232a9a15ffa1af0c1224fcd888e47c", encoding: "graphlm tokenize --ordinary", span: "bytes", interval: "overlap", flags: "partial" },
    repositories, families, sources, cloneClusters, splits: counts as Record<typeof splits[number], { families: number; repositories: number; sources: number }>,
    exclusions: { hiddenTest: 0, laterFix: 0, completionSuffix: 0, outsideAllowlist: 0, grammarRejected: 0 },
    checks: { crossSplitFamilies: 0, crossSplitCloneClusters: 0, forbiddenVisibleBlobs: 0, sourceCanaryHits: 0, canariesScanned: 0 } };
}

export function withTrainPrefix(root: string, plan: ReturnType<typeof pilotRepos>, prefix: Buffer) {
  const doc = structuredClone(plan), original = doc.sources[0]!;
  const prefixRow = { ...original, view: "prefix", gitBlob: undefined, rawSha256: undefined, byteRange: [0, prefix.length], sliceSha256: sha(prefix) };
  doc.sources[0] = prefixRow as unknown as typeof original;
  doc.exclusions.completionSuffix = 1;
  const prefixPath = join(root, original.artifact);
  mkdirSync(join(prefixPath, ".."), { recursive: true });
  writeFileSync(prefixPath, prefix);
  return { doc, original, prefixPath };
}

export function openPilotPacks(root: string, ...packs: Buffer[]) {
  mkdirSync(root);
  git(root, "init", "-q", "--bare", "--object-format=sha1");
  for (const input of packs) execFileSync("git", ["index-pack", "--stdin"], { cwd: root, env: environment, input });
  return (...args: string[]) => git(root, "cat-file", ...args);
}
