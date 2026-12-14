import { describe, expect, it } from "vitest";
import type { Sha256Digest } from "../src/metamodel-contracts.js";
import type { RegisteredTemplateRecord } from "../src/metamodel/types.js";
import { validateTemplateAgainstMetamodel } from "../src/metamodel/validate.js";
import {
  CANONICAL_METAMODEL_VERSION,
  LEGACY_V0_METAMODEL_VERSION,
  SUPPORTED_METAMODEL_VERSION,
  convertLegacyMetamodelV0,
} from "../src/metamodel/validate-common.js";
import { fromInternalDigest, semanticProfileDigest, stableForHash, verifyMetamodelDigest } from "../src/ontology-guardian/digests.js";
import { digestOfPreimage } from "../src/ontology-guardian/canonical.js";

/** Smallest template the public validator accepts, under either exact authored tag. */
const template = (tag: string, definition = "An item.") => ({
  metamodel_version: tag, lineage: "engram", id: "sentropic.f3-public", version: "1.0.0",
  node_types: { Item: { definition } },
});
const digestOf = (tag: string, definition?: string): Sha256Digest => semanticProfileDigest(template(tag, definition));
const portableOf = (tag: string): Sha256Digest => fromInternalDigest(digestOfPreimage(stableForHash(template(tag))));
const recordFor = (digest: Sha256Digest): RegisteredTemplateRecord => ({
  lineage: "engram", templateId: "sentropic.f3-public", templateVersion: "1.0.0", templateDigestSha256: digest,
});
const codesOf = (result: { readonly diagnostics: readonly { readonly code: string }[] }) =>
  result.diagnostics.map((diagnostic) => diagnostic.code);
const messageOf = (result: { readonly diagnostics: readonly { readonly message: string }[] }) =>
  result.diagnostics[0]?.message ?? "";

describe("metamodel version dispatch through the public validator (F3)", () => {
  it("accepts both exact authored tags and keeps the authored spelling", () => {
    for (const tag of [SUPPORTED_METAMODEL_VERSION, CANONICAL_METAMODEL_VERSION]) {
      const accepted = validateTemplateAgainstMetamodel(template(tag));
      expect(accepted.status).toBe("accepted");
      expect(accepted.status === "accepted" ? accepted.template.metamodel_version : null).toBe(tag);
      expect(accepted.status === "accepted" ? accepted.templateDigestSha256 : null).toBe(digestOf(tag));
    }
    expect(codesOf(validateTemplateAgainstMetamodel(template("engram.metamodel/v2"))))
      .toEqual(["MM_IDENTITY_UNKNOWN_METAMODEL_VERSION"]);
    expect(codesOf(validateTemplateAgainstMetamodel(template(LEGACY_V0_METAMODEL_VERSION))))
      .toEqual(["MM_IDENTITY_UNKNOWN_METAMODEL_VERSION"]);
  });

  it("refuses an expected digest presented under the other exact tag, in both directions", () => {
    const forward = validateTemplateAgainstMetamodel(template(CANONICAL_METAMODEL_VERSION), {
      expectedDigests: { templateDigestSha256: digestOf(SUPPORTED_METAMODEL_VERSION) },
    });
    const reverse = validateTemplateAgainstMetamodel(template(SUPPORTED_METAMODEL_VERSION), {
      expectedDigests: { templateDigestSha256: digestOf(CANONICAL_METAMODEL_VERSION) },
    });
    for (const refused of [forward, reverse]) {
      expect(refused.status).toBe("refused-metamodel-invalid");
      expect(refused.diagnostics).toMatchObject([{ code: "MM_DIGEST_MISMATCH", path: "templateDigestSha256" }]);
      expect(messageOf(refused)).toMatch(/cross-tag replay/);
    }
    for (const [authored, other] of [
      [CANONICAL_METAMODEL_VERSION, SUPPORTED_METAMODEL_VERSION],
      [SUPPORTED_METAMODEL_VERSION, CANONICAL_METAMODEL_VERSION],
    ] as const) {
      const portable = validateTemplateAgainstMetamodel(template(authored), {
        expectedDigests: { templateDigestSha256: portableOf(other) },
      });
      expect(portable.diagnostics).toMatchObject([{ code: "MM_DIGEST_MISMATCH", path: "templateDigestSha256" }]);
      expect(messageOf(portable)).toMatch(/cross-tag replay/);
    }
    const genuine = validateTemplateAgainstMetamodel(template(CANONICAL_METAMODEL_VERSION), {
      expectedDigests: { templateDigestSha256: digestOf(CANONICAL_METAMODEL_VERSION, "Another item.") },
    });
    expect(genuine.diagnostics).toMatchObject([{ code: "MM_DIGEST_MISMATCH", path: "templateDigestSha256" }]);
    expect(messageOf(genuine)).not.toMatch(/cross-tag replay/);
  });

  it("refuses a registered twin digest replayed under the other exact tag, in both directions", () => {
    const forward = validateTemplateAgainstMetamodel(template(CANONICAL_METAMODEL_VERSION), {
      registry: [recordFor(digestOf(SUPPORTED_METAMODEL_VERSION))],
    });
    const reverse = validateTemplateAgainstMetamodel(template(SUPPORTED_METAMODEL_VERSION), {
      registry: [recordFor(digestOf(CANONICAL_METAMODEL_VERSION))],
    });
    for (const refused of [forward, reverse]) {
      expect(codesOf(refused)).toEqual(["MM_VERSION_IMMUTABLE_CONFLICT"]);
      expect(messageOf(refused)).toMatch(/cross-tag replay/);
    }
    const changed = validateTemplateAgainstMetamodel(template(SUPPORTED_METAMODEL_VERSION, "Another item."), {
      registry: [recordFor(digestOf(SUPPORTED_METAMODEL_VERSION))],
    });
    expect(codesOf(changed)).toEqual(["MM_VERSION_IMMUTABLE_CONFLICT"]);
    expect(messageOf(changed)).not.toMatch(/cross-tag replay/);
  });

  it("verifies the portable projection of both tags and refuses portable replay backwards", () => {
    for (const tag of [SUPPORTED_METAMODEL_VERSION, CANONICAL_METAMODEL_VERSION]) {
      expect(verifyMetamodelDigest(template(tag), portableOf(tag), "portable"))
        .toEqual({ ok: true, authoredVersion: tag, digest: portableOf(tag) });
    }
    expect(verifyMetamodelDigest(template(SUPPORTED_METAMODEL_VERSION), portableOf(CANONICAL_METAMODEL_VERSION), "portable"))
      .toMatchObject({ ok: false, code: "cross-tag-replay" });
    expect(verifyMetamodelDigest(template(CANONICAL_METAMODEL_VERSION), portableOf(SUPPORTED_METAMODEL_VERSION), "portable"))
      .toMatchObject({ ok: false, code: "cross-tag-replay" });
  });

  it("refuses every spelling that reaches the canonical tuple without the canonical tag", () => {
    const lookalikes = [
      "0.1.0", "engram.metamodel/0.1.0+build.7", "engram.metamodel/0.1.0-rc.1", "engram.metamodel/0.1", "engram.metamodel/0.1.0.0",
      "engram.metamodel/00.1.0", "engram.metamodel/01.0.0", "engram.metamodel/1.0.0", "engram.metamodel/v0.1.0",
      "engram.metamodel/v1.0", "engram.metamodel/v1.0.0", "engram.metamodel/V1",
    ];
    for (const spelling of lookalikes) {
      const refused = validateTemplateAgainstMetamodel(template(spelling));
      expect(refused.status).toBe("refused-metamodel-invalid");
      expect(codesOf(refused)).toEqual(["MM_IDENTITY_UNKNOWN_METAMODEL_VERSION"]);
    }
    for (const tag of [SUPPORTED_METAMODEL_VERSION, CANONICAL_METAMODEL_VERSION]) {
      expect(validateTemplateAgainstMetamodel(template(tag)).status).toBe("accepted");
    }
  });

  it("converts legacy-v0 only through the explicit selector and keeps historical digest fields", () => {
    const historical = Object.freeze({
      metamodel_version: LEGACY_V0_METAMODEL_VERSION, lineage: "engram", id: "sentropic.f3-legacy", version: "0.9.0",
      profile_hash: `sha256:${"a".repeat(64)}` as Sha256Digest, presentation_hash: `sha256:${"b".repeat(64)}` as Sha256Digest,
      node_types: { Item: { definition: "Legacy item." } },
    });
    expect(convertLegacyMetamodelV0(historical, undefined))
      .toEqual({ ok: false, code: "MM_IDENTITY_UNKNOWN_METAMODEL_VERSION" });
    const converted = convertLegacyMetamodelV0(historical, LEGACY_V0_METAMODEL_VERSION);
    expect(converted).toMatchObject({
      ok: true,
      document: { metamodel_version: CANONICAL_METAMODEL_VERSION, profile_hash: historical.profile_hash, presentation_hash: historical.presentation_hash },
    });
    if (!converted.ok) throw new Error("conversion refused");
    expect(historical.metamodel_version).toBe(LEGACY_V0_METAMODEL_VERSION);
    expect(converted.document.node_types).toEqual(historical.node_types);
    expect(semanticProfileDigest(converted.document)).not.toBe(historical.profile_hash);
    expect(codesOf(validateTemplateAgainstMetamodel(historical))[0]).toBe("MM_IDENTITY_UNKNOWN_METAMODEL_VERSION");
  });
});
