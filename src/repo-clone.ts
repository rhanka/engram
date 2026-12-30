import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, statSync } from "node:fs";
import os from "node:os";
import { basename, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { githubRepoFromGitRemote, parseGitRemote } from "./git-remote.js";

export interface CloneRepoOptions {
  url: string;
  branch?: string;
  outDir?: string;
  cacheRoot?: string;
}

export interface CloneRepoResult {
  path: string;
  remote: string;
  reused: boolean;
  owner?: string;
  repo: string;
}

function execGit(args: string[]): string {
  try {
    return execFileSync("git", args, {
      encoding: "utf-8",
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  } catch (error) {
    // Git errors can include the authenticated command line or remote URL.
    const { status, code } = error as { status?: number; code?: string };
    const command = args[0] === "-C" ? args[2] : args[0];
    throw new Error(`git ${command} failed (${status ?? code ?? "unknown error"})`);
  }
}

function cloneRemoteInfo(url: string): Pick<CloneRepoResult, "remote" | "owner" | "repo"> {
  const trimmed = url.trim();
  const parsed = isAbsolute(trimmed) ? undefined : parseGitRemote(trimmed);
  if (!parsed) {
    if (!/^[^/\\]*:/.test(trimmed) || isAbsolute(trimmed)) {
      return { remote: trimmed, repo: basename(trimmed).replace(/\.git$/i, "") || "repo" };
    }
    return { remote: "[remote]", repo: "repo" };
  }

  const github = githubRepoFromGitRemote(parsed)?.split("/");
  if (github) {
    const [owner, repo] = github;
    if (owner && repo) return { remote: parsed.safeUrl, owner, repo };
  }
  let pathname = parsed.pathname;
  if (parsed.protocol === "file:") {
    try {
      pathname = fileURLToPath(parsed.safeUrl);
    } catch {
      // Non-local file URLs still have a pathname for naming the clone.
    }
  }
  return { remote: parsed.safeUrl, repo: basename(pathname).replace(/\.git$/i, "") || "repo" };
}

export function defaultCloneDestination(url: string, cacheRoot: string = join(os.homedir(), ".engram", "repos")): string {
  const { owner, repo } = cloneRemoteInfo(url);
  return resolve(cacheRoot, owner ?? "external", repo);
}

export function cloneRepo(options: CloneRepoOptions): CloneRepoResult {
  const info = cloneRemoteInfo(options.url);
  const remote = options.url.trim();
  const destination = resolve(options.outDir ?? defaultCloneDestination(options.url, options.cacheRoot));

  if (existsSync(destination)) {
    if (!statSync(destination).isDirectory()) {
      throw new Error(`clone destination exists and is not a directory: ${destination}`);
    }
    if (!existsSync(join(destination, ".git"))) {
      throw new Error(`clone destination exists but is not a git repository: ${destination}`);
    }

    console.error(`Repo already cloned at ${destination} - pulling latest...`);
    execGit(["-C", destination, "remote", "set-url", "origin", remote]);
    if (options.branch) {
      execGit(["-C", destination, "fetch", "--depth", "1", "origin", options.branch]);
      try {
        execGit(["-C", destination, "checkout", options.branch]);
      } catch {
        execGit(["-C", destination, "checkout", "-B", options.branch, "FETCH_HEAD"]);
      }
      execGit(["-C", destination, "pull", "--ff-only", "origin", options.branch]);
    } else {
      execGit(["-C", destination, "pull", "--ff-only"]);
    }
    return { ...info, path: destination, reused: true };
  }

  mkdirSync(join(destination, ".."), { recursive: true });
  console.error(`Cloning ${info.remote} -> ${destination} ...`);
  const args = ["clone", "--depth", "1"];
  if (options.branch) {
    args.push("--branch", options.branch);
  }
  args.push(remote, destination);
  execGit(args);

  return { ...info, path: destination, reused: false };
}
