import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { checkFragranceManifest } from "../src/fragrance/manifest.js";
import {
  FRAGRANCE_DOMAIN_VERSION,
  FRAGRANCE_PROFILE_ID,
  FRAGRANCE_PROFILES_ROOT,
  parseFragranceReleaseRef,
  resolveFragranceRelease,
} from "../src/fragrance/release.js";
import { parseOntologyProfile } from "../src/ontology-profile.js";
import { bundleProfile } from "../src/profile-bundle.js";

const PUBLISHED = "fragrance@0.1.0";
const FIXTURES = join(process.cwd(), "tests", "fixtures", "fragrance");

/** Lot F01 §7: the L1–L4 and shared type declarations of the native skeleton. */
const DECLARED_TYPES = [
  "Substance", "Material", "Formula", "PhysicochemicalObservation",
  "MixtureInteractionObservation", "MaterialMarketObservation",
  "PerceiverProfile", "Descriptor", "Percept", "StimulusContext",
  "PerceptualObservation", "FragranceObservation", "ProductObservation",
  "SensoryInteractionObservation", "ReceptorVariant", "Fragrance",
  "Judgement", "EvaluationPanel",
  "CulturalContext", "CulturalEntity", "CulturalAssociation",
  "Perfume", "PerfumeVersion", "Launch", "Person", "ProfessionalRole",
  "Authorship", "House", "PublishedReview", "Accord", "DeclaredNote",
  "CompositionClaim", "Family", "Taxonomy", "RegulatoryRule",
  "RegulatoryTarget", "EvidenceSource", "Assertion",
];

describe("fragrance release resolution", () => {
  it("resolves the published release from its manifest, not from the directory major", () => {
    const resolved = resolveFragranceRelease(PUBLISHED);

    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.release.ref).toBe(PUBLISHED);
    expect(resolved.release.id).toBe(FRAGRANCE_PROFILE_ID);
    expect(resolved.release.domainVersion).toBe(FRAGRANCE_DOMAIN_VERSION);
    expect(resolved.release.nativeVersion).toBe("0.1.0");
    expect(resolved.release.directory).toBe(join(FRAGRANCE_PROFILES_ROOT, "fragrance", "0"));
    expect(resolved.release.profile.id).toBe(FRAGRANCE_PROFILE_ID);
    expect(resolved.release.profile.version).toBe(FRAGRANCE_DOMAIN_VERSION);
    expect(Object.keys(resolved.release.profile.node_types).sort())
      .toEqual([...DECLARED_TYPES].sort());
    expect(resolved.release.profile.relation_types).toEqual({});
  });

  it("binds the native bundle to the digest published in the manifest", () => {
    const resolved = resolveFragranceRelease(PUBLISHED);

    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    const raw = readFileSync(resolved.release.profilePath, "utf-8");
    const bundled = bundleProfile(parseOntologyProfile(raw));
    expect(bundled.ok).toBe(true);
    if (!bundled.ok) return;
    expect(bundled.warnings).toEqual([]);
    expect(bundled.bundle.digest).toBe(resolved.release.bundleDigest);
    expect(resolved.release.manifest.bundleDigest).toBe(resolved.release.bundleDigest);
    expect(resolved.release.manifest.nativePin)
      .toEqual({ id: FRAGRANCE_PROFILE_ID, version: FRAGRANCE_DOMAIN_VERSION });
  });

  it("parses a strict semver 0.x release reference", () => {
    expect(parseFragranceReleaseRef(PUBLISHED)).toMatchObject({
      ok: true,
      id: "fragrance",
      version: "0.1.0",
    });
  });

  it.each([
    "fragrance@0.1", "fragrance@0.1.0.0", "fragrance@1.0.0", "fragrance@2.1.0",
    "fragrance@0.1.0-beta.1", "fragrance@^0.1.0", "fragrance@latest", "fragrance@00.1.0",
    "Fragrance@0.1.0", "fragrance", "@0.1.0", "",
  ])("refuses the invalid release reference %s", (ref) => {
    const resolved = resolveFragranceRelease(ref);

    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.refusal).toBe("invalid_release_ref");
  });

  it("refuses another profile id", () => {
    const resolved = resolveFragranceRelease("rose@0.1.0");

    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.refusal).toBe("unknown_profile");
  });

  it("refuses a 0.x version the manifest does not publish", () => {
    const resolved = resolveFragranceRelease("fragrance@0.2.0");

    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.refusal).toBe("manifest_mismatch");
    expect(resolved.detail).toContain(FRAGRANCE_DOMAIN_VERSION);
  });

  it("refuses a profiles root without the release directory", () => {
    const resolved = resolveFragranceRelease(PUBLISHED, {
      profilesRoot: join(FIXTURES, "absent"),
    });

    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.refusal).toBe("unknown_release");
  });

  it("refuses a manifest that declares another domain release", () => {
    const resolved = resolveFragranceRelease(PUBLISHED, {
      profilesRoot: join(FIXTURES, "stale"),
    });

    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.refusal).toBe("manifest_mismatch");
  });

  it("refuses a release whose published bytes no longer match the manifest", () => {
    const resolved = resolveFragranceRelease(PUBLISHED, {
      profilesRoot: join(FIXTURES, "tampered"),
    });

    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.refusal).toBe("digest_mismatch");
    expect(resolved.detail).toContain("context.jsonld");
  });

  it("refuses a release whose bundle no longer matches the manifest", () => {
    const resolved = resolveFragranceRelease(PUBLISHED, {
      profilesRoot: join(FIXTURES, "bundle-drift"),
    });

    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.refusal).toBe("digest_mismatch");
    expect(resolved.detail).toContain("bundle");
  });

  it("refuses a manifest that declares other namespaces or adapter versions", () => {
    const resolved = resolveFragranceRelease(PUBLISHED);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    const manifest = resolved.release.manifest;
    const expected = { ref: PUBLISHED, id: FRAGRANCE_PROFILE_ID, version: FRAGRANCE_DOMAIN_VERSION, major: "0" };

    expect(checkFragranceManifest(manifest, expected)).toBeNull();
    expect(checkFragranceManifest(
      { ...manifest, namespaces: { ...manifest.namespaces, term: "urn:engram:perfume:term:" } },
      expected,
    )).toContain("namespaces");
    expect(checkFragranceManifest(
      { ...manifest, adapter: { ...manifest.adapter, bundleFormat: "engram.profile-bundle/v2" } },
      expected,
    )).toContain("adapter");
    expect(checkFragranceManifest({ ...manifest, directory: "1" }, expected)).toContain("directory");
  });
});
