// fragrance@0.1.0 release resolution (design note r3 §1.3, §5.1).
// The directory keeps the existing engram convention — `profiles/<id>/<major>/`,
// as profiles/repo-knowledge/1 and profiles/app-context/v1 do — and is only a
// lookup key. The exact release identity comes from manifest.json, so nothing
// parses a version out of a path and a reformatted artefact is a new release.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import type { Digest } from "../ontology-guardian/types.js";
import type { NormalizedOntologyProfile } from "../types.js";
import { contextDigest, verifyFragranceContext } from "./context.js";
import { checkFragranceManifest, parseFragranceManifest, type FragranceReleaseManifest } from "./manifest.js";
import { loadFragranceProfile } from "./profile.js";

export const FRAGRANCE_PROFILE_ID = "fragrance";
export const FRAGRANCE_DOMAIN_VERSION = "0.1.0";
export const FRAGRANCE_PROFILES_ROOT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "profiles",
);

/** Owner rule: domain releases stay on 0.x semver; no ranges, no prerelease. */
const RELEASE_REF = /^([a-z][a-z0-9-]{0,63})@(0)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export type FragranceReleaseRefusalCode =
  | "invalid_release_ref"
  | "unknown_profile"
  | "unknown_release"
  | "manifest_mismatch"
  | "invalid_manifest"
  | "invalid_profile"
  | "profile_identity_mismatch"
  | "digest_mismatch"
  | "context_mismatch";

export interface FragranceReleaseRefusal {
  readonly ok: false;
  readonly refusal: FragranceReleaseRefusalCode;
  readonly detail: string;
}

export interface FragranceRelease {
  readonly ref: string;
  readonly id: string;
  readonly domainVersion: string;
  readonly nativeVersion: string;
  readonly directory: string;
  readonly manifestPath: string;
  readonly profilePath: string;
  readonly contextPath: string;
  readonly bundleDigest: Digest;
  readonly profileDigest: Digest;
  readonly contextDigest: Digest;
  readonly manifest: FragranceReleaseManifest;
  readonly profile: NormalizedOntologyProfile;
}

export type FragranceReleaseParse =
  | { readonly ok: true; readonly id: string; readonly version: string }
  | FragranceReleaseRefusal;

export type FragranceReleaseResolution =
  | { readonly ok: true; readonly release: FragranceRelease }
  | FragranceReleaseRefusal;

function refuse(refusal: FragranceReleaseRefusalCode, detail: string): FragranceReleaseRefusal {
  return { ok: false, refusal, detail };
}

export function parseFragranceReleaseRef(ref: string): FragranceReleaseParse {
  const match = RELEASE_REF.exec(ref);
  if (match === null) {
    return refuse("invalid_release_ref", `release reference ${JSON.stringify(ref)} is not <profile>@0.<minor>.<patch>`);
  }
  return { ok: true, id: match[1]!, version: `${match[2]}.${match[3]}.${match[4]}` };
}

export function resolveFragranceRelease(
  ref: string,
  options: { readonly profilesRoot?: string } = {},
): FragranceReleaseResolution {
  const parsed = parseFragranceReleaseRef(ref);
  if (!parsed.ok) return parsed;
  if (parsed.id !== FRAGRANCE_PROFILE_ID) {
    return refuse("unknown_profile", `${parsed.id} is not the ${FRAGRANCE_PROFILE_ID} profile`);
  }
  const major = parsed.version.split(".")[0]!;
  const directory = join(options.profilesRoot ?? FRAGRANCE_PROFILES_ROOT, parsed.id, major);
  const manifestPath = join(directory, "manifest.json");
  if (!existsSync(manifestPath)) {
    return refuse("unknown_release", `no release directory for ${parsed.id}@${parsed.version} at ${directory}`);
  }
  const read = parseFragranceManifest(readFileSync(manifestPath, "utf-8"));
  if (!read.ok) return refuse("invalid_manifest", `${manifestPath}: ${read.detail}`);
  const manifest = read.manifest;
  const mismatch = checkFragranceManifest(manifest, { ref, id: parsed.id, version: parsed.version, major });
  if (mismatch !== null) return refuse("manifest_mismatch", `${manifestPath} ${mismatch}`);
  const profilePath = join(directory, "profile.yaml");
  const contextPath = join(directory, "context.jsonld");
  if (!existsSync(profilePath) || !existsSync(contextPath)) {
    return refuse("invalid_manifest", `${manifestPath} declares artefacts that are not published`);
  }
  const profileBytes = readFileSync(profilePath, "utf-8");
  const contextBytes = readFileSync(contextPath, "utf-8");
  const loaded = loadFragranceProfile(profileBytes, profilePath);
  if (!loaded.ok) return refuse("invalid_profile", `${profilePath}: ${loaded.detail}`);
  const bundle = loaded.bundle;
  if (bundle.profile.id !== manifest.nativePin.id || bundle.profile.version !== manifest.nativePin.version) {
    return refuse(
      "profile_identity_mismatch",
      `${profilePath} is ${bundle.profile.id}@${bundle.profile.version}, manifest pins ` +
      `${manifest.nativePin.id}@${manifest.nativePin.version}`,
    );
  }
  const bytes: Record<string, Digest> = {
    "profile.yaml": contextDigest(profileBytes),
    "context.jsonld": contextDigest(contextBytes),
  };
  for (const { path, sha256 } of manifest.artefacts) {
    const digest = bytes[path];
    if (digest !== undefined && digest !== sha256) {
      return refuse("digest_mismatch", `${path} digest ${digest} does not match the manifest ${sha256}`);
    }
  }
  const verified = verifyFragranceContext(bundle.profile, contextBytes, bytes["context.jsonld"]);
  if (!verified.ok) {
    return verified.code === "digest_mismatch"
      ? refuse("digest_mismatch", `context.jsonld: ${verified.detail}`)
      : refuse("context_mismatch", `context.jsonld: ${verified.code} ${verified.detail}`);
  }
  if (bundle.bundleDigest !== manifest.bundleDigest) {
    return refuse("digest_mismatch", `bundle digest ${bundle.bundleDigest} does not match the manifest ${manifest.bundleDigest}`);
  }
  return {
    ok: true,
    release: {
      ref,
      id: parsed.id,
      domainVersion: parsed.version,
      nativeVersion: bundle.profile.version,
      directory,
      manifestPath,
      profilePath,
      contextPath,
      bundleDigest: bundle.bundleDigest,
      profileDigest: bundle.profileDigest,
      contextDigest: contextDigest(contextBytes),
      manifest,
      profile: bundle.profile,
    },
  };
}
