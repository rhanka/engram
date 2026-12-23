import type { H2AMandateEnvelope, Sha256Digest } from "../../metamodel-contracts.js";
import type {
  H2AMandateTrustRootPort,
  H2AWireMandateEnvelope,
  LineageRegistryClock,
} from "../ports.js";
import { verifySignedH2AMandate } from "../store.js";
import {
  THIRD_PARTY_LINEAGE_RE,
  type ThirdPartyLineageId,
  type ThirdPartyProvenance,
  type ThirdPartyPublisherCharter,
} from "./contracts.js";
import type { PublisherCharterStorePort } from "./charter.js";
import { resolvePublisherCharter } from "./charter.js";
import {
  THIRD_PARTY_DIAGNOSTIC_SEVERITY,
  createThirdPartyDiagnostic,
  type ThirdPartyDiagnostic,
  type ThirdPartyDiagnosticCode,
} from "./diagnostics.js";

/** Exact Git commit pin (§2.4): forty lowercase hex characters, never a branch, tag or short SHA. */
export const THIRD_PARTY_SOURCE_REVISION_RE = /^[0-9a-f]{40}$/;

/** Returns true when `value` is an exact 40 lowercase hex commit SHA. */
export function isPinnedSourceRevision(value: unknown): value is string {
  return typeof value === "string" && THIRD_PARTY_SOURCE_REVISION_RE.test(value);
}

/** The one exact registration right for `lineage` (§2.1): wildcards never satisfy it. */
export function thirdPartyRegistrationRight(lineage: ThirdPartyLineageId): string {
  return `engram:register-template:${lineage}`;
}

const REGISTRATION_PREFIX = "engram:register-template:";

/** One third-party registration attempt: who asks, under which signed mandate, from which pinned source. */
export interface ThirdPartyAuthRequest {
  readonly lineage: ThirdPartyLineageId;
  readonly callerProvider: string;
  readonly wireEnvelope: H2AWireMandateEnvelope;
  /** When stated, it must be the SHA-256 of the signed bytes of `wireEnvelope`. */
  readonly envelopeDigest?: Sha256Digest;
  readonly provenance: ThirdPartyProvenance;
  /** Digest of the exact template bytes; binds a stated `baseArtifactHash` (§2.3 step 7). */
  readonly rawSha256?: Sha256Digest;
}

/** Collaborators of the verification chain: charter store, key trust root, and the only clock. */
export interface ThirdPartyAuthContext {
  readonly charterStore: PublisherCharterStorePort;
  readonly trustRoot: H2AMandateTrustRootPort;
  readonly clock: LineageRegistryClock;
}

export type ThirdPartyAuthResult =
  | {
      readonly ok: true;
      readonly charter: ThirdPartyPublisherCharter;
      readonly mandate: H2AMandateEnvelope;
      readonly envelopeDigest: Sha256Digest;
      readonly signerIds: readonly string[];
    }
  | { readonly ok: false; readonly diagnostic: ThirdPartyDiagnostic };

type Refuse = (code: ThirdPartyDiagnosticCode, path: string, subject: string, message: string) => ThirdPartyAuthResult;

/**
 * Synchronous mandate verification chain (§2.3, §2.4), first refusal wins. Charter resolution,
 * charter state, exact caller attribution, refusal of any unsigned `writerMandate` or
 * `writerMandateId` stated on the request, Ed25519 verification over the RFC 8785 signing bytes
 * against the trust root with expiry read from the injected clock alone, chartered signer and
 * actor instance, the exact non-wildcard registration right with zero unchartered rights, and
 * provenance pinned to a chartered repo at an exact 40 hex commit. `entry.publisher` never
 * authenticates. `request` must be the stage-1 plain snapshot (§4.1 stage 1): the raw-envelope
 * reads after signature verification run on the caller's object, so a Proxy there cannot be
 * detected here; proxy hardening and its test belong to the TP-5 admission lot. Never throws
 * and never reads the wall clock.
 */
export function verifyThirdPartyMandate(request: ThirdPartyAuthRequest, context: ThirdPartyAuthContext): ThirdPartyAuthResult {
  const lineage: ThirdPartyLineageId | null =
    typeof request?.lineage === "string" && THIRD_PARTY_LINEAGE_RE.test(request.lineage) ? request.lineage : null;
  const refuse: Refuse = (code, path, subject, message) =>
    Object.freeze({
      ok: false as const,
      diagnostic: createThirdPartyDiagnostic({ code, severity: THIRD_PARTY_DIAGNOSTIC_SEVERITY[code], path, lineage, subject, message }),
    });
  if (lineage === null) {
    return refuse("MM_TP_PUBLISHER_NOT_CHARTERED", "lineage", typeof request?.lineage === "string" ? request.lineage.slice(0, 96) : typeof request?.lineage, "no publisher charter covers this lineage");
  }
  const resolved = resolvePublisherCharter(context?.charterStore, lineage);
  if (!resolved.ok) return Object.freeze({ ok: false, diagnostic: resolved.diagnostic });
  const charter = resolved.charter;
  if (charter.status === "suspended") return refuse("MM_TP_PUBLISHER_SUSPENDED", "auth.charter", charter.publisherId, "publisher charter is suspended");
  if (charter.status === "revoked" || charter.status === "retired") {
    return refuse("MM_TP_PUBLISHER_REVOKED", "auth.charter", charter.publisherId, "publisher charter is revoked or retired");
  }
  if (request.callerProvider !== charter.callerProvider) {
    return refuse("MM_TP_PUBLISHER_SCOPE_VIOLATION", "auth.callerProvider", String(request.callerProvider), "callerProvider is not the chartered provider");
  }
  const namedMandate = Object.hasOwn(request, "writerMandate") ? "writerMandate" : Object.hasOwn(request, "writerMandateId") ? "writerMandateId" : null;
  if (namedMandate !== null) return Object.freeze({ ok: false as const, diagnostic: createThirdPartyDiagnostic({ code: "MM_AUTH_MANDATE_MISSING_OR_INVALID", severity: "error", path: `request.${namedMandate}`, lineage, subject: namedMandate, message: "unsigned mandate member must not be stated; present the signed wireEnvelope" }) });
  const verified = verifySignedH2AMandate(
    {
      wireEnvelope: request.wireEnvelope,
      ...(request.envelopeDigest === undefined ? {} : { envelopeDigest: request.envelopeDigest }),
    },
    { trustRoot: context?.trustRoot, clock: context?.clock },
  );
  if (!verified.ok) {
    const first = verified.diagnostics[0];
    if (first === undefined) return refuse("MM_TP_PUBLISHER_SCOPE_VIOLATION", "auth.writerMandate", "wireEnvelope", "signed mandate did not verify");
    return Object.freeze({
      ok: false as const,
      diagnostic: createThirdPartyDiagnostic({ code: first.code, severity: first.severity, path: first.path, lineage, subject: first.subject, message: first.message }),
    });
  }
  const uncharteredSigner = verified.signerIds.find((signerId) => !charter.trustedKeyIds.includes(signerId));
  if (uncharteredSigner !== undefined) {
    return refuse("MM_TP_PUBLISHER_SCOPE_VIOLATION", "auth.writerMandate.signatures", uncharteredSigner, "signer is not a chartered trusted key id");
  }
  if (request.wireEnvelope?.actor?.instance !== charter.actorInstance) {
    return refuse("MM_TP_PUBLISHER_SCOPE_VIOLATION", "auth.writerMandate.actor.instance", String(request.wireEnvelope?.actor?.instance), "actor instance is not the chartered actor instance");
  }
  if (verified.mandate.expiresAt === undefined) {
    return refuse("MM_TP_PUBLISHER_SCOPE_VIOLATION", "auth.writerMandate.body.expiresAt", verified.mandate.mandateId, "signed mandate states no expiry; registration mandates expire");
  }
  const rights = verified.mandate.rights;
  const exactRight = thirdPartyRegistrationRight(lineage);
  const uncharteredRight = rights.find((right) => {
    if (typeof right !== "string" || right.includes("*")) return true;
    if (!right.startsWith(REGISTRATION_PREFIX) || right === exactRight) return false;
    return !charter.allowedLineages.includes(right.slice(REGISTRATION_PREFIX.length) as ThirdPartyLineageId);
  });
  if (uncharteredRight !== undefined || !rights.includes(exactRight)) {
    return refuse("MM_TP_PUBLISHER_SCOPE_VIOLATION", "auth.writerMandate.rights", String(uncharteredRight ?? exactRight), "rights must hold the exact registration right, zero wildcards, zero unchartered lineages");
  }
  const sourceRepo = request.provenance?.sourceRepo;
  if (typeof sourceRepo !== "string" || !charter.allowedSourceRepos.includes(sourceRepo)) {
    return refuse("MM_TP_PROVENANCE_REPO_MISMATCH", "provenance.sourceRepo", String(sourceRepo), "sourceRepo is not a chartered source repository");
  }
  if (!isPinnedSourceRevision(request.provenance?.sourceRevision)) {
    return refuse("MM_TP_PROVENANCE_COMMIT_NOT_PINNED", "provenance.sourceRevision", String(request.provenance?.sourceRevision), "sourceRevision is not an exact 40 lowercase hex commit SHA");
  }
  const baseArtifactHash = request.wireEnvelope?.baseArtifactHash;
  if (baseArtifactHash !== undefined && baseArtifactHash !== request.rawSha256) {
    return Object.freeze({
      ok: false as const,
      diagnostic: createThirdPartyDiagnostic({
        code: "MM_DIGEST_MISMATCH", severity: "error", path: "auth.writerMandate.baseArtifactHash", lineage,
        subject: String(baseArtifactHash), message: "baseArtifactHash does not equal the digest of the exact template bytes",
      }),
    });
  }
  return Object.freeze({
    ok: true as const,
    charter,
    mandate: verified.mandate,
    envelopeDigest: verified.envelopeDigest,
    signerIds: verified.signerIds,
  });
}
