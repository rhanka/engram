import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it, vi } from "vitest";
import { APP_CONTEXT_ID_PREFIX, appContextNodeId } from "../src/app-context/node-id.js";
import { normalizeOntologyProfile, parseOntologyProfile, validateOntologyProfile } from "../src/ontology-profile.js";
import { buildProfileVersionIndex } from "../src/profile-version-index.js";
import { bundleProfileCanonical } from "../src/profile-bundle.js";
import { APP_CONTEXT_CANONICAL_REF, APP_CONTEXT_CORPUS_DIGEST, APP_CONTEXT_NATIVE_REF, APP_CONTEXT_PIN,
  APP_CONTEXT_PINNED_CONTENT_DIGEST, APP_CONTEXT_PINNED_PINS_DIGEST, APP_CONTEXT_PINNED_RAW_SHA256,
  APP_CONTEXT_PINNED_RESULT_DIGEST, APP_CONTEXT_PINS_DIGEST, APP_CONTEXT_RESULT_DIGEST,
  ENVELOPE_APP_CONTEXT_V1, PAYLOAD_APP_CONTEXT_V1, RECORD_APP_CONTEXT_V1, discoverAppContextProfileAsset,
  getAppContextAssetModel, loadNativeAppContextProfile, resolveAppContextProfileAsset } from "../src/ontology-guardian/app-context-registry.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const sha = (path: string) => createHash("sha256").update(readFileSync(join(root, path), "utf8")).digest("hex");
const shaBytes = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
const load = (path: string) => parseOntologyProfile(readFileSync(join(root, path), "utf8"), path);
const refused = (code: string) => ({ ok: false, code });
const legacy = "profiles/app-context/v1/profile.yaml", native = "profiles/app-context/0.1.0/profile.yaml";
const LEGACY_RAW = "eb59b3165988e1a45b87363fdf34fbf050eb29e872612122cbbd0eb333618aa4";
const LEGACY_CONTENT = "f04ea89ae549471fe0dc62460dccd5b3c87204717b98ea7f4235cbf0d835819a";
const LEGACY_PINS = "36b8297f5f5a5f0079e17e822b96bfa8cb1b0dd7146cd5146a01a5eb809be6b9";
const LEGACY_RESULT = "77e4ad3d2ec1379737aae6ddc84f5b6d1a5936a8bbefffd0d2c26ed6e96cdcbd";
const LEGACY_CORPUS = "115c85ae99cfb1b9b7e301ed455e2cd601a391255a410fb082b5510a83cd7099";

it("resolves both app-context paths from the package asset model and enforces F5 index pins", () => {
  const loadedNative = loadNativeAppContextProfile();
  expect(loadedNative.ok).toBe(true);
  if (!loadedNative.ok) return;
  const nativePin = loadedNative.pin;
  expect(getAppContextAssetModel().map(({ ref, canonicalRef, schemaProfile, asset: a }) => [ref, canonicalRef, schemaProfile, a.path])).toEqual([
    ["app-context@1", "engram:app-context@1", "app-context/1", legacy],
    ["app-context@0.1.0", "engram:app-context@0.1.0", "app-context/0.1.0", native],
  ]);
  for (const entry of getAppContextAssetModel()) {
    expect(discoverAppContextProfileAsset(entry.ref)).toEqual({ ok: true, ...entry });
    expect(resolveAppContextProfileAsset({ ref: entry.ref, digest: entry.asset.sha256 })).toEqual({ ok: true, ...entry });
    expect(entry.asset).toMatchObject({ role: "profile-data", mediaType: "application/yaml" });
    expect(sha(entry.asset.path)).toBe(entry.asset.sha256);
    expect(validateOntologyProfile(load(entry.asset.path))).toEqual([]);
  }
  expect(load(native).data_model?.format).toBe("engram.data-model/0.1.0");
  expect(normalizeOntologyProfile(load(native)).profile_hash).toBe(nativePin.contentDigest);
  expect(Object.keys(load(native).node_types ?? {})).toEqual(Object.keys(load(legacy).node_types ?? {}));
  const baseRef = { namespace: "engram", ref: "app-context@1", digest: APP_CONTEXT_PIN.contentDigest };
  const exact = { ...baseRef, ref: "app-context@0.1.0", digest: nativePin.contentDigest };
  const built = buildProfileVersionIndex([{ pin: baseRef, profile: load(legacy) }, { pin: exact, profile: load(native), baseRef }]);
  expect(built.ok).toBe(true);
  if (!built.ok) return;
  expect(built.index.resolve(exact)).toMatchObject({ ok: true, entry: { pin: exact, baseRef } });
  const badDigest = "0".repeat(64);
  expect(built.index.resolve({ ...exact, digest: badDigest })).toEqual(refused("digest-mismatch"));
  expect(built.index.resolve({ ...baseRef, digest: badDigest })).toEqual(refused("digest-mismatch"));
  expect(built.index.resolve({ namespace: exact.namespace, ref: exact.ref })).toEqual(refused("digest-mismatch"));
  expect(built.index.resolve({ ...exact, digest: baseRef.digest })).toEqual(refused("digest-mismatch"));
  expect(built.index.resolve({ ...baseRef, digest: exact.digest })).toEqual(refused("digest-mismatch"));
  expect(buildProfileVersionIndex([{ pin: { ...exact, digest: badDigest }, profile: load(native) }])).toEqual(refused("digest-mismatch"));
  expect(buildProfileVersionIndex([{ pin: exact, profile: load(legacy) }])).toEqual(refused("invalid-profile"));
  for (const ref of ["app-context@0.1.1", "app-context@0.2.0", "app-context@0.0.0", "app-context@1.0.1"]) {
    expect(built.index.resolve({ ...exact, ref })).toEqual(refused("unknown-ref"));
  }
  const canonical = bundleProfileCanonical(load(native));
  expect(canonical.ok && [canonical.bundle.schema, canonical.bundle.profilePin]).toEqual(["engram.profile-bundle/0.1.0", nativePin]);
});

it("keeps the exact legacy fields, digests, ids and salts", () => {
  expect([sha(legacy), APP_CONTEXT_PINNED_RAW_SHA256, APP_CONTEXT_PINNED_CONTENT_DIGEST, APP_CONTEXT_PINNED_PINS_DIGEST,
    APP_CONTEXT_PINNED_RESULT_DIGEST, APP_CONTEXT_PINS_DIGEST, APP_CONTEXT_RESULT_DIGEST, APP_CONTEXT_CORPUS_DIGEST])
    .toEqual([LEGACY_RAW, LEGACY_RAW, LEGACY_CONTENT, LEGACY_PINS, LEGACY_RESULT, LEGACY_PINS, LEGACY_RESULT, LEGACY_CORPUS]);
  const pin = { id: "app-context", version: "1", contentDigest: LEGACY_CONTENT };
  const digests = { contentDigest: LEGACY_CONTENT, pinsDigest: LEGACY_PINS, resultEvidence: { evidenceState: "resolved", digest: LEGACY_RESULT } };
  const corpusRef = { ref: "engram:app-context-lot-corpus/1", digest: LEGACY_CORPUS };
  const lineage = { parents: [], mappings: [], migrations: [] };
  const payload = { canonicalRef: "engram:app-context@1", namespace: "engram", owner: "engram", profileShape: "engram-profile",
    artifactKind: "profile", profilePin: pin, stack: [pin], digests, ruleSheets: [], lifecycle: "draft",
    provenance: { sourceRef: legacy, sourceRevision: LEGACY_RAW }, lineage, conflictPolicy: "engram:g0-conflicts@1",
    completeness: "complete", corpusRef, receipts: [], migrations: [], consumers: [],
    compatibility: { renderer: "transitional:engram-app-context-renderer-unqualified", adapter: "transitional:engram-app-context-adapter-unqualified" },
    visibility: "public", linkedTools: ["engram_context_for_target", "engram_specs_for_target", "engram_targets_for_spec", "engram_read_spec_section", "engram_get_context_item"],
    artifactBinding: { artifactKind: "profile", profilePin: pin, stack: [pin] } };
  expect(PAYLOAD_APP_CONTEXT_V1).toEqual(payload);
  expect(ENVELOPE_APP_CONTEXT_V1).toEqual({ format: "sentropic.registry-entry/v1", contractVersion: "1.1.4", kind: "ontology",
    id: "sentropic.engram.app-context", name: "Engram Application Context Ontology Profile (v1)",
    description: "Multi-plane application context ontology profile (specs, track delivery, data model, UI routes/components, API endpoints, code symbols, git history, and MCP configuration).",
    entryVersion: "1.0.0", publisher: { packageName: "@sentropic/engram", packageVersion: "0.35.0" },
    compatibility: { entryContract: "1.1.4", packages: [], schemaProfiles: ["app-context/1"], requiredHostFeatures: ["ontology-descriptors"], optionalHostFeatures: [] },
    parameters: { schemaVersion: "1", schema: { $ref: "engram:app-context" }, defaults: {} },
    bindings: [{ key: "profile", contract: `engram:engram-profile/1#sha256=${LEGACY_CONTENT}`, required: true }],
    assets: [{ role: "profile-data", path: legacy, mediaType: "application/yaml", sha256: LEGACY_RAW }], ontology: payload });
  expect(RECORD_APP_CONTEXT_V1).toEqual({ namespace: "engram", id: "app-context", version: "1", owner: "engram", lifecycle: "draft",
    completeness: "complete", visibility: "public", profileShape: "engram-profile", artifactKind: "profile",
    profileRef: { canonicalRef: "engram:app-context@1", contentDigest: LEGACY_CONTENT }, corpusRef, digests, lineage, consumers: [] });
  expect([APP_CONTEXT_CANONICAL_REF, APP_CONTEXT_NATIVE_REF]).toEqual(["engram:app-context@1", "engram:app-context@0.1.0"]);
  const specHex = shaBytes('["app-context@1","repo","Spec","docs/spec/a.md"]').slice(0, 32);
  const entHex = shaBytes('["app-context@1","repo","DataEntity","postgres","a.b","c"]').slice(0, 32);
  expect(appContextNodeId("repo", "Spec", ["docs/spec/a.md"])).toBe(`spec:${specHex}`);
  expect(appContextNodeId("repo", "Spec", ["docs/spec/a.md"])).toBe("spec:5b9757a955f8570d63a67e7fe0c70ade");
  expect(appContextNodeId("repo", "DataEntity", ["postgres", "a.b", "c"])).toBe(`entity:${entHex}`);
  expect(appContextNodeId("repo", "DataEntity", ["postgres", "a.b", "c"])).toBe("entity:15d208f5653420d70182993e91f92332");
  expect(appContextNodeId("repo", "Diagnostic", ["missing", "x"])).toBe(`diag:${shaBytes('["app-context@1","repo","Diagnostic","missing","x"]').slice(0, 32)}`);
  expect(APP_CONTEXT_ID_PREFIX).toEqual({ Spec: "spec:", SpecSection: "specsec:", Requirement: "req:", TrackWorkpackage: "twp:",
    TrackItem: "titem:", TrackDecision: "tdec:", DataEntity: "entity:", DataField: "field:", Route: "route:", Component: "comp:",
    ApiEndpoint: "ep:", CodeSymbol: "sym:", File: "file:", Commit: "commit:", Branch: "branch:", mcp_config_file: "mcpcfg:",
    mcp_server: "mcpsrv:", mcp_command: "mcpcmd:", mcp_package: "mcppkg:", env_var: "env:", Diagnostic: "diag:" });
});

it("refuses omitted, wrong, malformed or missing native assets with closed codes and never breaks legacy", async () => {
  for (const ref of ["app-context@0.1.1", "app-context@0", "app-context@2", "app-context", "engram:app-context@0.1.0"]) {
    expect(discoverAppContextProfileAsset(ref)).toEqual(refused("unknown-ref"));
    expect(resolveAppContextProfileAsset({ ref })).toEqual(refused("unknown-ref"));
  }
  for (const ref of ["app-context@1", "app-context@0.1.0"]) {
    expect(resolveAppContextProfileAsset({ ref })).toEqual(refused("missing-digest"));
  }
  const nativeSha = sha(native);
  for (const [ref, digest] of [["app-context@0.1.0", LEGACY_RAW], ["app-context@1", nativeSha], ["app-context@1", 123]]) {
    expect(resolveAppContextProfileAsset({ ref, digest })).toEqual(refused("digest-mismatch"));
  }
  const hostileRef = { get ref(): string { throw new Error("bad"); } };
  const hostileDigest = { ref: "app-context@1", get digest(): string { throw new Error("bad"); } };
  for (const claim of [undefined, {}, { ref: 42 }, { ref: null }, hostileRef, hostileDigest]) {
    expect(discoverAppContextProfileAsset(claim)).toEqual(refused("invalid-ref"));
    expect(resolveAppContextProfileAsset(claim as never)).toEqual(refused("invalid-ref"));
  }
  expect(discoverAppContextProfileAsset("app-context@0.1.0", { path: join(root, "profiles/app-context/0.1.0/missing.yaml") })).toEqual(refused("native-asset-invalid"));
  expect(resolveAppContextProfileAsset({ ref: "app-context@0.1.0", digest: nativeSha }, { rawYaml: "id: [" })).toEqual(refused("native-asset-invalid"));
  expect(resolveAppContextProfileAsset({ ref: "app-context@0.1.0", digest: nativeSha }, { rawYaml: "id: wrong\nversion: '0.1.0'\nnode_types: {}\n" })).toEqual(refused("native-asset-invalid"));
  expect(resolveAppContextProfileAsset({ ref: "app-context@1", digest: LEGACY_RAW }, { rawYaml: "id: [" })).toMatchObject({ ok: true, ref: "app-context@1" });
  vi.resetModules();
  vi.doMock("node:fs", async (importOriginal) => {
    const fsMod = await importOriginal<typeof import("node:fs")>();
    return { ...fsMod, readFileSync: (p: Parameters<typeof fsMod.readFileSync>[0], enc?: Parameters<typeof fsMod.readFileSync>[1]) =>
      String(p).includes("0.1.0") ? (() => { throw new Error("ENOENT"); })() : fsMod.readFileSync(p, enc) };
  });
  try {
    const isolated = await import("../src/ontology-guardian/app-context-registry.js");
    expect(isolated.ENVELOPE_APP_CONTEXT_V1.id).toBe("sentropic.engram.app-context");
    expect(isolated.resolveAppContextProfileAsset({ ref: "app-context@1", digest: LEGACY_RAW })).toMatchObject({ ok: true, ref: "app-context@1" });
    expect(isolated.resolveAppContextProfileAsset({ ref: "app-context@0.1.0", digest: nativeSha })).toEqual(refused("native-asset-invalid"));
  } finally { vi.doUnmock("node:fs"); vi.resetModules(); }
});
