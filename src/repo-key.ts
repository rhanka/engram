import { createHash } from "node:crypto";
import { basename, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { githubRepoFromGitRemote, parseGitRemote } from "./git-remote.js";

export interface RepoKeyRunner {
  run(command: string, args: string[], cwd: string): string;
}

const defaultRepoKeyRunner: RepoKeyRunner = {
  run(command: string, args: string[], cwd: string): string {
    try {
      return execFileSync(command, args, {
        cwd,
        encoding: "utf-8",
        maxBuffer: 64 * 1024 * 1024,
        stdio: ["ignore", "pipe", "pipe"],
      }).trim();
    } catch (err) {
      const maybe = err as { status?: number; stdout?: string | Buffer };
      if (maybe.status === 0 && maybe.stdout !== undefined) {
        return String(maybe.stdout).trim();
      }
      throw err;
    }
  },
};

/**
 * Derive a stable, unique key for a repository.
 *
 * Resolution order:
 *  1. GitHub remote   → `repo:github.com/<owner>/<name>`
 *  2. Non-GitHub remote → `repo:<host>/<path-normalised>`
 *  3. No remote       → `repo:local/<basename>@<8-hex-sha256-of-resolved-path>`
 *
 * The `runner` parameter is injectable for testing (avoids real git calls).
 */
export function repoKey(
  repoRoot: string,
  runner: RepoKeyRunner = defaultRepoKeyRunner,
): string {
  const absRoot = resolve(repoRoot);

  let remoteUrl: string | undefined;
  try {
    remoteUrl = runner.run("git", ["remote", "get-url", "origin"], absRoot);
  } catch {
    // no remote — fall through to local fallback
  }

  const remote = remoteUrl ? parseGitRemote(remoteUrl) : undefined;
  if (remote) {
    const github = githubRepoFromGitRemote(remote);
    if (github) return `repo:github.com/${github}`;

    const path = remote.pathname.replace(/^\/+|\/+$/g, "").replace(/\.git$/i, "");
    const normalizedPath = remote.protocol === "scp" ? path.replace(/:/g, "/") : path;
    if (remote.host && normalizedPath) return `repo:${remote.host}/${normalizedPath}`;
  }

  // No remote or unparseable URL — deterministic local fallback
  const name = basename(absRoot);
  const hash = createHash("sha256").update(absRoot).digest("hex").slice(0, 8);
  return `repo:local/${name}@${hash}`;
}

/** Stable identifier for a commit in the context of a repo key. */
export function commitId(repoKeyStr: string, sha: string): string {
  return `commit:${repoKeyStr}@${sha}`;
}

/** Stable identifier for a branch in the context of a repo key. */
export function branchId(repoKeyStr: string, name: string): string {
  return `branch:${repoKeyStr}#${name}`;
}

/** Stable identifier for a pull request in the context of a repo key. */
export function prId(repoKeyStr: string, n: number): string {
  return `pr:${repoKeyStr}#${n}`;
}
