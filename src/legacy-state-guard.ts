import { existsSync, readdirSync, statSync } from "node:fs";
import os from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { currentStateName, legacyIgnoreCountKey, legacyIgnoreName, legacyRootConfigNames, legacyStateName, legacyWorkingPrefix, pendingMigrationName, stateNames, workingName, workingTarget } from "./legacy-state-names.js";
import type { DetectionResult } from "./types.js";

export class StateMigrationRequired extends Error {}

export function migrationRequired(path: string, user = false, root?: string, conflicts: string[] = []): StateMigrationRequired {
  user ||= root !== undefined && resolve(root) === resolve(os.homedir());
  const command = user ? "engram migrate-state --user" : "engram migrate-state";
  const from = root && !user ? ` from ${root}` : "";
  const move = conflicts.length > 0
    ? ` First move ${conflicts.join(", ")} aside to avoid a migration collision. After conversion, merge back the current data you want to keep.`
    : "";
  return new StateMigrationRequired(`Legacy Engram state at ${path}. Run ${command}${from} to preview conversion, then rerun with --apply.${move}`);
}

export function requireMigratedDetection(detection: DetectionResult, path: string, root?: string): DetectionResult {
  if (Object.hasOwn(detection, legacyIgnoreCountKey)) {
    throw migrationRequired(`${path} (detection field ${legacyIgnoreCountKey})`, false, root);
  }
  return detection;
}

function workspaceMigrationRequired(path: string, root: string, user = false, keepLegacyDir?: string, extras: string[] = []) {
  const legacyDirs = stateNames.map((name) => join(root, name)).filter((dir) => existsSync(dir));
  const conflicts = [
    ...(legacyDirs.length ? [join(root, currentStateName)] : []),
    ...legacyDirs.filter((dir) => dir !== (keepLegacyDir ?? legacyDirs[0])),
    ...extras,
  ].filter((target) => existsSync(target));
  return migrationRequired(path, user, root, conflicts);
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
  if (legacy) throw workspaceMigrationRequired(join(root, legacy), root, user);
}

export function requireMigratedIgnore(root: string, user = false): void {
  const legacy = join(root, legacyIgnoreName);
  if (!existsSync(join(root, ".engramignore")) && existsSync(legacy)) {
    throw workspaceMigrationRequired(legacy, root, user);
  }
}

export function requireMigratedStateEntry(root: string, entry: string, user = false): void {
  root = resolve(root);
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
    throw workspaceMigrationRequired(legacy, root, user, dir);
  }
  requireMigratedState(root, user ? root : undefined);
}

/** Check a file or directory addressed through the conventional state directory. */
export function requireMigratedStatePath(path: string): void {
  const target = resolve(path);
  const root = stateWorkspaceForPath(target);
  if (!root) return;
  const dir = join(root, currentStateName);
  if (dir === target) requireMigratedState(root);
  else requireMigratedStateEntry(root, relative(dir, target));
}

export function stateWorkspaceForPath(path: string): string | undefined {
  for (let dir = resolve(path); dirname(dir) !== dir; dir = dirname(dir)) {
    if (basename(dir) === currentStateName) return dirname(dir);
  }
  return undefined;
}

export function requireMigratedWorkingFile(path: string, legacy: string): void {
  requireMigratedStatePath(path);
  if (legacy !== path && !existsSync(path) && existsSync(legacy)) {
    throw workspaceMigrationRequired(legacy, stateWorkspaceForPath(path) ?? dirname(resolve(path)));
  }
}

export function requireMigratedWorkingFiles(dir: string, user = false): void {
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return;
  for (const name of readdirSync(dir).sort()) {
    if (workingName.test(name) && !existsSync(join(dir, name.replace(workingName, workingTarget)))) {
      const root = basename(dir) === currentStateName ? dirname(dir) : dir;
      throw workspaceMigrationRequired(join(dir, name), root, user);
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
  if (legacy[0]) throw workspaceMigrationRequired(legacy[0], root, user);
  const config = legacyRootConfigNames.find((name) => existsSync(join(root, name)));
  if (config) {
    const targets = projectConfigNames.slice(0, 2).map((name) => join(root, name));
    throw workspaceMigrationRequired(join(root, config), root, user, undefined, targets);
  }
  if (existsSync(join(root, legacyIgnoreName))) {
    const ignore = join(root, ".engramignore");
    throw workspaceMigrationRequired(join(root, legacyIgnoreName), root, user, undefined, [ignore]);
  }
  const working = statSync(root, { throwIfNoEntry: false })?.isDirectory()
    ? readdirSync(root).sort().find((name) => workingName.test(name))
    : undefined;
  if (working) {
    throw workspaceMigrationRequired(join(root, working), root, user, undefined, [join(root, working.replace(workingName, workingTarget))]);
  }
}

export function requireMigratedState(root: string, home?: string): void {
  checkState(resolve(root), home !== undefined && resolve(root) === resolve(home));
  if (home && resolve(home) !== resolve(root)) checkState(resolve(home), true);
}
