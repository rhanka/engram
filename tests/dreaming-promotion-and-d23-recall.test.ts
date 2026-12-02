import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { canonicalizeJcs } from "../engram-memory/canonical-json.js";
import {
  DREAMING_SERVICE_NHI_ID_V1,
  FORGOTTEN_DELIVERY_WINDOW_V1,
  TEMPLATE_CHANGE_KINDS_V1,
  computePromotionExtinctionDigestV1,
  invalidateRecalledMarksV1,
  selectForgottenPermanentFactsV1,
  verifyPromotionAuthorshipV1,
  verifyPromotionEligibilityV1,
  verifyPromotionOverwriteGuardV1,
  verifyPromotionResubmissionV1,
  verifyTrackTemplateEvolutionRequestV1,
} from "../engram-memory/dreaming-promotion.js";
import { routeDreamingPromotionV1 } from "../src/dreaming/index.js";
import {
  DREAMING_SERVICE_NHI_ID,
  PROMOTION_CANDIDATE_KINDS_V1,
  TEMPLATE_EVOLUTION_CHANGE_KINDS_V1,
} from "../src/dreaming/promotion-contracts.js";

const CLOCK_ISO = "2026-11-20T02:00:00.000Z";
const PASS_KEY = `idem:dream:v1:${"a".repeat(64)}`;
const dg = (ch: string): `sha256:${string}` => `sha256:${ch.repeat(64)}`;

function freeze<T>(value: T): T {
  if (typeof value !== "object" || value === null) return value;
  for (const child of Object.values(value as Record<string, unknown>)) freeze(child);
  return Object.freeze(value);
}

function clockAt(iso: string): { now: () => string } {
  return { now: () => iso };
}

function record(overrides: Record<string, unknown> = {}): unknown {
  return {
    record_id: "rec-a",
    state: "accepted_current",
    retention_expires_at: null,
    valid_time_t_end: null,
    source_digest_sha256: dg("0"),
    ...overrides,
  };
}

function request(request_id: string, delivered_record_ids: string[]): unknown {
  return { request_id, delivered_record_ids };
}

function selectInput(overrides: Record<string, unknown> = {}): unknown {
  return freeze({
    session_id: "session-a",
    memory_identity: "mem-a",
    pass_idempotency_key: PASS_KEY,
    stored_requests: [],
    candidate_records: [],
    ...overrides,
  });
}

function select(input: unknown): ReturnType<typeof selectForgottenPermanentFactsV1> {
  return selectForgottenPermanentFactsV1(input, clockAt(CLOCK_ISO));
}

function expectRefusal(
  result: { readonly ok: boolean; readonly refusal?: { readonly code: string; readonly path: string } },
  code: string,
  path: string,
): void {
  expect(result.ok).toBe(false);
  if (result.ok === false) {
    expect(result.refusal!.code).toBe(code);
    expect(result.refusal!.path).toBe(path);
  }
}

describe("dreaming promotion and D23 recall", () => {
  it("selectForgottenPermanentFactsV1 marks only accepted_current permanent records absent from the last 8 deliveries of the session, recomputed from the stored requests", () => {
    expect(FORGOTTEN_DELIVERY_WINDOW_V1).toBe(8);
    const delivered = ["rec-seen", "rec-draft", "rec-tomb", "rec-exp", "rec-end"];
    const stored_requests = [
      request("req-1", ["rec-seen"]),
      request("req-2", []),
      request("req-3", []),
      request("req-4", []),
      request("req-5", ["rec-draft"]),
      request("req-6", ["rec-tomb"]),
      request("req-7", ["rec-exp", "rec-end"]),
      request("req-8", []),
    ];
    const result = select(selectInput({
      stored_requests,
      candidate_records: [
        record({ record_id: "rec-new", source_digest_sha256: dg("1") }),
        record({ record_id: "rec-seen" }),
        record({ record_id: "rec-draft", state: "pending" }),
        record({ record_id: "rec-tomb", state: "tombstoned" }),
        record({ record_id: "rec-exp", retention_expires_at: "2026-11-19T02:00:00.000Z" }),
        record({ record_id: "rec-end", valid_time_t_end: "2026-11-19T02:00:00.000Z" }),
        // One candidate per predicate clause, absent from the window and
        // excluded by exactly that clause, so no single clause can be dropped
        // without this case failing (M2, mutants H/H2).
        record({ record_id: "rec-state-only", state: "pending" }),
        record({ record_id: "rec-exp-only",
          retention_expires_at: "2026-11-19T02:00:00.000Z" }),
        record({ record_id: "rec-end-only",
          valid_time_t_end: "2026-11-19T02:00:00.000Z" }),
      ],
    }));
    expect(result.ok).toBe(true);
    if (result.ok !== true) return;
    expect(result.value).toEqual({
      withheld: false,
      window_size: 8,
      marks: [
        {
          schema_version: 1,
          record_id: "rec-new",
          pass_idempotency_key: PASS_KEY,
          source_digest_sha256: dg("1"),
          created_at: CLOCK_ISO,
          authored_by: "dreaming",
          disclosure: "ref",
        },
      ],
    });
    const windowed = select(selectInput({
      stored_requests: [
        request("req-1", ["rec-old-only"]),
        request("req-2", ["rec-old-only"]),
        request("req-3", ["rec-edge"]),
        request("req-4", []),
        request("req-5", []),
        request("req-6", []),
        request("req-7", []),
        request("req-8", []),
        request("req-9", []),
        request("req-10", []),
      ],
      candidate_records: [
        record({ record_id: "rec-old-only" }),
        record({ record_id: "rec-edge" }),
        record({ record_id: "rec-fresh" }),
      ],
    }));
    expect(windowed.ok).toBe(true);
    if (windowed.ok !== true) return;
    expect(windowed.value.marks.map((mark) => mark.record_id)).toEqual(
      ["rec-old-only", "rec-fresh"]);
  });

  it("a mark carries no class weight and no projectedContextTrigger, uses Sha256Digest, is a reference without the content act, is withheld without a memory identity, and goes at once on tombstone or withdraw", () => {
    const shaped = select(selectInput({
      stored_requests: [request("req-1", [])],
      candidate_records: [record({ record_id: "rec-a", source_digest_sha256: dg("7") })],
    }));
    expect(shaped.ok).toBe(true);
    if (shaped.ok !== true) return;
    expect(shaped.value.marks).toHaveLength(1);
    // Exact wire shape: a reference without the content act — no class
    // weight, no projectedContextTrigger, no summary (D6=refs).
    expect(Object.keys(shaped.value.marks[0]!).sort()).toEqual([
      "authored_by",
      "created_at",
      "disclosure",
      "pass_idempotency_key",
      "record_id",
      "schema_version",
      "source_digest_sha256",
    ]);
    expect(shaped.value.marks[0]).toEqual({
      schema_version: 1,
      record_id: "rec-a",
      pass_idempotency_key: PASS_KEY,
      source_digest_sha256: dg("7"),
      created_at: CLOCK_ISO,
      authored_by: "dreaming",
      disclosure: "ref",
    });
    const withheld = select(selectInput({
      memory_identity: null,
      stored_requests: [request("req-1", [])],
      candidate_records: [record({ record_id: "rec-a" })],
    }));
    expect(withheld.ok).toBe(true);
    if (withheld.ok !== true) return;
    expect(withheld.value).toEqual({ withheld: true, window_size: 8, marks: [] });
    const live = select(selectInput({
      stored_requests: [request("req-1", [])],
      candidate_records: [
        record({ record_id: "rec-keep" }),
        record({ record_id: "rec-tomb" }),
        record({ record_id: "rec-drop" }),
      ],
    }));
    expect(live.ok).toBe(true);
    if (live.ok !== true) return;
    expect(live.value.marks.map((mark) => mark.record_id)).toEqual(
      ["rec-keep", "rec-tomb", "rec-drop"]);
    const pruned = invalidateRecalledMarksV1(freeze({
      marks: JSON.parse(JSON.stringify(live.value.marks)),
      record_states: [
        { record_id: "rec-keep", state: "accepted_current" },
        { record_id: "rec-tomb", state: "tombstoned" },
        { record_id: "rec-drop", state: "withdrawn" },
      ],
    }));
    expect(pruned.ok).toBe(true);
    if (pruned.ok !== true) return;
    expect(pruned.value.surviving.map((mark) => mark.record_id)).toEqual(["rec-keep"]);
    // A mark with no state row is dropped: only an explicit
    // accepted_current row keeps a mark (N3).
    const orphan = invalidateRecalledMarksV1(freeze({
      marks: JSON.parse(JSON.stringify(live.value.marks.slice(0, 1))),
      record_states: [{ record_id: "rec-other", state: "accepted_current" }],
    }));
    expect(orphan.ok).toBe(true);
    if (orphan.ok !== true) return;
    expect(orphan.value.surviving).toEqual([]);
    // Duplicate ids are refused fail-closed in every list (N3).
    expectRefusal(select(selectInput({
      stored_requests: [request("req-1", [])],
      candidate_records: [record({ record_id: "rec-a" }), record({ record_id: "rec-a" })],
    })), "DREAMING_INVALID_SCHEMA",
    "forgotten.candidate_records[1].record_id");
    expectRefusal(invalidateRecalledMarksV1(freeze({
      marks: [
        { schema_version: 1, record_id: "rec-a", pass_idempotency_key: PASS_KEY,
          source_digest_sha256: dg("0"), created_at: CLOCK_ISO,
          authored_by: "dreaming", disclosure: "ref" },
        { schema_version: 1, record_id: "rec-a", pass_idempotency_key: PASS_KEY,
          source_digest_sha256: dg("0"), created_at: CLOCK_ISO,
          authored_by: "dreaming", disclosure: "ref" },
      ],
      record_states: [{ record_id: "rec-a", state: "accepted_current" }],
    })), "DREAMING_INVALID_SCHEMA", "invalidate.marks[1].record_id");
    expectRefusal(invalidateRecalledMarksV1(freeze({
      marks: [
        { schema_version: 1, record_id: "rec-a", pass_idempotency_key: PASS_KEY,
          source_digest_sha256: dg("0"), created_at: CLOCK_ISO,
          authored_by: "dreaming", disclosure: "ref" },
      ],
      record_states: [
        { record_id: "rec-a", state: "tombstoned" },
        { record_id: "rec-a", state: "accepted_current" },
      ],
    })), "DREAMING_INVALID_SCHEMA", "invalidate.record_states[1].record_id");
    // An impossible mark instant is refused instead of admitted (N1).
    expectRefusal(invalidateRecalledMarksV1(freeze({
      marks: [
        { schema_version: 1, record_id: "rec-a", pass_idempotency_key: PASS_KEY,
          source_digest_sha256: dg("0"), created_at: "2026-99-99T99:99:99.999Z",
          authored_by: "dreaming", disclosure: "ref" },
      ],
      record_states: [{ record_id: "rec-a", state: "accepted_current" }],
    })), "DREAMING_INVALID_SCHEMA", "invalidate.marks[0].created_at");
  });

  it("refuses open schemas and never throws past the entry", () => {
    expectRefusal(
      select(selectInput({ stored_requests: [], candidate_records: [],
        extra_key: 1 } as unknown as Record<string, unknown>)),
      "DREAMING_INVALID_SCHEMA", "forgotten.extra_key");
    const revoked: { proxy: unknown; revoke: () => void } =
      Proxy.revocable({ session_id: "s" }, {}) as unknown as { proxy: unknown; revoke: () => void };
    revoked.revoke();
    let threw = false;
    let outcome: unknown;
    try {
      outcome = selectForgottenPermanentFactsV1(revoked.proxy, clockAt(CLOCK_ISO));
    } catch { threw = true; }
    expect(threw).toBe(false);
    expect((outcome as { readonly ok: boolean }).ok).toBe(false);
  });

  describe("an overwrite of a Track-controlled record is refused, eligibility is read from the Track template with no list of Track types, a self-promotion fails closed, a rejected proposal is never repaired and stays blocked by its extinction marker, and a template evolution request names Track as sole accepting authority", () => {
  it("refuses any overwrite of a Track-controlled record", () => {
    const blocked = verifyPromotionOverwriteGuardV1(freeze({
      record: { record_id: "rec-t", track_controlled: true },
      proposal: { proposal_id: "prop-1" },
    }));
    expectRefusal(blocked, "TRACK_CONTROLLED_IMMUTABLE", "record.track_controlled");
    const clear = verifyPromotionOverwriteGuardV1(freeze({
      record: { record_id: "rec-f", track_controlled: false },
      proposal: { proposal_id: "prop-1" },
    }));
    expect(clear.ok).toBe(true);
    if (clear.ok !== true) return;
    expect(clear.value).toEqual({ record_id: "rec-f", proposal_id: "prop-1" });
  });

  it("reads promotion eligibility from the Track template with no kind list", () => {
    // Arbitrary kinds prove the dynamic read behaviorally: any listed kind
    // clears and any unlisted kind fails, so no hardcoded list can exist (N5).
    const eligible = verifyPromotionEligibilityV1(freeze({
      track_template_ref: {
        template_id: "tmpl-a",
        template_version: "1.0.0",
        promotion_eligible_kinds: ["zz-alpha-kind"],
      },
      proposal_kind: "zz-alpha-kind",
    }));
    expect(eligible.ok).toBe(true);
    if (eligible.ok !== true) return;
    // The admission binds the exact template version that was checked (N5).
    expect(eligible.value).toEqual({
      template_id: "tmpl-a",
      template_version: "1.0.0",
      proposal_kind: "zz-alpha-kind",
      eligible: true,
    });
    const refused = verifyPromotionEligibilityV1(freeze({
      track_template_ref: {
        template_id: "tmpl-a",
        template_version: "1.0.0",
        promotion_eligible_kinds: ["zz-alpha-kind"],
      },
      proposal_kind: "zz-beta-kind",
    }));
    expectRefusal(refused, "DREAMING_INVALID_SCHEMA", "proposal_kind");
  });

  it("fails self-promotion closed", () => {
    const foreign = verifyPromotionAuthorshipV1(freeze({
      proposal_author_subject: "nhi:someone-else",
      reviewer_subject: "nhi:reviewer-a",
    }));
    expectRefusal(foreign, "DREAMING_INVALID_SCHEMA",
      "authorship.proposal_author_subject");
    // A caller-supplied service subject is refused outright: the forged pair
    // below was admitted before the service principal was pinned (M3).
    const forged = verifyPromotionAuthorshipV1(freeze({
      proposal_author_subject: "nhi:attacker",
      reviewer_subject: "nhi:reviewer-a",
      dreaming_service_subject: "nhi:attacker",
    }));
    expectRefusal(forged, "DREAMING_INVALID_SCHEMA",
      "authorship.dreaming_service_subject");
    const self = verifyPromotionAuthorshipV1(freeze({
      proposal_author_subject: "nhi:dreaming-service:v1",
      reviewer_subject: "nhi:dreaming-service:v1",
    }));
    expectRefusal(self, "DREAMING_INVALID_SCHEMA", "reviewer_subject");
    const thirdParty = verifyPromotionAuthorshipV1(freeze({
      proposal_author_subject: "nhi:dreaming-service:v1",
      reviewer_subject: "nhi:reviewer-a",
    }));
    expect(thirdParty.ok).toBe(true);
    if (thirdParty.ok !== true) return;
    expect(thirdParty.value).toEqual({
      proposal_author_subject: "nhi:dreaming-service:v1",
      reviewer_subject: "nhi:reviewer-a",
    });
  });

  it("never repairs a refused proposal while its extinction marker stands", () => {
    const tuple = {
      target_domain: "track",
      canonical_subject_key: "subj-1",
      sorted_citation_digests: [dg("a"), dg("b")],
      track_template_version: "1.0.0",
    };
    const digest = computePromotionExtinctionDigestV1(freeze({ ...tuple }));
    expect(digest.ok).toBe(true);
    if (digest.ok !== true) return;
    // Literal pin: the domain string is part of the digest, so a domain
    // mutant no longer survives (M1, mutant C).
    expect(digest.value.extinction_marker_digest).toBe(
      "sha256:421e068d99aa4684043114742ee69f4b076593a57b5c0242a831aa9a13ed9c27");
    // Independent recomputation through node:crypto plus the shared JCS codec.
    const expected = `sha256:${createHash("sha256")
      .update("engram-memory/dreaming-promotion-extinction/v1\0", "utf8")
      .update(canonicalizeJcs({ ...tuple }), "utf8")
      .digest("hex")}`;
    expect(digest.value.extinction_marker_digest).toBe(expected);
    const again = computePromotionExtinctionDigestV1(freeze({ ...tuple }));
    expect(again).toEqual(digest);
    const clear = verifyPromotionResubmissionV1(freeze({
      ...tuple,
      extinction_marker_digests: [],
    }));
    expect(clear).toEqual({ ok: true, value: { clear: true } });
    // A reworded proposal carries the same tuple, so it stays blocked: the
    // marker no longer depends on the proposal wording (M1).
    const blocked = verifyPromotionResubmissionV1(freeze({
      ...tuple,
      extinction_marker_digests: [digest.value.extinction_marker_digest],
    }));
    expect(blocked.ok).toBe(false);
    if (blocked.ok === false) {
      expect(blocked.refusal.code).toBe("DREAMING_INVALID_SCHEMA");
      expect(blocked.refusal.path).toBe("resubmission.canonical_subject_key");
      expect(blocked.refusal.reason).toBe("refused_proposal_extinct");
    }
    const stillBlocked = verifyPromotionResubmissionV1(freeze({
      ...tuple,
      extinction_marker_digests: [digest.value.extinction_marker_digest],
    }));
    expect(stillBlocked.ok).toBe(false);
    // A newly verified primary citation releases the resubmission.
    const releasedByCitation = verifyPromotionResubmissionV1(freeze({
      ...tuple,
      sorted_citation_digests: [dg("a"), dg("b"), dg("c")],
      extinction_marker_digests: [digest.value.extinction_marker_digest],
    }));
    expect(releasedByCitation).toEqual({ ok: true, value: { clear: true } });
    // A newly registered template version releases it as well.
    const releasedByVersion = verifyPromotionResubmissionV1(freeze({
      ...tuple,
      track_template_version: "1.1.0",
      extinction_marker_digests: [digest.value.extinction_marker_digest],
    }));
    expect(releasedByVersion).toEqual({ ok: true, value: { clear: true } });
    // Unsorted citations are refused instead of hashed.
    const unsorted = computePromotionExtinctionDigestV1(freeze({
      ...tuple,
      sorted_citation_digests: [dg("b"), dg("a")],
    }));
    expectRefusal(unsorted, "DREAMING_INVALID_SCHEMA",
      "extinction.sorted_citation_digests[1]");
  });

  it("names Track as the sole accepting authority of a template evolution", () => {
    const valid = {
      schema_version: 1,
      request_id: "req-tmpl-1",
      tenant_id: "tenant-a",
      workspace_id: "workspace-a",
      proposal_author_subject: "nhi:dreaming-service:v1",
      idempotency_key: "tmpl:req:1",
      pass_idempotency_key: PASS_KEY,
      calibration_receipt_digest: dg("3"),
      sole_accepting_authority: "track",
      proposed_change_kind: "tighten_invariant",
      proposed_delta_summary: "tighten the invariant",
      cited_evidence_digests: [dg("4")],
      requested_at: CLOCK_ISO,
      status: "requested",
      request_digest: dg("5"),
    };
    const admitted = verifyTrackTemplateEvolutionRequestV1(freeze({ ...valid }));
    expect(admitted.ok).toBe(true);
    const foreign = verifyTrackTemplateEvolutionRequestV1(freeze({
      ...valid, sole_accepting_authority: "control",
    }));
    expectRefusal(foreign, "DREAMING_INVALID_SCHEMA", "sole_accepting_authority");
    if (foreign.ok === false) {
      expect(foreign.refusal.reason).toBe("template_authority_not_track");
    }
    const forgedAuthor = verifyTrackTemplateEvolutionRequestV1(freeze({
      ...valid, proposal_author_subject: "nhi:attacker",
    }));
    expectRefusal(forgedAuthor, "DREAMING_INVALID_SCHEMA",
      "template.proposal_author_subject");
    const missingPrereq = verifyTrackTemplateEvolutionRequestV1(freeze({
      ...valid, proposed_change_kind: "requires_new_metamodel_construct",
    }));
    expectRefusal(missingPrereq, "DREAMING_INVALID_SCHEMA",
      "template.prerequisite_metamodel_proposal_id");
    if (missingPrereq.ok === false) {
      expect(missingPrereq.refusal.reason).toBe("missing_metamodel_prerequisite");
    }
    const strayPrereq = verifyTrackTemplateEvolutionRequestV1(freeze({
      ...valid, prerequisite_metamodel_proposal_id: "meta-1",
    }));
    expectRefusal(strayPrereq, "DREAMING_INVALID_SCHEMA",
      "template.prerequisite_metamodel_proposal_id");
    if (strayPrereq.ok === false) {
      expect(strayPrereq.refusal.reason).toBe("unexpected_metamodel_prerequisite");
    }
    const badLineage = verifyTrackTemplateEvolutionRequestV1(freeze({
      ...valid,
      base_track_template: {
        lineage: "h2a",
        templateId: "tmpl-a",
        templateVersion: "1.0.0",
        templateDigestSha256: dg("6"),
      },
    }));
    expectRefusal(badLineage, "DREAMING_INVALID_SCHEMA",
      "template.base_track_template.lineage");
    const badStatus = verifyTrackTemplateEvolutionRequestV1(freeze({
      ...valid, status: "approved",
    }));
    expectRefusal(badStatus, "DREAMING_INVALID_SCHEMA", "template.status");
    const badKind = verifyTrackTemplateEvolutionRequestV1(freeze({
      ...valid, proposed_change_kind: "bogus-kind",
    }));
    expectRefusal(badKind, "DREAMING_INVALID_SCHEMA",
      "template.proposed_change_kind");
    const noTenant = verifyTrackTemplateEvolutionRequestV1(freeze({
      ...valid, tenant_id: "",
    }));
    expectRefusal(noTenant, "DREAMING_INVALID_SCHEMA", "template.tenant_id");
    // The request's own idempotency key keeps the non-blank discipline (N2).
    const blankIdem = verifyTrackTemplateEvolutionRequestV1(freeze({
      ...valid, idempotency_key: "   ",
    }));
    expectRefusal(blankIdem, "DREAMING_INVALID_SCHEMA", "template.idempotency_key");
  });
  });

  it("refuses a malformed permanent-validity bound", () => {
    const result = select(selectInput({
      stored_requests: [request("req-1", [])],
      candidate_records: [record({ record_id: "rec-x", retention_expires_at: "not-a-date" })],
    }));
    expect(result.ok).toBe(false);
    if (result.ok === false) {
      expect(result.refusal.code).toBe("DREAMING_INVALID_SCHEMA");
      expect(result.refusal.path).toBe(
        "forgotten.candidate_records[0].retention_expires_at");
    }
    // An impossible instant passes the shape regex but fails the
    // round-trip, so it is refused instead of admitted (N1).
    expectRefusal(select(selectInput({
      stored_requests: [request("req-1", [])],
      candidate_records: [record({ record_id: "rec-y",
        retention_expires_at: "2026-02-30T02:00:00.000Z" })],
    })), "DREAMING_INVALID_SCHEMA",
    "forgotten.candidate_records[0].retention_expires_at");
  });

  describe("dreaming promotion router", () => {
    const routeTuple = {
      target_domain: "track",
      canonical_subject_key: "subj-route",
      sorted_citation_digests: [dg("a")],
      track_template_version: "1.0.0",
    };
    const overwriteCheck = (track_controlled = false): unknown => ({
      record: { record_id: "rec-route", track_controlled },
      proposal: { proposal_id: "prop-route" },
    });
    const eligibilityCheck = (kind = "zz-route-kind"): unknown => ({
      track_template_ref: {
        template_id: "tmpl-route",
        template_version: "2.0.0",
        promotion_eligible_kinds: [kind],
      },
      proposal_kind: kind,
    });
    const authorshipCheck = (author = "nhi:dreaming-service:v1"): unknown => ({
      proposal_author_subject: author,
      reviewer_subject: "nhi:reviewer-a",
    });
    const resubmissionCheck = (tuple = routeTuple): unknown => ({
      ...tuple,
      extinction_marker_digests: [],
    });
    const templateCheck = (): unknown => ({
      schema_version: 1,
      request_id: "req-route",
      tenant_id: "tenant-route",
      workspace_id: "workspace-route",
      proposal_author_subject: "nhi:dreaming-service:v1",
      idempotency_key: "tmpl:req:route",
      pass_idempotency_key: PASS_KEY,
      calibration_receipt_digest: dg("3"),
      sole_accepting_authority: "track",
      proposed_change_kind: "tighten_invariant",
      proposed_delta_summary: "tighten the invariant",
      cited_evidence_digests: [dg("4")],
      requested_at: CLOCK_ISO,
      status: "requested",
      request_digest: dg("5"),
    });

    it("routes the permanent-lesson path through the overwrite and authorship gates", () => {
      const clear = routeDreamingPromotionV1(freeze({
        candidate_kind: "permanent-lesson",
        checks: { overwrite: overwriteCheck(), authorship: authorshipCheck() },
      }));
      expect(clear).toEqual({
        ok: true, value: { candidate_kind: "permanent-lesson" },
      });
      // Path 1 runs the D1 authorship gate: a non-service author is refused (M4).
      const forged = routeDreamingPromotionV1(freeze({
        candidate_kind: "permanent-lesson",
        checks: { overwrite: overwriteCheck(), authorship: authorshipCheck("nhi:attacker") },
      }));
      expect(forged.ok).toBe(false);
      if (forged.ok === false) {
        expect(forged.refusal.code).toBe("DREAMING_INVALID_SCHEMA");
        expect(forged.refusal.path).toBe("authorship.proposal_author_subject");
      }
    });

    it("routes the track-proposal path through overwrite, eligibility, authorship and resubmission in order", () => {
      const clear = routeDreamingPromotionV1(freeze({
        candidate_kind: "track-proposal",
        checks: {
          overwrite: overwriteCheck(),
          eligibility: eligibilityCheck(),
          authorship: authorshipCheck(),
          resubmission: resubmissionCheck(),
        },
      }));
      expect(clear).toEqual({
        ok: true, value: { candidate_kind: "track-proposal" },
      });
    });

    it("routes the track-template-evolution path through the template request verifier", () => {
      const clear = routeDreamingPromotionV1(freeze({
        candidate_kind: "track-template-evolution",
        checks: { template_request: templateCheck() },
      }));
      expect(clear).toEqual({
        ok: true, value: { candidate_kind: "track-template-evolution" },
      });
    });

    it("routes the spec-or-harness-amendment path through authorship and resubmission", () => {
      const clear = routeDreamingPromotionV1(freeze({
        candidate_kind: "spec-or-harness-amendment",
        checks: {
          authorship: authorshipCheck(),
          resubmission: resubmissionCheck(),
        },
      }));
      expect(clear).toEqual({
        ok: true, value: { candidate_kind: "spec-or-harness-amendment" },
      });
    });

    it("refuses a missing check for the routed kind", () => {
      const missing = routeDreamingPromotionV1(freeze({
        candidate_kind: "track-proposal",
        checks: {
          overwrite: overwriteCheck(),
          authorship: authorshipCheck(),
          resubmission: resubmissionCheck(),
        },
      }));
      expect(missing.ok).toBe(false);
      if (missing.ok === false) {
        expect(missing.refusal.code).toBe("DREAMING_INVALID_SCHEMA");
        expect(missing.refusal.path).toBe("route.checks.eligibility");
      }
    });

    it("reports the first refusal in path order", () => {
      const first = routeDreamingPromotionV1(freeze({
        candidate_kind: "track-proposal",
        checks: {
          overwrite: overwriteCheck(true),
          eligibility: eligibilityCheck("zz-unlisted"),
          authorship: authorshipCheck("nhi:attacker"),
          resubmission: resubmissionCheck(),
        },
      }));
      expect(first.ok).toBe(false);
      if (first.ok === false) {
        expect(first.refusal.code).toBe("TRACK_CONTROLLED_IMMUTABLE");
        expect(first.refusal.path).toBe("record.track_controlled");
      }
    });

    it("never throws past the route entry on revoked, getter or symbol inputs", () => {
      const revoked = Proxy.revocable(
        { candidate_kind: "track-proposal", checks: {} }, {},
      );
      revoked.revoke();
      let threw = false;
      let revokedOutcome: unknown;
      try {
        revokedOutcome = routeDreamingPromotionV1(revoked.proxy);
      } catch {
        threw = true;
      }
      expect(threw).toBe(false);
      expect((revokedOutcome as { readonly ok: boolean }).ok).toBe(false);
      // A counting getter is never invoked: the router snapshots through
      // descriptors and refuses non-data properties instead of reading
      // them twice (B1, probe P9).
      let reads = 0;
      const getterInput: Record<string, unknown> = {};
      Object.defineProperty(getterInput, "candidate_kind", {
        enumerable: true,
        configurable: true,
        get() {
          reads += 1;
          return "track-proposal";
        },
      });
      Object.defineProperty(getterInput, "checks", {
        enumerable: true,
        configurable: true,
        value: {
          overwrite: overwriteCheck(),
          eligibility: eligibilityCheck(),
          authorship: authorshipCheck(),
          resubmission: resubmissionCheck(),
        },
      });
      expect(routeDreamingPromotionV1(getterInput).ok).toBe(false);
      expect(reads).toBe(0);
      // A counting proxy sees zero property gets: every input is read once
      // through its descriptor (B1).
      let gets = 0;
      const proxied = new Proxy({
        candidate_kind: "track-proposal",
        checks: {
          overwrite: overwriteCheck(),
          eligibility: eligibilityCheck(),
          authorship: authorshipCheck(),
          resubmission: resubmissionCheck(),
        },
      }, {
        get(target, property, receiver) {
          gets += 1;
          return Reflect.get(target, property, receiver);
        },
      });
      expect(routeDreamingPromotionV1(proxied)).toEqual({
        ok: true, value: { candidate_kind: "track-proposal" },
      });
      expect(gets).toBe(0);
      // Symbol keys are refused instead of silently ignored (B1, probe P2c).
      const symbolOutcome = routeDreamingPromotionV1({
        candidate_kind: "permanent-lesson",
        checks: { overwrite: overwriteCheck(), authorship: authorshipCheck() },
        [Symbol("route-x")]: 1,
      });
      expect(symbolOutcome.ok).toBe(false);
      if (symbolOutcome.ok === false) {
        expect(symbolOutcome.refusal.code).toBe("DREAMING_INVALID_SCHEMA");
      }
    });

    it("pins the L0 and product literals to each other", () => {
      // The product boundary re-lists the L0 literals: any drift breaks the
      // runtime verifier calls, so the suite pins them pairwise (N4).
      expect(DREAMING_SERVICE_NHI_ID).toBe(DREAMING_SERVICE_NHI_ID_V1);
      expect([...TEMPLATE_EVOLUTION_CHANGE_KINDS_V1]).toEqual(
        [...TEMPLATE_CHANGE_KINDS_V1]);
      expect([...PROMOTION_CANDIDATE_KINDS_V1]).toEqual([
        "permanent-lesson",
        "track-proposal",
        "track-template-evolution",
        "spec-or-harness-amendment",
      ]);
    });
  });
});
