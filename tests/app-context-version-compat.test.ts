import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { appContextNodeId } from "../src/app-context/node-id.js";
import { normalizeOntologyProfile, parseOntologyProfile, validateOntologyProfile } from "../src/ontology-profile.js";
import { buildProfileVersionIndex } from "../src/profile-version-index.js";
import { bundleProfileCanonical } from "../src/profile-bundle.js";
import * as registry from "../src/ontology-guardian/app-context-registry.js";

const { APP_CONTEXT_ASSET_MODEL, APP_CONTEXT_CANONICAL_REF, APP_CONTEXT_NATIVE_PIN, APP_CONTEXT_NATIVE_RAW_SHA256,
  APP_CONTEXT_NATIVE_REF, APP_CONTEXT_PIN, APP_CONTEXT_PINNED_RAW_SHA256, ENVELOPE_APP_CONTEXT_V1,
  PAYLOAD_APP_CONTEXT_V1, RECORD_APP_CONTEXT_V1, resolveAppContextProfileAsset } = registry;
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const sha = (path: string) => createHash("sha256").update(readFileSync(join(root, path), "utf8")).digest("hex");
const load = (path: string) => parseOntologyProfile(readFileSync(join(root, path), "utf8"), path);
const refused = (code: string) => ({ ok: false, code });
const legacy = "profiles/app-context/v1/profile.yaml", native = "profiles/app-context/0.1.0/profile.yaml";

it("resolves both app-context paths from the package asset model", () => {
  expect(APP_CONTEXT_ASSET_MODEL.map(({ ref, canonicalRef, schemaProfile, asset: a }) => [ref, canonicalRef, schemaProfile, a.path])).toEqual([
    ["app-context@1", "engram:app-context@1", "app-context/1", legacy],
    ["app-context@0.1.0", "engram:app-context@0.1.0", "app-context/0.1.0", native],
  ]);
  for (const entry of APP_CONTEXT_ASSET_MODEL) {
    expect(resolveAppContextProfileAsset({ ref: entry.ref, digest: entry.asset.sha256 })).toEqual({ ok: true, ...entry });
    expect(entry.asset).toMatchObject({ role: "profile-data", mediaType: "application/yaml" });
    expect(sha(entry.asset.path)).toBe(entry.asset.sha256);
    expect(validateOntologyProfile(load(entry.asset.path))).toEqual([]);
  }
  expect(load(native).data_model?.format).toBe("engram.data-model/0.1.0");
  expect(normalizeOntologyProfile(load(native)).profile_hash).toBe(APP_CONTEXT_NATIVE_PIN.contentDigest);
  expect(Object.keys(load(native).node_types ?? {})).toEqual(Object.keys(load(legacy).node_types ?? {}));
  const baseRef = { namespace: "engram", ref: "app-context@1", digest: APP_CONTEXT_PIN.contentDigest };
  const exact = { ...baseRef, ref: "app-context@0.1.0", digest: APP_CONTEXT_NATIVE_PIN.contentDigest };
  const built = buildProfileVersionIndex([{ pin: baseRef, profile: load(legacy) }, { pin: exact, profile: load(native), baseRef }]);
  expect(built.ok && built.index.resolve(exact)).toMatchObject({ ok: true, entry: { pin: exact, baseRef } });
  const canonical = bundleProfileCanonical(load(native));
  expect(canonical.ok && [canonical.bundle.schema, canonical.bundle.profilePin]).toEqual(["engram.profile-bundle/0.1.0", APP_CONTEXT_NATIVE_PIN]);
});

it("keeps the exact legacy fields, ids and salts", () => {
  expect(ENVELOPE_APP_CONTEXT_V1).toMatchObject({ id: "sentropic.engram.app-context", entryVersion: "1.0.0", parameters: { schemaVersion: "1" },
    compatibility: { schemaProfiles: ["app-context/1"] }, assets: [{ role: "profile-data", path: legacy, mediaType: "application/yaml", sha256: APP_CONTEXT_PINNED_RAW_SHA256 }],
    bindings: [{ key: "profile", contract: "engram:engram-profile/1#sha256=f04ea89ae549471fe0dc62460dccd5b3c87204717b98ea7f4235cbf0d835819a" }] });
  expect(PAYLOAD_APP_CONTEXT_V1).toMatchObject({ canonicalRef: "engram:app-context@1",
    profilePin: { id: "app-context", version: "1", contentDigest: "f04ea89ae549471fe0dc62460dccd5b3c87204717b98ea7f4235cbf0d835819a" },
    digests: { pinsDigest: "36b8297f5f5a5f0079e17e822b96bfa8cb1b0dd7146cd5146a01a5eb809be6b9", resultEvidence: { digest: "77e4ad3d2ec1379737aae6ddc84f5b6d1a5936a8bbefffd0d2c26ed6e96cdcbd" } },
    corpusRef: { ref: "engram:app-context-lot-corpus/1", digest: "115c85ae99cfb1b9b7e301ed455e2cd601a391255a410fb082b5510a83cd7099" } });
  expect([RECORD_APP_CONTEXT_V1.profileRef.canonicalRef, APP_CONTEXT_CANONICAL_REF, APP_CONTEXT_NATIVE_REF])
    .toEqual(["engram:app-context@1", "engram:app-context@1", "engram:app-context@0.1.0"]);
  expect(appContextNodeId("repo", "Spec", ["docs/spec/a.md"])).toBe("spec:5b9757a955f8570d63a67e7fe0c70ade");
});

it("refuses a wrong pin with a closed code and never throws", () => {
  for (const ref of ["app-context@0.1.1", "app-context@0", "app-context@2", "app-context", "engram:app-context@0.1.0"]) {
    expect(resolveAppContextProfileAsset({ ref })).toEqual(refused("unknown-ref"));
  }
  for (const [ref, digest] of [["app-context@0.1.0", APP_CONTEXT_PINNED_RAW_SHA256], ["app-context@1", APP_CONTEXT_NATIVE_RAW_SHA256]]) {
    expect(resolveAppContextProfileAsset({ ref, digest })).toEqual(refused("digest-mismatch"));
  }
  const hostile = { get ref(): string { throw new Error("bad"); } };
  for (const claim of [undefined, {}, { ref: 42 }, { ref: null }, hostile]) {
    expect(resolveAppContextProfileAsset(claim as never)).toEqual(refused("invalid-ref"));
  }
});
