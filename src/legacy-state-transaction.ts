import { createHash, randomUUID } from "node:crypto";
import fs, {
  chmodSync, closeSync, constants, fstatSync, lstatSync, linkSync, mkdirSync, mkdtempSync,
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
  version: 1;
  backup: string;
  changes: Change[];
  reports: string[];
}
export interface Pending {
  path: string;
  journal: Journal;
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
}

export function readPending(root: string): Pending | undefined {
  const info = inspect(root, pendingName);
  if (!info) return undefined;
  if (!info.isDirectory()) collision(join(root, pendingName));
  const journal = JSON.parse(readRegular(root, join(pendingName, "plan.json")).toString("utf8")) as Journal;
  if (journal.version !== 1 || typeof journal.backup !== "string" || !journal.backup.startsWith(backupPrefix) ||
      journal.backup.includes(sep) || !Array.isArray(journal.changes) || !journal.changes.length ||
      !Array.isArray(journal.reports) || journal.reports.some((report) => typeof report !== "string")) {
    throw new Error(`Invalid migration journal in ${root}`);
  }
  checkRelative(journal.backup);
  for (const change of journal.changes) {
    checkRelative(change.source);
    checkRelative(change.target);
    if ([change.source, change.target].some((path) => path.startsWith(".engram-migration-")) ||
        !/^[a-f0-9]{64}$/.test(change.before) || !/^[a-f0-9]{64}$/.test(change.after)) {
      throw new Error(`Invalid migration journal entry in ${root}`);
    }
  }
  return { path: pendingName, journal };
}

export function prepare(root: string, changes: PlannedChange[], reports: string[]): Pending {
  const temporary = mkdtempSync(join(root, preparingPrefix));
  const name = relative(root, temporary);
  const backup = backupPrefix + new Date().toISOString().replaceAll(":", "-") + "-" + name.slice(preparingPrefix.length);
  const journal: Journal = {
    version: 1, backup, reports,
    changes: changes.map(({ source, target, before, after }) => ({ source, target, before, after })),
  };
  try {
    for (const change of changes) {
      for (const entry of change.entries) {
        const destination = join(name, "staged", entry.target);
        ensureParent(root, destination);
        if (entry.directory) {
          mkdirSync(join(root, destination));
        } else if (entry.data) {
          writeFileSync(join(root, destination), entry.data, { flag: "wx" });
        } else {
          const original = readRegular(root, entry.source);
          writeFileSync(join(root, destination), original, { flag: "wx" });
        }
      }
      for (const entry of [...change.entries].reverse()) {
        chmodSync(join(temporary, "staged", entry.target), entry.mode);
      }
      requireFingerprint(root, join(name, "staged", change.target), change.after);
      requireFingerprint(root, change.source, change.before);
    }
    writeFileSync(join(temporary, "plan.json"), JSON.stringify(journal, null, 2) + "\n", { flag: "wx", mode: 0o600 });
    if (inspect(root, pendingName)) collision(join(root, pendingName));
    fs.renameSync(temporary, join(root, pendingName));
    return { path: pendingName, journal };
  } catch (error) {
    rmSync(temporary, { recursive: true, force: true });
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

function running(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ESRCH") return false;
    throw error;
  }
}

function claim(root: string, pending: Pending): string {
  // Each dead or released owner has a single successor slot. Publishing with
  // an exclusive link lets concurrent resumptions compete without unlinking
  // a lock that another process may have already acquired.
  let previous = "initial";
  let pid: number | undefined;
  let successor = join(pending.path, "claim-" + previous);
  while (inspect(root, successor)) {
    const owner = JSON.parse(readRegular(root, successor).toString("utf8")) as { token: string; pid: number };
    if (!/^[a-f\d-]{36}$/.test(owner.token) || !Number.isSafeInteger(owner.pid) || owner.pid <= 0) {
      throw new Error(`Invalid migration claim: ${join(root, successor)}`);
    }
    previous = owner.token;
    pid = owner.pid;
    successor = join(pending.path, "claim-" + previous);
  }
  if (pid !== undefined && !inspect(root, join(pending.path, "released-" + previous)) && running(pid)) {
    throw new Error(`A migration is already applying in ${root} (PID ${pid})`);
  }
  const token = randomUUID();
  const candidate = join(root, pending.path, "candidate-" + token);
  writeFileSync(candidate, JSON.stringify({ token, pid: process.pid }), { flag: "wx", mode: 0o600 });
  try {
    linkSync(candidate, join(root, successor));
  } finally {
    unlinkSync(candidate);
  }
  return token;
}

export function finish(root: string, pending: Pending): string {
  const token = claim(root, pending);
  try {
    return switchPaths(root, pending);
  } catch (error) {
    if (inspect(root, pending.path)) {
      writeFileSync(join(root, pending.path, "released-" + token), "", { flag: "wx", mode: 0o600 });
    }
    throw error;
  }
}

function switchPaths(root: string, pending: Pending): string {
  verifyPending(root, pending);
  for (const change of pending.journal.changes) {
    const { original, staged, saved, replacement, published } = changeStatus(root, pending, change);
    if (!saved) {
      ensureParent(root, original);
      fs.renameSync(join(root, change.source), join(root, original));
    }
    if (!published) {
      ensureParent(root, change.target);
      if (inspect(root, change.target)) collision(join(root, change.target));
      if (replacement?.isDirectory()) {
        fs.renameSync(join(root, staged), join(root, change.target));
      } else {
        linkSync(join(root, staged), join(root, change.target));
      }
    }
    if (replacement?.isFile()) unlinkSync(join(root, staged));
  }
  const backup = join(root, pending.journal.backup);
  fs.renameSync(join(root, pending.path), backup);
  return backup;
}
