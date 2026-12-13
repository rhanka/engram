import { describe, expect, it } from "vitest";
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
    const legacy = requireBundle(bundleProfile(profile));
    const bundle = requireBundle(bundleProfileCanonical(profile));
    expect(bundle.schema).toBe(canonicalSchema);
    expect(bundle.profilePin).toEqual({ id: "f4-probe", version: "2", contentDigest: legacy.profileHash });
    expect(bundle.predecessor).toEqual({ schema: historicalSchema, digest: historicalDigest });
    expect(bundle.digest).not.toBe(historicalDigest);
    expect(verifyProfileBundle(JSON.parse(JSON.stringify(bundle)))).toEqual({
      ok: true, schema: canonicalSchema, digest: bundle.digest,
    });
  });

  it("refuses altered tags, replayed digests and broken pins in both formats", () => {
    const legacy = requireBundle(bundleProfile(profile));
    const bundle = requireBundle(bundleProfileCanonical(profile));
    for (const b of [legacy, bundle]) {
      expect(verifyProfileBundle({ ...b, schema: "engram.profile-bundle/0.1.1" }))
        .toEqual({ ok: false, code: "unsupported-bundle-format" });
      expect(verifyProfileBundle({ ...b, digest: wrongDigest })).toEqual({ ok: false, code: "digest-mismatch" });
      expect(verifyProfileBundle({ ...b, documentProjection: { id: "different-profile" } }))
        .toEqual({ ok: false, code: "digest-mismatch" });
    }
    expect(verifyProfileBundle({ ...legacy, schema: canonicalSchema })).toEqual({ ok: false, code: "digest-mismatch" });
    expect(verifyProfileBundle({ ...bundle, schema: historicalSchema, digest: historicalDigest }))
      .toEqual({ ok: false, code: "digest-mismatch" });
    expect(verifyProfileBundle({ ...bundle, digest: historicalDigest })).toEqual({ ok: false, code: "digest-mismatch" });
    expect(verifyProfileBundle({ ...bundle, profilePin: { ...bundle.profilePin, version: "2.0.1" } }))
      .toEqual({ ok: false, code: "pin-mismatch" });
    expect(verifyProfileBundle({ ...bundle, predecessor: { ...bundle.predecessor, digest: wrongDigest } }))
      .toEqual({ ok: false, code: "digest-mismatch" });
  });
});
