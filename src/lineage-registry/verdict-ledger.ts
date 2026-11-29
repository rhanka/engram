import type { LineageId, OntologyTemplateEnvelopeRef, Sha256Digest } from "../metamodel-contracts.js";
import { isExactSemVer, isSha256Digest, TEMPLATE_ID_RE, VALID_LINEAGES } from "../metamodel/validate-common.js";
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import type { LineageRegistryClock } from "./ports.js";

/**
 * Closed diagnostic catalog for the control-verdict and pre-merge replay ledger.
 * Note: the five `VL_*` codes extend lot 0.2's catalog because S0 §3.2 defines no verdict-ledger codes.
 */
export const VERDICT_LEDGER_DIAGNOSTIC_CODES = [
  "MM_SYNTAX_NON_PLAIN_OBJECT",
  "MM_SYNTAX_FORBIDDEN_PROTO_KEY",
  "MM_IDENTITY_MISSING_REQUIRED",
  "MM_VERSION_NOT_EXACT_SEMVER",
  "MM_DIGEST_MISMATCH",
  "VL_AUTHORITY_SCOPE_MISMATCH",
  "VL_INVALID_VERDICT_DISPOSITION_PAIR",
  "VL_TRACK_VERDICT_IMMUTABLE",
  "VL_DUPLICATE_VERDICT_ID_CONFLICT",
  "VL_CLOCK_INVALID",
] as const;

export type VerdictLedgerDiagnosticCode = (typeof VERDICT_LEDGER_DIAGNOSTIC_CODES)[number];

export interface VerdictLedgerDiagnostic {
  readonly code: VerdictLedgerDiagnosticCode;
  readonly severity: "error";
  readonly path: string;
  readonly lineage: LineageId | null;
  readonly subject: string;
  readonly message: string;
}

export type TrackReviewStatus =
  | "proposed"
  | "recorded-bounded-type"
  | "promotion-draft-awaiting-third-party"
  | "approved"
  | "rejected";
export type TrackControlVerdictKind = "allow" | "flag-for-borne-review" | "block";
export type ProposalDisposition = "accepted" | "stays-proposed" | "refused";

export interface TrackBijectionEntry {
  readonly verdict: TrackControlVerdictKind | null;
  readonly proposalDisposition: ProposalDisposition;
  readonly reviewStatus: TrackReviewStatus;
  readonly acceptedForProjection: boolean;
}

/** Bijective `(verdict, proposalDisposition) <-> reviewStatus` table (`engram-track.md:175-183`). */
export const TRACK_VERDICT_REVIEW_STATUS_BIJECTION: readonly TrackBijectionEntry[] = Object.freeze([
  Object.freeze({
    verdict: null, proposalDisposition: "stays-proposed", reviewStatus: "proposed", acceptedForProjection: false,
  }),
  Object.freeze({
    verdict: "allow", proposalDisposition: "accepted",
    reviewStatus: "recorded-bounded-type", acceptedForProjection: true,
  }),
  Object.freeze({
    verdict: "flag-for-borne-review", proposalDisposition: "stays-proposed",
    reviewStatus: "promotion-draft-awaiting-third-party", acceptedForProjection: false,
  }),
  Object.freeze({
    verdict: "flag-for-borne-review", proposalDisposition: "accepted",
    reviewStatus: "approved", acceptedForProjection: true,
  }),
  Object.freeze({
    verdict: "block", proposalDisposition: "refused", reviewStatus: "rejected", acceptedForProjection: false,
  }),
]);
