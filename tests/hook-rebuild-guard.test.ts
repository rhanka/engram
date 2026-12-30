import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  acquireHookRebuildLock,
  availableMemoryMb,
  hookRebuildHeapArg,
  launchHookRebuild,
  runHookRebuild,
} from "../src/hook-rebuild-guard.js";

describe("hook rebuild guards", () => {
  let root: string;
  let state: string;

  beforeEach(() => {
    root = mkdtempSync(join(process.cwd(), ".hook-guard-test-"));
    state = join(root, ".engram");
    mkdirSync(state);
    writeFileSync(join(state, "graph.json"), "previous graph");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
    rmSync(root, { recursive: true, force: true });
  });

  it("excludes another run in the same state directory and reclaims dead PID locks", () => {
    const deadPid = 2147483647;
    const staleLock = join(state, `hook-rebuild.${deadPid}.lock`);
    writeFileSync(staleLock, "");
    const release = acquireHookRebuildLock(state, (pid) => pid === process.pid);
    expect(release).toBeTypeOf("function");
    expect(existsSync(staleLock)).toBe(false);
    expect(acquireHookRebuildLock(state)).toBeUndefined();
    release?.();
    const next = acquireHookRebuildLock(state);
    expect(next).toBeTypeOf("function");
    next?.();
  });

  it("uses MemAvailable on Linux and freemem elsewhere or when procfs is unavailable", () => {
    const free = () => 125 * 1024 ** 2;
    const meminfo = vi.fn(() => "MemFree: 128 kB\nMemAvailable: 2097152 kB\n");
    expect(availableMemoryMb("linux", meminfo, free)).toBe(2048);
    expect(availableMemoryMb("darwin", meminfo, free)).toBe(125);
    expect(meminfo).toHaveBeenCalledTimes(1);
    expect(availableMemoryMb("linux", () => { throw new Error("no procfs"); }, free)).toBe(125);
  });

  it("uses a bounded heap by default and accepts positive MB overrides", () => {
    expect(hookRebuildHeapArg({})).toBe("--max-old-space-size=1024");
    expect(hookRebuildHeapArg({ ENGRAM_HOOK_REBUILD_MAX_MB: "512" })).toBe("--max-old-space-size=512");
    expect(hookRebuildHeapArg({ ENGRAM_HOOK_REBUILD_MAX_MB: "-1" })).toBe("--max-old-space-size=1024");
  });

  it("applies the requested heap to a fresh process despite inherited Node options", async () => {
    const requestedHeapMb = 128;
    const heapArg = `--max-old-space-size=${requestedHeapMb}`;
    const v8Import = `import { getHeapStatistics } from "node:v8";`;
    // Measure the V8 overhead for this Node binary with the same old-space cap.
    const referenceLimit = Number(execFileSync(process.execPath, [
      heapArg, "--input-type=module", "--eval",
      `${v8Import} console.log(getHeapStatistics().heap_size_limit);`,
    ], { cwd: root, env: { ...process.env, NODE_OPTIONS: "" }, encoding: "utf8" }));

    vi.stubEnv("NODE_OPTIONS", "--max-old-space-size=4096 --require=missing-test-preload");
    const module = `${v8Import}
      export function rebuildHookGraph() {
        console.log(JSON.stringify({
          execArgv: process.execArgv,
          nodeOptions: process.env.NODE_OPTIONS ?? null,
          heapLimit: getHeapStatistics().heap_size_limit,
        }));
        return true;
      }`;
    const child = launchHookRebuild(
      `data:text/javascript,${encodeURIComponent(module)}`,
      root, { mode: "auto", source: "default-auto" }, state, heapArg,
    );
    let output = "";
    child.stdout.on("data", (chunk: Buffer) => { output += chunk.toString(); });
    const exit = await new Promise<number | null>((resolve, reject) => {
      child.once("error", reject);
      child.once("close", resolve);
    });
    expect(exit).toBe(0);
    const { execArgv, nodeOptions, heapLimit } = JSON.parse(output);
    expect(execArgv).toContain(heapArg);
    expect(nodeOptions).toBeNull();
    expect(heapLimit).toBeGreaterThanOrEqual(requestedHeapMb * 1024 ** 2);
    expect(heapLimit).toBeLessThanOrEqual(referenceLimit);
  });

  it("reports contention without starting a second worker", async () => {
    const release = acquireHookRebuildLock(state);
    try {
      const launch = vi.fn();
      const report = vi.fn();
      await runHookRebuild(root, true, launch, { freeMb: () => 4096, report });
      expect(launch).not.toHaveBeenCalled();
      expect(report).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("already running"));
    } finally {
      release?.();
    }
  });

  it("skips when memory is low before launch and marks the previous graph stale", async () => {
    const launch = vi.fn();
    const report = vi.fn();
    await runHookRebuild(root, true, launch, {
      freeMb: () => 3000, report, env: { ENGRAM_HOOK_REBUILD_MIN_FREE_MB: "4000" },
    });
    expect(launch).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("low memory"));
    expect(existsSync(join(state, "needs_update"))).toBe(true);
    expect(readFileSync(join(state, "graph.json"), "utf8")).toBe("previous graph");
  });

  it.each(["low memory", "heap limit"])("discards staged output on %s", async (reason) => {
    vi.useFakeTimers();
    const child = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      kill: vi.fn(() => true),
    });
    const launch = vi.fn((stage: string, _heapArg: string) => {
      writeFileSync(join(stage, "graph.json"), "staged graph");
      return child;
    });
    const freeMb = vi.fn(() => 2048);
    const report = vi.fn();
    const pending = runHookRebuild(root, true, launch, { freeMb, report });
    expect(launch).toHaveBeenCalledWith(expect.any(String), "--max-old-space-size=1024");
    if (reason === "low memory") {
      freeMb.mockReturnValue(2047);
      await vi.advanceTimersByTimeAsync(1000);
      expect(child.kill).toHaveBeenCalledWith("SIGKILL");
    } else {
      child.stderr.write("FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory\n");
    }
    child.emit("close", null, "SIGABRT");
    await pending;
    expect(report).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(reason));
    expect(existsSync(join(state, "needs_update"))).toBe(true);
    expect(readFileSync(join(state, "graph.json"), "utf8")).toBe("previous graph");
    expect(existsSync(launch.mock.calls[0]![0])).toBe(false);
  });

  it("publishes staged output and clears staleness only after success", async () => {
    const child = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(), stderr: new PassThrough(), kill: vi.fn(),
    });
    writeFileSync(join(state, "needs_update"), "1");
    writeFileSync(join(state, "manifest.json"), "previous manifest");
    const pending = runHookRebuild(root, true, (stage) => {
      expect(readFileSync(join(stage, "manifest.json"), "utf8")).toBe("previous manifest");
      writeFileSync(join(stage, "graph.json"), "new graph");
      return child;
    }, { freeMb: () => 4096, report: vi.fn() });
    expect(readFileSync(join(state, "graph.json"), "utf8")).toBe("previous graph");
    child.emit("close", 0, null);
    await pending;
    expect(readFileSync(join(state, "graph.json"), "utf8")).toBe("new graph");
    expect(existsSync(join(state, "needs_update"))).toBe(false);
  });
});
