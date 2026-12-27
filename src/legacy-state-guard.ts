import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { currentStateName, stateNames, workingName, workingTarget } from "./legacy-state-names.js";

export function migrationRequired(path: string, user = false): Error {
  const command = user ? "engram migrate-state --user" : "engram migrate-state";
  return new Error(`Legacy Engram state at ${path}. Run ${command} to convert it.`);
}

function checkWorkingFiles(dir: string, user: boolean): void {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir).sort()) {
    if (workingName.test(name) && !existsSync(join(dir, name.replace(workingName, workingTarget)))) {
      throw migrationRequired(join(dir, name), user);
    }
  }
}

function checkState(root: string, user = false): void {
  const current = join(root, currentStateName);
  if (!existsSync(current)) {
    const legacy = stateNames.find((name) => existsSync(join(root, name)));
    if (legacy) throw migrationRequired(join(root, legacy), user);
  }
  checkWorkingFiles(root, user);
  checkWorkingFiles(current, user);
}

export function requireMigratedState(root: string, home?: string): void {
  checkState(resolve(root));
  if (home && resolve(home) !== resolve(root)) checkState(resolve(home), true);
}
