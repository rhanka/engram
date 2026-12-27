import { legacyEnvironmentNames, newName, oldName, replacementEnvironmentName } from "./legacy-state-names.js";

export class EnvironmentMigrationRequired extends Error {}

let projectLegacyKeys: ReadonlySet<string> = new Set();

/** Remember only the names found in the active project's dotenv file. */
export function trackProjectLegacyKeys(keys: ReadonlySet<string>): () => void {
  const previous = projectLegacyKeys;
  projectLegacyKeys = keys;
  return () => { projectLegacyKeys = previous; };
}

/** @deprecated Legacy environment warnings are no longer issued. */
export function clearEngramEnvWarningsForTests(): void {}

export function requireMigratedEnvironmentName(key: string): void {
  const replacement = replacementEnvironmentName(key);
  if (replacement && replacement !== "ENGRAM_GATE") {
    throw new EnvironmentMigrationRequired(`${key} is set. Use ${replacement} instead.`);
  }
}

export function requireMigratedEnvironment(env: NodeJS.ProcessEnv = process.env): void {
  for (const key of Object.keys(env)) {
    if (env[key] !== undefined) requireMigratedEnvironmentName(key);
  }
}

/** Read an Engram setting and diagnose only its former alias. */
export function engramEnv(
  newKey: string,
  legacyKey?: string,
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  const prefix = newName.toUpperCase() + "_";
  const inferred = newKey.startsWith(prefix) ? `${oldName.toUpperCase()}_${newKey.slice(prefix.length)}` : "";
  const formerKey = legacyKey ?? (legacyEnvironmentNames.has(inferred) ? inferred : undefined);
  if (formerKey !== undefined && (env[formerKey] !== undefined ||
      (env === process.env && projectLegacyKeys.has(formerKey)))) {
    requireMigratedEnvironmentName(formerKey);
  }
  return env[newKey];
}

export function engramEnvNumber(
  newKey: string,
  legacyKey: string | undefined,
  fallback: number,
  env: NodeJS.ProcessEnv = process.env,
): number {
  const raw = engramEnv(newKey, legacyKey, env);
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

/**
 * Boolean read: false for `0/false/no/off` (case-insensitive),
 * true for any other set value, `fallback` when unset.
 */
export function engramEnvBoolean(
  newKey: string,
  legacyKey: string | undefined,
  fallback: boolean,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const raw = engramEnv(newKey, legacyKey, env);
  if (!raw) return fallback;
  return !["0", "false", "no", "off"].includes(raw.toLowerCase());
}

/** Temporarily override one Engram key, preserving the secret-key guard. */
const SECRET_LIKE_KEY = /(KEY|TOKEN|SECRET|PASSWORD|DSN|URL)/;
export function pushEngramEnv(
  newKey: string,
  legacyKey: string | undefined,
  value: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): () => void {
  if (SECRET_LIKE_KEY.test(newKey) || (legacyKey !== undefined && SECRET_LIKE_KEY.test(legacyKey))) {
    throw new Error(
      `pushEngramEnv refuses secret-carrying keys (${newKey}); write the single exact key instead`,
    );
  }
  requireMigratedEnvironmentName(newKey);
  const previousValue = engramEnv(newKey, legacyKey, env);
  if (value === undefined) delete env[newKey];
  else env[newKey] = value;
  return () => {
    if (previousValue === undefined) delete env[newKey];
    else env[newKey] = previousValue;
  };
}
