import childProcess from "node:child_process";
import { constants as osConstants } from "node:os";
import { createHash, randomUUID } from "node:crypto";
import fs, {
  chmodSync, closeSync, constants, fchmodSync, fstatSync, fsyncSync, lstatSync, linkSync, mkdirSync, mkdtempSync,
  openSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync,
} from "node:fs";
import type { Stats } from "node:fs";
import { dirname, isAbsolute, join, parse, relative, resolve, sep } from "node:path";

import { collision } from "./legacy-state-content.js";

const pendingName = ".engram-migration-pending";
export const preparingPrefix = ".engram-migration-preparing-";
export const backupPrefix = ".engram-migration-backup-";

export interface Change {
  source: string;
  target: string;
  before: string;
  after: string;
}
export interface Entry {
  source: string;
  target: string;
  mode: number;
  directory: boolean;
  digest?: string;
  data?: Buffer;
}
export interface PlannedChange extends Change {
  entries: Entry[];
}
interface Journal {
  version: 1 | 2;
  backup: string;
  changes: Change[];
  reports: string[];
}
export interface Pending {
  path: string;
  journal: Journal;
  dev: number;
  ino: number;
}

export class UnsafePath extends Error {}

function checkRelative(path: string) {
  if (!path || isAbsolute(path) || /^[a-z]:/i.test(path) || (sep === "/" && path.includes("\\")) ||
      path.split(/[\\/]/).some((part) => !part || part === ".." || part === ".")) {
    throw new UnsafePath(`Unsafe migration path: ${path}`);
  }
}

export function inspect(root: string, path: string, leafOnly = false): Stats | undefined {
  checkRelative(path);
  let current = root;
  const parts = path.split(/[\\/]/);
  for (const [index, part] of parts.entries()) {
    current = join(current, part);
    let info: Stats;
    try {
      info = lstatSync(current);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw error;
    }
    if (info.isSymbolicLink() && !(leafOnly && index === parts.length - 1)) {
      throw new UnsafePath(`Skipped symlink: ${current}`);
    }
    if (index < parts.length - 1 && !info.isDirectory()) {
      throw new UnsafePath(`Skipped non-directory ancestor: ${current}`);
    }
    if (index === parts.length - 1) return info;
  }
  return undefined;
}

export function checkedRoot(path: string): string {
  const root = resolve(path);
  const volume = parse(root).root;
  if (root === volume) throw new UnsafePath(`Select a project or user directory below ${volume}`);
  if (!inspect(volume, relative(volume, root))?.isDirectory()) throw new Error(`Not a directory: ${root}`);
  return root;
}

export function readRegular(root: string, path: string): Buffer {
  if (!inspect(root, path)?.isFile()) throw new UnsafePath(`Expected a regular file: ${join(root, path)}`);
  const fd = openSync(join(root, path), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    if (!fstatSync(fd).isFile()) throw new UnsafePath(`Expected a regular file: ${join(root, path)}`);
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}

export const digest = (data: Buffer | string): string => createHash("sha256").update(data).digest("hex");

export function treeEntries(root: string, path: string): Array<{ path: string; directory: boolean; mode: number }> {
  const info = inspect(root, path);
  if (!info) throw new Error(`Migration path disappeared: ${join(root, path)}`);
  if (!info.isDirectory() && !info.isFile()) throw new UnsafePath(`Skipped special file: ${join(root, path)}`);
  const entry = { path, directory: info.isDirectory(), mode: info.mode & 0o777 };
  if (!entry.directory) return [entry];
  return [entry, ...readdirSync(join(root, path)).sort().flatMap((name) => treeEntries(root, join(path, name)))];
}

export function entryFingerprint(entries: Array<{ path: string; mode: number; digest?: string }>, base: string): string {
  const rows = entries.map((entry) => JSON.stringify([relative(base, entry.path), entry.mode, entry.digest ?? null]));
  return digest(rows.sort().join("\n"));
}

function fingerprint(root: string, path: string): string | undefined {
  if (!inspect(root, path)) return undefined;
  return entryFingerprint(treeEntries(root, path).map((entry) => ({
    ...entry,
    digest: entry.directory ? undefined : digest(readRegular(root, entry.path)),
  })), path);
}

function requireFingerprint(root: string, path: string, expected: string) {
  if (fingerprint(root, path) !== expected) throw new Error(`Migration verification failed: ${join(root, path)}`);
}

function ensureParent(root: string, path: string) {
  const parent = dirname(path);
  if (parent === ".") return;
  const info = inspect(root, parent);
  if (info?.isDirectory()) return;
  if (info) collision(join(root, parent));
  ensureParent(root, parent);
  mkdirSync(join(root, parent));
  syncPath(dirname(join(root, parent)));
}

function syncPath(path: string) {
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

function syncParents(from: string, to: string) {
  syncPath(dirname(to));
  if (dirname(from) !== dirname(to)) syncPath(dirname(from));
}

function writeDurable(path: string, data: Buffer | string, mode = 0o600) {
  const fd = openSync(path, "wx", mode);
  try {
    writeFileSync(fd, data);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

// Node's rename() can destroy a concurrently created empty directory. On
// Linux use the exclusive kernel rename with no check-and-rename fallback.
// Perl's syscall.ph supplies the number for the host architecture.
const exclusiveRename = String.raw`
  require "syscall.ph";
  my $rename = &SYS_renameat2;
  my ($from, $to) = @ARGV;
  if (syscall($rename, -100, $from, -100, $to, 1) == -1) {
    print 0 + $!;
    exit 1;
  }
`;

function exclusiveMove(from: string, to: string) {
  const result = childProcess.spawnSync("perl", ["-e", exclusiveRename, "--", from, to], {
    encoding: "utf8", env: { PATH: process.env.PATH },
  });
  if (!result.error && result.status === 0) {
    syncParents(from, to);
    return;
  }
  if (result.stdout === String(osConstants.errno.EEXIST)) collision(to);
  throw new Error(`Exclusive migration rename failed at ${to}`);
}

export function checkApplySupport() {
  if (process.platform !== "linux") throw new Error("Applying migration requires Linux exclusive directory rename.");
  // Probe the syscall without path lookups or writes. EBADF confirms the
  // kernel understood it. Publication then fails closed on unsupported mounts.
  const probe = 'require "syscall.ph"; my $path = "probe"; syscall(&SYS_renameat2, -1, $path, -1, $path, 1); print 0 + $!;';
  const result = childProcess.spawnSync("perl", ["-e", probe], { encoding: "utf8", env: { PATH: process.env.PATH } });
  if (result.status !== 0 || result.stdout !== String(osConstants.errno.EBADF)) {
    throw new Error("Applying migration requires Linux renameat2 and Perl with syscall.ph.");
  }
}

function makePreparationWritable(path: string) {
  if (!lstatSync(path, { throwIfNoEntry: false })?.isDirectory()) return;
  chmodSync(path, 0o700);
  for (const name of readdirSync(path)) {
    const child = join(path, name);
    if (lstatSync(child).isDirectory()) makePreparationWritable(child);
  }
}

export function validateChanges(root: string, changes: Change[]) {
  const endpoints = new Set<string>();
  const device = lstatSync(root).dev;
  for (const change of changes) {
    for (const path of new Set([change.source, change.target])) {
      checkRelative(path);
      if (path.startsWith(".engram-migration-")) throw new Error(`Reserved migration path: ${join(root, path)}`);
      if (endpoints.has(path)) collision(join(root, path));
      endpoints.add(path);
      const destination = inspect(root, path, true);
      const parent = dirname(path);
      const parentInfo = parent === "." ? undefined : inspect(root, parent);
      if ((destination && destination.dev !== device) || (parentInfo && parentInfo.dev !== device)) {
        throw new Error(`Migration across filesystems is unsupported at ${join(root, path)}`);
      }
    }
  }
  for (const path of endpoints) {
    for (let parent = dirname(path); parent !== "."; parent = dirname(parent)) {
      if (endpoints.has(parent)) collision(join(root, parent));
    }
  }
}

export function readPending(root: string): Pending | undefined {
  const info = inspect(root, pendingName);
  if (!info) return undefined;
  if (!info.isDirectory()) collision(join(root, pendingName));
  const data = readRegular(root, join(pendingName, "plan.json"));
  let journal: Journal;
  try {
    journal = JSON.parse(data.toString("utf8")) as Journal;
  } catch {
    throw new Error(`Invalid migration journal in ${root}`);
  }
  if (!journal || (journal.version !== 1 && journal.version !== 2) ||
      typeof journal.backup !== "string" || !journal.backup.startsWith(backupPrefix) ||
      journal.backup.includes(sep) || !Array.isArray(journal.changes) || !journal.changes.length ||
      !Array.isArray(journal.reports) || journal.reports.some((report) => typeof report !== "string")) {
    throw new Error(`Invalid migration journal in ${root}`);
  }
  checkRelative(journal.backup);
  const checksum = join(pendingName, "plan.sha256");
  if ((journal.version === 2 || inspect(root, checksum)) &&
      readRegular(root, checksum).toString("utf8").trim() !== digest(data)) {
    throw new Error(`Migration journal verification failed in ${root}`);
  }
  for (const change of journal.changes) {
    if (!change || typeof change.source !== "string" || typeof change.target !== "string" ||
        typeof change.before !== "string" || typeof change.after !== "string" ||
        !/^[a-f0-9]{64}$/.test(change.before) || !/^[a-f0-9]{64}$/.test(change.after)) {
      throw new Error(`Invalid migration journal entry in ${root}`);
    }
  }
  validateChanges(root, journal.changes);
  return { path: pendingName, journal, dev: info.dev, ino: info.ino };
}

export function prepare(root: string, changes: PlannedChange[], reports: string[]): Pending {
  const temporary = mkdtempSync(join(root, preparingPrefix));
  const name = relative(root, temporary);
  const backup = backupPrefix + new Date().toISOString().replaceAll(":", "-") + "-" + name.slice(preparingPrefix.length);
  const journal: Journal = {
    version: 2, backup, reports,
    changes: changes.map(({ source, target, before, after }) => ({ source, target, before, after })),
  };
  try {
    for (const change of changes) {
      for (const entry of change.entries) {
        const destination = join(name, "staged", entry.target);
        ensureParent(root, destination);
        if (entry.directory) {
          mkdirSync(join(root, destination));
        } else {
          writeDurable(join(root, destination), entry.data ?? readRegular(root, entry.source));
        }
      }
      // Sync each directory after its entries, and persist file modes as well.
      for (const entry of [...change.entries].reverse()) {
        const target = join(temporary, "staged", entry.target);
        const fd = openSync(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
        try {
          fchmodSync(fd, entry.mode);
          fsyncSync(fd);
        } finally {
          closeSync(fd);
        }
      }
      syncPath(dirname(join(temporary, "staged", change.target)));
      requireFingerprint(root, join(name, "staged", change.target), change.after);
      requireFingerprint(root, change.source, change.before);
    }
    const data = JSON.stringify(journal, null, 2) + "\n";
    writeDurable(join(temporary, "plan.json"), data);
    writeDurable(join(temporary, "plan.sha256"), digest(data) + "\n");
    syncPath(temporary);
    exclusiveMove(temporary, join(root, pendingName));
    return readPending(root)!;
  } catch (error) {
    try {
      makePreparationWritable(temporary);
      rmSync(temporary, { recursive: true, force: true });
    } catch (cleanup) {
      throw new Error(`${(error as Error).message}\nCould not remove preparation at ${temporary}.`, {
        cause: new AggregateError([error, cleanup]),
      });
    }
    throw error;
  }
}

function changeStatus(root: string, pending: Pending, change: Change) {
  const original = join(pending.path, "originals", change.source);
  const staged = join(pending.path, "staged", change.target);
  const saved = inspect(root, original);
  const replacement = inspect(root, staged);
  if (saved) requireFingerprint(root, original, change.before);
  else requireFingerprint(root, change.source, change.before);

  const target = inspect(root, change.target);
  // For a file, publication and removal of the staging link are separate calls.
  const published = saved && target && (!replacement ||
    (!target.isDirectory() && target.dev === replacement.dev && target.ino === replacement.ino));
  if (published) {
    requireFingerprint(root, change.target, change.after);
  } else {
    if (target && (saved || change.source !== change.target)) collision(join(root, change.target));
    requireFingerprint(root, staged, change.after);
  }
  if (saved && change.source !== change.target && inspect(root, change.source)) collision(join(root, change.source));
  return { original, staged, saved: Boolean(saved), replacement, published: Boolean(published) };
}

export function verifyPending(root: string, pending: Pending) {
  if (inspect(root, pending.journal.backup)) collision(join(root, pending.journal.backup));
  for (const change of pending.journal.changes) changeStatus(root, pending, change);
}

function processIdentity(pid: number): string | undefined {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    // comm can contain spaces and parentheses. Field 22 is starttime.
    const start = stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19];
    const boot = readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim();
    return start && boot ? `${boot}:${start}` : undefined;
  } catch {
    return undefined;
  }
}

function running(pid: number, identity?: string): boolean {
  try {
    process.kill(pid, 0);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ESRCH") return false;
    if ((error as NodeJS.ErrnoException).code !== "EPERM") throw error;
  }
  const current = processIdentity(pid);
  return !identity || !current || current === identity;
}

function assertPending(root: string, pending: Pending) {
  const info = inspect(root, pending.path);
  if (!info || info.dev !== pending.dev || info.ino !== pending.ino) {
    throw new Error(`Migration journal changed in ${root}; rerun the plan.`);
  }
}

export function verifyClaimAvailable(root: string, pending: Pending): string {
  assertPending(root, pending);
  // The exclusive link gives each dead or released owner one successor, even
  // if two processes resume at the same time.
  let previous = "initial";
  let owner: { token: string; pid: number; identity?: string } | undefined;
  const visited = new Set<string>();
  let successor = join(pending.path, "claim-" + previous);
  while (inspect(root, successor)) {
    try {
      owner = JSON.parse(readRegular(root, successor).toString("utf8")) as NonNullable<typeof owner>;
    } catch {
      throw new Error("Invalid migration claim: " + join(root, successor));
    }
    if (!owner || !/^[a-f\d-]{36}$/.test(owner.token) || !Number.isSafeInteger(owner.pid) || owner.pid <= 0 ||
        owner.pid > 0x7fffffff || (owner.identity !== undefined && typeof owner.identity !== "string") || visited.has(owner.token)) {
      throw new Error(`Invalid migration claim: ${join(root, successor)}`);
    }
    visited.add(owner.token);
    previous = owner.token;
    successor = join(pending.path, "claim-" + previous);
  }
  if (owner && !inspect(root, join(pending.path, "released-" + previous)) && running(owner.pid, owner.identity)) {
    const release = join(root, pending.path, "released-" + previous);
    throw new Error(`A migration is active or its owner cannot be verified (PID ${owner.pid}) in ${root}. ` +
      `After independently confirming the owner has stopped, create an empty file at ${release} and retry.`);
  }
  return successor;
}

function claim(root: string, pending: Pending): string {
  const successor = verifyClaimAvailable(root, pending);
  const token = randomUUID();
  const candidate = join(root, pending.path, "candidate-" + token);
  writeDurable(candidate, JSON.stringify({ token, pid: process.pid, identity: processIdentity(process.pid) }));
  try {
    assertPending(root, pending);
    linkSync(candidate, join(root, successor));
    syncPath(dirname(candidate));
  } finally {
    unlinkSync(candidate);
  }
  return token;
}

export function finish(root: string, pending: Pending): string {
  const token = claim(root, pending);
  try {
    assertPending(root, pending);
    return switchPaths(root, pending);
  } catch (error) {
    try {
      assertPending(root, pending);
      writeDurable(join(root, pending.path, "released-" + token), "");
      syncPath(join(root, pending.path));
    } catch {
      // The directory may already be the dated backup. Preserve the failure.
    }
    throw error;
  }
}

function switchPaths(root: string, pending: Pending): string {
  verifyPending(root, pending);
  for (const change of pending.journal.changes) {
    const { original, staged, saved, replacement, published } = changeStatus(root, pending, change);
    const from = join(root, change.source);
    const to = join(root, original);
    if (!saved) {
      ensureParent(root, original);
      if (inspect(root, change.source)?.isDirectory()) exclusiveMove(from, to);
      else fs.renameSync(from, to);
    }
    syncParents(from, to);
    if (!published) {
      ensureParent(root, change.target);
      if (inspect(root, change.target)) collision(join(root, change.target));
      if (replacement?.isDirectory()) {
        exclusiveMove(join(root, staged), join(root, change.target));
      } else {
        linkSync(join(root, staged), join(root, change.target));
        syncPath(dirname(join(root, change.target)));
      }
    }
    if (published) syncParents(join(root, staged), join(root, change.target));
    if (replacement?.isFile()) {
      unlinkSync(join(root, staged));
      syncPath(dirname(join(root, staged)));
    }
  }
  const backup = join(root, pending.journal.backup);
  exclusiveMove(join(root, pending.path), backup);
  return backup;
}
