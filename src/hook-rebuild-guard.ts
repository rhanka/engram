import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync,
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

export function availableMemoryMb(
  platform = process.platform,
  readMeminfo = () => readFileSync("/proc/meminfo", "utf8"),
  freeBytes = freemem,
  readCgroup?: (path: string) => string,
): number | undefined {
  if (platform === "darwin") return undefined;
  if (platform === "linux") {
    let host: number | undefined;
    try {
      const available = /^MemAvailable:\s+(\d+)\s+kB$/m.exec(readMeminfo());
      if (available) host = Number(available[1]) / 1024;
    } catch {
      // Procfs may be unavailable on a minimal Linux installation.
    }
    return Math.min(host ?? freeBytes() / 1024 ** 2, cgroupAvailableBytes(readCgroup) / 1024 ** 2);
  }
  return freeBytes() / 1024 ** 2;
}

export function hookRebuildHeapArg(env = process.env): string {
  const requested = engramEnvNumber("ENGRAM_HOOK_REBUILD_MAX_MB", 1024, env);
  const maxMb = Number.isSafeInteger(requested) && requested > 0 ? requested : 1024;
  return `--max-old-space-size=${maxMb}`;
}

const CITATIONS = "ontology/citations.json";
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
  ], { cwd: root, env, detached, stdio: ["ignore", "pipe", "pipe", "ipc", lock?.fd ?? "ignore"] });
  if (child.pid !== undefined) {
    try {
      // On Windows, publish the worker's claim before allowing it to run.
      const release = lock?.trackWorker?.(child.pid);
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

export async function runHookRebuild(
  root: string,
  clearStale: boolean,
  launch: (stage: string, heapArg: string, lock: RebuildLock) => RebuildChild,
  {
    freeMb = availableMemoryMb, report = console.log, env = process.env,
    lockStateDir, timeoutMs = 10 * 60 * 1000,
  }: {
    freeMb?: () => number | undefined;
    report?: (message: string) => void;
    env?: NodeJS.ProcessEnv;
    lockStateDir?: string;
    timeoutMs?: number;
  } = {},
): Promise<void> {
  const paths = resolveEngramPaths({ root });
  mkdirSync(paths.stateDir, { recursive: true });
  const threshold = engramEnvNumber("ENGRAM_HOOK_REBUILD_MIN_FREE_MB", 2048, env);
  const minFreeMb = threshold >= 0 ? threshold : 2048;
  let reportedUnavailable = false;
  const lowMemory = () => {
    const available = freeMb();
    if (available !== undefined) return available < minFreeMb;
    if (!reportedUnavailable) report("[engram hook] Available-memory check skipped on macOS. The worker heap limit still applies.");
    reportedUnavailable = true;
    return false;
  };
  const skip = (reason: string) => {
    writeFileSync(paths.needsUpdate, "1", "utf8");
    report(`[engram hook] Rebuild skipped: ${reason}`);
  };

  let stage: string | undefined;
  let lock: RebuildLock | undefined;
  try {
    lock = acquireSharedRebuildLock(lockStateDir ?? paths.stateDir);
    if (!lock) {
      writeFileSync(paths.needsUpdate, "1", "utf8");
      report("[engram hook] Rebuild already running");
      return;
    }
    if (lowMemory()) return skip("low memory");
    const head = safeGitRevParse(root, ["HEAD"]);
    stage = mkdtempSync(join(paths.stateDir, ".hook-rebuild-"));
    for (const name of STAGED_INPUTS) {
      const source = join(paths.stateDir, name);
      if (!existsSync(source)) continue;
      const target = join(stage, name);
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(source, target);
    }
    if (lowMemory()) return skip("low memory");

    const child = launch(stage, hookRebuildHeapArg(env), lock);
    let output = "";
    let stderr = "";
    const tail = (previous: string, chunk: Buffer) => (previous + chunk.toString()).slice(-8192);
    child.stdout.on("data", (chunk: Buffer) => { output = tail(output, chunk); });
    child.stderr.on("data", (chunk: Buffer) => { stderr = tail(stderr, chunk); });

    let stopped: string | undefined;
    const stop = (reason: string) => {
      if (stopped) return;
      stopped = reason;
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
      let low: boolean;
      try {
        low = lowMemory();
      } catch {
        stop("available memory reading failed");
        return;
      }
      if (low) stop("low memory");
    }, 1000);
    let code: number | null;
    let drain: ReturnType<typeof setTimeout> | undefined;
    try {
      code = await new Promise<number | null>((resolve, reject) => {
        child.once("error", reject);
        child.once("close", resolve);
        // Drain diagnostics, but a grandchild retaining a pipe cannot keep
        // the operation waiting after the worker itself has exited.
        child.once("exit", (exitCode) => {
          drain = setTimeout(() => resolve(exitCode), 100);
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
    if (code !== 0) {
      if (/heap out of memory|reached heap limit/i.test(stderr)) return skip("heap limit exceeded");
      return skip(stderr.trim().split(/\r?\n/)[0] || output.trim().split(/\r?\n/).at(-1) || "worker failed");
    }
    if (lowMemory()) return skip("low memory");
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
    if (output.trim()) report(output.trim());
  } catch (error) {
    skip(error instanceof Error ? error.message.split(/\r?\n/)[0]! : "worker failed");
  } finally {
    try {
      if (stage) rmSync(stage, { recursive: true, force: true });
    } finally {
      lock?.release();
    }
  }
}
