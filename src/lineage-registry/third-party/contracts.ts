import type {
  H2AMandateEnvelope,
  LineageId,
  OntologyTemplateEnvelopeRef,
  Sha256Digest,
} from "../../metamodel-contracts.js";
import type { AdmissionFamily } from "../../ontology-guardian/admission.js";
import type { Receipt } from "../../ontology-guardian/catalog.js";
import type { Pin } from "../../ontology-guardian/types.js";

/** Built-in lineage identifier union, kept identical to `LineageId`. */
export type BuiltinLineageId = LineageId;
/** Branded third-party lineage identifier under the `ext.<publisher>.<domain>` namespace (OD-1 Option A). */
export type ThirdPartyLineageId = `ext.${string}` & { readonly __brand: "ThirdPartyLineageId" };
/** Union of built-in and third-party lineage identifiers. */
export type AnyLineageId = BuiltinLineageId | ThirdPartyLineageId;

/** Fixed linear grammar constant for third-party lineages (OD-1 Option A, §1.2). */
export const THIRD_PARTY_LINEAGE_RE =
  /^ext\.[a-z][a-z0-9]{1,30}(?:-[a-z0-9]{1,30})*\.[a-z][a-z0-9]{0,30}(?:-[a-z0-9]{1,30})*$/;
export const THIRD_PARTY_LINEAGE_MAX_LENGTH = 96;
export const THIRD_PARTY_PUBLISHER_MIN_LENGTH = 2;
export const THIRD_PARTY_PUBLISHER_MAX_LENGTH = 32;
export const THIRD_PARTY_DOMAIN_MIN_LENGTH = 1;
export const THIRD_PARTY_DOMAIN_MAX_LENGTH = 32;

export const THIRD_PARTY_CHARTER_SCHEMA = "engram.third-party-publisher-charter/v1" as const;
export const THIRD_PARTY_REGISTRY_SCHEMA_VERSION = 2 as const;
export const THIRD_PARTY_MAX_TEMPLATE_BYTES = 2 ** 23;
export const THIRD_PARTY_CATALOG_DEFAULT_LIMIT = 50;
export const THIRD_PARTY_CATALOG_MAX_LIMIT = 200;

export const THIRD_PARTY_ALLOWED_LICENCES = Object.freeze(["MIT", "Apache-2.0", "CC0"] as const);
export type AllowedThirdPartyLicence = (typeof THIRD_PARTY_ALLOWED_LICENCES)[number];
export type ThirdPartyVisibility = "public" | `private:${string}`;
export type ThirdPartyMetamodelVersion = "engram.metamodel/v1" | "engram.metamodel/0.1.0";
export type ThirdPartyProfileRole = "domain" | "bridge";
export type PublisherCharterStatus = "active" | "suspended" | "revoked" | "retired";
export type TemplateLifecycleState =
  | "draft"
  | "published"
  | "deprecated"
  | "superseded"
  | "retired"
  | "suspended"
  | "revoked";

/** Composition pin widened to `AnyLineageId` without altering `CrossLineageCompositionPin`. */
export interface ThirdPartyCompositionPin extends Omit<OntologyTemplateEnvelopeRef, "lineage"> {
  readonly lineage: AnyLineageId;
  readonly importAlias: string;
}

/** Static publisher charter record (OD-2 Option A; no secrets, tokens, or emails). */
export interface ThirdPartyPublisherCharter {
  readonly schema: typeof THIRD_PARTY_CHARTER_SCHEMA;
  readonly publisherId: string;
  readonly callerProvider: string;
  readonly actorInstance: string;
  readonly allowedLineages: readonly ThirdPartyLineageId[];
  readonly allowedSourceRepos: readonly string[];
  readonly trustedKeyIds: readonly string[];
  readonly licenceAllowlist: readonly AllowedThirdPartyLicence[];
  readonly defaultVisibility: ThirdPartyVisibility;
  readonly maxTemplateBytes: number;
  readonly status: PublisherCharterStatus;
  /** Strict UTC timestamp: `YYYY-MM-DDTHH:mm:ss.sssZ`. */
  readonly charteredAtIso: string;
  readonly governanceRef: string;
  readonly revocationReason?: string;
}

/** Source provenance bound to a 40 lowercase hex commit SHA (§2.4). */
export interface ThirdPartyProvenance {
  readonly sourceRepo: string;
  readonly sourcePath: string;
  readonly sourceRevision: string;
  readonly sourceTag?: string;
  readonly validatorPin: {
    readonly packageName: "@sentropic/engram";
    readonly version: string;
    readonly commitSha: string;
  };
  readonly licenceClosure: {
    readonly licences: readonly AllowedThirdPartyLicence[];
    readonly closureDigest: string;
  };
  readonly coverage: {
    readonly declaredLimits: string;
    readonly coverageDigest: string;
  };
}

/** Cross-owner signoff required before a bridge profile transitions to `published`. */
export interface CoReviewSignoff {
  readonly lineage: AnyLineageId;
  readonly reviewerProvider: string;
  readonly envelopeDigest: Sha256Digest;
  readonly signedAtIso: string;
}

/** Schema v2 stored row for third-party lineages; leaves v1 built-in rows untouched (§3.2). */
export interface ThirdPartyLineageStoredRow {
  readonly registrySchemaVersion: typeof THIRD_PARTY_REGISTRY_SCHEMA_VERSION;
  readonly lineage: ThirdPartyLineageId;
  readonly templateId: string;
  readonly templateVersion: string;
  readonly metamodelVersion: ThirdPartyMetamodelVersion;
  readonly profileRole: ThirdPartyProfileRole;
  readonly family: "EXT";
  readonly publisherId: string;
  readonly charterDigest: Sha256Digest;
  readonly visibility: ThirdPartyVisibility;
  readonly lifecycle: TemplateLifecycleState;
  readonly deprecatedReason?: string;
  readonly deprecatedAtIso?: string;
  readonly supersededBy?: Pin;
  readonly migrationRef?: string;
  readonly revocationReason?: string;
  readonly templateDigestSha256: Sha256Digest;
  readonly presentationDigest: Sha256Digest;
  readonly rawSha256: Sha256Digest;
  readonly pinsDigest: Sha256Digest;
  readonly bundleDigest: Sha256Digest;
  readonly mappingDigestSha256: Sha256Digest | null;
  readonly parentPin: Pin | null;
  readonly mappingPin: Pin | null;
  readonly composedLineagePins: readonly ThirdPartyCompositionPin[];
  readonly nodeTypeIds: readonly string[];
  readonly locked: false;
  /** Verbatim bytes for public entries (`<= 8 MiB`); `null` allowed for `private:<tenant>` (OD-4 Option A). */
  readonly pinnedRawBytes: Uint8Array | null;
  readonly pinnedBundleJson: string;
  readonly provenance: ThirdPartyProvenance;
  readonly writerMandate: H2AMandateEnvelope;
  readonly admissionReceipts: readonly Receipt[];
  readonly coReviewSignoffs: readonly CoReviewSignoff[];
  readonly registeredAtIso: string;
  readonly originTxId: string;
}

export interface CatalogViewerContext {
  readonly viewerTenant?: string;
}

export interface LineageSummary {
  readonly lineage: AnyLineageId;
  readonly kind: "builtin" | "delegated" | "third-party";
  readonly owner: string;
  readonly family: AdmissionFamily;
  readonly charterStatus?: PublisherCharterStatus;
  readonly templateCount: number;
}
