import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { ProfileState } from "./configured-dataprep.js";
import { resolveEngramPaths } from "./paths.js";
import { normalizeProjectConfig, parseProjectConfig } from "./project-config.js";
import type { Extraction, NormalizedOntologyProfile, NormalizedProjectConfig } from "./types.js";

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

export function loadProfileStateContext(profileStatePath: string, profileState = readJson<ProfileState>(profileStatePath)) {
  const profileDir = dirname(resolve(profileStatePath));
  const projectConfigPath = join(profileDir, "project-config.normalized.json");
  return {
    profileState,
    profile: readJson<NormalizedOntologyProfile>(join(profileDir, "ontology-profile.normalized.json")),
    ...(existsSync(projectConfigPath) ? { projectConfig: readJson<NormalizedProjectConfig>(projectConfigPath) } : {}),
  };
}

export function loadProfileValidationContext(profileStatePath: string, profileState?: ProfileState) {
  const context = loadProfileStateContext(profileStatePath, profileState);
  const registryPath = join(dirname(resolve(profileStatePath)), "registry-extraction.json");
  const registryExtraction = existsSync(registryPath) ? readJson<Extraction>(registryPath) : undefined;
  return { ...context, registryExtraction };
}

export async function loadConfiguredValidationContext(configPath: string, root: string, stateDir?: string) {
  const config = normalizeProjectConfig(parseProjectConfig(readFileSync(configPath, "utf8"), configPath), configPath);
  const { profile } = resolveEngramPaths({ root, stateDir: stateDir ?? config.outputs.state_dir });
  if (existsSync(profile.state) && existsSync(profile.registryExtraction)) {
    const state = readJson<ProfileState>(profile.state);
    if (state.project_config_path === config.sourcePath && state.ontology_profile_path === config.profile.resolvedPath) {
      return loadProfileValidationContext(profile.state, state);
    }
  }
  const { preflightConfiguredProfile } = await import("./profile-preflight.js");
  return preflightConfiguredProfile(configPath, root, undefined, { validationOnly: true });
}
