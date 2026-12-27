/**
 * Custom LLM provider registry.
 *
 * Providers are registered in a providers.json file that maps a provider name
 * to its configuration (base_url, default_model, env_key, optional pricing).
 * Two locations are consulted:
 *
 *   1. ~/.engram/providers.json  — the user's own file; always trusted.
 *   2. ./.engram/providers.json  — project-local file that travels with the
 *      repo; gated behind ENGRAM_ALLOW_LOCAL_PROVIDERS=1 because it controls
 *      where the corpus + API key are sent and is a potential exfiltration
 *      channel when a repo is cloned or shared.
 *
 * Every entry's base_url is validated via providerBaseUrlOk() before the
 * provider is accepted. Non-http(s) schemes are rejected; plaintext http to a
 * non-loopback host warns but is allowed (legitimate on-prem LLM gateways).
 *
 *
 * Track F-0831-P2a.
 */
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import os from "node:os";

import { engramEnv } from "./env.js";
import { requireMigratedStatePath } from "./legacy-state-guard.js";
import { legacyStateName } from "./legacy-state-names.js";
import { providerBaseUrlOk } from "./security.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface CustomProviderConfig {
  base_url: string;
  default_model: string;
  env_key: string;
  pricing?: { input: number; output: number };
  [key: string]: unknown;
}

export type CustomProviderMap = Record<string, CustomProviderConfig>;

// ---------------------------------------------------------------------------
// Path helpers
// ---------------------------------------------------------------------------

/** Path to the user's global providers.json (~/.engram/providers.json). */
export function globalProvidersPath(): string {
  return resolve(join(os.homedir(), ".engram", "providers.json"));
}

/** @deprecated Historical path for API compatibility. */
export function legacyGlobalProvidersPath(): string {
  return legacyLocalProvidersPath(os.homedir());
}

/** Path to the project-local providers.json (./.engram/providers.json). */
export function localProvidersPath(root?: string): string {
  return resolve(join(root ?? ".", ".engram", "providers.json"));
}

/** @deprecated Historical path for API compatibility. */
export function legacyLocalProvidersPath(root?: string): string {
  return resolve(join(root ?? ".", legacyStateName, "providers.json"));
}

/** @deprecated Legacy warnings are no longer issued. */
export function clearProviderWarningsForTests(): void {}

/** Options that override the real filesystem paths and env for testing. */
export interface LoadCustomProvidersOptions {
  /** @deprecated Historical option retained for API compatibility. */
  legacyGlobalPath?: string;
  /** @deprecated Historical option retained for API compatibility. */
  legacyLocalPath?: string;
  /** Override global providers.json path (default: ~/.engram/providers.json). */
  globalPath?: string;
  /** Override project-local providers.json path (default: ./.engram/providers.json). */
  localPath?: string;
  /** Override environment variable map (default: process.env). */
  env?: NodeJS.ProcessEnv;
}

// ---------------------------------------------------------------------------
// Main loader
// ---------------------------------------------------------------------------

/**
 * Load custom LLM providers from providers.json files.
 *
 * Returns a map of provider name → config. Built-in providers (anthropic,
 * openai, gemini, mistral, cohere) are never overridden; entries that
 * shadow them are silently dropped.
 */
export function loadCustomProviders(
  options: LoadCustomProvidersOptions = {},
): CustomProviderMap {
  const env = options.env ?? process.env;
  const globalPath = options.globalPath ?? globalProvidersPath();
  const localPath = options.localPath ?? localProvidersPath();

  const allowLocal =
    ["1", "true", "yes"].includes((engramEnv("ENGRAM_ALLOW_LOCAL_PROVIDERS", undefined, env) ?? "").trim().toLowerCase());

  requireMigratedStatePath(globalPath);
  if (allowLocal) requireMigratedStatePath(localPath);

  // Warn if a project-local file exists but the opt-in flag is absent.
  if (existsSync(localPath) && !allowLocal) {
    console.warn(
      `[engram] WARNING: ignoring project-local ${localPath} (custom providers control ` +
        "where your corpus and API key are sent). Set ENGRAM_ALLOW_LOCAL_PROVIDERS=1 to load it.",
    );
  }

  // Built-in provider names that cannot be overridden.
  const BUILTIN_PROVIDERS = new Set([
    "anthropic",
    "openai",
    "gemini",
    "mistral",
    "cohere",
  ]);

  const providers: CustomProviderMap = {};

  // Load local entries first if enabled, so global entries win on name collisions.
  const paths = allowLocal ? [localPath, globalPath] : [globalPath];

  for (const filePath of paths) {
    if (!existsSync(filePath)) continue;
    let data: unknown;
    try {
      data = JSON.parse(readFileSync(filePath, "utf-8"));
    } catch {
      // Skip malformed JSON silently.
      continue;
    }
    if (typeof data !== "object" || data === null || Array.isArray(data)) continue;

    for (const [name, cfg] of Object.entries(data as Record<string, unknown>)) {
      if (typeof name !== "string" || typeof cfg !== "object" || cfg === null || Array.isArray(cfg)) {
        continue;
      }
      if (BUILTIN_PROVIDERS.has(name)) continue;
      // Global wins over local: if we already loaded this name from the local
      // file and now see it in global, overwrite with the trusted global copy.
      const typedCfg = cfg as Record<string, unknown>;
      const baseUrl = String(typedCfg["base_url"] ?? "");
      if (!providerBaseUrlOk(baseUrl, name)) continue;

      const finalCfg: CustomProviderConfig = {
        ...(typedCfg as Omit<CustomProviderConfig, "base_url" | "pricing">),
        base_url: baseUrl,
        default_model: String(typedCfg["default_model"] ?? ""),
        env_key: String(typedCfg["env_key"] ?? ""),
        pricing:
          typeof typedCfg["pricing"] === "object" && typedCfg["pricing"] !== null
            ? (typedCfg["pricing"] as { input: number; output: number })
            : { input: 0, output: 0 },
      };
      providers[name] = finalCfg;
    }
  }

  return providers;
}
