import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import os, { tmpdir } from "node:os";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultCloneDestination, cloneRepo } from "../src/repo-clone.js";
import { execGit } from "../src/git.js";

const cleanupDirs: string[] = [];

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  cleanupDirs.push(dir);
  return dir;
}

afterEach(() => {
  vi.restoreAllMocks();
  while (cleanupDirs.length > 0) {
    rmSync(cleanupDirs.pop()!, { recursive: true, force: true });
  }
});

function initRepo(dir: string): void {
  execGit(dir, ["init", "-q"]);
  execGit(dir, ["config", "user.email", "engram@example.test"]);
  execGit(dir, ["config", "user.name", "Engram Test"]);
}

describe("repo clone helpers", () => {
  it("computes the default GitHub clone destination under ~/.engram/repos", () => {
    const cacheRoot = tempDir("engram-clone-cache-");
    const destination = defaultCloneDestination("https://github.com/acme/alpha", cacheRoot);
    expect(destination).toBe(join(cacheRoot, "acme", "alpha"));
    const credentialedUrl = "https://bot:FAKE-TOKEN@github.com/acme/alpha.git?token=FAKE-QUERY";
    expect(defaultCloneDestination(credentialedUrl, cacheRoot)).toBe(destination);
    for (const mark of ["#", "?"]) {
      expect(defaultCloneDestination(`https://FAKE-TOKEN${mark}x@github.com/acme/alpha.git`, cacheRoot))
        .toMatch(/[\\/]external[\\/][a-f0-9]{64}$/);
    }
  });

  it("clones a local repository into an explicit destination", () => {
    const source = tempDir("engram-clone-source-");
    initRepo(source);
    writeFileSync(join(source, "README.md"), "# hello\n", "utf-8");
    execGit(source, ["add", "README.md"]);
    execGit(source, ["commit", "-q", "-m", "init"]);

    const destination = join(tempDir("engram-clone-dest-"), "cloned");
    const result = cloneRepo({ url: source, outDir: destination });

    expect(result.path).toBe(destination);
    expect(result.repo).toBe(basename(source));
    expect(existsSync(join(destination, ".git"))).toBe(true);
    expect(readFileSync(join(destination, "README.md"), "utf-8")).toContain("hello");
  });

  it("reuses an existing clone and pulls the latest commit", () => {
    const source = tempDir("engram-clone-reuse-source-");
    initRepo(source);
    writeFileSync(join(source, "README.md"), "# hello\n", "utf-8");
    execGit(source, ["add", "README.md"]);
    execGit(source, ["commit", "-q", "-m", "init"]);

    const destination = join(tempDir("engram-clone-reuse-dest-"), "cloned");
    cloneRepo({ url: source, outDir: destination });

    writeFileSync(join(source, "CHANGELOG.md"), "v2\n", "utf-8");
    execGit(source, ["add", "CHANGELOG.md"]);
    execGit(source, ["commit", "-q", "-m", "update"]);

    const result = cloneRepo({ url: source, outDir: destination });

    expect(result.reused).toBe(true);
    expect(readFileSync(join(destination, "CHANGELOG.md"), "utf-8")).toContain("v2");
  });

  it("reuses the default clone", () => {
    const source = tempDir("engram-clone-source-");
    initRepo(source);
    writeFileSync(join(source, "README.md"), "# hello\n");
    execGit(source, ["add", "README.md"]);
    execGit(source, ["commit", "-q", "-m", "init"]);

    const home = tempDir("engram-clone-home-");
    vi.spyOn(os, "homedir").mockReturnValue(home);
    expect(cloneRepo({ url: source }).reused).toBe(false);
    const result = cloneRepo({ url: source });
    expect(result.reused).toBe(true);
    expect(result.path).toBe(join(home, ".engram", "repos", "external", basename(source)));
  });

  it("keeps an opaque remote out of the destination, logs, result and saved origin", () => {
    const source = join(tempDir("engram-clone-source-"), "FAKE-TOKEN@example.test");
    mkdirSync(source);
    initRepo(source);
    writeFileSync(join(source, "README.md"), "# hello\n");
    execGit(source, ["add", "README.md"]);
    execGit(source, ["commit", "-q", "-m", "init"]);
    const cacheRoot = tempDir("engram-clone-cache-");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    const result = cloneRepo({ url: source, cacheRoot });
    expect(result.path).toBe(defaultCloneDestination(source, cacheRoot));
    expect(result.repo).toMatch(/^[a-f0-9]{64}$/);
    expect(execGit(result.path, ["config", "--get", "remote.origin.url"])).toBe(result.remote);
    expect(JSON.stringify({ result, logs: log.mock.calls })).not.toContain("FAKE-TOKEN");
    expect(cloneRepo({ url: source, cacheRoot }).reused).toBe(true);
  });

  it("redacts credentials from failed clone diagnostics", () => {
    const source = join(tempDir("engram-clone-source-"), "FAKE-TOKEN@example.test");
    const cacheRoot = tempDir("engram-clone-cache-");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(() => cloneRepo({ url: source, cacheRoot })).toThrow(/^git clone failed \(/);
    expect(JSON.stringify(log.mock.calls)).not.toContain("FAKE-TOKEN");
  });

  it("uses the same destination for SCP remotes with query or fragment credentials", () => {
    const cacheRoot = tempDir("engram-clone-cache-");
    expect(defaultCloneDestination("git@github.com:acme/alpha.git?token=FAKE-TOKEN#FAKE-FRAG", cacheRoot))
      .toBe(join(cacheRoot, "acme", "alpha"));
  });
});
