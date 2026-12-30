import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { resolveGitContext, type GitContext } from "./git.js";
import { resolveEngramPaths } from "./paths.js";

export function rebuildLockStateDir(root: string, git: GitContext | null = resolveGitContext(root)): string {
  return git?.commonGitDir ?? resolveEngramPaths({ root }).stateDir;
}

export interface RebuildLock {
  release(): void;
  fd?: number;
  trackWorker?(pid: number): () => void;
}

function acquireUnixLock(path: string): RebuildLock | undefined {
  const fd = openSync(path, "a+");
  let held = false;
  const release = () => {
    if (!held) return;
    held = false;
    closeSync(fd);
  };
  try {
    const flock = ["/usr/bin/flock", "/bin/flock"].find(existsSync);
    // macOS ships Perl and its flock uses the same kernel lock on the inherited fd.
    const result = flock
      ? spawnSync(flock, ["-n", "-E", "75", "3"], { stdio: ["ignore", "ignore", "pipe", fd] })
      : spawnSync("/usr/bin/perl", ["-MFcntl=:flock", "-MErrno=EWOULDBLOCK,EAGAIN", "-e",
        'open(my $f, "+<&=3") or die $!; exit 0 if flock($f, LOCK_EX | LOCK_NB); exit(($! == EWOULDBLOCK || $! == EAGAIN) ? 75 : 1);',
      ], { stdio: ["ignore", "ignore", "pipe", fd] });
    if (result.status === 75) return;
    if (result.error || result.status !== 0) throw result.error ?? new Error("Cannot acquire the rebuild file lock");
    // flock is attached to the open file description shared by the helper,
    // this process and (for hooks) the worker. Keep the inode when releasing.
    held = true;
    return { fd, release };
  } finally {
    if (!held) closeSync(fd);
  }
}

function windowsProcessStart(pid: number): string | undefined {
  if (!Number.isSafeInteger(pid) || pid < 1 || pid > 0xffffffff) return;
  const powershell = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const start = execFileSync(powershell, ["-NoProfile", "-NonInteractive", "-Command",
    `$p = Get-CimInstance Win32_Process -Filter 'ProcessId = ${pid}' -ErrorAction Stop; if ($p) { $p.CreationDate.ToUniversalTime().Ticks }`,
  ], { encoding: "utf8", timeout: 5000, windowsHide: true }).trim();
  return start || undefined;
}

function acquireWindowsLock(dir: string): RebuildLock | undefined {
  mkdirSync(dir, { recursive: true });
  const claim = (pid: number) => {
    const start = windowsProcessStart(pid);
    if (!start) throw new Error("Cannot identify the rebuild lock owner");
    const name = `${pid}.${start}.${randomUUID()}`;
    writeFileSync(join(dir, name), "", { flag: "wx" });
    return { name, release: () => rmSync(join(dir, name), { force: true }) };
  };
  const owner = claim(process.pid);
  let held = false;
  try {
    let removed: boolean;
    do {
      removed = false;
      for (const name of readdirSync(dir)) {
        const match = /^(\d+)\.(\d+)\.[\da-f-]{36}$/.exec(name);
        if (!match || name === owner.name) continue;
        if (windowsProcessStart(Number(match[1])) === match[2]) return;
        rmSync(join(dir, name), { force: true });
        removed = true;
      }
      // A dead supervisor could have registered its worker after this scan
      // started. Scan again before entering.
    } while (removed);
    held = true;
    return { release: owner.release, trackWorker: (pid) => claim(pid).release };
  } finally {
    if (!held) owner.release();
  }
}

export function acquireSharedRebuildLock(stateDir: string): RebuildLock | undefined {
  mkdirSync(stateDir, { recursive: true });
  return process.platform === "win32"
    ? acquireWindowsLock(join(stateDir, ".rebuild.lock.d"))
    : acquireUnixLock(join(stateDir, ".rebuild.lock"));
}
