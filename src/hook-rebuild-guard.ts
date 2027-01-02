import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync,
  renameSync, rmSync, writeFileSync,
} from "node:fs";
import { freemem } from "node:os";
import { dirname, join } from "node:path";
import { spawn, type ChildProcessByStdio } from "node:child_process";
import type { Readable } from "node:stream";
import { cgroupAvailableBytes } from "./cgroup-memory.js";
import { engramEnvNumber } from "./env.js";
import { safeGitRevParse } from "./git.js";
import { markLifecycleAnalyzed } from "./lifecycle.js";
import { resolveEngramPaths } from "./paths.js";
import { acquireSharedRebuildLock, type RebuildLock } from "./rebuild-lock.js";
import type { EngramInputScopeMode, InputScopeSource } from "./types.js";

type MemoryReading = { mb: number; source: string; defaultFloorMb?: number };

export function availableMemoryMb(
  platform = process.platform,
  readMeminfo = () => readFileSync("/proc/meminfo", "utf8"),
  freeBytes = freemem,
  readCgroup?: (path: string) => string,
): MemoryReading {
  if (platform === "darwin") {
    // Free pages alone exclude reclaimable memory on macOS.
    return { mb: freeBytes() / 1024 ** 2, source: "os.freemem() on macOS", defaultFloorMb: 512 };
  }
  if (platform === "win32") return { mb: freeBytes() / 1024 ** 2, source: "os.freemem() on Windows" };
  if (platform === "linux") {
    let cgroup = Infinity;
    try {
      cgroup = cgroupAvailableBytes(readCgroup) / 1024 ** 2;
    } catch {
      // Missing or unreadable cgroup files fall back to MemAvailable.
    }
    let host: number | undefined;
    try {
      const available = /^MemAvailable:\s+(\d+)\s+kB$/m.exec(readMeminfo());
      if (available) host = Number(available[1]) / 1024;
    } catch {
      // Procfs may be unavailable on a minimal Linux installation.
    }
    if (Number.isFinite(cgroup) && cgroup <= (host ?? Infinity)) return { mb: cgroup, source: "Linux cgroup v2" };
    if (host !== undefined) return { mb: host, source: "/proc/meminfo MemAvailable" };
    throw new Error("Available memory reading unavailable (Linux cgroup v2 and /proc/meminfo MemAvailable)");
  }
  throw new Error(`Available memory reading unavailable on ${platform}`);
}

export function checkAutomaticRebuildMemory(
  env = process.env,
  readMemory: () => MemoryReading | undefined = availableMemoryMb,
): string {
  const reading = readMemory();
  if (!reading || !Number.isFinite(reading.mb) || reading.mb < 0) {
    throw new Error("Available memory reading unavailable");
  }
  const defaultFloor = reading.defaultFloorMb ?? 2048;
  const override = engramEnvNumber("ENGRAM_HOOK_REBUILD_MIN_FREE_MB", defaultFloor, env);
  const floor = override >= 0 ? override : defaultFloor;
  const description = `${reading.source}, ${Math.floor(reading.mb)} MiB available, ${floor} MiB required`;
  if (reading.mb < floor) throw new Error(`low memory (${description})`);
  return description;
}

export function skipAutomaticRebuild(
  stateDir: string,
  caller: "hook" | "watch",
  reason: unknown,
  report = console.log,
  status: "skipped" | "failed" = "skipped",
): void {
  let markerError = "";
  try {
    mkdirSync(stateDir, { recursive: true });
    writeFileSync(join(stateDir, "needs_update"), "1", "utf8");
  } catch {
    markerError = " (could not write needs_update)";
  }
  const message = reason instanceof Error ? reason.message : String(reason);
  report(`[engram ${caller}] Rebuild ${status}: ${message.split(/[\r\n]/)[0] || "guard failed"}${markerError}`);
}

export function hookRebuildHeapArg(env = process.env): string {
  const requested = engramEnvNumber("ENGRAM_HOOK_REBUILD_MAX_MB", 1024, env);
  const maxMb = Number.isSafeInteger(requested) && requested > 0 ? requested : 1024;
  return `--max-old-space-size=${maxMb}`;
}

const CITATIONS = "ontology/citations.json";
const STAGE_PREFIX = ".hook-rebuild-";
const STAGED_INPUTS = ["graph.json", CITATIONS, ".engram_labels.json", "manifest.json"];
const STAGED_OUTPUTS = [
  ".engram_detect.json", "scope.json", "manifest.json", ".engram_labels.json",
  ".engram_describe_pending", "GRAPH_REPORT.md", CITATIONS, "graph.json",
];

type RebuildChild = Pick<ChildProcessByStdio<null, Readable, Readable>, "stdout" | "stderr" | "once" | "kill"> & {
  killGroup?: () => void;
};

export function launchHookRebuild(
  entryUrl: string,
  root: string,
  scope: { mode: EngramInputScopeMode; source: InputScopeSource },
  stage: string,
  heapArg: string,
  lock?: RebuildLock,
): RebuildChild {
  const env = { ...process.env };
  // Inherited Node flags can specify a competing heap limit or load preloads.
  for (const key of Object.keys(env)) {
    if (key.toUpperCase() === "NODE_OPTIONS") delete env[key];
  }
  const detached = process.platform !== "win32";
  const child = spawn(process.execPath, [
    heapArg, "--input-type=module", "--eval",
    "const abort = () => process.exit(1);" +
      "process.once('disconnect', abort);" +
      "await new Promise(resolve => process.once('message', resolve));" +
      "try { const { rebuildHookGraph } = await import(process.argv[1]);" +
      "process.exitCode = await rebuildHookGraph(...JSON.parse(process.argv[2])) ? 0 : 1;" +
      "} finally { process.off('disconnect', abort); if (process.connected) process.disconnect(); }",
    entryUrl, JSON.stringify([root, scope, false, stage]),
  ], { cwd: root, env, detached, stdio: ["ignore", "pipe", "pipe", "ipc"] });
  if (child.pid !== undefined) {
    try {
      // Publish the worker's claim before allowing it to run.
      const release = lock?.trackWorker(child.pid);
      if (release) child.once("exit", () => {
        try {
          release();
        } catch {
          // A later acquisition can reclaim this exited worker's claim.
        }
      });
      child.send("start", (error) => { if (error) child.kill("SIGKILL"); });
    } catch (error) {
      child.once("error", () => {});
      child.kill("SIGKILL");
      throw error;
    }
  }
  return Object.assign(child as ChildProcessByStdio<null, Readable, Readable>, {
    killGroup() {
      if (!detached || child.pid === undefined) {
        child.kill("SIGKILL");
        return;
      }
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
      }
    },
  });
}

/**
 * Run a rebuild in a worker and publish its files. A rebuild that a guard skips (memory,
 * lock, time) only marks the graph as stale.
 *
 * @returns `false` when the worker ran to its end and wrote no graph.
 */
export async function runHookRebuild(
  root: string,
  clearStale: boolean,
  launch: (stage: string, heapArg: string, lock: RebuildLock) => RebuildChild,
  {
    freeMb, report = console.log, env = process.env,
    lockStateDir, timeoutMs = 10 * 60 * 1000,
  }: {
    freeMb?: () => number | undefined;
    report?: (message: string) => void;
    env?: NodeJS.ProcessEnv;
    lockStateDir?: string;
    timeoutMs?: number;
  } = {},
): Promise<boolean> {
  const paths = resolveEngramPaths({ root });
  const checkMemory = () => checkAutomaticRebuildMemory(env, freeMb && (() => {
    const mb = freeMb();
    return mb === undefined ? undefined : { mb, source: "provided memory reading" };
  }));
  let failure: Error | undefined;
  let refused = false;
  const skip = (reason: unknown): boolean => {
    failure ??= reason instanceof Error ? reason : new Error(String(reason));
    return !refused;
  };

  let stage: string | undefined;
  let lock: RebuildLock | undefined;
  try {
    mkdirSync(paths.stateDir, { recursive: true });
    lock = acquireSharedRebuildLock(lockStateDir ?? paths.stateDir);
    if (!lock) return skip("rebuild already running");
    for (const entry of readdirSync(paths.stateDir, { withFileTypes: true })) {
      if (entry.isDirectory() && /^\.hook-rebuild-[a-z\d]{6}$/i.test(entry.name)) {
        rmSync(join(paths.stateDir, entry.name), { recursive: true, force: true });
      }
    }
    checkMemory();
    const head = safeGitRevParse(root, ["HEAD"]);
    stage = mkdtempSync(join(paths.stateDir, STAGE_PREFIX));
    for (const name of STAGED_INPUTS) {
      const source = join(paths.stateDir, name);
      if (!existsSync(source)) continue;
      const target = join(stage, name);
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(source, target);
    }
    checkMemory();

    const child = launch(stage, hookRebuildHeapArg(env), lock);
    let output = "";
    let stderr = "";
    const tail = (previous: string, chunk: Buffer) => (previous + chunk.toString()).slice(-8192);
    child.stdout.on("data", (chunk: Buffer) => { output = tail(output, chunk); });
    child.stderr.on("data", (chunk: Buffer) => { stderr = tail(stderr, chunk); });

    let stopped: Error | undefined;
    const stop = (reason: unknown) => {
      if (stopped) return;
      stopped = reason instanceof Error ? reason : new Error(String(reason));
      if (child.killGroup) {
        try {
          child.killGroup();
          return;
        } catch {
          // If group signalling failed, still stop the direct worker.
        }
      }
      child.kill("SIGKILL");
    };
    const interrupt = () => stop("interrupted");
    process.on("SIGINT", interrupt);
    process.on("SIGTERM", interrupt);
    const timeout = setTimeout(() => stop("worker timed out"), timeoutMs);
    const monitor = setInterval(() => {
      if (stopped) return;
      try {
        checkMemory();
      } catch (error) {
        stop(error);
      }
    }, 1000);
    let workerExit: { code: number | null; signal: NodeJS.Signals | null };
    let drain: ReturnType<typeof setTimeout> | undefined;
    try {
      workerExit = await new Promise<typeof workerExit>((resolve, reject) => {
        child.once("error", reject);
        child.once("close", (code, signal) => resolve({ code, signal }));
        // Drain diagnostics, but a grandchild retaining a pipe cannot keep
        // the operation waiting after the worker itself has exited.
        child.once("exit", (code, signal) => {
          drain = setTimeout(() => resolve({ code, signal }), 100);
        });
      });
    } finally {
      clearTimeout(drain);
      clearInterval(monitor);
      clearTimeout(timeout);
      process.off("SIGINT", interrupt);
      process.off("SIGTERM", interrupt);
      child.stdout.destroy();
      child.stderr.destroy();
    }

    if (stopped) return skip(stopped);
    const { code, signal } = workerExit;
    if (code !== 0) {
      if (/heap out of memory|reached heap limit/i.test(stderr)) return skip("heap limit exceeded");
      if (code === null) return skip(signal ? `worker terminated by signal ${signal}` : "worker terminated by signal");
      refused = true;
      return skip(stderr.trim().split(/\r?\n/).at(-1) || output.trim().split(/\r?\n/).at(-1) || "worker failed");
    }
    const memoryDescription = checkMemory();
    if (safeGitRevParse(root, ["HEAD"]) !== head) return skip("HEAD changed during rebuild");

    // The worker can be killed at any point. Publish only after it succeeds,
    // putting graph.json last so earlier publication failures leave it intact.
    for (const name of STAGED_OUTPUTS) {
      const source = join(stage, name);
      if (!existsSync(source)) continue;
      const target = join(paths.stateDir, name);
      mkdirSync(dirname(target), { recursive: true });
      renameSync(source, target);
    }
    if (clearStale) markLifecycleAnalyzed(root);
    report(`[engram hook] Memory check: ${memoryDescription}`);
    if (output.trim()) report(output.trim());
  } catch (error) {
    skip(error);
  } finally {
    try {
      if (stage) rmSync(stage, { recursive: true, force: true });
    } catch (error) {
      skip(error);
    }
    try {
      lock?.release();
    } catch (error) {
      skip(error);
    }
    if (failure) skipAutomaticRebuild(paths.stateDir, "hook", failure, report, refused ? "failed" : "skipped");
  }
  return true;
}
