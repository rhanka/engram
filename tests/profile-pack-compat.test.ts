/** F8 — packed profile compatibility: both asset generations ship, the version index resolves from packed bytes, the 0.30.0 export surface survives. */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { APP_CONTEXT_ASSET_MODEL, APP_CONTEXT_NATIVE_PIN, APP_CONTEXT_NATIVE_RAW_SHA256, APP_CONTEXT_PIN, APP_CONTEXT_PINNED_RAW_SHA256 } from "../src/ontology-guardian/app-context-registry.js";
import { parseOntologyProfile } from "../src/ontology-profile.js";
import { buildProfileVersionIndex } from "../src/profile-version-index.js";
import { verifyPackedProfileCompat, runPackedProfileCompat } from "../scripts/pack-profile-compat.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const [legacy, native] = APP_CONTEXT_ASSET_MODEL.map(({ asset }) => asset.path);
const frozen = "profiles/repo-knowledge/1", release = "profiles/repo-knowledge/0.1.0/manifest.json";
const manifest = JSON.parse(readFileSync(join(root, release), "utf8")) as { predecessor: { digest: string }; files: { path: string; sha256: string }[] };
const assets = [
  { path: legacy, sha256: APP_CONTEXT_PINNED_RAW_SHA256 },
  { path: native, sha256: APP_CONTEXT_NATIVE_RAW_SHA256 },
  { path: release },
  { path: `${frozen}/manifest.json`, sha256: manifest.predecessor.digest },
  ...manifest.files.map(({ path, sha256 }) => ({ path: `${frozen}/${path}`, sha256 })),
];
const index = [
  { ref: "app-context@1", path: legacy },
  { ref: "app-context@0.1.0", path: native },
  { ref: "repo-knowledge@1", path: `${frozen}/manifest.json` },
  { ref: "repo-knowledge@0.1.0", path: release },
];

it("packs both profile generations and resolves the version index from the packed bytes", () => {
  const packed = runPackedProfileCompat({ assets, index });
  expect(packed.ok && packed.assets).toBe(assets.length);
  if (!packed.ok) return;
  const load = (path: string) => parseOntologyProfile(packed.files.get(path) ?? "", path);
  const baseRef = { namespace: "engram", ref: "app-context@1", digest: APP_CONTEXT_PIN.contentDigest };
  const exact = { ...baseRef, ref: "app-context@0.1.0", digest: APP_CONTEXT_NATIVE_PIN.contentDigest };
  const built = buildProfileVersionIndex([{ pin: baseRef, profile: load(legacy) }, { pin: exact, profile: load(native), baseRef }]);
  expect(built.ok && built.index.resolve(exact)).toMatchObject({ ok: true, entry: { pin: exact, baseRef } });
  expect([packed.files.has(legacy), packed.files.has(native), packed.declarations]).toEqual([true, true, packed.built ? "packed" : "source"]);
});

it("fails a missing old export, a drifted digest and a shadowed index with a closed code and never throws", () => {
  const base = { manifest: { exports: { ".": { types: "./dist/index.d.ts", import: "./dist/index.js" } }, files: [] }, packedFiles: ["dist/index.js", "dist/index.d.ts"], legacySubpaths: ["."], read: () => "x" };
  for (const legacySubpaths of [[".", "./profile-bundle"], [".", "./sheet-ontology/browser"]]) {
    expect(verifyPackedProfileCompat({ ...base, legacySubpaths })).toEqual({ ok: false, code: "missing-legacy-export" });
  }
  expect(verifyPackedProfileCompat({ ...base, manifest: { exports: { ".": { import: "./dist/index.js" } }, files: [] } })).toEqual({ ok: false, code: "declaration-missing" });
  expect(verifyPackedProfileCompat(base).ok).toBe(true);
  expect(verifyPackedProfileCompat({ ...base, packedFiles: ["dist/index.js"] })).toEqual({ ok: false, code: "declaration-missing" });
  expect(verifyPackedProfileCompat({ ...base, assets })).toEqual({ ok: false, code: "asset-missing" });
  const shipped = { ...base, packedFiles: [...base.packedFiles, ...assets.map(({ path }) => path)] };
  expect(verifyPackedProfileCompat({ ...shipped, assets: [{ path: legacy, sha256: "0".repeat(64) }] })).toEqual({ ok: false, code: "digest-drift" });
  expect(verifyPackedProfileCompat({ ...shipped, read: () => { throw new Error("x"); }, assets: [{ path: legacy, sha256: "0".repeat(64) }] })).toEqual({ ok: false, code: "digest-drift" });
  expect(verifyPackedProfileCompat({ ...shipped, index })).toMatchObject({ ok: true, assets: 0 });
  expect(verifyPackedProfileCompat({ ...shipped, index: [...index, { ref: "app-context@1", path: legacy }] })).toEqual({ ok: false, code: "index-shadowed" });
  expect(verifyPackedProfileCompat({ ...shipped, index: [{ ref: "app-context@1", path: legacy }, { ref: "app-context@0.1.0", path: legacy }] })).toEqual({ ok: false, code: "index-shadowed" });
  for (const input of [undefined, {}, { manifest: { exports: { ".": { import: 42 } } } }]) expect(verifyPackedProfileCompat(input as never)).toEqual({ ok: false, code: "invalid-input" });
});
