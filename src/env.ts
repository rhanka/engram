import { replacementEnvironmentName } from "./legacy-state-names.js";

/** @deprecated Legacy environment warnings are no longer issued. */
export function clearEngramEnvWarningsForTests(): void {}

export function requireMigratedEnvironmentName(key: string): void {
  const replacement = replacementEnvironmentName(key);
  if (replacement) throw new Error(`${key} is set. Use ${replacement} instead.`);
}

export function requireMigratedEnvironment(env: NodeJS.ProcessEnv = process.env): void {
  for (const key of Object.keys(env)) {
    if (env[key] !== undefined) requireMigratedEnvironmentName(key);
  }
}

/** Read the Engram key. The legacy argument is retained for API compatibility. */
export function engramEnv(
  newKey: string,
  _legacyKey?: string,
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  requireMigratedEnvironment(env);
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
 * Boolean dual-read: false for `0/false/no/off` (case-insensitive),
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
  requireMigratedEnvironment(env);
  const previousValue = env[newKey];
  if (value === undefined) delete env[newKey];
  else env[newKey] = value;
  return () => {
    if (previousValue === undefined) delete env[newKey];
    else env[newKey] = previousValue;
  };
}
