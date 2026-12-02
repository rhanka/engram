import {
  assertClosedKeys,
  enterDreaming,
  isPlainDreamingRecord,
  parseDigest,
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
const INSTANT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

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
  if (typeof value !== "string" || !INSTANT_RE.test(value)
    || !Number.isSafeInteger(Date.parse(value))) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", path, `${path} must be null or an RFC 3339 UTC ms instant`);
  }
  return value as Instant;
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
    for (let i = 0; i < rawCandidates.length; i += 1) {
      const base = `forgotten.candidate_records[${i}]`;
      const raw = rawCandidates[i];
      if (!isPlainDreamingRecord(raw as PlainDreamingValue)) {
        refuseDreaming("DREAMING_INVALID_SCHEMA", base, `${base} must be a plain object`);
      }
      const cand = raw as PlainDreamingRecord;
      assertClosedKeys(cand, base, CANDIDATE_KEYS, CANDIDATE_REQUIRED);
      const recordId = parseNonBlankId(cand.record_id!, `${base}.record_id`);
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
