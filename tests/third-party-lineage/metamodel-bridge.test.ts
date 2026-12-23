import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Sha256Digest } from "../../src/metamodel-contracts.js";
import { METAMODEL_DIAGNOSTIC_CODES } from "../../src/metamodel/diagnostics.js";
import {
  METAMODEL_010_TAG,
  METAMODEL_V1_TAG,
  METAMODEL_V1_TAGS,
  isMetamodelV1Tag,
} from "../../src/metamodel/metamodel-version-tag.js";
import { validateTemplateAgainstMetamodel } from "../../src/metamodel/validate.js";
import { VALID_LINEAGES } from "../../src/metamodel/validate-common.js";
import { digestOfPreimage } from "../../src/ontology-guardian/canonical.js";
import { fromInternalDigest, semanticProfileDigest, stableForHash } from "../../src/ontology-guardian/digests.js";
import {
  bindOntologyProfile,
  getAuthoredOntologyProfile,
  hashOntologyPresentation,
  hashOntologyProfile,
  normalizeOntologyProfile,
  parseOntologyProfile,
  validateOntologyProfile,
  verifyOntologyProfilePin,
} from "../../src/ontology-profile.js";
import type { NormalizedProjectConfig, OntologyProfile } from "../../src/types.js";
import type {
  CoReviewSignoff,
  TemplateLifecycleState,
  ThirdPartyLineageId,
} from "../../src/lineage-registry/third-party/contracts.js";
import {
  BRIDGE_EMPTY_NODE_TYPES_PROFILE_ERROR,
  filterBridgeEmptyNodeTypesDiagnostics,
  filterBridgeEmptyNodeTypesProfileErrors,
  isBridgeProfileRole,
  validateBridgeCoReview,
  validateBridgeProfile,
  verifyMetamodelTagDigest,
} from "../../src/lineage-registry/third-party/bridge.js";

const tagHelperUrl = new URL("../../src/metamodel/metamodel-version-tag.ts", import.meta.url);
const bridgeUrl = new URL("../../src/lineage-registry/third-party/bridge.ts", import.meta.url);

const EXT_UI = "ext.sentropic-ds.ui" as ThirdPartyLineageId;
const DIGEST_A = `sha256:${"a".repeat(64)}` as Sha256Digest;
const DIGEST_B = `sha256:${"b".repeat(64)}` as Sha256Digest;
const DIGEST_C = `sha256:${"c".repeat(64)}` as Sha256Digest;
const DIGEST_D = `sha256:${"d".repeat(64)}` as Sha256Digest;

function countedLines(text: string): number {
  let inBlock = false;
  let count = 0;
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (inBlock) {
      if (line.includes("*/")) inBlock = false;
      continue;
    }
    if (line === "" || line.startsWith("//")) continue;
    if (line.startsWith("/*")) {
      if (!line.includes("*/")) inBlock = true;
      continue;
    }
    count += 1;
  }
  return count;
}

function domainProfile(tag: string, overrides: Record<string, unknown> = {}): OntologyProfile {
  return {
    metamodel_version: tag,
    id: "sentropic.tp3-probe",
    version: "1.0.0",
    presentation: { layout: "layered" },
    node_types: {
      Task: {
        definition: "Unit of work",
        visual_encoding: { shape: "box", color_hex: "#123456" },
      },
    },
    relation_types: {
      depends_on: {
        source_types: ["Task"],
        target_types: ["Task"],
        cardinality: { in: { min: 0, max: "many" }, out: { min: 0, max: 1 } },
      },
    },
    ...overrides,
  } as unknown as OntologyProfile;
}

function validBridgeDoc(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    metamodel_version: METAMODEL_010_TAG,
    profile_role: "bridge",
    lineage: "engram",
    id: "ui-bridge",
    version: "1.0.0",
    composed_lineage_pins: [
      {
        importAlias: "app",
        lineage: "engram",
        templateId: "app-context",
        templateVersion: "1.0.0",
        templateDigestSha256: DIGEST_A,
      },
      {
        importAlias: "ui",
        lineage: EXT_UI,
        templateId: "ui",
        templateVersion: "1.0.0",
        templateDigestSha256: DIGEST_B,
      },
    ],
    node_types: {},
    relation_types: {
      screen_uses_component: {
        source_types: ["app:Screen"],
        target_types: ["ui:Component"],
        cardinality: { in: { min: 0, max: "many" }, out: { min: 0, max: "many" } },
        requires_evidence: true,
        assertion_basis: ["full_locator_equality"],
      },
    },
    ...overrides,
  };
}

function validSignoffs(): readonly CoReviewSignoff[] {
  return [
    {
      lineage: "engram",
      reviewerProvider: "engram",
      envelopeDigest: DIGEST_C,
      signedAtIso: "2026-12-22T12:00:00.000Z",
    },
    {
      lineage: EXT_UI,
      reviewerProvider: "partner.sentropic-ds",
      envelopeDigest: DIGEST_D,
      signedAtIso: "2026-12-22T12:05:00.000Z",
    },
  ];
}

describe("third-party lineage TP-3 metamodel tag parity and bridges", () => {
  describe("isMetamodelV1Tag helper", () => {
    it("accepts only exact engram.metamodel/v1 and engram.metamodel/0.1.0 tags without coercion", () => {
      expect(METAMODEL_V1_TAG).toBe("engram.metamodel/v1");
      expect(METAMODEL_010_TAG).toBe("engram.metamodel/0.1.0");
      expect(METAMODEL_V1_TAGS).toEqual(["engram.metamodel/v1", "engram.metamodel/0.1.0"]);
      expect(Object.isFrozen(METAMODEL_V1_TAGS)).toBe(true);

      expect(isMetamodelV1Tag("engram.metamodel/v1")).toBe(true);
      expect(isMetamodelV1Tag("engram.metamodel/0.1.0")).toBe(true);

      for (const rejected of [
        "engram.metamodel/legacy-v0",
        "engram.metamodel/v2",
        "engram.metamodel/0.2.0",
        "engram.metamodel/0.1.0-rc.1",
        "engram.metamodel/0.1.0+build.1",
        "engram.metamodel/V1",
        " engram.metamodel/0.1.0",
        "engram.metamodel/0.1.0 ",
        "0.1.0",
        "",
        null,
        undefined,
        1,
        {},
      ]) {
        expect(isMetamodelV1Tag(rejected), String(rejected)).toBe(false);
      }
    });
  });

  describe("engram.metamodel/0.1.0 parity in ontology-profile.ts", () => {
    it("validates, hashes, normalizes, binds, and verifies 0.1.0 profiles with full v1 parity without rewriting the tag", () => {
      const pV1 = domainProfile(METAMODEL_V1_TAG);
      const p010 = domainProfile(METAMODEL_010_TAG);

      expect(validateOntologyProfile(pV1)).toEqual([]);
      expect(validateOntologyProfile(p010)).toEqual([]);

      const expected010Digest = semanticProfileDigest(p010);
      const expectedV1Digest = semanticProfileDigest(pV1);
      expect(expected010Digest).not.toBe(expectedV1Digest);

      expect(hashOntologyProfile(p010)).toBe(expected010Digest);
      expect(hashOntologyProfile(pV1)).toBe(expectedV1Digest);

      const norm010 = normalizeOntologyProfile(p010);
      expect(norm010.metamodel_version).toBe(METAMODEL_010_TAG);
      expect(norm010.profile_hash).toBe(expected010Digest);
      expect(norm010.presentation).toEqual({ layout: "layered" });
      expect(norm010.presentation_hash).toBe(hashOntologyPresentation(norm010));
      expect(norm010.relation_types.depends_on?.cardinality).toEqual({
        in: { min: 0, max: "many" },
        out: { min: 0, max: 1 },
      });
      expect(hashOntologyProfile(norm010)).toBe(expected010Digest);
      expect(getAuthoredOntologyProfile(norm010 as unknown as OntologyProfile)).toEqual(p010);

      const bound010 = bindOntologyProfile(norm010, {
        inputs: { registrySources: {} },
      } as unknown as NormalizedProjectConfig);
      expect(bound010.profile_hash).toBe(expected010Digest);
      expect(bound010.metamodel_version).toBe(METAMODEL_010_TAG);

      expect(verifyOntologyProfilePin(p010, "sentropic.tp3-probe@1.0.0", expected010Digest).ok).toBe(true);
      expect(verifyOntologyProfilePin(norm010, "sentropic.tp3-probe@1.0.0", expected010Digest).ok).toBe(true);
      // Cross-tag replay through verifyOntologyProfilePin is refused in both directions.
      expect(verifyOntologyProfilePin(p010, "sentropic.tp3-probe@1.0.0", expectedV1Digest)).toEqual({
        ok: false,
        code: "digest-mismatch",
      });
      expect(verifyOntologyProfilePin(pV1, "sentropic.tp3-probe@1.0.0", expected010Digest)).toEqual({
        ok: false,
        code: "digest-mismatch",
      });
    });

    it("enforces presentation object check on 0.1.0 profiles and parses YAML 0.1.0 profiles", () => {
      const badPresentation = domainProfile(METAMODEL_010_TAG, { presentation: "not-an-object" });
      expect(validateOntologyProfile(badPresentation)).toContain("presentation must be an object");

      const yamlText = [
        "metamodel_version: engram.metamodel/0.1.0",
        "id: sentropic.yaml-010",
        "version: 1.0.0",
        "node_types:",
        "  Item: {}",
      ].join("\n");
      const parsed = parseOntologyProfile(yamlText);
      const norm = normalizeOntologyProfile(parsed);
      expect(norm.metamodel_version).toBe(METAMODEL_010_TAG);
      expect(norm.profile_hash).toBe(semanticProfileDigest(parsed));
    });
  });

  describe("cross-tag replay detection (MM_TP_TAG_MISMATCH)", () => {
    it("accepts matching digests and refuses v1/0.1.0 cross-tag replays with MM_TP_TAG_MISMATCH", () => {
      const pV1 = domainProfile(METAMODEL_V1_TAG);
      const p010 = domainProfile(METAMODEL_010_TAG);
      const dV1 = semanticProfileDigest(pV1);
      const d010 = semanticProfileDigest(p010);
      const portableV1 = fromInternalDigest(digestOfPreimage(stableForHash(pV1)));
      const portable010 = fromInternalDigest(digestOfPreimage(stableForHash(p010)));

      const okV1 = verifyMetamodelTagDigest(pV1, dV1);
      expect(okV1).toEqual({ ok: true, authoredVersion: METAMODEL_V1_TAG, digest: dV1 });
      expect(Object.isFrozen(okV1)).toBe(true);

      const ok010 = verifyMetamodelTagDigest(p010, d010);
      expect(ok010).toEqual({ ok: true, authoredVersion: METAMODEL_010_TAG, digest: d010 });

      for (const [doc, replayed, mode] of [
        [p010, dV1, "semantic"],
        [pV1, d010, "semantic"],
        [p010, portableV1, "portable"],
        [pV1, portable010, "portable"],
        [p010, portableV1, "semantic"],
      ] as const) {
        const res = verifyMetamodelTagDigest(doc, replayed, { mode });
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.diagnostic).toMatchObject({
            code: "MM_TP_TAG_MISMATCH",
            severity: "error",
            path: "metamodel_version",
          });
          expect(Object.isFrozen(res.diagnostic)).toBe(true);
        }
      }

      const mismatch = verifyMetamodelTagDigest(p010, `sha256:${"f".repeat(64)}`);
      expect(mismatch.ok).toBe(false);
      if (!mismatch.ok) {
        expect(mismatch.diagnostic.code).toBe("MM_DIGEST_MISMATCH");
      }

      const unsupported = verifyMetamodelTagDigest(domainProfile("engram.metamodel/legacy-v0"), dV1);
      expect(unsupported.ok).toBe(false);
      if (!unsupported.ok) {
        expect(unsupported.diagnostic.code).toBe("MM_IDENTITY_UNKNOWN_METAMODEL_VERSION");
      }
    });
  });

  describe("OD-3 Option A: { source, target, status } cardinality refused", () => {
    it("refuses { source, target, status } cardinality under both v1 and 0.1.0 tags and in bridge profiles", () => {
      const legacyCardDeclared = { source: "0..n", target: "1", status: "declared" };
      const legacyCardProvisional = { source: "1", target: "0..1", status: "provisional" };

      for (const tag of [METAMODEL_V1_TAG, METAMODEL_010_TAG]) {
        const profile = domainProfile(tag, {
          relation_types: {
            uses: {
              source_types: ["Task"],
              target_types: ["Task"],
              cardinality: legacyCardDeclared,
            },
          },
        });
        const errors = validateOntologyProfile(profile);
        expect(errors.some((e) => e.includes("MM_REL_INVALID_CARDINALITY")), tag).toBe(true);
      }

      const bridgeWithPartnerNotation = validBridgeDoc({
        relation_types: {
          screen_uses_component: {
            source_types: ["app:Screen"],
            target_types: ["ui:Component"],
            cardinality: legacyCardProvisional,
            requires_evidence: true,
            assertion_basis: ["full_locator_equality"],
          },
        },
      });
      const res = validateBridgeProfile(bridgeWithPartnerNotation);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.diagnostics.some((d) => d.code === "MM_REL_INVALID_CARDINALITY")).toBe(true);
        expect(
          res.diagnostics.find((d) => d.code === "MM_REL_INVALID_CARDINALITY")?.path,
        ).toBe("relation_types.screen_uses_component.cardinality");
      }
    });
  });

  describe("bridge profiles (§4.7) and dual-site empty-node_types carve-out", () => {
    it("accepts a valid engram-authored draft bridge under both v1 and 0.1.0 tags", () => {
      for (const tag of [METAMODEL_V1_TAG, METAMODEL_010_TAG]) {
        const doc = validBridgeDoc({ metamodel_version: tag });
        expect(isBridgeProfileRole(doc)).toBe(true);
        const res = validateBridgeProfile(doc, { lifecycle: "draft" });
        expect(res.ok, tag).toBe(true);
        if (res.ok) {
          expect(res.pinnedLineages).toEqual(["engram", EXT_UI]);
          expect(res.relationIds).toEqual(["screen_uses_component"]);
          expect(Object.isFrozen(res)).toBe(true);
        }
      }
      expect(isBridgeProfileRole({ profile_role: "domain" })).toBe(false);
      expect(isBridgeProfileRole(null)).toBe(false);
    });

    it("exempts bridge profiles from BOTH empty-node_types sites without exempting domain profiles", () => {
      const bridgeDoc = validBridgeDoc();
      // Site 1: validateOntologyProfile emits plain string error on empty node_types.
      const profileErrors = validateOntologyProfile(bridgeDoc as unknown as OntologyProfile);
      expect(profileErrors).toContain(BRIDGE_EMPTY_NODE_TYPES_PROFILE_ERROR);
      expect(filterBridgeEmptyNodeTypesProfileErrors(profileErrors, bridgeDoc)).not.toContain(
        BRIDGE_EMPTY_NODE_TYPES_PROFILE_ERROR,
      );
      // Domain profiles are NOT exempted from Site 1 (the role is read from the document itself).
      const emptyDomainDoc = domainProfile(METAMODEL_V1_TAG, { node_types: {} });
      const domainErrors = validateOntologyProfile(emptyDomainDoc);
      expect(domainErrors).toContain(BRIDGE_EMPTY_NODE_TYPES_PROFILE_ERROR);
      expect(filterBridgeEmptyNodeTypesProfileErrors(domainErrors, emptyDomainDoc)).toContain(
        BRIDGE_EMPTY_NODE_TYPES_PROFILE_ERROR,
      );
      // Non-empty-node-types errors (e.g. cardinality) are NEVER filtered out for bridges.
      const mixedErrors = [
        BRIDGE_EMPTY_NODE_TYPES_PROFILE_ERROR,
        "relation_types.r.cardinality MM_REL_INVALID_CARDINALITY: expected an object with optional in and out bounds",
      ];
      expect(filterBridgeEmptyNodeTypesProfileErrors(mixedErrors, bridgeDoc)).toEqual([mixedErrors[1]]);

      // Site 2: validateTemplateAgainstMetamodel (validate-nodes.ts / semver-gate.ts) emits MM_NODE_EMPTY_SET.
      const domainTemplate = {
        metamodel_version: METAMODEL_V1_TAG,
        lineage: "engram",
        id: "ui-bridge",
        version: "1.0.0",
        node_types: {},
      };
      const bridgeTemplate = { ...domainTemplate, profile_role: "bridge" };
      for (const template of [domainTemplate, bridgeTemplate]) {
        const metaRes = validateTemplateAgainstMetamodel(template);
        expect(metaRes.status).toBe("refused-metamodel-invalid");
        expect(metaRes.diagnostics.some((d) => d.code === "MM_NODE_EMPTY_SET")).toBe(true);
        // Only the document that declares profile_role: "bridge" is exempted; domain profiles are NOT.
        expect(
          filterBridgeEmptyNodeTypesDiagnostics(metaRes.diagnostics, template).some(
            (d) => d.code === "MM_NODE_EMPTY_SET",
          ),
        ).toBe(template !== bridgeTemplate);
      }
    });

    it("refuses bridges that declare non-empty or missing node_types with MM_TP_BRIDGE_DECLARES_NODE_TYPES", () => {
      for (const nodeTypes of [{ LocalNode: {} }, undefined, null, ["LocalNode"]]) {
        const res = validateBridgeProfile(validBridgeDoc({ node_types: nodeTypes }));
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.diagnostics).toContainEqual(
            expect.objectContaining({
              code: "MM_TP_BRIDGE_DECLARES_NODE_TYPES",
              severity: "error",
              path: "node_types",
            }),
          );
        }
      }
    });

    it("refuses bridges with fewer than 2 distinct pinned lineages with MM_TP_BRIDGE_REQUIRES_TWO_LINEAGES", () => {
      const onePin = validBridgeDoc({
        composed_lineage_pins: [
          {
            importAlias: "ui",
            lineage: EXT_UI,
            templateId: "ui",
            templateVersion: "1.0.0",
            templateDigestSha256: DIGEST_B,
          },
        ],
      });
      const sameLineageTwoPins = validBridgeDoc({
        composed_lineage_pins: [
          {
            importAlias: "ui_a",
            lineage: EXT_UI,
            templateId: "ui",
            templateVersion: "1.0.0",
            templateDigestSha256: DIGEST_B,
          },
          {
            importAlias: "ui_b",
            lineage: EXT_UI,
            templateId: "ui-extra",
            templateVersion: "1.0.0",
            templateDigestSha256: DIGEST_A,
          },
        ],
      });
      for (const doc of [validBridgeDoc({ composed_lineage_pins: [] }), onePin, sameLineageTwoPins]) {
        const res = validateBridgeProfile(doc);
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.diagnostics).toContainEqual(
            expect.objectContaining({
              code: "MM_TP_BRIDGE_REQUIRES_TWO_LINEAGES",
              severity: "error",
              path: "composed_lineage_pins",
            }),
          );
        }
      }
    });

    it("enforces external <importAlias>:<TypeId> endpoints, evidence, assertion_basis, and zero forbidden sections", () => {
      // Bare local endpoint refused.
      const localEp = validateBridgeProfile(
        validBridgeDoc({
          relation_types: {
            r: {
              source_types: ["Screen"],
              target_types: ["ui:Component"],
              requires_evidence: true,
              assertion_basis: ["full_locator_equality"],
            },
          },
        }),
      );
      expect(localEp.ok).toBe(false);
      if (!localEp.ok) {
        expect(localEp.diagnostics.some((d) => d.code === "MM_REL_UNKNOWN_ENDPOINT_TYPE")).toBe(true);
      }

      // Unknown importAlias refused.
      const badAlias = validateBridgeProfile(
        validBridgeDoc({
          relation_types: {
            r: {
              source_types: ["unknown:Screen"],
              target_types: ["ui:Component"],
              requires_evidence: true,
              assertion_basis: ["full_locator_equality"],
            },
          },
        }),
      );
      expect(badAlias.ok).toBe(false);
      if (!badAlias.ok) {
        expect(badAlias.diagnostics.some((d) => d.code === "MM_COMPOSE_UNKNOWN_EXTERNAL_TYPE")).toBe(true);
      }

      // Missing requires_evidence: true or empty assertion_basis refused.
      const missingEvidence = validateBridgeProfile(
        validBridgeDoc({
          relation_types: {
            r: {
              source_types: ["app:Screen"],
              target_types: ["ui:Component"],
              requires_evidence: false,
              assertion_basis: [],
            },
          },
        }),
      );
      expect(missingEvidence.ok).toBe(false);
      if (!missingEvidence.ok) {
        const paths = missingEvidence.diagnostics.map((d) => d.path);
        expect(paths).toContain("relation_types.r.requires_evidence");
        expect(paths).toContain("relation_types.r.assertion_basis");
      }

      // Forbidden registries / file_projections / domain_policies refused.
      const forbiddenSections = validateBridgeProfile(
        validBridgeDoc({
          registries: { reg: { source: "s" } },
          file_projections: { fp: { kind: "track-pr-slice" } },
          domain_policies: { levels: [] },
        }),
      );
      expect(forbiddenSections.ok).toBe(false);
      if (!forbiddenSections.ok) {
        const codes = forbiddenSections.diagnostics.map((d) => d.code);
        expect(codes).toContain("MM_NODE_INVALID_REGISTRY_REF");
        expect(codes).toContain("MM_FILE_SHAPE_LINEAGE_FORBIDDEN");
        expect(codes).toContain("MM_DOMAIN_POLICY_INVALID");
      }

      // Built-in <-> third-party bridge must live in lineage: "engram".
      const wrongLineage = validateBridgeProfile(validBridgeDoc({ lineage: EXT_UI }));
      expect(wrongLineage.ok).toBe(false);
      if (!wrongLineage.ok) {
        expect(wrongLineage.diagnostics).toContainEqual(
          expect.objectContaining({
            code: "MM_AUTH_LINEAGE_SOLE_AUTHOR_VIOLATION",
            path: "lineage",
          }),
        );
      }

      // Shadowing built-in importAlias refused.
      const shadowAlias = validateBridgeProfile(
        validBridgeDoc({
          composed_lineage_pins: [
            {
              importAlias: "app",
              lineage: "engram",
              templateId: "app-context",
              templateVersion: "1.0.0",
              templateDigestSha256: DIGEST_A,
            },
            {
              importAlias: "archi",
              lineage: EXT_UI,
              templateId: "ui",
              templateVersion: "1.0.0",
              templateDigestSha256: DIGEST_B,
            },
          ],
          relation_types: {
            r: {
              source_types: ["app:Screen"],
              target_types: ["archi:Component"],
              requires_evidence: true,
              assertion_basis: ["full_locator_equality"],
            },
          },
        }),
      );
      expect(shadowAlias.ok).toBe(false);
      if (!shadowAlias.ok) {
        expect(shadowAlias.diagnostics.some((d) => d.code === "MM_TP_IMPORT_ALIAS_SHADOW")).toBe(true);
      }
    });

    it("requires CoReviewSignoff from every distinct pinned lineage owner when published", () => {
      const owners = { engram: "engram", [EXT_UI]: "partner.sentropic-ds" };

      // Draft succeeds without signoffs.
      expect(validateBridgeProfile(validBridgeDoc(), { lifecycle: "draft" }).ok).toBe(true);

      // Published succeeds when every pinned lineage owner signed off.
      const publishedOk = validateBridgeProfile(validBridgeDoc(), {
        lifecycle: "published",
        coReviewSignoffs: validSignoffs(),
        expectedOwnerByLineage: owners,
      });
      expect(publishedOk.ok).toBe(true);

      // Missing one owner's signoff refuses with MM_TP_BRIDGE_COREVIEW_MISSING.
      const missingOne = validateBridgeProfile(validBridgeDoc(), {
        lifecycle: "published",
        coReviewSignoffs: [validSignoffs()[0]!],
        expectedOwnerByLineage: owners,
      });
      expect(missingOne.ok).toBe(false);
      if (!missingOne.ok) {
        expect(missingOne.diagnostics).toContainEqual(
          expect.objectContaining({
            code: "MM_TP_BRIDGE_COREVIEW_MISSING",
            severity: "error",
            path: "coReviewSignoffs",
            lineage: EXT_UI,
          }),
        );
      }

      // Spoofed reviewerProvider refuses with MM_TP_BRIDGE_COREVIEW_MISSING.
      const spoofedOwner = validateBridgeCoReview(
        ["engram", EXT_UI],
        [
          validSignoffs()[0]!,
          { ...validSignoffs()[1]!, reviewerProvider: "partner.impostor" },
        ],
        { expectedOwnerByLineage: owners },
      );
      expect(spoofedOwner).toContainEqual(
        expect.objectContaining({
          code: "MM_TP_BRIDGE_COREVIEW_MISSING",
          path: "coReviewSignoffs",
          lineage: EXT_UI,
        }),
      );

      // Invalid digest or non-UTC/rollover timestamp fails co-review.
      const badTimestamp = validateBridgeCoReview(
        ["engram", EXT_UI],
        [
          validSignoffs()[0]!,
          { ...validSignoffs()[1]!, signedAtIso: "2026-02-30T00:00:00.000Z" },
        ],
        { expectedOwnerByLineage: owners },
      );
      expect(badTimestamp.some((d) => d.code === "MM_TP_BRIDGE_COREVIEW_MISSING")).toBe(true);

      const badDigest = validateBridgeCoReview(
        ["engram", EXT_UI],
        [
          validSignoffs()[0]!,
          { ...validSignoffs()[1]!, envelopeDigest: "sha256:not-hex" as Sha256Digest },
        ],
        { expectedOwnerByLineage: owners },
      );
      expect(badDigest.some((d) => d.code === "MM_TP_BRIDGE_COREVIEW_MISSING")).toBe(true);
    });
  });

  describe("TP-3 review corrections C1-C3 (fail closed)", () => {
    const OWNERS = { engram: "engram", [EXT_UI]: "partner.sentropic-ds" };
    const selfSigned = (lineage: CoReviewSignoff["lineage"], reviewerProvider: string): CoReviewSignoff => ({
      lineage,
      reviewerProvider,
      envelopeDigest: DIGEST_C,
      signedAtIso: "2026-12-22T12:00:00.000Z",
    });
    const coReviewRefusals = (diagnostics: readonly { readonly code: string; readonly path: string; readonly lineage: unknown }[]) =>
      diagnostics.map((d) => [d.code, d.path, d.lineage]);
    const BOTH_LINEAGES_REFUSED = [
      ["MM_TP_BRIDGE_COREVIEW_MISSING", "coReviewSignoffs", "engram"],
      ["MM_TP_BRIDGE_COREVIEW_MISSING", "coReviewSignoffs", EXT_UI],
    ];

    it("C1: refuses co-review when expected-owner evidence is absent, partial, empty, or inherited", () => {
      // Probe P1: published bridge, self-attested signoffs, NO expectedOwnerByLineage.
      const p1 = validateBridgeProfile(validBridgeDoc(), {
        lifecycle: "published",
        coReviewSignoffs: [selfSigned("engram", "attacker.controlled"), selfSigned(EXT_UI, "attacker.controlled")],
      });
      expect(p1.ok).toBe(false);
      if (!p1.ok) expect(coReviewRefusals(p1.diagnostics)).toEqual(BOTH_LINEAGES_REFUSED);

      // Probe P2: direct co-review call without an owner map accepts no reviewerProvider at all.
      const p2 = validateBridgeCoReview(["engram", EXT_UI], [selfSigned("engram", "anyone"), selfSigned(EXT_UI, "anyone")]);
      expect(coReviewRefusals(p2)).toEqual(BOTH_LINEAGES_REFUSED);
      expect(p2.every((d) => d.severity === "error")).toBe(true);

      // Even well-formed signoffs from the real owners refuse when no owner evidence is supplied.
      expect(coReviewRefusals(validateBridgeCoReview(["engram", EXT_UI], validSignoffs()))).toEqual(BOTH_LINEAGES_REFUSED);
      expect(coReviewRefusals(validateBridgeCoReview(["engram", EXT_UI], validSignoffs(), { expectedOwnerByLineage: {} }))).toEqual(
        BOTH_LINEAGES_REFUSED,
      );

      // Partial evidence: the pinned lineage without an owner entry refuses; the covered one passes.
      const partial = validateBridgeCoReview(["engram", EXT_UI], validSignoffs(), {
        expectedOwnerByLineage: { engram: "engram" },
      });
      expect(coReviewRefusals(partial)).toEqual([BOTH_LINEAGES_REFUSED[1]]);

      // Explicitly undefined, empty, whitespace, or non-string owner entries are not evidence,
      // whether the signoff carries the real owner's provider or the same bogus value.
      for (const bogus of [undefined, "", " ", 0, null, true]) {
        for (const reviewerProvider of ["partner.sentropic-ds", bogus]) {
          const res = validateBridgeCoReview(
            ["engram", EXT_UI],
            [validSignoffs()[0]!, { ...validSignoffs()[1]!, reviewerProvider: reviewerProvider as string }],
            { expectedOwnerByLineage: { engram: "engram", [EXT_UI]: bogus as string } },
          );
          expect(coReviewRefusals(res), `${String(bogus)} / ${String(reviewerProvider)}`).toEqual([BOTH_LINEAGES_REFUSED[1]]);
        }
      }

      // Inherited owner entries are not evidence: non-plain owner maps and Object.prototype keys are ignored.
      const inheritedMap = Object.create(OWNERS) as Record<string, string>;
      expect(coReviewRefusals(validateBridgeCoReview(["engram", EXT_UI], validSignoffs(), { expectedOwnerByLineage: inheritedMap }))).toEqual(
        BOTH_LINEAGES_REFUSED,
      );
      const withPollutedPrototype = () => {
        Object.defineProperty(Object.prototype, EXT_UI, { value: "partner.sentropic-ds", configurable: true });
        try {
          return validateBridgeCoReview(["engram", EXT_UI], validSignoffs(), { expectedOwnerByLineage: { engram: "engram" } });
        } finally {
          delete (Object.prototype as Record<string, unknown>)[EXT_UI];
        }
      };
      expect(coReviewRefusals(withPollutedPrototype())).toEqual([BOTH_LINEAGES_REFUSED[1]]);
      expect(Object.prototype.hasOwnProperty.call(Object.prototype, EXT_UI)).toBe(false);

      // Own, matching owner evidence for every pinned lineage still passes.
      expect(validateBridgeCoReview(["engram", EXT_UI], validSignoffs(), { expectedOwnerByLineage: OWNERS })).toEqual([]);
      expect(
        validateBridgeProfile(validBridgeDoc(), {
          lifecycle: "published",
          coReviewSignoffs: validSignoffs(),
          expectedOwnerByLineage: OWNERS,
        }).ok,
      ).toBe(true);
    });

    it("C2: runs the co-review gate unless lifecycle is explicitly draft (an omitted lifecycle no longer skips it)", () => {
      // Probe P3: lifecycle omitted, empty signoffs.
      const p3 = validateBridgeProfile(validBridgeDoc(), { coReviewSignoffs: [] });
      expect(p3.ok).toBe(false);
      if (!p3.ok) expect(coReviewRefusals(p3.diagnostics)).toEqual(BOTH_LINEAGES_REFUSED);

      // No options at all: the gate still runs.
      const noOptions = validateBridgeProfile(validBridgeDoc());
      expect(noOptions.ok).toBe(false);
      if (!noOptions.ok) expect(coReviewRefusals(noOptions.diagnostics)).toEqual(BOTH_LINEAGES_REFUSED);

      // Every non-draft lifecycle state, and any non-canonical spelling, runs the gate.
      for (const lifecycle of ["published", "deprecated", "superseded", "retired", "suspended", "revoked", "Draft", " draft", "pre-publication"]) {
        const res = validateBridgeProfile(validBridgeDoc(), { lifecycle: lifecycle as TemplateLifecycleState });
        expect(res.ok, lifecycle).toBe(false);
        if (!res.ok) expect(coReviewRefusals(res.diagnostics), lifecycle).toEqual(BOTH_LINEAGES_REFUSED);
      }

      // Only an explicit pre-publication "draft" skips co-review.
      expect(validateBridgeProfile(validBridgeDoc(), { lifecycle: "draft" }).ok).toBe(true);

      // An omitted lifecycle passes only with owner-verified signoffs from every pinned lineage.
      expect(
        validateBridgeProfile(validBridgeDoc(), { coReviewSignoffs: validSignoffs(), expectedOwnerByLineage: OWNERS }).ok,
      ).toBe(true);
    });

    it("C3: derives the empty-node_types carve-out from the document's own profile_role, never from a caller string", () => {
      const domainDiags = [
        { code: "MM_NODE_EMPTY_SET", path: "node_types", severity: "error" },
        { code: "MM_REL_INVALID_CARDINALITY", path: "relation_types.r.cardinality", severity: "error" },
      ];
      const ALL_CODES = ["MM_NODE_EMPTY_SET", "MM_REL_INVALID_CARDINALITY"];

      // Probe P4: a bare "bridge" role string no longer strips MM_NODE_EMPTY_SET (and is a compile-time error).
      // @ts-expect-error -- the carve-out takes the validated document, not a caller-supplied role string.
      expect(filterBridgeEmptyNodeTypesDiagnostics(domainDiags, "bridge").map((d) => d.code)).toEqual(ALL_CODES);
      // @ts-expect-error -- same contract for the Site-1 filter.
      expect(filterBridgeEmptyNodeTypesProfileErrors([BRIDGE_EMPTY_NODE_TYPES_PROFILE_ERROR], "bridge")).toEqual([
        BRIDGE_EMPTY_NODE_TYPES_PROFILE_ERROR,
      ]);

      // Domain documents (implicit, explicit, or spoofed profile_role values) are never exempted.
      const emptyDomainDoc = domainProfile(METAMODEL_V1_TAG, { node_types: {} });
      const notBridgeDocs: object[] = [
        emptyDomainDoc,
        { ...emptyDomainDoc, profile_role: "domain" },
        { profile_role: "Bridge" },
        { profile_role: " bridge" },
        { profile_role: ["bridge"] },
        [{ profile_role: "bridge" }],
        Object.create({ profile_role: "bridge" }) as object,
      ];
      for (const doc of notBridgeDocs) {
        expect(filterBridgeEmptyNodeTypesDiagnostics(domainDiags, doc).map((d) => d.code)).toEqual(ALL_CODES);
        expect(filterBridgeEmptyNodeTypesProfileErrors([BRIDGE_EMPTY_NODE_TYPES_PROFILE_ERROR], doc)).toEqual([
          BRIDGE_EMPTY_NODE_TYPES_PROFILE_ERROR,
        ]);
      }

      // Only a document that itself declares profile_role: "bridge" is exempted, and only from the empty-set error.
      const bridgeDoc = validBridgeDoc();
      expect(filterBridgeEmptyNodeTypesDiagnostics(domainDiags, bridgeDoc).map((d) => d.code)).toEqual([
        "MM_REL_INVALID_CARDINALITY",
      ]);
      expect(filterBridgeEmptyNodeTypesProfileErrors([BRIDGE_EMPTY_NODE_TYPES_PROFILE_ERROR], bridgeDoc)).toEqual([]);
    });
  });

  describe("invariants, SLOC caps, and zero-load guarantee", () => {
    it("leaves VALID_LINEAGES at 4 built-ins and METAMODEL_DIAGNOSTIC_CODES at 40 entries", () => {
      expect([...VALID_LINEAGES]).toEqual(["archi", "h2a", "track", "engram"]);
      expect(METAMODEL_DIAGNOSTIC_CODES).toHaveLength(40);
    });

    it("keeps metamodel-version-tag.ts and bridge.ts within the 150 counted-line cap and free of dynamic loads or wall-clock calls", () => {
      const tagText = readFileSync(tagHelperUrl, "utf8");
      const bridgeText = readFileSync(bridgeUrl, "utf8");
      expect(countedLines(tagText)).toBeLessThanOrEqual(25);
      expect(countedLines(bridgeText)).toBeLessThanOrEqual(150);
      for (const text of [tagText, bridgeText]) {
        expect(text).not.toMatch(/\bimport\s*\(|\brequire\s*\(|\beval\s*\(|new\s+Function\b/);
        expect(text).not.toMatch(/\bDate\.now\s*\(|\bnew\s+Date\s*\(\s*\)/);
      }
    });
  });
});
