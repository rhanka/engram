import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { checkFragranceManifest, FRAGRANCE_BUNDLE_FORMAT, nativeVersionOfDomainRelease } from "../src/fragrance/manifest.js";
import {
  FRAGRANCE_DOMAIN_VERSION,
  FRAGRANCE_PROFILE_ID,
  FRAGRANCE_PROFILES_ROOT,
  parseFragranceReleaseRef,
  resolveFragranceRelease,
} from "../src/fragrance/release.js";
import { CANONICAL_DATA_MODEL_FORMAT, DATA_MODEL_FORMAT } from "../src/model-schemas.js";
import { hashOntologyProfile, parseOntologyProfile } from "../src/ontology-profile.js";
import {
  bundleProfile,
  bundleProfileCanonical,
  PROFILE_BUNDLE_SCHEMA_0_1_0,
  PROFILE_BUNDLE_SCHEMA_V1,
} from "../src/profile-bundle.js";
import { DECLARED_TYPES, PUBLISHED, publishedDirectory, withRelease } from "./helpers/fragrance-release.js";

const expected = { ref: PUBLISHED, id: FRAGRANCE_PROFILE_ID, version: FRAGRANCE_DOMAIN_VERSION };
const publishedProfile = () => parseOntologyProfile(readFileSync(join(publishedDirectory, "profile.yaml"), "utf8"));

describe("fragrance release resolution", () => {
  it("resolves the published release from its full-version directory", () => {
    const resolved = resolveFragranceRelease(PUBLISHED);

    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.release.ref).toBe(PUBLISHED);
    expect(resolved.release.id).toBe(FRAGRANCE_PROFILE_ID);
    expect(resolved.release.domainVersion).toBe(FRAGRANCE_DOMAIN_VERSION);
    expect(resolved.release.nativeVersion).toBe("0.1.0");
    expect(resolved.release.directory).toBe(join(FRAGRANCE_PROFILES_ROOT, "fragrance", "0.1.0"));
    expect(resolved.release.manifest.directory).toBe("0.1.0");
    expect(resolved.release.profile.id).toBe(FRAGRANCE_PROFILE_ID);
    expect(resolved.release.profile.version).toBe("0.1.0");
    expect(Object.keys(resolved.release.profile.node_types).sort())
      .toEqual([...DECLARED_TYPES].sort());
    expect(resolved.release.profile.relation_types).toEqual({});
  });

  it("publishes the 0.m.p identity mapping and the canonical data-model format", () => {
    expect(publishedProfile()).toMatchObject({ id: "fragrance", version: FRAGRANCE_DOMAIN_VERSION });
    expect(publishedProfile().data_model).toEqual({ format: CANONICAL_DATA_MODEL_FORMAT });
    expect(["0.0.0", "0.2.3", "0.13.7"].map(nativeVersionOfDomainRelease)).toEqual(["0.0.0", "0.2.3", "0.13.7"]);
  });

  it("does not ship the deprecated major-2, data-model/1 or bundle/v1 spellings", () => {
    const manifest = JSON.parse(readFileSync(join(publishedDirectory, "manifest.json"), "utf8"));
    const bundle = JSON.parse(readFileSync(join(publishedDirectory, "bundle.json"), "utf8"));

    expect([publishedProfile().version, manifest.nativePin.version]).not.toContain("2.1.0");
    expect(publishedProfile().data_model!.format).not.toBe(DATA_MODEL_FORMAT);
    expect([manifest.adapter.bundleFormat, bundle.schema]).not.toContain(PROFILE_BUNDLE_SCHEMA_V1);
    expect(checkFragranceManifest(
      { ...manifest, nativePin: { ...manifest.nativePin, version: "2.1.0" } },
      expected,
    )).toContain("fragrance@0.1.0");
  });

  it("binds the canonical bundle, its exact pin and its predecessor to the manifest", () => {
    const resolved = resolveFragranceRelease(PUBLISHED);

    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    const raw = readFileSync(resolved.release.profilePath, "utf-8");
    const historical = bundleProfile(raw);
    const bundled = bundleProfileCanonical(raw);
    expect([historical.ok, bundled.ok]).toEqual([true, true]);
    if (!historical.ok || !bundled.ok) return;
    const pin = {
      id: FRAGRANCE_PROFILE_ID, version: FRAGRANCE_DOMAIN_VERSION,
      contentDigest: hashOntologyProfile(bundled.bundle.profile),
    };
    expect(bundled.warnings).toEqual([]);
    expect(bundled.bundle.schema).toBe(PROFILE_BUNDLE_SCHEMA_0_1_0);
    expect(bundled.bundle.profilePin).toEqual(pin);
    expect(bundled.bundle.profilePin).toEqual(resolved.release.manifest.nativePin);
    expect(bundled.bundle.predecessor)
      .toEqual({ schema: PROFILE_BUNDLE_SCHEMA_V1, digest: historical.bundle.digest });
    expect(bundled.bundle.digest).toBe(resolved.release.bundleDigest);
    expect(resolved.release.manifest.bundleDigest).toBe(resolved.release.bundleDigest);
    expect(resolved.release.manifest.nativePin).toEqual(pin);
    expect(resolved.release.manifest.adapter.bundleFormat).toBe(FRAGRANCE_BUNDLE_FORMAT);
  });

  it("publishes the exact generated canonical bundle bytes", () => {
    const bundled = bundleProfileCanonical(readFileSync(join(publishedDirectory, "profile.yaml"), "utf-8"));
    if (!bundled.ok) throw new Error(JSON.stringify(bundled.errors));
    expect(readFileSync(join(publishedDirectory, "bundle.json"))).toEqual(
      Buffer.from(`${JSON.stringify(bundled.bundle, null, 2)}\n`),
    );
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

  it("refuses a 0.x version without its own release directory", () => {
    const resolved = resolveFragranceRelease("fragrance@0.2.0");

    expect(resolved.ok).toBe(false);
    if (resolved.ok) return;
    expect(resolved.refusal).toBe("unknown_release");
    expect(resolved.detail).toContain(join("fragrance", "0.2.0", "manifest.json"));
  });

  it("refuses a profiles root without the release directory", () => {
    withRelease(({ profilesRoot }) => {
      expect(resolveFragranceRelease(PUBLISHED, { profilesRoot: join(profilesRoot, "absent") }))
        .toMatchObject({ ok: false, refusal: "unknown_release" });
    });
  });

  it("refuses a manifest that declares another domain release", () => {
    withRelease((fixture) => {
      fixture.manifest.domainRelease = "0.2.0";
      fixture.saveManifest();
      expect(resolveFragranceRelease(PUBLISHED, fixture)).toMatchObject({ ok: false, refusal: "manifest_mismatch" });
    });
  });

  it("refuses a manifest that declares other namespaces or adapter versions", () => {
    const resolved = resolveFragranceRelease(PUBLISHED);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    const manifest = resolved.release.manifest;

    expect(checkFragranceManifest(manifest, expected)).toBeNull();
    expect(checkFragranceManifest(
      { ...manifest, namespaces: { ...manifest.namespaces, term: "urn:engram:perfume:term:" } },
      expected,
    )).toContain("namespaces");
    expect(checkFragranceManifest(
      { ...manifest, adapter: { ...manifest.adapter, bundleFormat: "engram.profile-bundle/0.1.1" } },
      expected,
    )).toContain("adapter");
    expect(checkFragranceManifest({ ...manifest, directory: "0" }, expected)).toContain("directory");
  });
});
