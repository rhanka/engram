import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { resolveGitContext, type GitContext } from "./git.js";
import { resolveEngramPaths } from "./paths.js";

export function rebuildLockStateDir(root: string, git: GitContext | null = resolveGitContext(root)): string {
  return git?.commonGitDir ?? resolveEngramPaths({ root }).stateDir;
}

export interface RebuildLock {
  release(): void;
  trackWorker(pid: number): () => void;
}

// Bound a claim even if an unrelated PID and start time appear to match.
const MAX_CLAIM_AGE_MS = 24 * 60 * 60 * 1000;

function linuxProcessStart(pid: number): string | undefined {
  let stat: string;
  try {
    stat = readFileSync(`/proc/${pid}/stat`, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  // The process name can contain spaces and parentheses. Field 22 follows it.
  const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
  if (fields[0] === "Z") return;
  const start = fields[19];
  if (!start || !/^\d+$/.test(start)) throw new Error("Cannot read the rebuild lock process start time");
  const boot = readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim();
  return `${boot}-${start}`;
}

function darwinProcessStart(pid: number): string | undefined {
  const result = spawnSync("/bin/ps", ["-p", String(pid), "-o", "lstart="], {
    encoding: "utf8", timeout: 5000, env: { ...process.env, LC_ALL: "C", TZ: "UTC" },
  });
  if (result.status === 1 && !result.stderr.trim() && !result.stdout.trim()) return;
  if (result.error || result.status !== 0) throw result.error ?? new Error("Cannot query the rebuild lock process");
  const start = result.stdout.trim();
  return start ? Buffer.from(start).toString("base64url") : undefined;
}

function windowsProcessStart(pid: number): string | undefined {
  const powershell = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const start = execFileSync(powershell, ["-NoProfile", "-NonInteractive", "-Command",
    `$p = Get-CimInstance Win32_Process -Filter 'ProcessId = ${pid}' -ErrorAction Stop; if ($p -and $p.CreationDate) { $p.CreationDate.ToUniversalTime().Ticks }`,
  ], { encoding: "utf8", timeout: 5000, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }).trim();
  return start || undefined;
}

const processStartReaders: Partial<Record<NodeJS.Platform, (pid: number) => string | undefined>> = {
  linux: linuxProcessStart, darwin: darwinProcessStart, win32: windowsProcessStart,
};

export function acquireSharedRebuildLock(stateDir: string): RebuildLock | undefined {
  const processStart = processStartReaders[process.platform];
  if (!processStart) throw new Error(`Rebuild locking unavailable on ${process.platform}`);

  const dir = join(stateDir, ".rebuild.lock.d");
  mkdirSync(dir, { recursive: true });
  const claim = (pid: number) => {
    const start = processStart(pid);
    if (!start) throw new Error("Cannot identify the rebuild lock owner");
    const name = `${pid}.${start}.${randomUUID()}.${Date.now()}`;
    writeFileSync(join(dir, name), "", { flag: "wx" });
    return { name, release: () => rmSync(join(dir, name), { force: true }) };
  };

  // Publish each claim atomically before looking for another owner. Concurrent
  // contenders may both back off. Unique names let us remove a stale claim
  // safely while other processes create their own claims.
  const owner = claim(process.pid);
  let held = false;
  try {
    let removed: boolean;
    do {
      removed = false;
      for (const name of readdirSync(dir)) {
        // Accept the previous Windows claim format, which had no timestamp.
        const match = /^(\d+)\.([\w-]+)\.[\da-f-]{36}(?:\.(\d+))?$/.exec(name);
        if (!match || name === owner.name) continue;
        const pid = Number(match[1]);
        const path = join(dir, name);
        const claimedAt = match[3] ? Number(match[3]) : statSync(path, { throwIfNoEntry: false })?.mtimeMs;
        if (claimedAt !== undefined && Date.now() - claimedAt <= MAX_CLAIM_AGE_MS
          && pid > 0 && pid <= 0xffffffff && processStart(pid) === match[2]) return;
        rmSync(path, { force: true });
        removed = true;
      }
      // An exiting supervisor may have registered a worker after the scan
      // began. Look again before entering if we removed any claims.
    } while (removed);
    held = true;
    return { release: owner.release, trackWorker: (pid) => claim(pid).release };
  } finally {
    if (!held) owner.release();
  }
}
