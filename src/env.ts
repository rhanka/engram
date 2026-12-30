/** Read an Engram setting. */
export function engramEnv(key: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  return env[key];
}

export function engramEnvNumber(key: string, fallback: number, env: NodeJS.ProcessEnv = process.env): number {
  const raw = engramEnv(key, env);
  if (!raw?.trim()) return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

/**
 * Boolean read: false for `0/false/no/off` (case-insensitive),
 * true for any other set value, `fallback` when unset.
 */
export function engramEnvBoolean(key: string, fallback: boolean, env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = engramEnv(key, env);
  if (!raw) return fallback;
  return !["0", "false", "no", "off"].includes(raw.toLowerCase());
}

/** Temporarily override one Engram key, preserving the secret-key guard. */
const SECRET_LIKE_KEY = /(KEY|TOKEN|SECRET|PASSWORD|DSN|URL)/;
export function pushEngramEnv(
  key: string,
  value: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): () => void {
  if (SECRET_LIKE_KEY.test(key)) {
    throw new Error(`pushEngramEnv refuses secret-carrying keys (${key}); write the single exact key instead`);
  }
  const previousValue = engramEnv(key, env);
  if (value === undefined) delete env[key];
  else env[key] = value;
  return () => {
    if (previousValue === undefined) delete env[key];
    else env[key] = previousValue;
  };
}
