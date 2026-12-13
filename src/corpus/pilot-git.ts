import { execFileSync } from "node:child_process";
import { lstatSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { gitObjectId } from "./pilot-objects.js";
import { refuse, sha, type PilotRepository } from "./pilot-plan.js";

function git(dir: string, ...args: string[]): Buffer {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")));
  return execFileSync("git", ["--no-replace-objects", "--literal-pathspecs", ...args], {
    cwd: dir, env: { ...env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_NO_LAZY_FETCH: "1", GIT_ALLOW_PROTOCOL: "" },
    maxBuffer: 32 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"],
  });
}
function text(dir: string, ...args: string[]) { return git(dir, ...args).toString("utf8").trimEnd(); }
type GitCause = "repo" | "uri" | "commit" | "tree" | "blob" | "notice";
function check<T>(cause: GitCause, ref: string, detail: string, fn: () => T): T {
  try { return fn(); } catch { return refuse(cause, ref, detail); }
}
export function sourcePath(path: string, ref: string): void {
  if (!/^[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*$/.test(path) || path.split("/").some((part) => [".", "..", ".git"].includes(part.toLowerCase())))
    refuse("path", ref, `${path} is not a safe repository-relative path`);
}
export function openPilotRepository(inputDir: string, repo: PilotRepository): string {
  const ref = repo.id, dir = resolve(inputDir, ref);
  check("repo", ref, `clone missing or invalid at ${dir}`, () => {
    if (!lstatSync(dir).isDirectory() || text(dir, "rev-parse", "--show-toplevel") !== realpathSync(dir)) throw new Error("not a clone root");
  });
  const remote = check("uri", ref, `missing origin URI ${repo.uri}`, () => text(dir, "config", "--local", "--get-all", "remote.origin.url"));
  if (remote !== repo.uri) refuse("uri", ref, `origin URI differs from ${repo.uri}`);
  const commit = check("commit", ref, `missing commit ${repo.commit}`, () => git(dir, "cat-file", "commit", repo.commit));
  if (gitObjectId("commit", commit) !== repo.commit) refuse("commit", ref, `${repo.commit} has invalid commit bytes`);
  const [tree, epoch] = check("commit", ref, `cannot resolve commit ${repo.commit}`, () =>
    text(dir, "show", "-s", "--format=%T%n%ct", repo.commit, "--").split("\n"));
  if (tree !== repo.tree) refuse("tree", ref, `declared tree ${repo.tree} differs from ${tree}`);
  const treeBytes = check("tree", ref, `missing tree ${repo.tree}`, () => git(dir, "cat-file", "tree", repo.tree));
  if (gitObjectId("tree", treeBytes) !== repo.tree) refuse("tree", ref, `${repo.tree} has invalid tree bytes`);
  if (Number(epoch) * 1000 !== Date.parse(repo.committedAt)) refuse("commit", ref, `${repo.commit} does not match committedAt`);
  return dir;
}
function pilotTreeEntry(dir: string, repo: PilotRepository, ref: string, path: string): string {
  sourcePath(path, ref);
  return check("tree", ref, `cannot read tree ${repo.tree} at ${path}`, () => git(dir, "ls-tree", "-z", repo.tree, "--", path).toString("utf8"));
}
export function pilotBlob(dir: string, repo: PilotRepository, ref: string, path: string, expectedOid: string | undefined, cause: "blob" | "notice"): Buffer {
  const [, oid, entryPath] = /^100(?:644|755) blob ([0-9a-f]{40})\t([^\0]+)\0$/.exec(pilotTreeEntry(dir, repo, ref, path)) ?? [];
  if (!oid || entryPath !== path || (expectedOid !== undefined && oid !== expectedOid))
    refuse(cause, ref, `regular blob ${expectedOid ?? "for prefix"} is missing at ${path} in tree ${repo.tree}`);
  const bytes = check(cause, ref, `missing blob ${oid}`, () => git(dir, "cat-file", "blob", oid));
  if (gitObjectId("blob", bytes) !== oid) refuse(cause, ref, `blob ${oid} has invalid object bytes`);
  return bytes;
}
export function pilotNotices(dir: string, repo: PilotRepository): { artifact: string; bytes: Buffer }[] {
  if (repo.notices.length === 0) refuse("notice", repo.id, "missing applicable notice");
  const paths = new Set<string>();
  return repo.notices.map((notice) => {
    if (notice.artifact !== join("notices", repo.id, notice.path) || paths.has(notice.artifact))
      refuse("notice", repo.id, `invalid or repeated notice artifact ${notice.artifact}`);
    paths.add(notice.artifact);
    const bytes = pilotBlob(dir, repo, repo.id, notice.path, notice.gitBlob, "notice");
    if (sha(bytes) !== notice.sha256) refuse("notice", repo.id, `notice digest differs at ${notice.path}`);
    return { artifact: notice.artifact, bytes };
  });
}
