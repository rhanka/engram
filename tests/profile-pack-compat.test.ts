/** F8 — packed profile compatibility: both profile generations ship and resolve from the packed bytes under both entry conditions, and the 0.30.0 export surface keeps its exact conditions. */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { expect, it } from "vitest";
import { APP_CONTEXT_PIN, APP_CONTEXT_PINNED_RAW_SHA256, getAppContextAssetModel, loadNativeAppContextProfile } from "../src/ontology-guardian/app-context-registry.js";
import type { ProfileVersionIndex } from "../src/profile-version-index.js";
import { REPO_KNOWLEDGE_ASSET_MODEL, REPO_KNOWLEDGE_INDEX, resolveRepoKnowledgeProfileAsset } from "../src/repo-knowledge-assets.js";
import { entryConditions, PACK_LEGACY_CONDITIONS, PACK_TMP, runPackedProfileCompat, verifyPackedProfileCompat } from "../scripts/pack-profile-compat.mjs";
type Packed = Pick<typeof import("../src/index.js"), "buildProfileVersionIndex" | "canonicalTimingSchemaVersion" | "loadRepoKnowledgeNativeRelease" | "parseOntologyProfile">;
const root = join(dirname(fileURLToPath(import.meta.url)), ".."), packedPackage = join(PACK_TMP, "package");
/** F6 delivers the native asset through an isolated lazy loader that refuses instead of reading at import: ask it once, and fail this file rather than pin a stand-in digest. */
const nativeLoad = (() => { const loaded = loadNativeAppContextProfile(); if (!loaded.ok) throw new Error(`shipped native app-context asset must load: ${loaded.code}`); return loaded; })();
const appContextModel = getAppContextAssetModel(), read = (path: string) => readFileSync(join(packedPackage, path), "utf8"), [legacy, nativeProfile] = appContextModel.map(({ asset }) => asset.path) as [string, string];
const release = "profiles/repo-knowledge/0.1.0/manifest.json", frozen = "profiles/repo-knowledge/1";
/** Independent frozen pins (F6/F7): never derived from the shipped manifests, so coordinated manifest/asset drift cannot pass. */
const PINS: Record<string, string> = {
  [legacy]: APP_CONTEXT_PINNED_RAW_SHA256, [nativeProfile]: nativeLoad.rawSha256, [release]: "93ead969bd0f7cfdd4379bb78f9c8a767a80626421df0f5915aac1932e20223f",
  [`${frozen}/manifest.json`]: "e46ec547f5c3ec5747a4a7085dbbf06526c6fa90fadbf080730d52fc2144fc98", [`${frozen}/profile.json`]: "ce83e7c0605d675453cd8e03ae81bafd92af75a8a0dc9cce6b820ae305658e04",
  [`${frozen}/timing.schema.json`]: "6721c5b8c8c832a5788d6fc7139395e48d77f335da74846560877ff2fa62cb24", [`${frozen}/engram-mapping.json`]: "8ad522b49a085e0c585dc5b8ad24b5926d1ed6729e1d820e5179ef706aca2de8",
};
const refused = <Code extends string>(code: Code) => ({ ok: false as const, code }), assets = Object.entries(PINS).map(([path, sha256]) => ({ path, sha256 }));
/** Both generations reach the packed index through the delivered models (F6 asset model, F7 index), never through rows authored here. */
const index = [...appContextModel.map(({ ref, asset }) => ({ ref, path: asset.path })), ...REPO_KNOWLEDGE_INDEX];
const baseRef = { namespace: "engram", ref: "app-context@1", digest: APP_CONTEXT_PIN.contentDigest }, exact = { ...baseRef, ref: "app-context@0.1.0", digest: nativeLoad.pin.contentDigest };
const wrongDigest = { ...exact, digest: APP_CONTEXT_PIN.contentDigest };
/** Required per-claim evidence: entry identity and native lineage. `.ok` alone would accept an index that answers the legacy entry for both pins. */
const required = [[baseRef, null], [exact, baseRef], refused("digest-mismatch")];
const evidence = (resolve: ProfileVersionIndex["resolve"]) => [baseRef, exact, wrongDigest].map((claim) => {
  const found = resolve(claim);
  return found.ok ? [found.entry.pin, found.entry.baseRef ?? null] : found;
});
/** Both packed conditions must agree before either verdict is compared with its expectation. */
const both = (verdicts: unknown[]) => { expect(verdicts).toHaveLength(2); expect(verdicts[0]).toEqual(verdicts[1]); return verdicts[0]; };

it("packs both profile generations and keeps the delivered declarations, assets and index", () => {
  const packed = runPackedProfileCompat({ assets, index });
  expect(packed.ok ? [packed.declarations, packed.assets, Object.keys(PINS).every((path) => packed.files.has(path))] : packed.code).toEqual(["packed", assets.length, true]);
  expect(Object.keys(PINS).every((path) => createHash("sha256").update(read(path), "utf8").digest("hex") === PINS[path])).toBe(true);
  expect(["buildProfileVersionIndex", "canonicalTimingSchemaVersion", "loadRepoKnowledgeNativeRelease"].every((name) => read("dist/index.d.ts").includes(name))).toBe(true);
  expect(index.every(({ path }) => existsSync(join(packedPackage, path))) && new Set(index.map(({ ref }) => ref)).size === index.length && new Set(index.map(({ path }) => path)).size === index.length).toBe(true);
});

it("refuses a source-only tarball, stripped conditions, drift and shadowing with closed codes, never throwing", () => {
  const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { exports: Record<string, unknown>; files: string[] }, declared = (node: unknown): string[] => typeof node === "string" ? [node.slice(2)] : Object.values(node as object).flatMap(declared);
  const packedFiles = declared(manifest.exports), base = { manifest, packedFiles, read: () => "" };
  const timeRef = manifest.exports["./time-reference"] as Record<string, string>, llmMesh = manifest.exports["./llm-mesh"] as Record<string, string>;
  expect(Object.fromEntries(Object.entries(manifest.exports).map(([subpath, entry]) => [subpath, entryConditions(entry)]))).toMatchObject(PACK_LEGACY_CONDITIONS);
  expect(verifyPackedProfileCompat(base)).toMatchObject({ ok: true, declarations: "packed", assets: 0 });
  expect(verifyPackedProfileCompat({ ...base, packedFiles: [] })).toEqual(refused("declaration-missing"));
  expect(verifyPackedProfileCompat({ ...base, packedFiles: packedFiles.filter((path) => path !== "dist/time-reference.cjs") })).toEqual(refused("declaration-missing"));
  expect(verifyPackedProfileCompat({ ...base, manifest: { ...manifest, exports: { ...manifest.exports, "./time-reference": { types: timeRef.types, import: timeRef.import } } } })).toEqual(refused("declaration-missing"));
  expect(verifyPackedProfileCompat({ ...base, manifest: { ...manifest, exports: { ...manifest.exports, "./llm-mesh": { types: llmMesh.types } } } })).toEqual(refused("declaration-missing"));
  expect(verifyPackedProfileCompat({ ...base, legacySubpaths: [".", "./ghost"] })).toEqual(refused("missing-legacy-export"));
  const shipped = { ...base, packedFiles: [...packedFiles, ...Object.keys(PINS)] };
  for (const reader of [() => "x", () => { throw new Error("x"); }]) expect(verifyPackedProfileCompat({ ...shipped, assets: [{ path: legacy, sha256: "0".repeat(64) }], read: reader })).toEqual(refused("digest-drift"));
  expect(verifyPackedProfileCompat({ ...shipped, assets: [{ path: "profiles/missing.yaml" }] })).toEqual(refused("asset-missing"));
  expect(verifyPackedProfileCompat({ ...shipped, index })).toMatchObject({ ok: true, assets: 0 });
  const repoKnowledgeCollisions = [index.map((row) => (row.ref === "repo-knowledge@0.1.0" ? { ...row, path: `${frozen}/manifest.json` } : row)), [...index, { ref: "repo-knowledge@1", path: `${frozen}/manifest.json` }]];
  for (const shadowed of [...repoKnowledgeCollisions, [...index, { ref: "app-context@1", path: legacy }], [{ ref: "app-context@1", path: legacy }, { ref: "app-context@0.1.0", path: legacy }]]) expect(verifyPackedProfileCompat({ ...shipped, index: shadowed })).toEqual(refused("index-shadowed"));
  for (const input of [undefined, null, {}, { manifest: { exports: { ".": { import: 42 } } } }, { ...base, assets: null, index: 42 }]) expect(verifyPackedProfileCompat(input as never)).toEqual(refused("invalid-input"));
});

it("executes both packed conditions: the index, its shadowing refusal and the F7 release come from the delivered package", async () => {
  writeFileSync(join(packedPackage, "probe.mjs"), 'export * from "@sentropic/engram";');
  const entries = [await import(pathToFileURL(join(packedPackage, "probe.mjs")).href) as Packed, createRequire(join(packedPackage, "package.json"))("@sentropic/engram") as Packed];
  const profiles = (entry: Packed) => [entry.parseOntologyProfile(read(legacy), legacy), entry.parseOntologyProfile(read(nativeProfile), nativeProfile)] as const;
  const built = entries.map((entry) => { const [base, native] = profiles(entry); return entry.buildProfileVersionIndex([{ pin: baseRef, profile: base }, { pin: exact, profile: native, baseRef }]); });
  expect(both(built.map((result) => result.ok && evidence(result.index.resolve)))).toEqual(required);
  expect(both(entries.map((entry) => { const [, native] = profiles(entry); return entry.buildProfileVersionIndex([{ pin: exact, profile: native }, { pin: exact, profile: native }]); }))).toEqual(refused("ambiguous-ref"));
  const releases = entries.map((entry) => { const result = entry.loadRepoKnowledgeNativeRelease((path: string) => read(`profiles/repo-knowledge/${path}`)); return result.ok && [Object.keys(result.coordinates).length, result.resolve("cohort"), entry.canonicalTimingSchemaVersion("engram.time-reference/cohort/1")]; });
  expect(both(releases)).toEqual([15, { ok: true, version: "engram.time-reference/cohort/0.1.0" }, "engram.time-reference/cohort/0.1.0"]);
});

it("rf_1 resolves both repo-knowledge generations through the delivered index, never through a test-authored table", () => {
  const delivered = REPO_KNOWLEDGE_ASSET_MODEL.map(({ ref, asset }) => [ref, asset.path, asset.sha256] as const);
  expect(delivered).toEqual([["repo-knowledge@1", `${frozen}/manifest.json`, PINS[`${frozen}/manifest.json`]], ["repo-knowledge@0.1.0", release, PINS[release]]]);
  expect(REPO_KNOWLEDGE_INDEX).toEqual(REPO_KNOWLEDGE_ASSET_MODEL.map(({ ref, asset }) => ({ ref, path: asset.path })));
  const declared = (JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { files: string[] }).files;
  expect(REPO_KNOWLEDGE_INDEX.every(({ path }) => declared.includes(path))).toBe(true);
  for (const [ref, path, sha256] of delivered) {
    expect(createHash("sha256").update(readFileSync(join(root, path), "utf8")).digest("hex")).toBe(sha256);
    expect(resolveRepoKnowledgeProfileAsset({ ref, digest: sha256 })).toEqual({ ok: true, ref, asset: { role: "profile-manifest", path, mediaType: "application/json", sha256 } });
  }
  expect([resolveRepoKnowledgeProfileAsset({ ref: "repo-knowledge@0.1.0", digest: PINS[release] }), resolveRepoKnowledgeProfileAsset({ ref: "repo-knowledge@1", digest: "0".repeat(64) }), resolveRepoKnowledgeProfileAsset({ ref: "repo-knowledge@0.1.1" }), resolveRepoKnowledgeProfileAsset(undefined)]).toEqual([
    { ok: true, ref: "repo-knowledge@0.1.0", asset: { role: "profile-manifest", path: release, mediaType: "application/json", sha256: PINS[release] } }, refused("digest-mismatch"), refused("unknown-ref"), refused("invalid-ref"),
  ]);
});

it("rf_2 catches an index that answers the legacy entry for both valid pins while rejecting an incorrect digest", () => {
  const liar: ProfileVersionIndex = { resolve: (claim) => ([[baseRef.ref, baseRef.digest], [exact.ref, exact.digest]].some(([ref, digest]) => ref === claim.ref && digest === claim.digest) ? { ok: true, entry: { pin: baseRef, projection: {} } } : refused("digest-mismatch")) };
  expect([baseRef, exact, wrongDigest].map((claim) => liar.resolve(claim)).map((found, at) => (at < 2 ? found.ok : found))).toEqual([true, true, refused("digest-mismatch")]);
  expect(evidence(liar.resolve)).not.toEqual(required);
});
