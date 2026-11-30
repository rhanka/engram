import type {
  H2AMandateEnvelope,
  LineageId,
  OntologyTemplateEnvelopeRef,
  Sha256Digest,
} from "../metamodel-contracts.js";
import {
  LINEAGE_REGISTRATION_RIGHTS,
  LINEAGE_SOLE_AUTHOR_PROVIDER,
  type H2AMandateTrustRootPort,
  type H2AWireMandateEnvelope,
  type LineageRegistryClock,
  type LineageRegistryProvenance,
  type LineageRegistryStore,
} from "../lineage-registry/ports.js";
import type { MetamodelDiagnostic } from "../metamodel/diagnostics.js";
import type { MetamodelPrivacyContext } from "../metamodel/types.js";

export type {
  H2AMandateTrustRootPort,
  H2AWireMandateEnvelope,
  LineageRegistryClock,
  LineageRegistryProvenance,
  LineageRegistryStore,
  MetamodelDiagnostic,
  MetamodelPrivacyContext,
  OntologyTemplateEnvelopeRef,
  Sha256Digest,
};

/** Lineage identifier owned solely by `packages/h2a` (`S4 §1.1`, `Point 4B`). */
export const H2A_LINEAGE_ID: Extract<LineageId, "h2a"> = "h2a";
/** Metamodel version required for every `lineage: "h2a"` template (`S4 §1.1`). */
export const H2A_METAMODEL_VERSION = "engram.metamodel/v1" as const;
/** Sole authorized provider attribution for `lineage: "h2a"` (`S0 §2.2`, `S4 §1.5`). */
export const H2A_SOLE_AUTHOR_PROVIDER = LINEAGE_SOLE_AUTHOR_PROVIDER.h2a;
/** Mandatory mandate right authorizing `lineage: "h2a"` template registration (`S0 §7.2.1`). */
export const H2A_REGISTRATION_RIGHT = LINEAGE_REGISTRATION_RIGHTS.h2a;

/** Stream 1: roles, scopes, authority matrix, and typical activities (`S4 §1.1`). */
export const H2A_ROLES_TEMPLATE_ID = "sentropic.h2a-roles-and-activities" as const;
/** Stream 2: master harness, skill graphs, and `.h2a/` overlays (`S4 §1.1`). */
export const H2A_HARNESS_TEMPLATE_ID = "sentropic.h2a-harness-and-skills" as const;
/** Closed pair of canonical `lineage: "h2a"` template streams (`S0 §7.2.2`, `S4 §1.1`). */
export const H2A_CANONICAL_TEMPLATE_IDS = Object.freeze([
  H2A_ROLES_TEMPLATE_ID,
  H2A_HARNESS_TEMPLATE_ID,
] as const);

/** Closed 6-member standard `h2a` role set (`S4 §1.2.1`, `packages/h2a/src/types.ts:7-14`). */
export const H2A_ROLES = Object.freeze([
  "PRINCIPAL",
  "EXECUTIF",
  "CONDUCTOR",
  "AGENTS",
  "CONTROL",
  "MANDATAIRE",
] as const);

/** The two standard roles permitted to sign `MANDATE` artifacts (`S4 §1.2.1`, `authority.ts:55-59`). */
export const H2A_MANDATE_SIGNER_ROLES = Object.freeze(["PRINCIPAL", "EXECUTIF"] as const);

/** Closed 8-member `h2a` artifact kind set (`S4 §1.2.1`, `types.ts:16-25`). */
export const H2A_ARTIFACT_KINDS = Object.freeze([
  "CONTRACT",
  "POLICY",
  "ENGAGEMENT",
  "AMENDMENT",
  "MANDATE",
  "AUTHORITY",
  "SIGNATURE",
  "ENFORCEMENT_PLAN",
] as const);

/** Closed 9-row authority key set matching `H2A_AUTHORITY_MATRIX` (`S4 §1.2.1`). */
export const H2A_AUTHORITY_KEYS = Object.freeze([
  ...H2A_ARTIFACT_KINDS,
  "attester-comprehension",
] as const);

/** Standard `h2a` role code (`NonNullable<H2AMandateEnvelope["role"]>`). */
export type H2ARole = NonNullable<H2AMandateEnvelope["role"]>;
/** Standard `h2a` role authorized to sign `MANDATE` envelopes. */
export type H2AMandateSignerRole = (typeof H2A_MANDATE_SIGNER_ROLES)[number];
/** Closed `h2a` artifact kind. */
export type H2AArtifactKind = (typeof H2A_ARTIFACT_KINDS)[number];
/** Closed key of `H2A_AUTHORITY_MATRIX`. */
export type H2AAuthorityKey = (typeof H2A_AUTHORITY_KEYS)[number];

/** Canonical `H2A_AUTHORITY_MATRIX` role sets grounded in `packages/h2a/src/authority.ts:27-80` & `S4 §1.2.1`. */
export const H2A_AUTHORITY_MATRIX: Readonly<Record<H2AAuthorityKey, readonly H2ARole[]>> = Object.freeze({
  CONTRACT: Object.freeze(["PRINCIPAL", "EXECUTIF", "CONDUCTOR"] as const),
  POLICY: Object.freeze(["PRINCIPAL", "EXECUTIF", "CONTROL"] as const),
  ENGAGEMENT: Object.freeze(["PRINCIPAL", "EXECUTIF", "CONDUCTOR"] as const),
  AMENDMENT: Object.freeze(["PRINCIPAL", "EXECUTIF", "CONDUCTOR", "CONTROL"] as const),
  MANDATE: Object.freeze(["PRINCIPAL", "EXECUTIF"] as const),
  AUTHORITY: Object.freeze(["PRINCIPAL", "EXECUTIF"] as const),
  SIGNATURE: H2A_ROLES,
  ENFORCEMENT_PLAN: Object.freeze(["PRINCIPAL", "EXECUTIF", "CONTROL"] as const),
  "attester-comprehension": Object.freeze(["PRINCIPAL", "EXECUTIF", "MANDATAIRE", "AGENTS"] as const),
});

/** Pure predicate mirroring `canSignArtifactKind(role, artifactKind)` over the 8 binding `H2A_ARTIFACT_KINDS`. */
export function canSignArtifactKind(role: unknown, artifactKind: unknown): boolean {
  if (typeof role !== "string" || typeof artifactKind !== "string") return false;
  if (!(H2A_ARTIFACT_KINDS as readonly string[]).includes(artifactKind)) return false;
  return H2A_AUTHORITY_MATRIX[artifactKind as H2AArtifactKind].includes(role as H2ARole);
}
