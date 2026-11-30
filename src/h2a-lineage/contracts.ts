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
