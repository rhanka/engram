import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Pin } from "../ontology-guardian/types.js";
import { PROFILE_BUNDLE_SCHEMA_0_1_0 } from "../profile-bundle.js";
import { scanJsonDuplicateKeys } from "../status-confidence/vocabulary-parse.js";

export const MANUFACTURED_REF = "manufactured@0.1.0";
export const MANUFACTURED_MEMBERS = [
  "profile.yaml", "semantics.json", "discovery.json", "README.md",
] as const;

const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const decode = (bytes: Uint8Array) => new TextDecoder("utf-8", { fatal: true }).decode(bytes);

export interface ManufacturedAssets {
  readonly profilesRoot: string;
  readonly indexDigest: string;
  readonly registryDigest: string;
}

export type MemberHashes = readonly [profile: string, semantics: string, discovery: string, readme: string];

function parseJson(bytes: Uint8Array): unknown {
  const text = decode(bytes);
  assert(scanJsonDuplicateKeys(text).ok);
  return JSON.parse(text);
}

/** Compute the release bundle digest over verified native bundle and member hashes. */
export function manufacturedBundleDigest(nativeBundleDigest: string, hashes: MemberHashes): string {
  return createHash("sha256")
    .update(JSON.stringify(["engram.manufactured/0.1.0", nativeBundleDigest, ...hashes]))
    .digest("hex");
}

/** Read only fixed member names. The manifest never supplies filesystem paths. */
export function readManufacturedAssets({ profilesRoot, indexDigest, registryDigest }: ManufacturedAssets) {
  const directory = join(profilesRoot, "manufactured", "0.1.0");
  const entries = readdirSync(directory, { withFileTypes: true });
  assert.deepEqual(
    entries.map(e => (e.isFile() ? e.name : false)).sort(),
    [...MANUFACTURED_MEMBERS, "manifest.json"].sort(),
  );
  const raw = readFileSync(join(directory, "manifest.json"));
  const manifestDigest = sha(raw);
  assert.equal(indexDigest, manifestDigest);
  assert.equal(registryDigest, manifestDigest);
  const manifest = parseJson(raw) as {
    nativePin: Pin;
    nativeBundleDigest: string;
    bundleDigest: string;
  };
  const { nativePin, nativeBundleDigest, bundleDigest } = manifest;
  const bytes = MANUFACTURED_MEMBERS.map(name => readFileSync(join(directory, name)));
  const files = MANUFACTURED_MEMBERS.map((path, i) => ({ path, sha256: sha(bytes[i]!) }));
  assert.deepEqual(manifest, {
    profile: MANUFACTURED_REF,
    directory: "0.1.0",
    versionScheme: "semver-0.x",
    nativePin,
    bundleFormat: PROFILE_BUNDLE_SCHEMA_0_1_0,
    nativeBundleDigest,
    bundleDigest,
    files,
  });
  return {
    manifestDigest,
    nativePin,
    nativeBundleDigest,
    bundleDigest,
    hashes: files.map(file => file.sha256) as unknown as MemberHashes,
    yaml: decode(bytes[0]!),
    semantics: parseJson(bytes[1]!),
    discovery: parseJson(bytes[2]!),
  };
}
