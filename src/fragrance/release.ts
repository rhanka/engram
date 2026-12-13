import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import type { Digest } from "../ontology-guardian/types.js";
import type { NormalizedOntologyProfile } from "../types.js";
import { readFragranceArtefacts, readFragranceFile } from "./artefacts.js";
import { verifyFragranceContext } from "./context.js";
import { checkFragranceManifest, parseFragranceManifest, type FragranceReleaseManifest } from "./manifest.js";
import { loadFragranceProfile } from "./profile.js";
import { checkFragranceSemantics } from "./semantics.js";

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
  const file = readFragranceFile(manifestPath);
  if (!file.ok) return refuse(file.missing ? "unknown_release" : "invalid_manifest", file.detail);
  const read = parseFragranceManifest(file.bytes);
  if (!read.ok) return refuse("invalid_manifest", `${manifestPath}: ${read.detail}`);
  const manifest = read.manifest;
  const mismatch = checkFragranceManifest(manifest, { ref, id: parsed.id, version: parsed.version, major });
  if (mismatch !== null) return refuse("manifest_mismatch", `${manifestPath} ${mismatch}`);
  const profilePath = join(directory, "profile.yaml");
  const contextPath = join(directory, "context.jsonld");
  const published = readFragranceArtefacts(directory, manifest.artefacts);
  if (!published.ok) return published;
  const { artefacts } = published;
  const loaded = loadFragranceProfile(artefacts.get("profile.yaml")!.toString("utf8"), profilePath);
  if (!loaded.ok) return refuse("invalid_profile", `${profilePath}: ${loaded.detail}`);
  const bundle = loaded.bundle;
  if (bundle.profile.id !== manifest.nativePin.id || bundle.profile.version !== manifest.nativePin.version) {
    return refuse(
      "profile_identity_mismatch",
      `${profilePath} is ${bundle.profile.id}@${bundle.profile.version}, manifest pins ` +
      `${manifest.nativePin.id}@${manifest.nativePin.version}`,
    );
  }
  if (bundle.profileDigest !== manifest.nativePin.contentDigest) {
    return refuse("digest_mismatch", "native pin contentDigest does not match the profile");
  }
  if (bundle.bundleDigest !== manifest.bundleDigest) {
    return refuse("digest_mismatch", `bundle digest ${bundle.bundleDigest} does not match the manifest ${manifest.bundleDigest}`);
  }
  const generated = Buffer.from(`${JSON.stringify(bundle.nativeBundle, null, 2)}\n`);
  if (!artefacts.get("bundle.json")!.equals(generated)) {
    return refuse("digest_mismatch", "bundle.json does not match the generated bundle");
  }
  const semantics = checkFragranceSemantics(artefacts.get("semantics.json")!, bundle.profile);
  if (semantics !== null) return refuse("invalid_profile", `semantics.json: ${semantics}`);
  const contextBinding = manifest.artefacts.find(({ path }) => path === "context.jsonld")!;
  const verified = verifyFragranceContext(bundle.profile, artefacts.get("context.jsonld")!, contextBinding.sha256);
  if (!verified.ok) {
    return verified.code === "digest_mismatch"
      ? refuse("digest_mismatch", `context.jsonld: ${verified.detail}`)
      : refuse("context_mismatch", `context.jsonld: ${verified.code} ${verified.detail}`);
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
      contextDigest: verified.digest,
      manifest,
      profile: bundle.profile,
    },
  };
}
