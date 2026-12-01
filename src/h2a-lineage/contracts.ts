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

/** Closed package-owner enum for `H2aHarnessSkillGraph` nodes (`S4 §1.3`). */
export const H2A_SKILL_PACKAGE_OWNERS = Object.freeze(["@sentropic/h2a", "@sentropic/track"] as const);
export type H2aSkillPackageOwner = (typeof H2A_SKILL_PACKAGE_OWNERS)[number];

/** The 12 `@sentropic/h2a` skills that stay free of `track_domain:*` pins (`S4 §1.3–1.4`). */
export const H2A_GENERIC_HARNESS_SKILLS = Object.freeze([
  "harness/SKILL.md",
  "harness/using-harness",
  "harness/brainstorm",
  "harness/plan",
  "harness/debug",
  "harness/test",
  "harness/review",
  "harness/security",
  "harness/adopt",
  "h2a",
  "h2a-run",
  "model-eval",
] as const);

/** The single `@sentropic/h2a` skill coupled to `lineage: "track"` (`S4 §1.3`). */
export const H2A_TRACK_COUPLED_H2A_SKILLS = Object.freeze(["harness/track-report"] as const);
/** All 13 `@sentropic/h2a`-owned skills whose digests and step DAGs live in `lineage: "h2a"`. */
export const H2A_OWNED_SKILLS = Object.freeze([
  ...H2A_GENERIC_HARNESS_SKILLS,
  ...H2A_TRACK_COUPLED_H2A_SKILLS,
] as const);

/** The 4 external `@sentropic/track` skill anchors (`skillArtifactDigest: null`, zero steps; `S4 §1.3`). */
export const H2A_EXTERNAL_TRACK_SKILL_ANCHORS = Object.freeze([
  "propose-workpackages",
  "present-decision",
  "branch-lifecycle",
  "track-operation",
] as const);

/** Read-only `track_domain:*` cross-lineage relations allowed in `sentropic.h2a-harness-and-skills` (`S4 §1.3`). */
export const H2A_TRACK_ALLOWED_RELATIONS = Object.freeze([
  "governsTrackWbsScope",
  "governsTrackHierarchyTarget",
  "projectsTrackDecisionOrReport",
] as const);

/** Closed read-only `archi@1` target kinds allowed as external endpoints in `lineage: "h2a"` (`S4 §1.4`). */
export const H2A_ARCHI_ALLOWED_TARGETS = Object.freeze(["actor", "artifact", "runtime", "repo"] as const);

/** Canonical subagent address separator (`S4 §1.2.1`, `packages/h2a/src/subagents.ts:25`). */
export const SUBAGENT_ADDRESS_SEPARATOR = "~" as const;
/** Canonical subagent address grammar split on `lastIndexOf("~")` (`S4 §1.2.1`, `§5.1`). */
export const SUBAGENT_ADDRESS_RE = /^[^/\\<>"|?*]+~[^~/\\<>"|?*]+$/;
/** Mandatory inherited role for every `H2aSubagentBinding` (`DEC-068`, `S4 §1.2.1`, `§5.1`). */
export const SUBAGENT_INHERITED_ROLE: Extract<H2ARole, "AGENTS"> = "AGENTS";

/** Closed diagnostic codes for standalone subagent and capability guards. */
export const H2A_GUARD_DIAGNOSTIC_CODES = Object.freeze([
  "MM_SYNTAX_NON_PLAIN_OBJECT",
  "MM_SYNTAX_FORBIDDEN_PROTO_KEY",
  "H2A_SUBAGENT_INVALID_ADDRESS",
  "H2A_SUBAGENT_PARENT_MISMATCH",
  "H2A_SUBAGENT_PARENT_NOT_AGENTS",
  "H2A_SUBAGENT_ROLE_OVERRIDE_FORBIDDEN",
  "H2A_SUBAGENT_CAPABILITIES_EXCEED_PARENT",
  "H2A_SUBAGENT_SCOPES_EXCEED_PARENT",
] as const);
export type H2aGuardDiagnosticCode = (typeof H2A_GUARD_DIAGNOSTIC_CODES)[number];
export interface H2aGuardDiagnostic {
  readonly code: H2aGuardDiagnosticCode;
  readonly severity: "error";
  readonly path: string;
  readonly message: string;
}

export type H2aCanonicalTemplateId = (typeof H2A_CANONICAL_TEMPLATE_IDS)[number];
export type SignedH2AMandateWireEnvelope = H2AWireMandateEnvelope;
export type H2aTemplateEnvelopeRef = OntologyTemplateEnvelopeRef & { readonly lineage: "h2a" };
export type H2aCompositionPinInput = OntologyTemplateEnvelopeRef & { readonly importAlias?: string };

export interface H2aSeedGraphNode {
  readonly entityId: string;
  readonly entityTypeId: string;
  readonly payload: Readonly<Record<string, unknown>>;
}

export interface H2aSeedGraphEdge {
  readonly edgeId: string;
  readonly relationTypeId: string;
  readonly sourceEntityId: string;
  readonly targetEntityId: string;
  readonly attributes?: Readonly<Record<string, unknown>>;
}

export interface UpsertH2aOntologyGraphInput {
  readonly writerMandateId: string;
  readonly writerMandate: SignedH2AMandateWireEnvelope;
  readonly callerProvider: string;
  readonly metamodelVersion: "engram.metamodel/v1";
  readonly templateEnvelope: H2aTemplateEnvelopeRef;
  readonly composedLineagePins: readonly H2aCompositionPinInput[];
  readonly rawTemplateUtf8: string;
  readonly provenance: LineageRegistryProvenance;
  readonly originTxId: string;
  readonly envelopeDigest?: Sha256Digest;
  readonly seedGraphNodes?: readonly H2aSeedGraphNode[];
  readonly seedGraphEdges?: readonly H2aSeedGraphEdge[];
}

export interface UpsertH2aOntologyGraphOptions {
  readonly registry: LineageRegistryStore;
  readonly trustRoot: H2AMandateTrustRootPort;
  readonly clock: LineageRegistryClock;
  readonly privacy?: MetamodelPrivacyContext;
}

export type UpsertH2aOntologyGraphResult =
  | {
      readonly status: "accepted";
      readonly graphCommitId: string;
      readonly templateEnvelope: H2aTemplateEnvelopeRef;
      readonly rawSha256: Sha256Digest;
      readonly templateDigestSha256: Sha256Digest;
      readonly presentationDigest: Sha256Digest;
      readonly pinsDigest: Sha256Digest;
      readonly bundleDigest: Sha256Digest;
      readonly idempotent: boolean;
      readonly validatedSeedNodeCount: number;
      readonly validatedSeedEdgeCount: number;
      readonly warnings: readonly MetamodelDiagnostic[];
    }
  | {
      readonly status: "refused-metamodel-invalid" | "refused-unauthorized";
      readonly diagnostics: readonly MetamodelDiagnostic[];
    };

export type ParseSubagentAddressResult =
  | {
      readonly ok: true;
      readonly id: string;
      readonly parentInstance: string;
      readonly name: string;
      readonly inheritedRole: "AGENTS";
    }
  | { readonly ok: false; readonly diagnostics: readonly H2aGuardDiagnostic[] };

export interface H2aSubagentBindingInput {
  readonly id: string;
  readonly parentInstance: string;
  readonly name: string;
  readonly capabilities?: readonly string[];
  readonly scopes?: readonly string[];
  readonly requestedRole?: H2ARole;
  readonly createdAt: string;
}

export interface H2aParentActorInput {
  readonly instanceKey: string;
  readonly role: H2ARole;
  readonly capabilities: readonly string[];
  readonly declaredCapabilities?: readonly string[];
  readonly scopes?: readonly string[];
}

export type ResolveSubagentRoleResult =
  | {
      readonly ok: true;
      readonly id: string;
      readonly parentInstance: string;
      readonly name: string;
      readonly effectiveRole: "AGENTS";
      readonly effectiveCapabilities: readonly string[];
      readonly effectiveScopes: readonly string[];
      readonly ignoredDeclaredCapabilities: readonly string[];
    }
  | { readonly ok: false; readonly diagnostics: readonly H2aGuardDiagnostic[] };

export interface H2aActorCapabilityInput {
  readonly instanceKey: string;
  readonly capabilities: readonly string[];
  readonly declaredCapabilities?: readonly string[];
  readonly mandateRights?: readonly string[];
}

export type EvaluateActorCapabilitiesResult =
  | {
      readonly ok: true;
      readonly instanceKey: string;
      readonly authoritativeCapabilities: readonly string[];
      readonly declaredCapabilities: readonly string[];
      readonly mandateRights: readonly string[];
      readonly authorizationInputForDeclared: false;
      readonly authorized: boolean;
      readonly missingCapabilities: readonly string[];
      readonly blockedDeclaredOnlyCapabilities: readonly string[];
    }
  | { readonly ok: false; readonly diagnostics: readonly H2aGuardDiagnostic[] };

export type VerifyArchiV1Result =
  | {
      readonly ok: true;
      readonly status: "byte-identical";
      readonly templateDigestSha256: Sha256Digest;
      readonly rawSha256: Sha256Digest;
      readonly byteLength: number;
    }
  | {
      readonly ok: false;
      readonly status: "refused-integrity-mismatch";
      readonly diagnostics: readonly MetamodelDiagnostic[];
    };
