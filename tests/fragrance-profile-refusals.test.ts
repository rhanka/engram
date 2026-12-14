import { readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";

import { resolveFragranceRelease } from "../src/fragrance/release.js";
import { PUBLISHED, withRelease } from "./helpers/fragrance-release.js";

it("refuses a syntactically invalid manifest", () => {
  withRelease((fixture) => {
    writeFileSync(fixture.path("manifest.json"), "{");
    expect(resolveFragranceRelease(PUBLISHED, fixture)).toMatchObject({
      ok: false, refusal: "invalid_manifest", detail: expect.stringContaining("JSON"),
    });
  });
});

it.each(["domainVersionScheme", "jsonLdVersion", "native id", "native version"])(
  "refuses an unsupported manifest %s",
  (field) => {
    withRelease((fixture) => {
      const { manifest } = fixture;
      if (field === "domainVersionScheme") manifest.domainVersionScheme = "semver-1.x";
      if (field === "jsonLdVersion") manifest.adapter.jsonLdVersion = "1.0";
      if (field === "native id") {
        manifest.nativePin.id = "rose";
        const raw = readFileSync(fixture.path("profile.yaml"), "utf8");
        fixture.bind("profile.yaml", raw.replace("id: fragrance", "id: rose"));
      }
      if (field === "native version") {
        manifest.nativePin.version = "0.2.0";
        const raw = readFileSync(fixture.path("profile.yaml"), "utf8");
        fixture.bind("profile.yaml", raw.replace(/version: ".*"/, 'version: "0.2.0"'));
      }
      fixture.saveManifest();
      expect(resolveFragranceRelease(PUBLISHED, fixture)).toMatchObject({ ok: false, refusal: "manifest_mismatch" });
    });
  },
);

it("refuses a manifest without a G0 content digest", () => {
  withRelease((fixture) => {
    delete fixture.manifest.nativePin.contentDigest;
    fixture.saveManifest();
    expect(resolveFragranceRelease(PUBLISHED, fixture)).toMatchObject({
      ok: false, refusal: "invalid_manifest", detail: expect.stringContaining("contentDigest"),
    });
  });
});

it.each([
  ["bundle digest", "bundle"],
  ["G0 pin digest", "contentDigest"],
])("refuses a mismatched %s", (label, detail) => {
  withRelease((fixture) => {
    if (label === "bundle digest") fixture.manifest.bundleDigest = "0".repeat(64);
    else fixture.manifest.nativePin.contentDigest = "0".repeat(64);
    fixture.saveManifest();
    expect(resolveFragranceRelease(PUBLISHED, fixture)).toMatchObject({
      ok: false, refusal: "digest_mismatch", detail: expect.stringContaining(detail),
    });
  });
});

it.each([
  ["malformed YAML", () => "node_types: ["],
  ["invalid native row", (raw: string) => raw.replace("nullable: false", "nullable: true")],
  ["missing native data model", (raw: string) => raw.replace("data_model: {format: engram.data-model/0.1.0}\n", "")],
  ["deprecated major-2 version", (raw: string) => raw.replace(/version: ".*"/, 'version: "2.1.0"')],
])("refuses a digest-pinned profile with %s", (_label, mutate) => {
  withRelease((fixture) => {
    fixture.bind("profile.yaml", mutate(readFileSync(fixture.path("profile.yaml"), "utf8")));
    expect(resolveFragranceRelease(PUBLISHED, fixture)).toMatchObject({ ok: false, refusal: "invalid_profile" });
  });
});

it("refuses a native profile whose version differs from the pin", () => {
  withRelease((fixture) => {
    // Under the canonical identity the only admitted version is 0.1.0, so a shifted
    // version is refused as an invalid profile before the pin comparison can run.
    fixture.bind("profile.yaml", readFileSync(fixture.path("profile.yaml"), "utf8").replace(/version: ".*"/, 'version: "0.2.0"'));
    expect(resolveFragranceRelease(PUBLISHED, fixture)).toMatchObject({ ok: false, refusal: "invalid_profile" });
  });
});

it("refuses a native profile whose id differs from the pin", () => {
  withRelease((fixture) => {
    fixture.bind("profile.yaml", readFileSync(fixture.path("profile.yaml"), "utf8").replace("id: fragrance", "id: rose"));
    expect(resolveFragranceRelease(PUBLISHED, fixture)).toMatchObject({ ok: false, refusal: "profile_identity_mismatch" });
  });
});
