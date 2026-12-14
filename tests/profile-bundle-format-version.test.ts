import { describe, expect, it } from "vitest";
import { digestOfPreimage } from "../src/ontology-guardian/canonical.js";
import { buildOpenerpSuccessorV2, SUCCESSOR_V2_PIN } from "../src/ontology-guardian/openerp-registry.js";
import { bundleProfile, bundleProfileCanonical, verifyProfileBundle } from "../src/profile-bundle.js";

const profile = `id: f4-probe
version: "2"
node_types:
  Item:
    definition: Example item
relation_types: {}`;
const historicalSchema = "engram.profile-bundle/v1";
const canonicalSchema = "engram.profile-bundle/0.1.0";
// SHA-256 of the original canonical { document, registries, registriesMode, schema } bytes.
const historicalDigest = "25df3e725a69ad444805b91c2469167e1423c4f2294aaaec8c06c5b6c2ef366f";
const wrongDigest = "f".repeat(64);
const exactProfile = profile.replace('"2"', '"0.1.7"');

function requireBundle<T>(result: { ok: true; bundle: T } | { ok: false }): T {
  if (!result.ok) throw new Error(JSON.stringify(result));
  return result.bundle;
}

describe("profile bundle format version", () => {
  it("verifies a serialized v1 bundle with its original digest", () => {
    const legacy = requireBundle(bundleProfile(profile));
    expect(legacy.schema).toBe(historicalSchema);
    expect(legacy.digest).toBe(historicalDigest);
    expect(verifyProfileBundle(JSON.parse(JSON.stringify(legacy)))).toEqual({
      ok: true, schema: historicalSchema, digest: historicalDigest,
    });
  });

  it("writes 0.1.0 on opt-in with the exact profile pin and historical predecessor", () => {
    const legacy = requireBundle(bundleProfile(exactProfile));
    const bundle = requireBundle(bundleProfileCanonical(exactProfile));
    expect(bundle.schema).toBe(canonicalSchema);
    expect(bundle.profilePin).toEqual({ id: "f4-probe", version: "0.1.7", contentDigest: legacy.profileHash });
    expect(bundle.predecessor).toEqual({ schema: historicalSchema, digest: legacy.digest });
    expect(bundle.digest).not.toBe(legacy.digest);
    expect(verifyProfileBundle(JSON.parse(JSON.stringify(bundle)))).toEqual({
      ok: true, schema: canonicalSchema, digest: bundle.digest,
    });
  });

  it("uses an exact registered alias with the original profile hash and predecessor", () => {
    const authored = buildOpenerpSuccessorV2();
    const legacy = requireBundle(bundleProfile(authored));
    const bundle = requireBundle(bundleProfileCanonical(authored));
    expect(bundle.profilePin).toEqual({ ...SUCCESSOR_V2_PIN, version: "0.2.0" });
    expect(bundle.profileVersion).toBe("2");
    expect(bundle.documentProjection).toEqual(legacy.documentProjection);
    expect(bundle.predecessor).toEqual({ schema: historicalSchema, digest: legacy.digest });
    expect(verifyProfileBundle(bundle)).toEqual({ ok: true, schema: canonicalSchema, digest: bundle.digest });
  });

  it("refuses a non-canonical pin even with a matching digest", () => {
    const bundle = requireBundle(bundleProfileCanonical(buildOpenerpSuccessorV2()));
    const metadata = { schema: bundle.schema, profilePin: SUCCESSOR_V2_PIN, predecessor: bundle.predecessor };
    expect(verifyProfileBundle({ ...bundle, ...metadata, digest: digestOfPreimage(metadata) }))
      .toEqual({ ok: false, code: "pin-mismatch" });
  });

  it.each([profile, profile.replace('"2"', '"2.1.3"'), profile.replace('"2"', '"0.01.7"'),
    profile.replace("f4-probe", "openerp")])("refuses an unregistered or invalid profile version (%#)", (authored) => {
    expect(bundleProfile(authored).ok).toBe(true);
    expect(bundleProfileCanonical(authored)).toMatchObject({ ok: false, status: "refused", refusalCode: "unsupported_profile_version" });
  });

  it("refuses malformed bundle input, missing schema and malformed metadata", () => {
    const bundle = requireBundle(bundleProfileCanonical(exactProfile));
    const { schema: _schema, ...withoutSchema } = bundle;
    for (const invalid of [null, [], "bundle", withoutSchema, { ...bundle, schema: 1 }, { ...bundle, digest: 1 },
      { ...bundle, profilePin: [] }, { ...bundle, profilePin: { ...bundle.profilePin, version: 2 } },
      { ...bundle, predecessor: null }, { ...bundle, predecessor: { ...bundle.predecessor, digest: 1 } }]) {
      expect(verifyProfileBundle(invalid)).toEqual({ ok: false, code: "invalid-bundle" });
    }
  });

  it("refuses altered tags, replayed digests and broken pins in both formats", () => {
    const legacy = requireBundle(bundleProfile(exactProfile));
    const bundle = requireBundle(bundleProfileCanonical(exactProfile));
    for (const b of [legacy, bundle]) {
      expect(verifyProfileBundle({ ...b, schema: "engram.profile-bundle/0.1.1" }))
        .toEqual({ ok: false, code: "unsupported-bundle-format" });
      expect(verifyProfileBundle({ ...b, digest: wrongDigest })).toEqual({ ok: false, code: "digest-mismatch" });
      expect(verifyProfileBundle({ ...b, documentProjection: { id: "different-profile" } }))
        .toEqual({ ok: false, code: "digest-mismatch" });
    }
    expect(verifyProfileBundle({ ...legacy, schema: canonicalSchema })).toEqual({ ok: false, code: "invalid-bundle" });
    expect(verifyProfileBundle({ ...bundle, schema: historicalSchema, digest: legacy.digest }))
      .toEqual({ ok: false, code: "digest-mismatch" });
    expect(verifyProfileBundle({ ...bundle, digest: legacy.digest })).toEqual({ ok: false, code: "digest-mismatch" });
    expect(verifyProfileBundle({ ...bundle, profilePin: { ...bundle.profilePin, version: "2.0.1" } }))
      .toEqual({ ok: false, code: "pin-mismatch" });
    expect(verifyProfileBundle({ ...bundle, predecessor: { ...bundle.predecessor, digest: wrongDigest } }))
      .toEqual({ ok: false, code: "digest-mismatch" });
  });

  it.each([
    ["profilePin", "contentDigest", wrongDigest],
    ["profilePin", "id", "different-profile"],
    ["predecessor", "schema", canonicalSchema],
  ] as const)("rejects independent tampering of %s.%s", (key, field, value) => {
    const bundle = requireBundle(bundleProfileCanonical(exactProfile));
    expect(verifyProfileBundle({ ...bundle, [key]: { ...bundle[key], [field]: value } }))
      .toEqual({ ok: false, code: "pin-mismatch" });
  });
});
