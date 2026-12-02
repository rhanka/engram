import { createHash } from "node:crypto";
import { canonicalizeJcs } from "./canonical-json.js";
import {
  assertClosedKeys,
  enterDreaming,
  isPlainDreamingRecord,
  parseDigest,
  parseInstantMs,
  parseNonBlankId,
  readClockInstantOnce,
  readRootRecordOnce,
  refuseDreaming,
  type DreamingResultV1,
  type PlainDreamingRecord,
  type PlainDreamingValue,
} from "./dreaming-contracts.js";
import type { Digest, IdempotencyKey, Instant } from "./contracts/index.js";

/** Last-delivery window recomputed from the stored requests (`S3-e`, `SJ:542`). */
export const FORGOTTEN_DELIVERY_WINDOW_V1 = 8;

/** Service principal authoring every dreamed proposal (`S3 §3.2`, `D1`). */
export const DREAMING_SERVICE_NHI_ID_V1 = "nhi:dreaming-service:v1" as const;

const PASS_KEY_RE = /^idem:dream:v1:[0-9a-f]{64}$/;

declare const PROMOTION_BRAND: unique symbol;
export type PromotionAdmitted<Kind extends string, Shape> =
  Shape & { readonly [PROMOTION_BRAND]: Kind };

export interface RecallMarkV1 {
  readonly schema_version: 1;
  readonly record_id: string;
  readonly pass_idempotency_key: IdempotencyKey;
  readonly source_digest_sha256: Digest;
  readonly created_at: Instant;
  readonly authored_by: "dreaming";
  readonly disclosure: "ref";
}
export type AdmittedRecallMarkV1 = PromotionAdmitted<"recall_mark", RecallMarkV1>;

const FORGOTTEN_KEYS = new Set(["session_id", "memory_identity", "pass_idempotency_key",
  "stored_requests", "candidate_records"]);
const FORGOTTEN_REQUIRED = [...FORGOTTEN_KEYS];

const REQUEST_KEYS = new Set(["request_id", "delivered_record_ids"]);
const REQUEST_REQUIRED = [...REQUEST_KEYS];

const CANDIDATE_KEYS = new Set(["record_id", "state", "retention_expires_at",
  "valid_time_t_end", "source_digest_sha256"]);
const CANDIDATE_REQUIRED = [...CANDIDATE_KEYS];

function parsePassKey(value: PlainDreamingValue, path: string): IdempotencyKey {
  if (typeof value !== "string" || !PASS_KEY_RE.test(value)) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", path, `${path} must be idem:dream:v1:<64 hex>`);
  }
  return value as IdempotencyKey;
}

function parseNullableInstant(value: PlainDreamingValue, path: string): Instant | null {
  if (value === null) return null;
  // Reuse the round-tripping parser so impossible instants (for example a
  // February 30 date) are refused instead of admitted (N1).
  return parseInstantMs(value, path).iso;
}

function parseDeliveredIds(value: PlainDreamingValue, path: string): readonly string[] {
  if (!Array.isArray(value)) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", path, `${path} must be a delivered id list`);
  }
  const out: string[] = [];
  for (let i = 0; i < value.length; i += 1) {
    out.push(parseNonBlankId(value[i]!, `${path}[${i}]`));
  }
  return Object.freeze(out);
}

export function selectForgottenPermanentFactsV1(input: unknown, clock: unknown)
  : DreamingResultV1<{ readonly withheld: boolean; readonly window_size: number;
    readonly marks: readonly AdmittedRecallMarkV1[] }> {
  return enterDreaming("forgotten", () => {
    const created = readClockInstantOnce(clock, "clock");
    const rec = readRootRecordOnce(input, "forgotten");
    assertClosedKeys(rec, "forgotten", FORGOTTEN_KEYS, FORGOTTEN_REQUIRED);
    parseNonBlankId(rec.session_id!, "forgotten.session_id");
    const identity = rec.memory_identity!;
    if (identity !== null) parseNonBlankId(identity, "forgotten.memory_identity");
    const passKey = parsePassKey(rec.pass_idempotency_key!, "forgotten.pass_idempotency_key");
    const rawRequests = rec.stored_requests!;
    if (!Array.isArray(rawRequests)) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "forgotten.stored_requests",
        "forgotten.stored_requests must be a request list");
    }
    const seen: string[][] = [];
    for (let i = 0; i < rawRequests.length; i += 1) {
      const raw = rawRequests[i];
      if (!isPlainDreamingRecord(raw as PlainDreamingValue)) {
        refuseDreaming("DREAMING_INVALID_SCHEMA", `forgotten.stored_requests[${i}]`,
          `forgotten.stored_requests[${i}] must be a plain object`);
      }
      const req = raw as PlainDreamingRecord;
      assertClosedKeys(req, `forgotten.stored_requests[${i}]`, REQUEST_KEYS, REQUEST_REQUIRED);
      parseNonBlankId(req.request_id!, `forgotten.stored_requests[${i}].request_id`);
      seen.push([...parseDeliveredIds(req.delivered_record_ids!,
        `forgotten.stored_requests[${i}].delivered_record_ids`)]);
    }
    const tail = seen.slice(-FORGOTTEN_DELIVERY_WINDOW_V1);
    const delivered = new Set<string>();
    for (const ids of tail) for (const id of ids) delivered.add(id);
    const rawCandidates = rec.candidate_records!;
    if (!Array.isArray(rawCandidates)) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "forgotten.candidate_records",
        "forgotten.candidate_records must be a record list");
    }
    const marks: AdmittedRecallMarkV1[] = [];
    const seenCandidates = new Set<string>();
    for (let i = 0; i < rawCandidates.length; i += 1) {
      const base = `forgotten.candidate_records[${i}]`;
      const raw = rawCandidates[i];
      if (!isPlainDreamingRecord(raw as PlainDreamingValue)) {
        refuseDreaming("DREAMING_INVALID_SCHEMA", base, `${base} must be a plain object`);
      }
      const cand = raw as PlainDreamingRecord;
      assertClosedKeys(cand, base, CANDIDATE_KEYS, CANDIDATE_REQUIRED);
      const recordId = parseNonBlankId(cand.record_id!, `${base}.record_id`);
      // Duplicate candidate ids are refused fail-closed instead of emitting
      // duplicate marks for one record (N3).
      if (seenCandidates.has(recordId)) {
        refuseDreaming("DREAMING_INVALID_SCHEMA", `${base}.record_id`,
          `${base}.record_id is duplicated`, "duplicate_record_id");
      }
      seenCandidates.add(recordId);
      const state = parseNonBlankId(cand.state!, `${base}.state`);
      const expiresAt = parseNullableInstant(cand.retention_expires_at!, `${base}.retention_expires_at`);
      const tEnd = parseNullableInstant(cand.valid_time_t_end!, `${base}.valid_time_t_end`);
      const digest = parseDigest(cand.source_digest_sha256!, `${base}.source_digest_sha256`);
      if (identity === null) continue;
      if (state !== "accepted_current" || expiresAt !== null || tEnd !== null) continue;
      if (delivered.has(recordId)) continue;
      marks.push(Object.freeze({
        schema_version: 1 as const,
        record_id: recordId,
        pass_idempotency_key: passKey,
        source_digest_sha256: digest,
        created_at: created.iso,
        authored_by: "dreaming" as const,
        disclosure: "ref" as const,
      }) as AdmittedRecallMarkV1);
    }
    return Object.freeze({ withheld: identity === null,
      window_size: FORGOTTEN_DELIVERY_WINDOW_V1, marks: Object.freeze(marks) });
  });
}

const INVALIDATE_KEYS = new Set(["marks", "record_states"]);
const INVALIDATE_REQUIRED = [...INVALIDATE_KEYS];

const MARK_KEYS = new Set(["schema_version", "record_id", "pass_idempotency_key",
  "source_digest_sha256", "created_at", "authored_by", "disclosure"]);
const MARK_REQUIRED = [...MARK_KEYS];

const STATE_KEYS = new Set(["record_id", "state"]);
const STATE_REQUIRED = [...STATE_KEYS];

function parseRecallMark(value: unknown, path: string): AdmittedRecallMarkV1 {
  if (!isPlainDreamingRecord(value as PlainDreamingValue)) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", path, `${path} must be a plain object`);
  }
  const rec = value as PlainDreamingRecord;
  assertClosedKeys(rec, path, MARK_KEYS, MARK_REQUIRED);
  const version = rec.schema_version!;
  if (version !== 1) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", `${path}.schema_version`,
      `${path}.schema_version must be 1`);
  }
  const recordId = parseNonBlankId(rec.record_id!, `${path}.record_id`);
  const passKey = parsePassKey(rec.pass_idempotency_key!, `${path}.pass_idempotency_key`);
  const digest = parseDigest(rec.source_digest_sha256!, `${path}.source_digest_sha256`);
  // Round-tripping parse refuses impossible instants instead of admitting them (N1).
  const { iso: createdAt } = parseInstantMs(rec.created_at!, `${path}.created_at`);
  if (rec.authored_by! !== "dreaming") {
    refuseDreaming("DREAMING_INVALID_SCHEMA", `${path}.authored_by`,
      `${path}.authored_by must be dreaming`);
  }
  if (rec.disclosure! !== "ref") {
    refuseDreaming("DREAMING_INVALID_SCHEMA", `${path}.disclosure`,
      `${path}.disclosure must be ref`);
  }
  return Object.freeze({
    schema_version: 1 as const,
    record_id: recordId,
    pass_idempotency_key: passKey,
    source_digest_sha256: digest,
    created_at: createdAt,
    authored_by: "dreaming" as const,
    disclosure: "ref" as const,
  }) as AdmittedRecallMarkV1;
}

/** Drops every mark whose record left `accepted_current` at once (`S3-g`, `SJ:544`). */
export function invalidateRecalledMarksV1(input: unknown)
  : DreamingResultV1<{ readonly surviving: readonly AdmittedRecallMarkV1[] }> {
  return enterDreaming("invalidate", () => {
    const rec = readRootRecordOnce(input, "invalidate");
    assertClosedKeys(rec, "invalidate", INVALIDATE_KEYS, INVALIDATE_REQUIRED);
    const rawMarks = rec.marks!;
    if (!Array.isArray(rawMarks)) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "invalidate.marks",
        "invalidate.marks must be a mark list");
    }
    const marks: AdmittedRecallMarkV1[] = [];
    const seenMarks = new Set<string>();
    for (let i = 0; i < rawMarks.length; i += 1) {
      const mark = parseRecallMark(rawMarks[i], `invalidate.marks[${i}]`);
      // Duplicate mark ids are refused fail-closed (N3).
      if (seenMarks.has(mark.record_id)) {
        refuseDreaming("DREAMING_INVALID_SCHEMA", `invalidate.marks[${i}].record_id`,
          `invalidate.marks[${i}].record_id is duplicated`, "duplicate_record_id");
      }
      seenMarks.add(mark.record_id);
      marks.push(mark);
    }
    const rawStates = rec.record_states!;
    if (!Array.isArray(rawStates)) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "invalidate.record_states",
        "invalidate.record_states must be a state list");
    }
    const states = new Map<string, string>();
    for (let i = 0; i < rawStates.length; i += 1) {
      const base = `invalidate.record_states[${i}]`;
      const raw = rawStates[i];
      if (!isPlainDreamingRecord(raw as PlainDreamingValue)) {
        refuseDreaming("DREAMING_INVALID_SCHEMA", base, `${base} must be a plain object`);
      }
      const row = raw as PlainDreamingRecord;
      assertClosedKeys(row, base, STATE_KEYS, STATE_REQUIRED);
      const rowId = parseNonBlankId(row.record_id!, `${base}.record_id`);
      // Duplicate state rows are refused fail-closed: last-wins would let a
      // stale accepted_current row resurrect a tombstoned mark (N3).
      if (states.has(rowId)) {
        refuseDreaming("DREAMING_INVALID_SCHEMA", `${base}.record_id`,
          `${base}.record_id is duplicated`, "duplicate_record_id");
      }
      states.set(rowId, parseNonBlankId(row.state!, `${base}.state`));
    }
    // A mark with no state row is dropped: absence of a live accepted_current
    // row is the safe direction, and only an explicit accepted_current row
    // keeps a mark (N3).
    const surviving = marks.filter((mark) => states.get(mark.record_id) === "accepted_current");
    return Object.freeze({ surviving: Object.freeze(surviving) });
  });
}

export interface OverwriteClearanceV1 {
  readonly record_id: string;
  readonly proposal_id: string;
}
export type AdmittedOverwriteClearanceV1 =
  PromotionAdmitted<"overwrite_clearance", OverwriteClearanceV1>;

const GUARD_KEYS = new Set(["record", "proposal"]);
const GUARD_REQUIRED = [...GUARD_KEYS];

const GUARDED_RECORD_KEYS = new Set(["record_id", "track_controlled"]);
const GUARDED_RECORD_REQUIRED = [...GUARDED_RECORD_KEYS];

const PROPOSAL_KEYS = new Set(["proposal_id"]);
const PROPOSAL_REQUIRED = [...PROPOSAL_KEYS];

/** Mechanical `Point 6A` non-overwrite guard (`S3 §1.3`, `S3 §3.2`). */
export function verifyPromotionOverwriteGuardV1(input: unknown)
  : DreamingResultV1<AdmittedOverwriteClearanceV1> {
  return enterDreaming("overwrite", () => {
    const rec = readRootRecordOnce(input, "overwrite");
    assertClosedKeys(rec, "overwrite", GUARD_KEYS, GUARD_REQUIRED);
    const rawRecord = rec.record!;
    if (!isPlainDreamingRecord(rawRecord as PlainDreamingValue)) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "overwrite.record",
        "overwrite.record must be a plain object");
    }
    const target = rawRecord as PlainDreamingRecord;
    assertClosedKeys(target, "overwrite.record", GUARDED_RECORD_KEYS, GUARDED_RECORD_REQUIRED);
    const recordId = parseNonBlankId(target.record_id!, "overwrite.record.record_id");
    const controlled = target.track_controlled!;
    if (typeof controlled !== "boolean") {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "overwrite.record.track_controlled",
        "overwrite.record.track_controlled must be a boolean");
    }
    const rawProposal = rec.proposal!;
    if (!isPlainDreamingRecord(rawProposal as PlainDreamingValue)) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "overwrite.proposal",
        "overwrite.proposal must be a plain object");
    }
    const proposal = rawProposal as PlainDreamingRecord;
    assertClosedKeys(proposal, "overwrite.proposal", PROPOSAL_KEYS, PROPOSAL_REQUIRED);
    const proposalId = parseNonBlankId(proposal.proposal_id!, "overwrite.proposal.proposal_id");
    if (controlled === true) {
      refuseDreaming("TRACK_CONTROLLED_IMMUTABLE", "record.track_controlled",
        "dreaming must never overwrite a Track-controlled record",
        "track_controlled_immutable");
    }
    return Object.freeze({ record_id: recordId, proposal_id: proposalId }
    ) as AdmittedOverwriteClearanceV1;
  });
}

export interface PromotionEligibilityV1 {
  readonly template_id: string;
  readonly template_version: string;
  readonly proposal_kind: string;
  readonly eligible: true;
}
export type AdmittedEligibilityV1 = PromotionAdmitted<"promotion_eligibility", PromotionEligibilityV1>;

const ELIGIBILITY_KEYS = new Set(["track_template_ref", "proposal_kind"]);
const ELIGIBILITY_REQUIRED = [...ELIGIBILITY_KEYS];

const TEMPLATE_REF_KEYS = new Set(["template_id", "template_version", "promotion_eligible_kinds"]);
const TEMPLATE_REF_REQUIRED = [...TEMPLATE_REF_KEYS];

/**
 * Reads bounded/promotion eligibility dynamically from the cited `Track`
 * template (`S3 §3.2`): engram holds no list of `Track` types.
 */
export function verifyPromotionEligibilityV1(input: unknown)
  : DreamingResultV1<AdmittedEligibilityV1> {
  return enterDreaming("eligibility", () => {
    const rec = readRootRecordOnce(input, "eligibility");
    assertClosedKeys(rec, "eligibility", ELIGIBILITY_KEYS, ELIGIBILITY_REQUIRED);
    const rawRef = rec.track_template_ref!;
    if (!isPlainDreamingRecord(rawRef as PlainDreamingValue)) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "eligibility.track_template_ref",
        "eligibility.track_template_ref must be a plain object");
    }
    const ref = rawRef as PlainDreamingRecord;
    assertClosedKeys(ref, "eligibility.track_template_ref", TEMPLATE_REF_KEYS, TEMPLATE_REF_REQUIRED);
    const templateId = parseNonBlankId(ref.template_id!,
      "eligibility.track_template_ref.template_id");
    const templateVersion = parseNonBlankId(ref.template_version!,
      "eligibility.track_template_ref.template_version");
    const rawKinds = ref.promotion_eligible_kinds!;
    if (!Array.isArray(rawKinds)) {
      refuseDreaming("DREAMING_INVALID_SCHEMA",
        "eligibility.track_template_ref.promotion_eligible_kinds",
        "eligibility.track_template_ref.promotion_eligible_kinds must be a kind list");
    }
    const kinds: string[] = [];
    for (let i = 0; i < rawKinds.length; i += 1) {
      kinds.push(parseNonBlankId(rawKinds[i]!,
        `eligibility.track_template_ref.promotion_eligible_kinds[${i}]`));
    }
    const kind = parseNonBlankId(rec.proposal_kind!, "eligibility.proposal_kind");
    if (!kinds.includes(kind)) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "proposal_kind",
        "proposal kind is not eligible under the cited Track template",
        "proposal_kind_ineligible");
    }
    // The admitted version binds the exact template version that was checked (N5).
    return Object.freeze({ template_id: templateId, template_version: templateVersion,
      proposal_kind: kind, eligible: true as const }) as AdmittedEligibilityV1;
  });
}

export interface PromotionAuthorshipV1 {
  readonly proposal_author_subject: string;
  readonly reviewer_subject: string;
}
export type AdmittedAuthorshipV1 = PromotionAdmitted<"promotion_authorship", PromotionAuthorshipV1>;

const AUTHORSHIP_KEYS = new Set(["proposal_author_subject", "reviewer_subject"]);
const AUTHORSHIP_REQUIRED = [...AUTHORSHIP_KEYS];

/** `D1=borne-review`: the dreaming service never reviews its own draft (`S3 §3.2`). */
export function verifyPromotionAuthorshipV1(input: unknown)
  : DreamingResultV1<AdmittedAuthorshipV1> {
  return enterDreaming("authorship", () => {
    const rec = readRootRecordOnce(input, "authorship");
    assertClosedKeys(rec, "authorship", AUTHORSHIP_KEYS, AUTHORSHIP_REQUIRED);
    const author = parseNonBlankId(rec.proposal_author_subject!, "authorship.proposal_author_subject");
    const reviewer = parseNonBlankId(rec.reviewer_subject!, "authorship.reviewer_subject");
    // The service principal is the pinned constant, never a caller-supplied
    // subject: trusting the input would admit a forged service (M3).
    if (author !== DREAMING_SERVICE_NHI_ID_V1) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "authorship.proposal_author_subject",
        "promotion drafts are authored by the dreaming service",
        "author_not_dreaming_service");
    }
    if (reviewer === author) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "reviewer_subject",
        "the dreaming service cannot review its own promotion",
        "self_promotion_refused");
    }
    return Object.freeze({ proposal_author_subject: author,
      reviewer_subject: reviewer }) as AdmittedAuthorshipV1;
  });
}

const EXTINCTION_DOMAIN = "engram-memory/dreaming-promotion-extinction/v1\0";

export interface PromotionExtinctionV1 {
  readonly extinction_marker_digest: Digest;
}
export type AdmittedExtinctionV1 = PromotionAdmitted<"promotion_extinction", PromotionExtinctionV1>;

export interface PromotionExtinctionTupleV1 {
  readonly target_domain: string;
  readonly canonical_subject_key: string;
  readonly sorted_citation_digests: readonly Digest[];
  readonly track_template_version: string;
}

const EXTINCTION_KEYS = new Set(["target_domain", "canonical_subject_key",
  "sorted_citation_digests", "track_template_version"]);
const EXTINCTION_REQUIRED = [...EXTINCTION_KEYS];

const RESUBMISSION_KEYS = new Set([...EXTINCTION_KEYS, "extinction_marker_digests"]);
const RESUBMISSION_REQUIRED = [...RESUBMISSION_KEYS];

function parseSortedCitationDigests(value: PlainDreamingValue, path: string): readonly Digest[] {
  if (!Array.isArray(value)) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", path, `${path} must be a digest list`);
  }
  const out: Digest[] = [];
  for (let i = 0; i < value.length; i += 1) {
    const digest = parseDigest(value[i]!, `${path}[${i}]`);
    if (i > 0 && out[i - 1]! >= digest) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", `${path}[${i}]`,
        `${path} must be strictly sorted and unique`);
    }
    out.push(digest);
  }
  return Object.freeze(out);
}

function parseExtinctionTuple(rec: PlainDreamingRecord, root: string): PromotionExtinctionTupleV1 {
  const target_domain = parseNonBlankId(rec.target_domain!, `${root}.target_domain`);
  const canonical_subject_key = parseNonBlankId(rec.canonical_subject_key!,
    `${root}.canonical_subject_key`);
  const sorted_citation_digests = parseSortedCitationDigests(rec.sorted_citation_digests!,
    `${root}.sorted_citation_digests`);
  const track_template_version = parseNonBlankId(rec.track_template_version!,
    `${root}.track_template_version`);
  return Object.freeze({
    target_domain, canonical_subject_key, sorted_citation_digests, track_template_version,
  });
}

function digestExtinctionTuple(tuple: PromotionExtinctionTupleV1): Digest {
  const hash = createHash("sha256");
  hash.update(EXTINCTION_DOMAIN, "utf8");
  hash.update(canonicalizeJcs({ ...tuple }), "utf8");
  return `sha256:${hash.digest("hex")}` as Digest;
}

/**
 * Cross-pass extinction marker for a refused proposal (`T-M-C`, `S3 §1.4`):
 * the spec tuple binds the evidence and template, never the proposal wording.
 */
export function computePromotionExtinctionDigestV1(input: unknown)
  : DreamingResultV1<AdmittedExtinctionV1> {
  return enterDreaming("extinction", () => {
    const rec = readRootRecordOnce(input, "extinction");
    assertClosedKeys(rec, "extinction", EXTINCTION_KEYS, EXTINCTION_REQUIRED);
    return Object.freeze({
      extinction_marker_digest: digestExtinctionTuple(parseExtinctionTuple(rec, "extinction")),
    }) as AdmittedExtinctionV1;
  });
}

/**
 * A refused proposal stays blocked while its extinction marker stands
 * (`T-M-C`). The marker binds the tuple, not the wording, so a reworded
 * resubmission of the same tuple stays blocked, while a newly verified primary
 * citation or a newly registered template version yields a different tuple
 * digest and releases the resubmission.
 */
export function verifyPromotionResubmissionV1(input: unknown)
  : DreamingResultV1<{ readonly clear: true }> {
  return enterDreaming("resubmission", () => {
    const rec = readRootRecordOnce(input, "resubmission");
    assertClosedKeys(rec, "resubmission", RESUBMISSION_KEYS, RESUBMISSION_REQUIRED);
    const computed = digestExtinctionTuple(parseExtinctionTuple(rec, "resubmission"));
    const rawMarkers = rec.extinction_marker_digests!;
    if (!Array.isArray(rawMarkers)) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "resubmission.extinction_marker_digests",
        "resubmission.extinction_marker_digests must be a digest list");
    }
    const markers: Digest[] = [];
    for (let i = 0; i < rawMarkers.length; i += 1) {
      markers.push(parseDigest(rawMarkers[i]!,
        `resubmission.extinction_marker_digests[${i}]`));
    }
    if (markers.includes(computed)) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "resubmission.canonical_subject_key",
        "refused proposal is extinct until new verified primary facts arrive",
        "refused_proposal_extinct");
    }
    return Object.freeze({ clear: true as const });
  });
}

export interface TemplateEvolutionAdmissionV1 {
  readonly request_id: string;
  readonly proposed_change_kind: string;
  readonly sole_accepting_authority: "track";
}
export type AdmittedTemplateEvolutionV1 =
  PromotionAdmitted<"template_evolution", TemplateEvolutionAdmissionV1>;

// Exported so the suite can pin it pairwise against the product contract (N4).
export const TEMPLATE_CHANGE_KINDS_V1 = ["add_optional_attribute", "add_entity_type",
  "add_edge_kind", "tighten_invariant", "deprecate_attribute",
  "requires_new_metamodel_construct"] as const;

const TEMPLATE_REQUEST_KEYS = new Set(["schema_version", "request_id", "tenant_id",
  "workspace_id", "proposal_author_subject", "idempotency_key", "pass_idempotency_key",
  "calibration_receipt_digest", "sole_accepting_authority",
  "prerequisite_metamodel_proposal_id", "base_track_template", "proposed_change_kind",
  "proposed_delta_summary", "cited_evidence_digests", "requested_at", "status",
  "request_digest"]);
const TEMPLATE_REQUEST_REQUIRED = [...TEMPLATE_REQUEST_KEYS].filter(
  (key) => key !== "prerequisite_metamodel_proposal_id" && key !== "base_track_template");

const BASE_TEMPLATE_KEYS = new Set(["lineage", "templateId", "templateVersion",
  "templateDigestSha256"]);
const BASE_TEMPLATE_REQUIRED = [...BASE_TEMPLATE_KEYS];

/**
 * Verifies a `TrackTemplateEvolutionRequestV1` (`S3 §3.3`): `Track` alone
 * accepts, and `requires_new_metamodel_construct` needs a metamodel proposal.
 */
export function verifyTrackTemplateEvolutionRequestV1(input: unknown)
  : DreamingResultV1<AdmittedTemplateEvolutionV1> {
  return enterDreaming("template", () => {
    const rec = readRootRecordOnce(input, "template");
    assertClosedKeys(rec, "template", TEMPLATE_REQUEST_KEYS, TEMPLATE_REQUEST_REQUIRED);
    if (rec.schema_version! !== 1) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "template.schema_version",
        "template.schema_version must be 1");
    }
    const requestId = parseNonBlankId(rec.request_id!, "template.request_id");
    parseNonBlankId(rec.tenant_id!, "template.tenant_id");
    parseNonBlankId(rec.workspace_id!, "template.workspace_id");
    const author = parseNonBlankId(rec.proposal_author_subject!,
      "template.proposal_author_subject");
    if (author !== DREAMING_SERVICE_NHI_ID_V1) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "template.proposal_author_subject",
        "template evolution requests are authored by the dreaming service",
        "author_not_dreaming_service");
    }
    // The request's own idempotency_key is caller-scoped (Track-side dedupe,
    // for example "tmpl:req:1"), so it keeps the non-blank discipline while
    // only the dreaming-pass-scoped pass_idempotency_key carries the strict
    // idem:dream:v1:<64 hex> shape (N2 recorded deviation).
    parseNonBlankId(rec.idempotency_key!, "template.idempotency_key");
    parsePassKey(rec.pass_idempotency_key!, "template.pass_idempotency_key");
    parseDigest(rec.calibration_receipt_digest!, "template.calibration_receipt_digest");
    if (rec.sole_accepting_authority! !== "track") {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "sole_accepting_authority",
        "Track alone accepts or rejects a Track template evolution",
        "template_authority_not_track");
    }
    const kind = rec.proposed_change_kind!;
    if (typeof kind !== "string" ||
      !(TEMPLATE_CHANGE_KINDS_V1 as readonly string[]).includes(kind)) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "template.proposed_change_kind",
        "template.proposed_change_kind must be a template evolution change kind");
    }
    const hasPrereq = Object.hasOwn(rec, "prerequisite_metamodel_proposal_id");
    if (hasPrereq) {
      parseNonBlankId(rec.prerequisite_metamodel_proposal_id!,
        "template.prerequisite_metamodel_proposal_id");
    }
    const needsPrereq = kind === "requires_new_metamodel_construct";
    if (needsPrereq && !hasPrereq) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "template.prerequisite_metamodel_proposal_id",
        "requires_new_metamodel_construct needs a metamodel proposal first",
        "missing_metamodel_prerequisite");
    }
    if (!needsPrereq && hasPrereq) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "template.prerequisite_metamodel_proposal_id",
        "only requires_new_metamodel_construct carries a metamodel proposal",
        "unexpected_metamodel_prerequisite");
    }
    if (Object.hasOwn(rec, "base_track_template")) {
      const rawBase = rec.base_track_template!;
      if (!isPlainDreamingRecord(rawBase as PlainDreamingValue)) {
        refuseDreaming("DREAMING_INVALID_SCHEMA", "template.base_track_template",
          "template.base_track_template must be a plain object");
      }
      const base = rawBase as PlainDreamingRecord;
      assertClosedKeys(base, "template.base_track_template",
        BASE_TEMPLATE_KEYS, BASE_TEMPLATE_REQUIRED);
      if (base.lineage! !== "track") {
        refuseDreaming("DREAMING_INVALID_SCHEMA",
          "template.base_track_template.lineage",
          "template.base_track_template.lineage must be track");
      }
      parseNonBlankId(base.templateId!, "template.base_track_template.templateId");
      parseNonBlankId(base.templateVersion!, "template.base_track_template.templateVersion");
      parseDigest(base.templateDigestSha256!, "template.base_track_template.templateDigestSha256");
    }
    parseNonBlankId(rec.proposed_delta_summary!, "template.proposed_delta_summary");
    const rawCited = rec.cited_evidence_digests!;
    if (!Array.isArray(rawCited)) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "template.cited_evidence_digests",
        "template.cited_evidence_digests must be a digest list");
    }
    for (let i = 0; i < rawCited.length; i += 1) {
      parseDigest(rawCited[i]!, `template.cited_evidence_digests[${i}]`);
    }
    parseInstantMs(rec.requested_at!, "template.requested_at");
    if (rec.status! !== "requested") {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "template.status",
        "template.status must be requested");
    }
    parseDigest(rec.request_digest!, "template.request_digest");
    return Object.freeze({ request_id: requestId, proposed_change_kind: kind,
      sole_accepting_authority: "track" as const }) as AdmittedTemplateEvolutionV1;
  });
}

/** Proof that the promotion brands cannot be forged. */
function promotionBrandsAreRequired(): void {
  // @ts-expect-error unbranded recall mark cannot be forged structurally
  const m: AdmittedRecallMarkV1 = { schema_version: 1, record_id: "r",
    pass_idempotency_key: "k", source_digest_sha256: ("sha256:" + "0".repeat(64)) as Digest,
    created_at: "2026-11-20T02:00:00.000Z", authored_by: "dreaming", disclosure: "ref" };
  // @ts-expect-error unbranded clearance cannot be forged structurally
  const c: AdmittedOverwriteClearanceV1 = { record_id: "r", proposal_id: "p" };
  // @ts-expect-error unbranded eligibility cannot be forged structurally
  const e: AdmittedEligibilityV1 = { template_id: "t", template_version: "1.0.0",
    proposal_kind: "k", eligible: true };
  // @ts-expect-error unbranded authorship cannot be forged structurally
  const a: AdmittedAuthorshipV1 = { proposal_author_subject: "s", reviewer_subject: "r" };
  // @ts-expect-error unbranded extinction cannot be forged structurally
  const x: AdmittedExtinctionV1 = {
    extinction_marker_digest: ("sha256:" + "0".repeat(64)) as Digest,
  };
  // @ts-expect-error unbranded template admission cannot be forged structurally
  const t: AdmittedTemplateEvolutionV1 = { request_id: "r",
    proposed_change_kind: "tighten_invariant", sole_accepting_authority: "track" };
  void [m, c, e, a, x, t, promotionBrandsAreRequired];
}
