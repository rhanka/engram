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

export function computeDreamingPassIdempotencyKeyV1(
  input: unknown,
): DreamingResultV1<AdmittedPassIdempotencyKeyV1> {
  return enterDreaming("pass_key", () => {
    const rec = readRootRecordOnce(input, "pass_key");
    assertClosedKeys(rec, "pass_key", PASS_INPUT_KEYS, PASS_INPUT_REQUIRED);
    const body = {
      plane: parsePlane(rec.plane!, "pass_key.plane"),
      tenant_id: parseNonBlankId(rec.tenant_id!, "pass_key.tenant_id"),
      workspace_scope_digest: parseDigest(
        rec.workspace_scope_digest!,
        "pass_key.workspace_scope_digest",
      ),
      trigger: parsePassTrigger(rec.trigger!, "pass_key.trigger"),
      canonical_window_id: parseNonBlankId(
        rec.canonical_window_id!,
        "pass_key.canonical_window_id",
      ),
      from_journal_cursor: parseCursorBigInt(
        rec.from_journal_cursor!,
        "pass_key.from_journal_cursor",
      ).cursor,
      through_journal_cursor: parseCursorBigInt(
        rec.through_journal_cursor!,
        "pass_key.through_journal_cursor",
      ).cursor,
      policy_digest: parseDigest(rec.policy_digest!, "pass_key.policy_digest"),
    };
    const fromN = BigInt(body.from_journal_cursor);
    const throughN = BigInt(body.through_journal_cursor);
    if (fromN > throughN) {
      refuseDreaming(
        "DREAMING_CURSOR_REGRESSION",
        "pass_key.from_journal_cursor",
        "from cursor must not exceed through cursor",
      );
    }
    const hex = sha256JcsHex(body);
    return (`idem:dream:v1:${hex}` as AdmittedPassIdempotencyKeyV1);
  });
}

export function computeDreamingArtifactIdempotencyKeyV1(
  input: unknown,
): DreamingResultV1<AdmittedArtifactIdempotencyKeyV1> {
  return enterDreaming("artifact_key", () => {
    const rec = readRootRecordOnce(input, "artifact_key");
    assertClosedKeys(rec, "artifact_key", ARTIFACT_INPUT_KEYS, ARTIFACT_INPUT_REQUIRED);
    const body = {
      pass_idempotency_key: parseIdempotencyKey(
        rec.pass_idempotency_key!,
        "artifact_key.pass_idempotency_key",
      ),
      artifact_kind: (() => {
        const kind = rec.artifact_kind!;
        if (typeof kind !== "string" || !ARTIFACT_KINDS.has(kind)) {
          refuseDreaming(
            "DREAMING_INVALID_SCHEMA",
            "artifact_key.artifact_kind",
            "must be an artifact kind",
          );
        }
        return kind as string;
      })(),
      canonical_subject_key: parseNonBlankId(
        rec.canonical_subject_key!,
        "artifact_key.canonical_subject_key",
      ),
      sorted_citation_digests: parseSortedDigests(
        rec.sorted_citation_digests!,
        "artifact_key.sorted_citation_digests",
      ),
    };
    const hex = sha256JcsHex(body);
    return (`idem:dream-item:v1:${hex}` as AdmittedArtifactIdempotencyKeyV1);
  });
}

export function computeDreamingRefusalExtinctionDigestV1(
  input: unknown,
): DreamingResultV1<AdmittedRefusalExtinctionDigestV1> {
  return enterDreaming("extinction", () => {
    const rec = readRootRecordOnce(input, "extinction");
    assertClosedKeys(rec, "extinction", EXTINCTION_INPUT_KEYS, EXTINCTION_INPUT_REQUIRED);
    const body = {
      target_domain: parseNonBlankId(rec.target_domain!, "extinction.target_domain"),
      canonical_subject_key: parseNonBlankId(
        rec.canonical_subject_key!,
        "extinction.canonical_subject_key",
      ),
      sorted_citation_digests: parseSortedDigests(
        rec.sorted_citation_digests!,
        "extinction.sorted_citation_digests",
      ),
      track_template_version: parseNonBlankId(
        rec.track_template_version!,
        "extinction.track_template_version",
      ),
    };
    const hex = sha256JcsHex(body);
    return (`sha256:${hex}` as AdmittedRefusalExtinctionDigestV1);
  });
}

export function computeDreamingScheduleJitterMsV1(
  input: unknown,
): DreamingResultV1<{ readonly jitter_ms: number }> {
  return enterDreaming("jitter", () => {
    const rec = readRootRecordOnce(input, "jitter");
    assertClosedKeys(rec, "jitter", JITTER_INPUT_KEYS, JITTER_INPUT_REQUIRED);
    const tenant_id = parseNonBlankId(rec.tenant_id!, "jitter.tenant_id");
    const scope_key = parseNonBlankId(rec.workspace_scope_key!, "jitter.workspace_scope_key");
    const trigger = parseRemoteTrigger(rec.trigger!, "jitter.trigger");
    const maxMs = parseIntInRange(rec.max_schedule_jitter_ms!, "jitter.max_schedule_jitter_ms", 1, 86_400_000);
    const hex = sha256JcsHex(`${tenant_id}\0${scope_key}\0${trigger}`);
    const jitter_ms = Number(BigInt(`0x${hex.slice(0, 12)}`) % BigInt(maxMs));
    return Object.freeze({ jitter_ms });
  });
}
