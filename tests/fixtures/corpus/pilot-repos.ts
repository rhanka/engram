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
const environment = {
  PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "Corpus fixture", GIT_COMMITTER_NAME: "Corpus fixture",
  GIT_AUTHOR_EMAIL: "corpus@example.invalid", GIT_COMMITTER_EMAIL: "corpus@example.invalid",
  GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at,
};
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, env: environment, encoding: "utf8" }).trim();

export function pilotRepos(root: string) {
  const notice = "Fixture sources for offline conformance.\n";
  const repositories = [], families = [], sources = [], cloneClusters = [];
  for (const split of ["train", "dev", "test"] as const) {
    const id = `fixture-${split}`, cwd = join(root, id), uri = `fixture:${id}`;
    const path = split === "dev" ? "main.rs" : "main.ts";
    const content = split === "dev" ? "fn blue() {}\nfn entry() { blue(); }\n"
      : `function ${split}Blue() {}\nfunction entry() { ${split}Blue(); }\n`;
    mkdirSync(cwd);
    git(cwd, "init", "-q");
    git(cwd, "remote", "add", "origin", uri);
    writeFileSync(join(cwd, path), content);
    writeFileSync(join(cwd, "NOTICE"), notice);
    git(cwd, "add", "--", path, "NOTICE");
    git(cwd, "commit", "-qm", id);
    const commit = git(cwd, "rev-parse", "HEAD"), tree = git(cwd, "rev-parse", "HEAD^{tree}");
    const gitBlob = git(cwd, "rev-parse", `HEAD:${path}`);
    const noticeBlob = git(cwd, "rev-parse", "HEAD:NOTICE");
    repositories.push({ id, uri, commit, tree, committedAt: at, cutoff, split, family: id, license: "fixture-only", permittedUse: "rehearsal",
      notices: [{ path: "NOTICE", gitBlob: noticeBlob, sha256: sha(notice), artifact: `notices/${id}/NOTICE` }], lineage: [] });
    families.push({ id, split, repositories: [id] });
    const sourceId = `${id}/${path}`;
    const artifact = `features/${split}/${sourceId}`;
    sources.push({ id: sourceId, repository: id, split, family: id, path, gitBlob, rawSha256: sha(content), sliceSha256: sha(content),
      artifact, language: split === "dev" ? "rust" : "typescript", byteRange: [0, Buffer.byteLength(content)], view: "base", cloneCluster: sourceId });
    cloneClusters.push({ id: sourceId, sources: [sourceId], matches: [] });
    writeFileSync(join(cwd, path), "worktree mutation must be ignored\n");
  }
  const profile = { cloneAlgorithm: "exact-blob-normalized-ast-token-v1", cloneLimitations: "fixture", minDeclarationTokens: 40,
    grammars: { typescript: `sha256:${grammar.typescript.sha256}`, rust: `sha256:${grammar.rust.sha256}` },
    grammarLockSha256: sha("lock"), parserAdapterSha256: sha("adapter"), plannerSha256: sha("planner"),
    schemaSha256: sha(readFileSync(SCHEMA)), extractionProducer: null };
  const count = { families: 1, repositories: 1, sources: 1 };
  return { schema: "graphlm_source_plan_v1", cutoffs: { train: cutoff, dev: cutoff, test: cutoff }, profile,
    profileSha256: sha(`${JSON.stringify(profile, null, 2)}\n`),
    byteToToken: { tokenizerRevision: "f8027fd0eaeea54caa13c31d31b9fdc459c38b49", tokenizerSha256: "sha256:9ca9acddb6525a194ec8ac7a87f24fbba7232a9a15ffa1af0c1224fcd888e47c", encoding: "graphlm tokenize --ordinary", span: "bytes", interval: "overlap", flags: "partial" },
    repositories, families, sources, cloneClusters, splits: { train: { ...count }, dev: { ...count }, test: { ...count } },
    exclusions: { hiddenTest: 0, laterFix: 0, completionSuffix: 0, outsideAllowlist: 0, grammarRejected: 0 },
    checks: { crossSplitFamilies: 0, crossSplitCloneClusters: 0, forbiddenVisibleBlobs: 0, sourceCanaryHits: 0, canariesScanned: 0 } };
}
