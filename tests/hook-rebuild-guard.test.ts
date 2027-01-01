import { execFileSync } from "node:child_process";
import { EventEmitter, once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Graph from "graphology";
import { persistGraphWithCitations } from "../src/export.js";
import { scanPortableEngramArtifacts } from "../src/portable-artifacts.js";
import { resolveGitContext } from "../src/git.js";
import { acquireSharedRebuildLock, rebuildLockStateDir } from "../src/rebuild-lock.js";
import { acquireRebuildLock } from "../src/watch.js";
import * as cli from "../src/cli.js";
import {
  availableMemoryMb,
  checkAutomaticRebuildMemory,
  hookRebuildHeapArg,
  launchHookRebuild,
  runHookRebuild,
} from "../src/hook-rebuild-guard.js";

describe("hook rebuild guards", () => {
  let root: string;
  let state: string;

  function git(...args: string[]): string {
    return execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
  }

  function commitFixture(): string {
    git("init", "--quiet");
    git("-c", "core.hooksPath=.fixture-no-hooks", "-c", "user.name=Fixture",
      "-c", "user.email=fixture@example.invalid", "commit", "--quiet", "--allow-empty", "-m", "fixture");
    return git("rev-parse", "HEAD");
  }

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

  it("ignores a stale legacy claim even when its PID has been reused by this invocation", () => {
    writeFileSync(join(state, `hook-rebuild.${process.pid}.lock`), "");
    writeFileSync(join(state, ".rebuild.lock"), `${process.pid}\n`);
    const lock = acquireSharedRebuildLock(state);
    try {
      expect(lock).toBeDefined();
    } finally {
      lock?.release();
    }
  });

  it("keeps the worker lock live after losing the supervisor's lock reference", async () => {
    const module = `export async function rebuildHookGraph() {
      console.log("worker started");
      await new Promise(resolve => setTimeout(resolve, 10000));
      return false;
    }`;
    const supervisor = acquireSharedRebuildLock(state)!;
    const child = launchHookRebuild(
      `data:text/javascript,${encodeURIComponent(module)}`,
      root, { mode: "auto", source: "default-auto" }, state, "--max-old-space-size=128", supervisor,
    );
    const closed = new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("close", resolve);
    });
    try {
      const started = await Promise.race([
        once(child.stdout, "data").then(([data]) => data.toString()),
        closed.then(() => { throw new Error("worker exited before starting"); }),
      ]);
      expect(started).toContain("worker started");
      supervisor.release();
      const contender = acquireSharedRebuildLock(state);
      try {
        expect(contender).toBeUndefined();
      } finally {
        contender?.release();
      }
    } finally {
      supervisor.release();
      child.kill("SIGKILL");
      await closed;
    }
    const next = acquireSharedRebuildLock(state);
    try {
      expect(next).toBeDefined();
    } finally {
      next?.release();
    }
  });

  it.skipIf(process.platform === "win32")("passes no lock descriptor to the worker", async () => {
    const module = `import { fstatSync } from "node:fs";
      export function rebuildHookGraph() {
        try { return !fstatSync(4).isFile(); } catch (error) {
          return error.code === "EBADF";
        }
      }`;
    const lock = acquireSharedRebuildLock(state)!;
    try {
      const child = launchHookRebuild(
        `data:text/javascript,${encodeURIComponent(module)}`,
        root, { mode: "auto", source: "default-auto" }, state, "--max-old-space-size=128", lock,
      );
      expect(await once(child, "close")).toEqual([0, null]);
    } finally {
      lock.release();
    }
  });

  it("shares the hook lock with watch", async () => {
    git("init", "--quiet");
    const watchLock = acquireRebuildLock(root);
    try {
      expect(watchLock).toBeDefined();
      const launch = vi.fn(() => { throw new Error("unexpected worker"); });
      await runHookRebuild(root, true, launch, {
        lockStateDir: rebuildLockStateDir(root), freeMb: () => 4096, report: vi.fn(),
      });
      expect(launch).not.toHaveBeenCalled();
    } finally {
      watchLock?.release();
    }
  });

  it("marks a linked worktree stale when it has no state directory yet", async () => {
    commitFixture();
    const linked = join(root, "linked");
    git("-c", "core.hooksPath=.fixture-no-hooks", "worktree", "add", "--quiet", "--detach", linked);
    const lockStateDir = rebuildLockStateDir(linked, resolveGitContext(linked));
    expect(lockStateDir).toBe(rebuildLockStateDir(root));
    expect(existsSync(join(linked, ".engram"))).toBe(false);
    await runHookRebuild(linked, true, vi.fn(), { lockStateDir, freeMb: () => 1, report: vi.fn() });
    expect(existsSync(join(linked, ".engram", "needs_update"))).toBe(true);
  });

  it("keeps built_from_commit when exporting to the staging directory", () => {
    const head = commitFixture();
    const stage = mkdtempSync(join(state, ".hook-rebuild-"));
    const destination = join(stage, "graph.json");
    // Exercise the serializer only. No source extraction or graph rebuild.
    expect(persistGraphWithCitations(new Graph(), new Map(), destination, { freshnessRoot: root })).toBe(true);
    expect(JSON.parse(readFileSync(destination, "utf8")).graph.built_from_commit).toBe(head);
  });

  it("preserves community labels with freshnessRoot as the only export option", () => {
    const graph = new Graph();
    graph.setAttribute("community_labels", { 0: "Curated" });
    const destination = join(state, "graph.json");
    expect(persistGraphWithCitations(graph, new Map(), destination, { freshnessRoot: root })).toBe(true);
    expect(JSON.parse(readFileSync(destination, "utf8")).graph.community_labels).toEqual({ 0: "Curated" });
  });

  it("ignores unpublished staging artifacts in portable checks", () => {
    const stage = mkdtempSync(join(state, ".hook-rebuild-"));
    writeFileSync(join(stage, "graph.json"), '{"source":"/private/staged.ts"}');
    expect(scanPortableEngramArtifacts(state).ignoredLocalFiles).toContain(
      `${stage.slice(state.length + 1)}/graph.json`,
    );
  });

  it("removes abandoned staging directories after taking the lock", async () => {
    const stage = mkdtempSync(join(state, ".hook-rebuild-"));
    const unrelated = join(state, ".hook-rebuild-not-a-stage");
    mkdirSync(unrelated);
    await runHookRebuild(root, true, vi.fn(), { freeMb: () => 1, report: vi.fn() });
    expect(existsSync(stage)).toBe(false);
    expect(existsSync(unrelated)).toBe(true);
  });

  it("uses MemAvailable on Linux and identifies the reading", () => {
    const free = () => 125 * 1024 ** 2;
    const meminfo = vi.fn(() => "MemFree: 128 kB\nMemAvailable: 2097152 kB\n");
    const noCgroup = () => { throw Object.assign(new Error("no cgroup"), { code: "ENOENT" }); };
    expect(availableMemoryMb("linux", meminfo, free, noCgroup)).toMatchObject({ mb: 2048, source: "/proc/meminfo MemAvailable" });
    expect(meminfo).toHaveBeenCalledTimes(1);
    expect(() => availableMemoryMb("linux", () => { throw new Error("no procfs"); }, free, noCgroup)).toThrow("MemAvailable");
  });

  it("uses freemem on macOS", () => {
    const read = () => availableMemoryMb("darwin", undefined, () => 768 * 1024 ** 2);
    expect(checkAutomaticRebuildMemory({}, read)).toBe(
      "os.freemem() on macOS, 768 MiB available, 512 MiB required",
    );
    expect(() => checkAutomaticRebuildMemory({ ENGRAM_HOOK_REBUILD_MIN_FREE_MB: "1024" }, read))
      .toThrow("low memory (os.freemem() on macOS, 768 MiB available, 1024 MiB required)");
  });

  it("caps Linux available memory at the tightest cgroup v2 ancestor", () => {
    const files: Record<string, string> = {
      "/proc/self/cgroup": "0::/slice/scope\n",
      "/proc/self/mountinfo": "5 1 0:12 / /sys/fs/cgroup rw - cgroup2 cgroup rw\n",
      "/sys/fs/cgroup/slice/scope/memory.max": "max\n",
      "/sys/fs/cgroup/slice/memory.max": "2147483648\n",
      "/sys/fs/cgroup/slice/memory.current": "1610612736\n",
      "/sys/fs/cgroup/slice/memory.stat": "inactive_file 536870912\nslab_reclaimable 268435456\nanon 42\n",
    };
    const read = (path: string) => {
      if (path in files) return files[path]!;
      throw Object.assign(new Error(path), { code: "ENOENT" });
    };
    expect(availableMemoryMb("linux", () => "MemAvailable: 8388608 kB\n", () => 0, read)).toMatchObject({
      mb: 1280, source: "Linux cgroup v2",
    });
  });

  it.each(["unreadable", "v1", "hybrid"])("falls back to MemAvailable when the v2 memory controller is %s", (kind) => {
    const read = (path: string) => {
      if (path === "/proc/self/cgroup") {
        if (kind === "v1") return "5:memory:/slice\n";
        if (kind === "hybrid") return "5:memory:/slice\n0::/slice\n";
        return "0::/slice\n";
      }
      if (path === "/proc/self/mountinfo") return "5 1 0:12 / /sys/fs/cgroup rw - cgroup2 cgroup rw\n";
      if (path.endsWith("/memory.max")) return "2147483648";
      if (kind !== "unreadable") {
        if (path.endsWith("/memory.current")) return "1073741824";
        if (path.endsWith("/memory.stat")) return "inactive_file 0\nslab_reclaimable 0\n";
      }
      throw Object.assign(new Error(path), { code: "EACCES" });
    };
    expect(availableMemoryMb("linux", () => "MemAvailable: 8388608 kB\n", () => 0, read)).toMatchObject({
      mb: 8192, source: "/proc/meminfo MemAvailable",
    });
  });

  it("skips an unavailable memory reading with one portable diagnostic", async () => {
    const report = vi.fn();
    const launch = vi.fn();
    await runHookRebuild(root, true, launch, { freeMb: () => undefined, report });
    expect(launch).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("memory reading unavailable"));
    expect(existsSync(join(state, "needs_update"))).toBe(true);
  });

  it("skips project dotenv for the LLM-free hook command", () => {
    expect(cli.shouldLoadProjectDotEnv("hook-rebuild", false)).toBe(false);
    expect(cli.shouldLoadProjectDotEnv("analyze", false)).toBe(true);
  });

  it("uses a bounded heap by default and accepts positive MB overrides", () => {
    expect(hookRebuildHeapArg({})).toBe("--max-old-space-size=1024");
    expect(hookRebuildHeapArg({ ENGRAM_HOOK_REBUILD_MAX_MB: "512" })).toBe("--max-old-space-size=512");
    expect(hookRebuildHeapArg({ ENGRAM_HOOK_REBUILD_MAX_MB: "-1" })).toBe("--max-old-space-size=1024");
  });

  it.each(["NODE_OPTIONS", "node_options"])("applies the requested heap despite inherited %s", async (key) => {
    const requestedHeapMb = 128;
    const heapArg = `--max-old-space-size=${requestedHeapMb}`;
    const v8Import = `import { getHeapStatistics } from "node:v8";`;
    // Measure the V8 overhead for this Node binary with the same old-space cap.
    const referenceLimit = Number(execFileSync(process.execPath, [
      heapArg, "--input-type=module", "--eval",
      `${v8Import} console.log(getHeapStatistics().heap_size_limit);`,
    ], { cwd: root, env: { ...process.env, NODE_OPTIONS: "" }, encoding: "utf8" }));

    vi.stubEnv("NODE_OPTIONS", undefined);
    vi.stubEnv(key, "--max-old-space-size=4096 --require=missing-test-preload");
    const module = `${v8Import}
      export function rebuildHookGraph() {
        console.log(JSON.stringify({
          execArgv: process.execArgv,
          nodeOptions: Object.keys(process.env).filter(key => /^node_options$/i.test(key)),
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
    expect(nodeOptions).toEqual([]);
    expect(heapLimit).toBeGreaterThanOrEqual(requestedHeapMb * 1024 ** 2);
    expect(heapLimit).toBeLessThanOrEqual(referenceLimit);
  });

  it("reports contention without starting a second worker", async () => {
    const lock = acquireSharedRebuildLock(state);
    try {
      const launch = vi.fn();
      const report = vi.fn();
      await runHookRebuild(root, true, launch, { freeMb: () => 4096, report });
      expect(launch).not.toHaveBeenCalled();
      expect(report).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("already running"));
      expect(existsSync(join(state, "needs_update"))).toBe(true);
    } finally {
      lock?.release();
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

  it("keeps the default memory floor for whitespace-only overrides", async () => {
    const launch = vi.fn(() => { throw new Error("unexpected worker"); });
    await runHookRebuild(root, true, launch, {
      freeMb: () => 1000, report: vi.fn(), env: { ENGRAM_HOOK_REBUILD_MIN_FREE_MB: "   " },
    });
    expect(launch).not.toHaveBeenCalled();
  });

  it("tells a worker that wrote no graph from a skipped rebuild", async () => {
    const refusal = "Refusing to overwrite graph.json because the new graph is smaller. If expected, run engram update --force.";
    const launch = vi.fn(() => {
      const child = Object.assign(new EventEmitter(), {
        stdout: new PassThrough(), stderr: new PassThrough(), kill: vi.fn(() => true),
      });
      setImmediate(() => {
        child.stderr.write(`semantic_cleanup: dropped 1 stale node\n${refusal}\n\n`);
        child.emit("close", 1, null);
      });
      return child;
    });
    const report = vi.fn();
    expect(await runHookRebuild(root, true, launch, { freeMb: () => 4096, report })).toBe(false);
    expect(launch).toHaveBeenCalledOnce();
    expect(report).toHaveBeenCalledExactlyOnceWith(`[engram hook] Rebuild failed: ${refusal}`);
    expect(readFileSync(join(state, "graph.json"), "utf8")).toBe("previous graph");
    expect(existsSync(join(state, "needs_update"))).toBe(true);
    expect(await runHookRebuild(root, true, launch, { freeMb: () => 1, report })).toBe(true);
    expect(launch).toHaveBeenCalledOnce();
  });

  it("skips a worker killed by a signal before the memory poll", async () => {
    const child = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(), stderr: new PassThrough(), kill: vi.fn(),
    });
    const report = vi.fn();
    const pending = runHookRebuild(root, true, (stage) => {
      writeFileSync(join(stage, "graph.json"), "staged graph");
      return child;
    }, { freeMb: () => 4096, report });
    child.emit("close", null, "SIGKILL");
    expect(await pending).toBe(true);
    expect(report).toHaveBeenCalledExactlyOnceWith("[engram hook] Rebuild skipped: worker terminated by signal SIGKILL");
    expect(readFileSync(join(state, "graph.json"), "utf8")).toBe("previous graph");
    expect(existsSync(join(state, "needs_update"))).toBe(true);
  });

  it.each(["memory reading failed", "timed out"])("aborts a worker when %s", async (reason) => {
    vi.useFakeTimers();
    const child = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(), stderr: new PassThrough(), kill: vi.fn(() => true),
    });
    const report = vi.fn();
    const freeMb = vi.fn(() => 4096);
    const pending = runHookRebuild(root, true, () => child, { freeMb, report, timeoutMs: 1500 });
    try {
      if (reason === "memory reading failed") freeMb.mockImplementation(() => { throw new Error(reason); });
      await vi.advanceTimersByTimeAsync(1500);
      expect(child.kill).toHaveBeenCalledWith("SIGKILL");
    } finally {
      child.emit("exit", null, "SIGKILL");
      child.emit("close", null, "SIGKILL");
      await pending;
    }
    expect(report).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(reason));
    expect(existsSync(join(state, "needs_update"))).toBe(true);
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
    expect(launch).toHaveBeenCalledWith(expect.any(String), "--max-old-space-size=1024", expect.any(Object));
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

  it("does not publish staged output when HEAD changes while the worker runs", async () => {
    commitFixture();
    const child = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(), stderr: new PassThrough(), kill: vi.fn(),
    });
    const report = vi.fn();
    const pending = runHookRebuild(root, true, (stage) => {
      writeFileSync(join(stage, "graph.json"), "new graph");
      return child;
    }, { freeMb: () => 4096, report });
    commitFixture();
    child.emit("close", 0);
    await pending;
    expect(report).toHaveBeenCalledWith(expect.stringContaining("HEAD changed"));
    expect(readFileSync(join(state, "graph.json"), "utf8")).toBe("previous graph");
    expect(existsSync(join(state, "needs_update"))).toBe(true);
  });
});
