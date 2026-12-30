import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  renameSync, rmSync, writeFileSync,
} from "node:fs";
import { freemem } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { spawn, type ChildProcessByStdio } from "node:child_process";
import type { Readable } from "node:stream";
import { engramEnvNumber } from "./env.js";
import { execGit, safeGitRevParse, type GitContext } from "./git.js";
import { markLifecycleAnalyzed } from "./lifecycle.js";
import { resolveEngramPaths } from "./paths.js";
import type { EngramInputScopeMode, InputScopeSource } from "./types.js";

function pidIsAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

export function acquireHookRebuildLock(
  stateDir: string,
  isAlive = pidIsAlive,
): (() => void) | undefined {
  mkdirSync(stateDir, { recursive: true });
  const ownName = `hook-rebuild.${process.pid}.lock`;
  const ownPath = join(stateDir, ownName);
  try {
    writeFileSync(ownPath, "", { flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return;
    throw error;
  }

  let acquired = false;
  const release = () => rmSync(ownPath, { force: true });
  try {
    // Publish our PID before inspecting other claims. Simultaneous contenders
    // may both back off, but cannot both enter. Dead claims can be deleted
    // without unlinking a replacement claim belonging to another PID.
    for (const name of readdirSync(stateDir)) {
      const match = /^hook-rebuild\.([1-9]\d*)\.lock$/.exec(name);
      if (!match || name === ownName) continue;
      if (isAlive(Number(match[1]))) return;
      rmSync(join(stateDir, name), { force: true });
    }
    acquired = true;
    return release;
  } finally {
    if (!acquired) release();
  }
}

export function availableMemoryMb(
  platform = process.platform,
  readMeminfo = () => readFileSync("/proc/meminfo", "utf8"),
  freeBytes = freemem,
): number {
  if (platform === "linux") {
    try {
      const available = /^MemAvailable:\s+(\d+)\s+kB$/m.exec(readMeminfo());
      if (available) return Number(available[1]) / 1024;
    } catch {
      // Procfs may be unavailable on a minimal Linux installation.
    }
  }
  return freeBytes() / 1024 ** 2;
}

export function hookRebuildHeapArg(env = process.env): string {
  const requested = engramEnvNumber("ENGRAM_HOOK_REBUILD_MAX_MB", 1024, env);
  const maxMb = Number.isSafeInteger(requested) && requested > 0 ? requested : 1024;
  return `--max-old-space-size=${maxMb}`;
}

export function hookRebuildLockStateDir(root: string, git: GitContext | null): string {
  if (!git || git.gitDir === git.commonGitDir) return resolveEngramPaths({ root }).stateDir;
  // Git lists the main worktree first. Linked worktrees rebuild their own
  // graph but take their lock in the same state directory as the main one.
  const [record] = execGit(root, ["worktree", "list", "--porcelain", "-z"]).split("\0", 1);
  const mainRoot = record?.startsWith("worktree ") ? record.slice("worktree ".length) : "";
  if (!isAbsolute(mainRoot)) throw new Error("Cannot resolve the main worktree for the rebuild lock");
  return resolveEngramPaths({ root: mainRoot }).stateDir;
}

const CITATIONS = "ontology/citations.json";
const STAGED_INPUTS = ["graph.json", CITATIONS, ".engram_labels.json", "manifest.json"];
const STAGED_OUTPUTS = [
  ".engram_detect.json", "scope.json", "manifest.json", ".engram_labels.json",
  ".engram_describe_pending", "GRAPH_REPORT.md", CITATIONS, "graph.json",
];

type RebuildChild = Pick<ChildProcessByStdio<null, Readable, Readable>, "stdout" | "stderr" | "once" | "kill">;

export function launchHookRebuild(
  entryUrl: string,
  root: string,
  scope: { mode: EngramInputScopeMode; source: InputScopeSource },
  stage: string,
  heapArg: string,
): RebuildChild {
  const env = { ...process.env };
  // Inherited Node flags can specify a competing heap limit or load preloads.
  delete env.NODE_OPTIONS;
  return spawn(process.execPath, [
    heapArg, "--input-type=module", "--eval",
    "const { rebuildHookGraph } = await import(process.argv[1]);" +
      "process.exitCode = await rebuildHookGraph(...JSON.parse(process.argv[2])) ? 0 : 1;",
    entryUrl, JSON.stringify([root, scope, false, stage]),
  ], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
}

export async function runHookRebuild(
  root: string,
  clearStale: boolean,
  launch: (stage: string, heapArg: string) => RebuildChild,
  { freeMb = availableMemoryMb, report = console.log, env = process.env, lockStateDir = undefined as string | undefined } = {},
): Promise<void> {
  const paths = resolveEngramPaths({ root });
  const release = acquireHookRebuildLock(lockStateDir ?? paths.stateDir);
  if (!release) {
    report("[engram hook] Rebuild already running");
    return;
  }
  const threshold = engramEnvNumber("ENGRAM_HOOK_REBUILD_MIN_FREE_MB", 2048, env);
  const minFreeMb = threshold >= 0 ? threshold : 2048;
  const lowMemory = () => freeMb() < minFreeMb;
  const skip = (reason: string) => {
    writeFileSync(paths.needsUpdate, "1", "utf8");
    report(`[engram hook] Rebuild skipped: ${reason}`);
  };

  let stage: string | undefined;
  try {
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

    const child = launch(stage, hookRebuildHeapArg(env));
    let output = "";
    let stderr = "";
    const tail = (previous: string, chunk: Buffer) => (previous + chunk.toString()).slice(-8192);
    child.stdout.on("data", (chunk: Buffer) => { output = tail(output, chunk); });
    child.stderr.on("data", (chunk: Buffer) => { stderr = tail(stderr, chunk); });

    let stoppedForMemory = false;
    const monitor = setInterval(() => {
      if (!stoppedForMemory && lowMemory()) {
        stoppedForMemory = true;
        child.kill("SIGKILL");
      }
    }, 1000);
    let code: number | null;
    try {
      code = await new Promise<number | null>((resolve, reject) => {
        child.once("error", reject);
        child.once("close", resolve);
      });
    } finally {
      clearInterval(monitor);
    }

    if (stoppedForMemory) return skip("low memory");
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
      release();
    }
  }
}
