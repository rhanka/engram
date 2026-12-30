import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { EventEmitter } from "node:events";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as lockApi from "../src/rebuild-lock.js";
import * as guard from "../src/hook-rebuild-guard.js";
import { acquireRebuildLock, watch } from "../src/watch.js";

const watcher = vi.hoisted(() => vi.fn());
vi.mock("chokidar", () => ({ watch: watcher }));

const tempDirs: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("watch rebuild lock", () => {
  it("rejects a concurrent holder and can be reacquired after release", () => {
    const dir = mkdtempSync(join(process.cwd(), ".watch-rebuild-lock-"));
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

  it.each(["lock helper", "memory reader"])("skips a batch when the %s throws", async (guardName) => {
    const dir = mkdtempSync(join(process.cwd(), ".watch-rebuild-lock-"));
    tempDirs.push(dir);
    const events = new EventEmitter();
    watcher.mockReturnValue(events);
    const signalHandlers = new Map(["SIGINT", "SIGTERM"].map((name) => [name, process.listeners(name)]));
    const release = vi.fn();
    const fail = () => { throw new Error(`${guardName} unavailable\ninternal detail`); };
    vi.spyOn(lockApi, "acquireSharedRebuildLock").mockImplementation(
      guardName === "lock helper" ? fail : () => ({ release, trackWorker: vi.fn() }),
    );
    const interval = vi.spyOn(globalThis, "setInterval").mockImplementation(() => 0 as unknown as NodeJS.Timeout);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      await watch(dir, 0);
      events.emit("all", "change", join(dir, "source.ts"));
      const [tick] = interval.mock.calls[0]!;
      const readMemory = guardName === "memory reader"
        ? vi.spyOn(guard, "checkAutomaticRebuildMemory").mockImplementation(fail)
        : undefined;
      await expect(tick()).resolves.toBeUndefined();
      expect(existsSync(join(dir, ".engram", "needs_update"))).toBe(true);
      expect(log.mock.calls.flat().filter((line) => line.includes("unavailable"))).toEqual([
        `[engram watch] Rebuild skipped: ${guardName} unavailable`,
      ]);
      if (readMemory) {
        expect(readMemory).toHaveBeenCalledOnce();
        expect(release).toHaveBeenCalledOnce();
      }
      await tick();
      expect(log.mock.calls.flat().filter((line) => line.includes("unavailable"))).toHaveLength(1);
    } finally {
      for (const [signal, previous] of signalHandlers) {
        for (const handler of process.listeners(signal)) {
          if (!previous.includes(handler)) process.off(signal, handler);
        }
      }
    }
  });
});
