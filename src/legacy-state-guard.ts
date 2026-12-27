import { existsSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { currentStateName, legacyIgnoreName, legacyRootConfigNames, legacyStateName, pendingMigrationName, stateNames, workingName, workingTarget } from "./legacy-state-names.js";

export function migrationRequired(path: string, user = false): Error {
  const command = user ? "engram migrate-state --user" : "engram migrate-state";
  return new Error(`Legacy Engram state at ${path}. Run ${command} to convert it.`);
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
  if (projectConfigNames.some((name) => existsSync(join(root, name)))) return;
  const legacy = legacyProjectConfigNames.find((name) => existsSync(join(root, name)));
  if (legacy) throw migrationRequired(join(root, legacy), user);
}

export function requireMigratedIgnore(root: string, user = false): void {
  const legacy = join(root, legacyIgnoreName);
  if (!existsSync(join(root, ".engramignore")) && existsSync(legacy)) {
    throw migrationRequired(legacy, user);
  }
}

export function requireMigratedStateEntry(root: string, entry: string, user = false): void {
  if (existsSync(join(root, currentStateName, entry))) return;
  const legacy = stateNames.map((name) => join(root, name, entry)).find((path) => existsSync(path));
  if (legacy) throw migrationRequired(legacy, user);
}

export function requireMigratedWorkingFiles(dir: string, user = false): void {
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return;
  for (const name of readdirSync(dir).sort()) {
    if (workingName.test(name) && !existsSync(join(dir, name.replace(workingName, workingTarget)))) {
      throw migrationRequired(join(dir, name), user);
    }
  }
}

function checkState(root: string, user = false): void {
  const pending = join(root, pendingMigrationName);
  if (existsSync(pending)) throw migrationRequired(pending, user);
  const current = join(root, currentStateName);
  if (!existsSync(current)) {
    const legacy = stateNames.find((name) => existsSync(join(root, name)));
    if (legacy) throw migrationRequired(join(root, legacy), user);
  }
  requireMigratedStateEntry(root, "graph.json", user);
  requireMigratedStateEntry(root, "providers.json", user);
  requireMigratedConfig(root, user);
  requireMigratedIgnore(root, user);
  requireMigratedWorkingFiles(root, user);
  requireMigratedWorkingFiles(current, user);
}

export function requireMigratedState(root: string, home?: string): void {
  checkState(resolve(root));
  if (home && resolve(home) !== resolve(root)) checkState(resolve(home), true);
}
