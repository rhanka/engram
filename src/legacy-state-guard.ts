import { existsSync, readdirSync, statSync } from "node:fs";
import os from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { currentStateName, legacyIgnoreName, legacyRootConfigNames, legacyStateName, legacyWorkingPrefix, pendingMigrationName, stateNames, workingName, workingTarget } from "./legacy-state-names.js";

export class StateMigrationRequired extends Error {}

export function migrationRequired(path: string, user = false, root?: string, conflicts: string[] = []): StateMigrationRequired {
  user ||= root !== undefined && resolve(root) === resolve(os.homedir());
  const command = user ? "engram migrate-state --user" : "engram migrate-state";
  const from = root && !user ? ` from ${root}` : "";
  const move = conflicts.length > 0
    ? ` First move ${conflicts.join(", ")} aside to avoid a migration collision. After conversion, merge back the current data you want to keep.`
    : "";
  return new StateMigrationRequired(`Legacy Engram state at ${path}. Run ${command}${from} to convert it.${move}`);
}

const nestedConfigNames = ["config.yaml", "config.yml"] as const;

export const projectConfigNames = [
  "engram.yaml", "engram.yml",
  join(currentStateName, nestedConfigNames[0]),
  join(currentStateName, nestedConfigNames[1]),
] as const;

export const legacyProjectConfigNames = [
  ...legacyRootConfigNames,
  join(legacyStateName, nestedConfigNames[0]),
  join(legacyStateName, nestedConfigNames[1]),
] as const;

export function requireMigratedConfig(root: string, user = false): void {
  requireMigratedState(root);
  if (projectConfigNames.some((name) => existsSync(join(root, name)))) return;
  const legacy = legacyProjectConfigNames.find((name) => existsSync(join(root, name)));
  if (legacy && dirname(legacy) === legacyStateName) {
    requireMigratedStateEntry(root, basename(legacy), user);
  }
  if (legacy) throw migrationRequired(join(root, legacy), user, root);
}

export function requireMigratedIgnore(root: string, user = false): void {
  const legacy = join(root, legacyIgnoreName);
  if (!existsSync(join(root, ".engramignore")) && existsSync(legacy)) {
    throw migrationRequired(legacy, user, root);
  }
}

export function requireMigratedStateEntry(root: string, entry: string, user = false): void {
  const current = join(root, currentStateName);
  const target = join(current, entry);
  const legacyDirs = stateNames.map((name) => join(root, name)).filter((path) => existsSync(path));
  const entries = [entry];
  if (basename(entry).startsWith(workingTarget)) {
    entries.push(join(dirname(entry), legacyWorkingPrefix + basename(entry).slice(workingTarget.length)));
  }
  if (entry === ".engram_detect.json") entries.push("detect.json");
  checkPending(root, user);
  if (existsSync(target)) return;
  for (const dir of legacyDirs) {
    const legacy = entries.map((name) => join(dir, name)).find((path) => existsSync(path));
    if (!legacy) continue;
    const conflicts = [current, ...legacyDirs.filter((other) => other !== dir)].filter((path) => existsSync(path));
    throw migrationRequired(legacy, user, root, conflicts);
  }
  requireMigratedState(root, user ? root : undefined);
}

/** Check a file or directory addressed through the conventional state directory. */
export function requireMigratedStatePath(path: string): void {
  const target = resolve(path);
  for (let dir = target; dirname(dir) !== dir; dir = dirname(dir)) {
    if (basename(dir) !== currentStateName) continue;
    const root = dirname(dir);
    if (dir === target) requireMigratedState(root);
    else requireMigratedStateEntry(root, relative(dir, target));
    return;
  }
}

export function requireMigratedWorkingFiles(dir: string, user = false): void {
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return;
  for (const name of readdirSync(dir).sort()) {
    if (workingName.test(name) && !existsSync(join(dir, name.replace(workingName, workingTarget)))) {
      const root = basename(dir) === currentStateName ? dirname(dir) : dir;
      throw migrationRequired(join(dir, name), user, root);
    }
  }
}

function checkPending(root: string, user: boolean): void {
  const pending = join(root, pendingMigrationName);
  if (existsSync(pending)) throw migrationRequired(pending, user, root);
}

function checkState(root: string, user: boolean): void {
  checkPending(root, user);
  const current = join(root, currentStateName);
  if (statSync(current, { throwIfNoEntry: false })?.isDirectory()) return;
  const legacy = stateNames.map((name) => join(root, name)).filter((path) => existsSync(path));
  if (legacy.length) {
    const conflicts = [...legacy.slice(1), current].filter((path) => existsSync(path));
    throw migrationRequired(legacy[0]!, user, root, conflicts);
  }
  const config = legacyRootConfigNames.find((name) => existsSync(join(root, name)));
  if (config) {
    const conflicts = projectConfigNames.slice(0, 2).map((name) => join(root, name)).filter((path) => existsSync(path));
    throw migrationRequired(join(root, config), user, root, conflicts);
  }
  if (existsSync(join(root, legacyIgnoreName))) {
    const ignore = join(root, ".engramignore");
    throw migrationRequired(join(root, legacyIgnoreName), user, root, existsSync(ignore) ? [ignore] : []);
  }
  requireMigratedWorkingFiles(root, user);
}

export function requireMigratedState(root: string, home?: string): void {
  checkState(resolve(root), home !== undefined && resolve(root) === resolve(home));
  if (home && resolve(home) !== resolve(root)) checkState(resolve(home), true);
}
