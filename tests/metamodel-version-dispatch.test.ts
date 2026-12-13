import { describe, expect, it } from "vitest";
import { CANONICAL_METAMODEL_VERSION, LEGACY_V0_METAMODEL_VERSION, SUPPORTED_METAMODEL_VERSION, convertLegacyMetamodelV0, dispatchMetamodelVersion, type ValidationSink } from "../src/metamodel/validate-common.js";
import { digestOfPreimage } from "../src/ontology-guardian/canonical.js";
import { declarationDigestEngram, fromInternalDigest, semanticProfileDigest, stableForHash, verifyMetamodelDigest } from "../src/ontology-guardian/digests.js";

const docFor = (metamodel_version: string) => ({
  metamodel_version, lineage: "engram", id: "sentropic.f3-probe", version: "1.0.0",
  sourcePath: "profiles/ignored-at-root", profile_hash: "0".repeat(64), presentation: { theme: "light" },
  registries: { reg: { source: "s", bound_source_path: "profiles/b" } },
  node_types: { Item: { definition: "x", sourcePath: "profiles/kept-in-v1", visual_encoding: { shape: "box" } } },
});

describe("metamodel version dispatch (F3)", () => {
  it("validates both exact authored tags and refuses unregistered versions", () => {
    expect(dispatchMetamodelVersion(SUPPORTED_METAMODEL_VERSION)).toEqual({ ok: true, authored: "engram.metamodel/v1", coordinate: CANONICAL_METAMODEL_VERSION, version: "0.1.0", historical: true, converted: false });
    expect(dispatchMetamodelVersion(CANONICAL_METAMODEL_VERSION)).toEqual({ ok: true, authored: "engram.metamodel/0.1.0", coordinate: CANONICAL_METAMODEL_VERSION, version: "0.1.0", historical: false, converted: false });
    // Literal equality: the accepted spelling is exactly the authored tag, not a numeric lookalike.
    expect(dispatchMetamodelVersion("engram.metamodel/0.1.0")).toMatchObject({ ok: true, authored: "engram.metamodel/0.1.0" });
    const sink: ValidationSink = { diagnostics: [], lineage: null, subject: "probe" };
    for (const bad of ["engram.metamodel/v2", "engram.metamodel/0.2.0", "engram.metamodel/0.1.1", "engram.metamodel/01.0.0", "engram.metamodel/0.1.0-alpha", " engram.metamodel/0.1.0"]) {
      expect(dispatchMetamodelVersion(bad, { sink })).toEqual({ ok: false, code: "MM_IDENTITY_UNKNOWN_METAMODEL_VERSION" });
    }
    expect(dispatchMetamodelVersion("", { sink })).toEqual({ ok: false, code: "MM_IDENTITY_MISSING_REQUIRED" });
    expect(sink.diagnostics.map((d) => d.code).slice(-2)).toEqual(["MM_IDENTITY_UNKNOWN_METAMODEL_VERSION", "MM_IDENTITY_MISSING_REQUIRED"]);
  });

  it("preserves historical v1 hashes and uses portable-v1 projection for 0.1.0", () => {
    const [v1, c010, legacy0] = [docFor(SUPPORTED_METAMODEL_VERSION), docFor(CANONICAL_METAMODEL_VERSION), docFor(LEGACY_V0_METAMODEL_VERSION)];
    // Frozen pre-F3 vectors: a v1-tagged document hashes exactly as it did before the migration.
    expect(semanticProfileDigest(v1)).toBe("sha256:837e51d500931ee2c4ef86a597fd3185b21dc953c6fd0530a362ace46d20a36b");
    expect(fromInternalDigest(digestOfPreimage(stableForHash(v1)))).toBe("sha256:52fb6d7b2b1b99716c55a5bc1e08ba2184ad3a75c8ec0501be1efd204c6f25ce");
    const expectedV1Preimage = {
      id: "sentropic.f3-probe", lineage: "engram", metamodel_version: "engram.metamodel/v1",
      node_types: { Item: { definition: "x", sourcePath: "profiles/kept-in-v1" } }, registries: { reg: { source: "s" } }, version: "1.0.0",
    };
    expect(semanticProfileDigest(v1)).toBe(fromInternalDigest(digestOfPreimage(expectedV1Preimage)));
    expect(semanticProfileDigest(c010)).not.toBe(semanticProfileDigest(v1));
    expect((stableForHash(c010) as typeof c010).node_types.Item.sourcePath).toBe("profiles/kept-in-v1");
    expect((stableForHash(legacy0) as typeof legacy0).node_types.Item.sourcePath).toBeUndefined();
    expect(declarationDigestEngram(v1)).not.toBe(declarationDigestEngram(c010));
  });

  it("detects cross-tag replay and refuses tampered or unsupported tags", () => {
    const [v1, c010] = [docFor(SUPPORTED_METAMODEL_VERSION), docFor(CANONICAL_METAMODEL_VERSION)];
    const [dV1, d010, pV1] = [semanticProfileDigest(v1), semanticProfileDigest(c010), fromInternalDigest(digestOfPreimage(stableForHash(v1)))];
    expect(verifyMetamodelDigest(v1, dV1)).toEqual({ ok: true, authoredVersion: "engram.metamodel/v1", digest: dV1 });
    expect(verifyMetamodelDigest(c010, d010)).toEqual({ ok: true, authoredVersion: "engram.metamodel/0.1.0", digest: d010 });
    expect(verifyMetamodelDigest(c010, dV1)).toMatchObject({ ok: false, code: "cross-tag-replay" });
    expect(verifyMetamodelDigest(v1, d010)).toMatchObject({ ok: false, code: "cross-tag-replay" });
    expect(verifyMetamodelDigest(c010, pV1, "portable")).toMatchObject({ ok: false, code: "cross-tag-replay" });
    expect(verifyMetamodelDigest(v1, `sha256:${"f".repeat(64)}`)).toMatchObject({ ok: false, code: "digest-mismatch" });
    expect(verifyMetamodelDigest(docFor(LEGACY_V0_METAMODEL_VERSION), dV1)).toEqual({ ok: false, code: "unsupported-metamodel-version" });
  });

  it("converts engram.metamodel/legacy-v0 only through the explicit conversion selector", () => {
    const legacy = Object.freeze(docFor(LEGACY_V0_METAMODEL_VERSION));
    expect(dispatchMetamodelVersion(LEGACY_V0_METAMODEL_VERSION)).toEqual({ ok: false, code: "MM_IDENTITY_UNKNOWN_METAMODEL_VERSION" });
    expect(dispatchMetamodelVersion(LEGACY_V0_METAMODEL_VERSION, { conversionSelector: LEGACY_V0_METAMODEL_VERSION })).toEqual({
      ok: true, authored: LEGACY_V0_METAMODEL_VERSION, coordinate: CANONICAL_METAMODEL_VERSION, version: "0.1.0", historical: true, converted: true,
    });
    expect(convertLegacyMetamodelV0(legacy, undefined)).toEqual({ ok: false, code: "MM_IDENTITY_UNKNOWN_METAMODEL_VERSION" });
    expect(convertLegacyMetamodelV0(docFor(SUPPORTED_METAMODEL_VERSION), LEGACY_V0_METAMODEL_VERSION)).toEqual({ ok: false, code: "MM_IDENTITY_UNKNOWN_METAMODEL_VERSION" });
    expect(convertLegacyMetamodelV0(legacy, LEGACY_V0_METAMODEL_VERSION)).toMatchObject({ ok: true, document: { id: legacy.id, metamodel_version: CANONICAL_METAMODEL_VERSION } });
    expect(legacy.metamodel_version).toBe(LEGACY_V0_METAMODEL_VERSION);
  });
});
