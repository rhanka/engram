// Sector reference-standard engine, lot N2: acceptance of a core element, six conditions (r3 §3, r4 §3).

import { checkProvenance, guarded, inList, isRecord, isText, ownFields, type LineageRow, type ProvenanceCode, type ProvenanceRecord, type SourceRef } from "./provenance.js";
import { eligible, isCleanSession, type ExposureCode, type ExposureLedger, type SessionManifest } from "./exposure.js";

export const RECALL_FORMAT = "engram.refstd-recall-disposition/1";
export const RECALL_DECISIONS = Object.freeze(["accept", "accept-with-conditions", "refuse", "not-applicable"] as const);
export const ACCEPTANCE_CONDITIONS = Object.freeze([1, 2, 3, 4, 5, 6] as const);
export const ACCEPTANCE_CODES = Object.freeze([
  "refstd-acceptance-invalid",
  "refstd-acceptance-isolation",
  "refstd-acceptance-review-missing",
  "refstd-acceptance-review-incomplete",
  "refstd-acceptance-similarity-unexplained",
  "refstd-acceptance-ratification-missing",
  "refstd-acceptance-ratification-stale",
  "refstd-acceptance-disposition-missing",
  "refstd-acceptance-disposition-invalid",
  "refstd-acceptance-disposition-stale",
  "refstd-acceptance-disposition-refused",
  "refstd-acceptance-disposition-condition-unmet",
] as const);

export type RecallDecision = (typeof RECALL_DECISIONS)[number];
export type AcceptanceCode = (typeof ACCEPTANCE_CODES)[number] | ProvenanceCode | ExposureCode;

export interface ReviewConfirmation { readonly ledgerId: string; readonly follows: boolean }
export interface AcceptanceReview {
  readonly reviewer: string; readonly readOnlyCitedPassages: boolean;
  readonly confirmations: readonly ReviewConfirmation[]; readonly session?: SessionManifest;
}
export interface SimilarityMatch { readonly explained: boolean }
export interface Ratification { readonly lotDigest: string; readonly owner: string }
export interface RecallCondition { readonly condition: string; readonly evidenceDigest: string }
export interface RecallDisposition {
  readonly format: string; readonly lotDigest: string; readonly models: readonly { readonly model: string; readonly version: string }[];
  readonly trainingIndependence: string; readonly counselDigest: string; readonly decision: RecallDecision;
  readonly conditions?: readonly RecallCondition[]; readonly sessionManifests?: readonly string[];
}
export interface AcceptanceInput {
  readonly lotDigest: string; readonly provenance: ProvenanceRecord; readonly lineages: readonly LineageRow[];
  readonly sourceLedger: readonly SourceRef[]; readonly sector: string; readonly exposure: ExposureLedger;
  readonly session?: SessionManifest; readonly review?: AcceptanceReview; readonly similarity?: readonly SimilarityMatch[];
  readonly ratification?: Ratification; readonly disposition?: RecallDisposition;
}
export interface AcceptanceOk { readonly status: "ok"; readonly element: string; readonly conditions: readonly number[] }
export interface AcceptanceRefused { readonly status: "refused"; readonly code: AcceptanceCode; readonly condition: number; readonly message: string }
export type AcceptanceResult = AcceptanceOk | AcceptanceRefused;

const CONFIRMATION_FIELDS = new Set(["ledgerId", "follows"]);
const isHex64 = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{64}$/.test(v);
const refuse = (code: AcceptanceCode, condition: number, message: string): AcceptanceRefused => Object.freeze({ status: "refused", code, condition, message });

function dispositionFault(disposition: unknown, lotDigest: string): AcceptanceRefused | null {
  const bad = (code: AcceptanceCode, message: string): AcceptanceRefused => refuse(code, 6, message);
  if (!isRecord(disposition)) return bad("refstd-acceptance-disposition-missing", "the lot has no recall disposition");
  if (disposition.format !== RECALL_FORMAT) return bad("refstd-acceptance-disposition-invalid", `format is not ${RECALL_FORMAT}`);
  if (disposition.lotDigest !== lotDigest) return bad("refstd-acceptance-disposition-stale", "the disposition names another content digest");
  if (!isHex64(disposition.counselDigest)) return bad("refstd-acceptance-disposition-invalid", "counselDigest is not the sha256 of counsel's answer");
  if (disposition.trainingIndependence !== "unverifiable") return bad("refstd-acceptance-disposition-invalid", "training-independence stays unverifiable");
  if (!inList(RECALL_DECISIONS, disposition.decision)) return bad("refstd-acceptance-disposition-invalid", "the decision is unknown");
  if (!Array.isArray(disposition.models) || !disposition.models.every((m) => isRecord(m) && isText(m.model) && isText(m.version))) {
    return bad("refstd-acceptance-disposition-invalid", "each model that wrote, reworded or reviewed is named with its version");
  }
  const manifests = disposition.sessionManifests;
  if (manifests !== undefined && (!Array.isArray(manifests) || !manifests.every(isText))) {
    return bad("refstd-acceptance-disposition-invalid", "sessionManifests must be known text");
  }
  const noModel = disposition.decision === "not-applicable";
  if (noModel ? disposition.models.length > 0 || (manifests ?? []).length === 0 : disposition.models.length === 0) {
    return bad("refstd-acceptance-disposition-invalid", "a lot no model touched carries not-applicable, backed by its session manifests");
  }
  if (disposition.decision === "refuse") return bad("refstd-acceptance-disposition-refused", "the owner refused the lot");
  if (disposition.decision !== "accept-with-conditions") return null;
  const conditions = disposition.conditions;
  if (!Array.isArray(conditions) || conditions.length === 0) {
    return bad("refstd-acceptance-disposition-invalid", "accept-with-conditions names its conditions");
  }
  if (conditions.some((c) => !isRecord(c) || !isText(c.condition) || !isHex64(c.evidenceDigest))) {
    return bad("refstd-acceptance-disposition-condition-unmet", "a condition has no evidence digest");
  }
  return null;
}

/** Promotes a core element only when all six acceptance conditions hold (r3 §3, r4 §3). */
export function acceptCoreElement(input: AcceptanceInput): AcceptanceResult {
  return guarded<AcceptanceResult>(refuse("refstd-acceptance-invalid", 5, "the lot cannot be read"), () => {
    if (!isRecord(input) || !isHex64(input.lotDigest)) return refuse("refstd-acceptance-invalid", 5, "the lot is named by its content digest");
    const session = input.session;
    if (!isCleanSession(session)) return refuse("refstd-acceptance-isolation", 1, "the writing session is not isolated");
    if (!isText(input.sector)) return refuse("refstd-acceptance-invalid", 1, "the lot names the sector of its core element");
    const provenance = checkProvenance([input.provenance], { lineages: input.lineages, sourceLedger: input.sourceLedger });
    if (provenance.status === "refused") return refuse(provenance.code, 2, provenance.message);
    const record = input.provenance as ProvenanceRecord;
    if (record.kind !== "core-element") return refuse("refstd-acceptance-invalid", 2, "a bridge row is not a core element");
    if (record.authoredFrom !== session.session) {
      return refuse("refstd-acceptance-isolation", 1, "the provenance names a session other than the one presented");
    }
    const writer = eligible({ actor: record.authoredFrom, kind: "model-session", role: "core-writer", scope: input.sector, session }, input.exposure);
    if (writer.status === "refused") return refuse(writer.code, 1, writer.message);
    const review = input.review;
    if (!isRecord(review) || !isText(review.reviewer)) return refuse("refstd-acceptance-review-missing", 3, "no reviewer is recorded");
    if (review.readOnlyCitedPassages !== true) {
      return refuse("refstd-acceptance-review-incomplete", 3, "the reviewer did not read only the cited passages");
    }
    const reviewerSession = review.session as SessionManifest | undefined;
    const reviewer = eligible({
      actor: review.reviewer, kind: reviewerSession === undefined ? "human" : "model-session",
      role: "core-reviewer", scope: input.sector, session: reviewerSession,
    }, input.exposure);
    if (reviewer.status === "refused") return refuse(reviewer.code, 3, reviewer.message);
    const confirmations = Array.isArray(review.confirmations) ? review.confirmations : [];
    for (const citation of record.citations ?? []) {
      const confirmed = confirmations.some((c) => {
        const fields = ownFields(c, CONFIRMATION_FIELDS);
        return fields !== null && fields.ledgerId === citation.ledgerId && fields.follows === true;
      });
      if (!confirmed) return refuse("refstd-acceptance-review-incomplete", 3, `the reviewer does not confirm ${citation.ledgerId}`);
    }
    for (const match of Array.isArray(input.similarity) ? input.similarity : []) {
      if (!isRecord(match) || match.explained !== true) {
        return refuse("refstd-acceptance-similarity-unexplained", 4, "an L3 match is unexplained");
      }
    }
    const ratification = input.ratification;
    if (!isRecord(ratification) || !isText(ratification.owner)) {
      return refuse("refstd-acceptance-ratification-missing", 5, "the owner has not ratified the lot");
    }
    if (ratification.lotDigest !== input.lotDigest) {
      return refuse("refstd-acceptance-ratification-stale", 5, "the ratification names another content digest");
    }
    const fault = dispositionFault(input.disposition, input.lotDigest);
    if (fault !== null) return fault;
    return Object.freeze({ status: "ok", element: record.element, conditions: Object.freeze([...ACCEPTANCE_CONDITIONS]) });
  });
}
