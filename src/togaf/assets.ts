import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Pin } from "../ontology-guardian/types.js";
import { PROFILE_BUNDLE_SCHEMA_0_1_0 } from "../profile-bundle.js";
import { scanJsonDuplicateKeys } from "../status-confidence/vocabulary-parse.js";

export const TOGAF_REF = "togaf@0.1.0";
const members = ["profile.yaml", "semantics.json", "archimate.json", "discovery.json", "README.md"];
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const decode = (bytes: Uint8Array) => new TextDecoder("utf-8", { fatal: true }).decode(bytes);

export interface TogafAssets {
  readonly profilesRoot: string;
  readonly indexDigest: string;
  readonly registryDigest: string;
}

function json(bytes: Uint8Array): unknown {
  const text = decode(bytes);
  assert(scanJsonDuplicateKeys(text).ok);
  return JSON.parse(text);
}

/** Read only fixed member names. The manifest never supplies filesystem paths. */
export function readTogafAssets({ profilesRoot, indexDigest, registryDigest }: TogafAssets) {
  const directory = join(profilesRoot, "togaf", "0.1.0");
  const entries = readdirSync(directory, { withFileTypes: true });
  assert.deepEqual(entries.map(e => e.isFile() && e.name).sort(), [...members, "manifest.json"].sort());
  const raw = readFileSync(join(directory, "manifest.json"));
  const manifestDigest = sha(raw);
  assert.equal(indexDigest, manifestDigest);
  assert.equal(registryDigest, manifestDigest);
  const manifest = json(raw) as { nativePin: Pin; nativeBundleDigest: string; bundleDigest: string };
  const { nativePin, nativeBundleDigest, bundleDigest } = manifest;
  const bytes = members.map(name => readFileSync(join(directory, name)));
  const files = members.map((path, i) => ({ path, sha256: sha(bytes[i]!) }));
  assert.deepEqual(manifest, {
    profile: TOGAF_REF, directory: "0.1.0", versionScheme: "semver-0.x", nativePin,
    bundleFormat: PROFILE_BUNDLE_SCHEMA_0_1_0, nativeBundleDigest, bundleDigest, files,
  });
  return {
    manifestDigest, nativePin, nativeBundleDigest, bundleDigest,
    hashes: files.map(file => file.sha256) as [string, string, string, string, string],
    yaml: decode(bytes[0]!), semantics: json(bytes[1]!), archimate: json(bytes[2]!), discovery: json(bytes[3]!),
  };
}
