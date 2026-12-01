import {
  assertClosedKeys,
  enterDreaming,
  isPlainDreamingRecord,
  parseCursorBigInt,
  parseDigest,
  parseInstantMs,
  parseIntInRange,
  parseNonBlankId,
  readClockInstantOnce,
  readRootRecordOnce,
  refuseDreaming,
  sha256JcsHex,
  verifyDreamingSchedulePolicyV1,
  verifyGraphSyncBarrierReceiptV1,
  DREAMING_PASS_EXECUTION_TRIGGER_KINDS_V1,
  REMOTE_DREAMING_TRIGGER_KINDS_V1,
  type AdmittedArtifactIdempotencyKeyV1,
  type AdmittedClockInstantV1,
  type AdmittedPassIdempotencyKeyV1,
  type AdmittedRefusalExtinctionDigestV1,
  type AdmittedSchedulePolicyV1,
  type AdmittedSyncBarrierV1,
  type DreamingResultV1,
  type PlainDreamingRecord,
  type PlainDreamingValue,
  type ReadDreamingRecord,
} from "./dreaming-contracts.js";
import type { Digest, IdempotencyKey } from "./contracts/index.js";

const PASS_INPUT_KEYS = new Set([
  "plane",
  "tenant_id",
  "workspace_scope_digest",
  "trigger",
  "canonical_window_id",
  "from_journal_cursor",
  "through_journal_cursor",
  "policy_digest",
]);
const PASS_INPUT_REQUIRED = [...PASS_INPUT_KEYS];

const ARTIFACT_INPUT_KEYS = new Set([
  "pass_idempotency_key",
  "artifact_kind",
  "canonical_subject_key",
  "sorted_citation_digests",
]);
const ARTIFACT_INPUT_REQUIRED = [...ARTIFACT_INPUT_KEYS];

const EXTINCTION_INPUT_KEYS = new Set([
  "target_domain",
  "canonical_subject_key",
  "sorted_citation_digests",
  "track_template_version",
]);
const EXTINCTION_INPUT_REQUIRED = [...EXTINCTION_INPUT_KEYS];

const JITTER_INPUT_KEYS = new Set([
  "tenant_id",
  "workspace_scope_key",
  "trigger",
  "max_schedule_jitter_ms",
]);
const JITTER_INPUT_REQUIRED = [...JITTER_INPUT_KEYS];

const ARTIFACT_KINDS = new Set([
  "recall-boost",
  "shadow-draft",
  "typed-proposal",
  "template-evolution-request",
  "cross-repo-harness-audit",
  "repo-overlay-proposal",
  "spec-amendment",
]);

function parsePlane(
  value: PlainDreamingValue,
  path: string,
): "embedded-local" | "external-host" {
  if (value !== "embedded-local" && value !== "external-host") {
    refuseDreaming("DREAMING_PLANE_TRIGGER_MISMATCH", path, `${path} must be a dreaming plane`);
  }
  return value;
}

function parsePassTrigger(value: PlainDreamingValue, path: string): string {
  if (
    typeof value !== "string" ||
    !(DREAMING_PASS_EXECUTION_TRIGGER_KINDS_V1 as readonly string[]).includes(value)
  ) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", path, `${path} must be a pass trigger`);
  }
  return value as string;
}

function parseRemoteTrigger(value: PlainDreamingValue, path: string): string {
  if (
    typeof value !== "string" ||
    !(REMOTE_DREAMING_TRIGGER_KINDS_V1 as readonly string[]).includes(value)
  ) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", path, `${path} must be a remote trigger`);
  }
  return value as string;
}

function parseIdempotencyKey(value: PlainDreamingValue, path: string): IdempotencyKey {
  if (typeof value !== "string" || !value.startsWith("idem:dream")) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", path, `${path} must be an idempotency key`);
  }
  return value as IdempotencyKey;
}

function parseSortedDigests(value: PlainDreamingValue, path: string): readonly Digest[] {
  if (!Array.isArray(value)) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", path, `${path} must be a digest list`);
  }
  const out: Digest[] = [];
  for (let i = 0; i < (value as readonly unknown[]).length; i += 1) {
    out.push(parseDigest((value as readonly PlainDreamingValue[])[i]!, `${path}[${i}]`));
  }
  for (let i = 1; i < out.length; i += 1) {
    if (out[i - 1]! >= out[i]!) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", `${path}[${i}]`, `${path} must be sorted`);
    }
  }
  return Object.freeze(out);
}
