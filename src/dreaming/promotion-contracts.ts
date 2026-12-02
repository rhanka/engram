import type { IdempotencyKey, Instant } from "../../engram-memory/dist/contracts/index.js";
import type { OntologyTemplateEnvelopeRef, Sha256Digest } from "../metamodel-contracts.js";

/** Service principal authoring every dreamed proposal (`S3 §3.2`, `D1`). */
export const DREAMING_SERVICE_NHI_ID = "nhi:dreaming-service:v1" as const;

/** Sole authority that accepts or rejects a `Track` template evolution (`S3 §3.3`, `T-M-C`, `Point 3C`). */
export const TRACK_SOLE_ACCEPTING_AUTHORITY = "track" as const;

export const TEMPLATE_EVOLUTION_CHANGE_KINDS_V1 = [
  "add_optional_attribute",
  "add_entity_type",
  "add_edge_kind",
  "tighten_invariant",
  "deprecate_attribute",
  "requires_new_metamodel_construct",
] as const;
export type TemplateEvolutionChangeKindV1 =
  (typeof TEMPLATE_EVOLUTION_CHANGE_KINDS_V1)[number];

/** The four promotion paths of `S3 §3.2` routed by `src/dreaming/index.ts`. */
export const PROMOTION_CANDIDATE_KINDS_V1 = [
  "permanent-lesson",
  "track-proposal",
  "track-template-evolution",
  "spec-or-harness-amendment",
] as const;
export type PromotionCandidateKindV1 =
  (typeof PROMOTION_CANDIDATE_KINDS_V1)[number];

export interface TrackTemplateEvolutionRequestV1 {
  readonly schema_version: 1;
  readonly request_id: string;
  readonly tenant_id: string;
  readonly workspace_id: string;
  readonly proposal_author_subject: typeof DREAMING_SERVICE_NHI_ID;
  readonly idempotency_key: IdempotencyKey;
  readonly pass_idempotency_key: IdempotencyKey;
  readonly calibration_receipt_digest: Sha256Digest;
  readonly sole_accepting_authority: typeof TRACK_SOLE_ACCEPTING_AUTHORITY;
  readonly prerequisite_metamodel_proposal_id?: string;
  readonly base_track_template?: OntologyTemplateEnvelopeRef & { readonly lineage: "track" };
  readonly proposed_change_kind: TemplateEvolutionChangeKindV1;
  readonly proposed_delta_summary: string;
  readonly cited_evidence_digests: readonly Sha256Digest[];
  readonly requested_at: Instant;
  readonly status: "requested";
  readonly request_digest: Sha256Digest;
}
