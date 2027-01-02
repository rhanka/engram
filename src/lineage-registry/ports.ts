import type {
  CrossLineageCompositionPin,
  H2AMandateEnvelope,
  LineageId,
  MetamodelVersion,
  OntologyTemplateEnvelopeRef,
  Sha256Digest,
} from "../metamodel-contracts.js";
import type { MetamodelDiagnostic } from "../metamodel/diagnostics.js";
import type { SemVerChangeClass } from "../metamodel/semver-gate.js";
import type {
  DeclaredBreakingRename,
  MetamodelExpectedDigests,
  MetamodelTemplateDocument,
} from "../metamodel/types.js";
import type { MappingFile, Pin } from "../ontology-guardian/types.js";

/** Contract version identifier for the Spec 0 Lot 0.4 lineage registry port. */
export const LINEAGE_REGISTRY_PORT_VERSION = "engram.lineage-registry/v1" as const;

/** Fixed bootstrap registry key for immutable legacy archi@1 (Spec 0 §2.1, §6 Lot 0.4). */
export const ARCHI_V1_BOOTSTRAP_KEY: LineageRegistryKey = Object.freeze({
  lineage: "archi",
  templateId: "archi",
  templateVersion: "1.0.0",
});

/** Prepared key for the reissued Archi declaration. */
export const ARCHI_BOOTSTRAP_KEY_0_2_0: LineageRegistryKey = Object.freeze({
  lineage: "archi",
  templateId: "archi",
  templateVersion: "0.2.0",
});

/** The one provider that may write each lineage: the attribution a registration must carry (Spec 0 §2.1-2.2). */
export const LINEAGE_SOLE_AUTHOR_PROVIDER: Readonly<Record<LineageId, string>> = Object.freeze({
  track: "sentropic.track",
  h2a: "sentropic.h2a",
  archi: "engram",
  engram: "engram",
});

/** The right a signed mandate must grant to register in a delegated lineage. The other lineages take no mandate. */
export const LINEAGE_REGISTRATION_RIGHTS: Readonly<Record<"track" | "h2a", string>> = Object.freeze({
  track: "engram:register-template:track",
  h2a: "engram:register-template:h2a",
});

/** The six h2a roles; a mandate is issued by one of the first two (Spec 6A §2.3). */
type H2ARole = NonNullable<H2AMandateEnvelope["role"]>;

/** The actor that issued and signed a mandate envelope (Spec 6A §2.3). */
export interface H2AWireMandateActor {
  readonly instance: string;
  readonly role: "PRINCIPAL" | "EXECUTIF";
  readonly scope: string;
  readonly mandate?: string;
}

/**
 * The mandate an envelope carries (Spec 6A §2.3). It states no `conditions`: the registry evaluates none, and
 * refuses a conditional mandate rather than honour it unconditionally.
 */
export interface H2AWireMandateBody {
  readonly kind: "MANDATE";
  readonly id: string;
  readonly instance: string;
  readonly role: H2ARole;
  readonly scope: string;
  readonly rights: readonly string[];
  readonly authorityId?: string;
  /** Strict ISO 8601 UTC instant, `YYYY-MM-DDTHH:mm:ss.sssZ`. */
  readonly expiresAt?: string;
}

/**
 * The signed `H2AEnvelope<H2AMandate>` as h2a emits it. Every member but `signatures` is signed: the signed bytes
 * are the RFC 8785 canonical bytes of the envelope without `signatures`, and a member this type does not name is
 * refused, never dropped from them.
 */
export interface H2AWireMandateEnvelope {
  readonly protocol: "sentropic.h2a";
  readonly version: "0.1";
  readonly id: string;
  readonly type: "register" | "propose" | "accept" | "reject" | "counter" | "withdraw" | "event" | "escalate";
  readonly artifactKind: "MANDATE";
  /** Strict ISO 8601 UTC instant, `YYYY-MM-DDTHH:mm:ss.sssZ`. */
  readonly createdAt: string;
  readonly actor: H2AWireMandateActor;
  readonly target?: {
    readonly instance?: string;
    readonly role?: H2ARole;
    readonly scope?: string;
    readonly mandate?: string;
  };
  readonly contractId?: string;
  readonly policyIds?: readonly string[];
  readonly engagementId?: string;
  readonly negotiationId?: string;
  readonly baseArtifactHash?: string;
  readonly causationId?: string;
  readonly correlationId?: string;
  readonly prevHash?: string;
  readonly threadId?: string;
  readonly replyTo?: string;
  readonly body: H2AWireMandateBody;
  /** One signature per signer: canonical standard base64 of the 64 Ed25519 signature bytes. */
  readonly signatures: ReadonlyArray<{
    readonly by: string;
    readonly alg: "ed25519";
    readonly value: string;
  }>;
}

/** A trusted mandate-signing key: an Ed25519 public key in SPKI PEM form. */
export interface H2ATrustedPublicKey {
  readonly publicKeyPem: string;
  /** A revoked key verifies nothing. */
  readonly revoked?: boolean;
  /** When stated, the key signs only for the envelopes this instance issued (`actor.instance`). */
  readonly instance?: string;
}

/** Trust root of the mandate gate: the key a signer id names, or `null` when it names none. */
export interface H2AMandateTrustRootPort {
  resolvePublicKey(keyId: string): H2ATrustedPublicKey | null;
}

/** Source repository provenance recorded alongside a registered template version (Spec 0 §5.1). */
export interface LineageRegistryProvenance {
  readonly sourceRepo: string;
  readonly sourcePath: string;
  readonly sourceRevision: string;
}

/** Natural storage key identifying one immutable registered template version. */
export interface LineageRegistryKey {
  readonly lineage: LineageId;
  readonly templateId: string;
  readonly templateVersion: string;
}

/** Lookup query resolving a registered template version and optional digest assertion. */
export interface LineageRegistryLookupInput {
  readonly lineage: LineageId;
  readonly templateId: string;
  readonly templateVersion: string;
  readonly templateDigestSha256?: Sha256Digest;
}

/** Persistent registry row persisted with fixed schema across template evolutions (Spec 0 §5.1). */
export interface LineageRegistryStoredRow {
  readonly lineage: LineageId;
  readonly templateId: string;
  readonly templateVersion: string;
  readonly metamodelVersion: MetamodelVersion;
  readonly templateDigestSha256: Sha256Digest;
  readonly presentationDigest: Sha256Digest;
  readonly rawSha256: Sha256Digest;
  readonly pinsDigest: Sha256Digest;
  readonly bundleDigest: Sha256Digest;
  readonly mappingDigestSha256: Sha256Digest | null;
  readonly parentPin: Pin | null;
  readonly mappingPin: Pin | null;
  readonly composedLineagePins: readonly CrossLineageCompositionPin[];
  readonly nodeTypeIds: readonly string[];
  readonly locked: boolean;
  /** The exact UTF-8 bytes registered: the authored text, or the canonical JSON of an authored object. */
  readonly pinnedRawBytes: Uint8Array;
  readonly pinnedBundleJson: string;
  readonly provenance: LineageRegistryProvenance;
  /** The verified mandate of a delegated lineage, as projected from its signed envelope; `null` otherwise. */
  readonly writerMandate: H2AMandateEnvelope | null;
  /** Strict ISO 8601 UTC instant read from the registry clock. */
  readonly registeredAtIso: string;
  readonly originTxId: string;
}

/** Hydrated, digest-verified registry record returned on resolution and listing. */
export interface LineageRegistryRecord extends LineageRegistryStoredRow {
  readonly templateEnvelope: OntologyTemplateEnvelopeRef;
  readonly document: MetamodelTemplateDocument | null;
}

/** Neutral filter for listing registered template versions. */
export interface ListTemplatesFilter {
  readonly lineage?: LineageId;
  readonly templateId?: string;
}

/**
 * Pluggable storage adapter port supporting in-memory, SQLite, or PostgreSQL backends. The registry trusts nothing
 * it returns: every row is read once, checked against the closed row schema, bound to the key or the filter it
 * answers, and recomputed from its pinned bytes.
 */
export interface LineageRegistryStoragePort {
  getRow(key: LineageRegistryKey): Promise<LineageRegistryStoredRow | null> | LineageRegistryStoredRow | null;
  putRow(row: LineageRegistryStoredRow): Promise<void> | void;
  listRows(
    filter?: ListTemplatesFilter,
  ): Promise<readonly LineageRegistryStoredRow[]> | readonly LineageRegistryStoredRow[];
}

/**
 * The only source of time of the registry: the current instant in strict ISO 8601 UTC form,
 * `YYYY-MM-DDTHH:mm:ss.sssZ`. The registry never reads the wall clock.
 */
export interface LineageRegistryClock {
  now(): string;
}

/** Options configuring `createLineageRegistryStore` and `openLineageRegistryStore`. */
export interface LineageRegistryOptions {
  /** Defaults to an isolated in-memory storage. */
  readonly storage?: LineageRegistryStoragePort;
  /** Without a trust root no mandate verifies. */
  readonly trustRoot?: H2AMandateTrustRootPort;
  /** Without a clock nothing registers and no expiring mandate verifies. */
  readonly clock?: LineageRegistryClock;
}

/** Input of `verifySignedH2AMandate`: the signed envelope, and optionally what it must authorize. */
export interface VerifyMandateInput {
  readonly wireEnvelope: H2AWireMandateEnvelope;
  /** When stated, it must be the SHA-256 of the signed bytes. */
  readonly envelopeDigest?: Sha256Digest;
  /** When stated, the mandate must authorize `callerProvider` to register in this lineage. */
  readonly lineage?: LineageId;
  readonly callerProvider?: string;
}

/** Result of the cryptographic and authorization verification of a signed mandate. */
export type VerifyMandateResult =
  | {
      readonly ok: true;
      readonly status: "verified";
      /** The mandate as the registry stores it: `role` is the role of the issuer that signed. */
      readonly mandate: H2AMandateEnvelope;
      readonly envelopeDigest: Sha256Digest;
      readonly signerIds: readonly string[];
    }
  | {
      readonly ok: false;
      readonly status: "refused-mandate-invalid";
      readonly diagnostics: readonly MetamodelDiagnostic[];
    };

/** Request accepted by `LineageRegistryStore.registerTemplateVersion` (Spec 0 §3.1, §5.1). */
export interface RegisterTemplateVersionInput {
  /** The authored YAML or JSON text, pinned byte for byte, or an authored object, pinned as canonical JSON. */
  readonly template: string | MetamodelTemplateDocument;
  /** The provider the call is attributed to: it must be the sole author of the template's lineage. */
  readonly callerProvider: string;
  readonly provenance: LineageRegistryProvenance;
  readonly originTxId: string;
  /** Required for a delegated lineage (`track`, `h2a`), refused for the others. */
  readonly wireEnvelope?: H2AWireMandateEnvelope;
  /** When stated, it must be the SHA-256 of the signed bytes of `wireEnvelope`. */
  readonly envelopeDigest?: Sha256Digest;
  readonly expectedDigests?: MetamodelExpectedDigests;
  readonly mappingFile?: MappingFile;
  readonly declaredRenames?: readonly DeclaredBreakingRename[];
}

/** Transactional acceptor/refuser outcome returned by `registerTemplateVersion`. */
export type RegisterTemplateVersionResult =
  | {
      readonly status: "accepted";
      readonly templateEnvelope: OntologyTemplateEnvelopeRef;
      readonly rawSha256: Sha256Digest;
      readonly templateDigestSha256: Sha256Digest;
      readonly presentationDigest: Sha256Digest;
      readonly pinsDigest: Sha256Digest;
      readonly bundleDigest: Sha256Digest;
      readonly changeClass: SemVerChangeClass;
      readonly idempotent: boolean;
      /** The record as read back from storage and verified. */
      readonly record: LineageRegistryRecord;
      readonly warnings: readonly MetamodelDiagnostic[];
    }
  | {
      /** The request, its mandate or its template is refused; or the storage could not be trusted. */
      readonly status: "refused-metamodel-invalid" | "refused-integrity-mismatch";
      readonly diagnostics: readonly MetamodelDiagnostic[];
      readonly warnings: readonly MetamodelDiagnostic[];
    };

/** Outcome of `resolveTemplateVersion` with full digest verification on read. */
export type ResolveTemplateResult =
  | {
      readonly ok: true;
      readonly status: "found";
      readonly record: LineageRegistryRecord;
    }
  | {
      readonly ok: false;
      readonly status: "not-found" | "refused-integrity-mismatch" | "refused-metamodel-invalid";
      readonly diagnostics: readonly MetamodelDiagnostic[];
    };

/** Outcome of `listTemplates` with per-row digest verification. */
export type ListTemplatesResult =
  | {
      readonly ok: true;
      readonly status: "ok";
      readonly records: readonly LineageRegistryRecord[];
    }
  | {
      readonly ok: false;
      readonly status: "refused-integrity-mismatch" | "refused-metamodel-invalid";
      readonly diagnostics: readonly MetamodelDiagnostic[];
    };

/** Outcome of `openLineageRegistryStore` after bootstrap seeding or integrity check. */
export type OpenLineageRegistryResult =
  | {
      readonly ok: true;
      readonly status: "opened";
      readonly store: LineageRegistryStore;
    }
  | {
      readonly ok: false;
      readonly status: "refused-integrity-mismatch" | "refused-metamodel-invalid";
      readonly diagnostics: readonly MetamodelDiagnostic[];
    };

/**
 * Public Spec 0 Lot 0.4 multi-lineage template registry store interface. No method throws or rejects: each reads
 * its input once and answers with a result whose refusals carry a stable code and the path of what was refused.
 */
export interface LineageRegistryStore {
  readonly bootstrapKey: LineageRegistryKey;
  ensureBootstrapped(): Promise<OpenLineageRegistryResult>;
  registerTemplateVersion(input: unknown): Promise<RegisterTemplateVersionResult>;
  resolveTemplateVersion(lookup: unknown): Promise<ResolveTemplateResult>;
  listTemplates(filter?: unknown): Promise<ListTemplatesResult>;
}
