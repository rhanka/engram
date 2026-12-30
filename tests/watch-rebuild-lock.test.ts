import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { acquireRebuildLock } from "../src/watch.js";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("watch rebuild lock", () => {
  it("rejects a concurrent holder and can be reacquired after release", () => {
    const dir = mkdtempSync(join(tmpdir(), "engram-rebuild-lock-"));
    tempDirs.push(dir);
    execFileSync("git", ["init", "--quiet", dir]);

    const lock = acquireRebuildLock(dir);
    try {
      expect(lock).toBeDefined();
      expect(acquireRebuildLock(dir)).toBeUndefined();
    } finally {
      lock?.release();
    }

    const next = acquireRebuildLock(dir);
    try {
      expect(next).toBeDefined();
    } finally {
      next?.release();
    }
  });
});
