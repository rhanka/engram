import { createHash } from "node:crypto";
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
  if (typeof value !== "string" || !/^idem:dream:v1:[0-9a-f]{64}$/.test(value)) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", path, `${path} must be idem:dream:v1:<64 hex>`);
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

function specJitterRawBytes(
  tenantId: string,
  scopeKey: string,
  trigger: string,
  maxMs: number,
): number {
  const hash = createHash("sha256");
  hash.update(tenantId, "utf8");
  hash.update("\0", "utf8");
  hash.update(scopeKey, "utf8");
  hash.update("\0", "utf8");
  hash.update(trigger, "utf8");
  const hex = hash.digest("hex");
  return Number(BigInt(`0x${hex.slice(0, 8)}`) % BigInt(maxMs));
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
    const jitter_ms = specJitterRawBytes(tenant_id, scope_key, trigger, maxMs);
    return Object.freeze({ jitter_ms });
  });
}

const COMMIT_ROOT_KEYS = new Set([
  "plane",
  "acquired_storage_fencing_epoch",
  "live_storage_fencing_epoch",
  "acquired_scheduler_fencing_epoch",
  "live_scheduler_fencing_epoch",
  "targets",
  "candidates",
]);
const COMMIT_ROOT_REQUIRED = [
  "plane",
  "acquired_storage_fencing_epoch",
  "live_storage_fencing_epoch",
  "targets",
  "candidates",
];
const COMMIT_TARGET_KEYS = new Set(["record_id", "operation", "track_controlled"]);
const COMMIT_TARGET_REQUIRED = [...COMMIT_TARGET_KEYS];
const COMMIT_CAND_KEYS = new Set(["candidate_id", "citations"]);
const COMMIT_CAND_REQUIRED = [...COMMIT_CAND_KEYS];
const COMMIT_CIT_KEYS = new Set(["source_record_id", "live_status", "deny_list_matched"]);
const COMMIT_CIT_REQUIRED = [...COMMIT_CIT_KEYS];

function parseCommitOperation(value: PlainDreamingValue, path: string): string {
  if (value !== "mutate" && value !== "supersede" && value !== "propose_separate") {
    refuseDreaming("DREAMING_INVALID_SCHEMA", path, `${path} must be a commit operation`);
  }
  return value;
}

function parseLiveStatus(value: PlainDreamingValue, path: string): string {
  if (
    value !== "active" &&
    value !== "tombstoned" &&
    value !== "withdrawn" &&
    value !== "rejected"
  ) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", path, `${path} must be a live status`);
  }
  return value;
}

function checkCommitTargets(rec: ReadDreamingRecord): void {
  const rawTargets = rec.targets!;
  if (!Array.isArray(rawTargets)) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", "commit.targets", "must be a list");
  }
  const targets = rawTargets as readonly PlainDreamingValue[];
  for (let i = 0; i < targets.length; i += 1) {
    const item = targets[i]!;
    if (!isPlainDreamingRecord(item)) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", `commit.targets[${i}]`, "must be a record");
    }
    assertClosedKeys(item, `commit.targets[${i}]`, COMMIT_TARGET_KEYS, COMMIT_TARGET_REQUIRED);
    parseNonBlankId(item.record_id!, `commit.targets[${i}].record_id`);
    const op = parseCommitOperation(item.operation!, `commit.targets[${i}].operation`);
    const controlled = item.track_controlled!;
    if (typeof controlled !== "boolean") {
      refuseDreaming(
        "DREAMING_INVALID_SCHEMA",
        `commit.targets[${i}].track_controlled`,
        "must be boolean",
      );
    }
    if (controlled === true && (op === "mutate" || op === "supersede")) {
      refuseDreaming(
        "TRACK_CONTROLLED_IMMUTABLE",
        `commit.targets[${i}].operation`,
        "track-controlled records admit propose_separate only",
      );
    }
  }
}

function checkCommitCandidates(rec: ReadDreamingRecord): import(
  "./dreaming-contracts.js"
).DreamingCommitPreconditionOutcomeV1 {
  const rawCands = rec.candidates!;
  if (!Array.isArray(rawCands)) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", "commit.candidates", "must be a list");
  }
  const cands = rawCands as readonly PlainDreamingValue[];
  const admitted: string[] = [];
  const dropped: {
    readonly candidate_id: string;
    readonly reason: "omitted_source_invalidated";
    readonly invalidated_source_record_ids: readonly string[];
  }[] = [];
  for (let i = 0; i < cands.length; i += 1) {
    const cand = cands[i]!;
    if (!isPlainDreamingRecord(cand)) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", `commit.candidates[${i}]`, "must be a record");
    }
    assertClosedKeys(cand, `commit.candidates[${i}]`, COMMIT_CAND_KEYS, COMMIT_CAND_REQUIRED);
    const cid = parseNonBlankId(cand.candidate_id!, `commit.candidates[${i}].candidate_id`);
    const rawCits = cand.citations!;
    if (Array.isArray(rawCits) && rawCits.length === 0) {
      refuseDreaming(
        "DREAMING_INVALID_SCHEMA",
        `commit.candidates[${i}].citations`,
        "citations must be non-empty",
      );
    }
    if (!Array.isArray(rawCits)) {
      refuseDreaming(
        "DREAMING_INVALID_SCHEMA",
        `commit.candidates[${i}].citations`,
        "must be a list",
      );
    }
    const cits = rawCits as readonly PlainDreamingValue[];
    const bad: string[] = [];
    for (let j = 0; j < cits.length; j += 1) {
      const cit = cits[j]!;
      if (!isPlainDreamingRecord(cit)) {
        refuseDreaming(
          "DREAMING_INVALID_SCHEMA",
          `commit.candidates[${i}].citations[${j}]`,
          "must be a record",
        );
      }
      assertClosedKeys(
        cit,
        `commit.candidates[${i}].citations[${j}]`,
        COMMIT_CIT_KEYS,
        COMMIT_CIT_REQUIRED,
      );
      const sid = parseNonBlankId(
        cit.source_record_id!,
        `commit.candidates[${i}].citations[${j}].source_record_id`,
      );
      const live = parseLiveStatus(
        cit.live_status!,
        `commit.candidates[${i}].citations[${j}].live_status`,
      );
      const denied = cit.deny_list_matched!;
      if (typeof denied !== "boolean") {
        refuseDreaming(
          "DREAMING_INVALID_SCHEMA",
          `commit.candidates[${i}].citations[${j}].deny_list_matched`,
          "must be boolean",
        );
      }
      if (live !== "active" || denied === true) {
        bad.push(sid);
      }
    }
    if (bad.length > 0) {
      dropped.push(
        Object.freeze({
          candidate_id: cid,
          reason: "omitted_source_invalidated" as const,
          invalidated_source_record_ids: Object.freeze([...bad].sort()),
        }),
      );
    } else {
      admitted.push(cid);
    }
  }
  return Object.freeze({
    admitted_candidate_ids: Object.freeze([...admitted].sort()),
    dropped_candidates: Object.freeze(dropped),
  });
}

export function evaluateDreamingCommitPreconditionV1(
  input: unknown,
): DreamingResultV1<
  import("./dreaming-contracts.js").DreamingCommitPreconditionOutcomeV1
> {
  return enterDreaming("commit", () => {
    const rec = readRootRecordOnce(input, "commit");
    assertClosedKeys(rec, "commit", COMMIT_ROOT_KEYS, COMMIT_ROOT_REQUIRED);
    const plane = parsePlane(rec.plane!, "commit.plane");
    const acquiredStorage = parseIntInRange(
      rec.acquired_storage_fencing_epoch!,
      "commit.acquired_storage_fencing_epoch",
      1,
      9007199254740991,
    );
    const liveStorage = parseIntInRange(
      rec.live_storage_fencing_epoch!,
      "commit.live_storage_fencing_epoch",
      1,
      9007199254740991,
    );
    if (acquiredStorage !== liveStorage) {
      refuseDreaming("FENCE_LOST", "commit.live_storage_fencing_epoch", "storage fence moved");
    }
    const hasAcqSched = Object.hasOwn(rec, "acquired_scheduler_fencing_epoch");
    const hasLiveSched = Object.hasOwn(rec, "live_scheduler_fencing_epoch");
    if (plane === "external-host" && (!hasAcqSched || !hasLiveSched)) {
      refuseDreaming(
        "DREAMING_INVALID_SCHEMA",
        "commit.live_scheduler_fencing_epoch",
        "external-host requires both scheduler fencing epochs",
      );
    }
    if (hasAcqSched !== hasLiveSched) {
      refuseDreaming(
        "DREAMING_INVALID_SCHEMA",
        "commit.live_scheduler_fencing_epoch",
        "scheduler epochs must appear together",
      );
    }
    if (hasAcqSched && hasLiveSched) {
      const acq = parseIntInRange(
        rec.acquired_scheduler_fencing_epoch!,
        "commit.acquired_scheduler_fencing_epoch",
        1,
        9007199254740991,
      );
      const live = parseIntInRange(
        rec.live_scheduler_fencing_epoch!,
        "commit.live_scheduler_fencing_epoch",
        1,
        9007199254740991,
      );
      if (acq !== live) {
        refuseDreaming(
          "FENCE_LOST",
          "commit.live_scheduler_fencing_epoch",
          "scheduler fence moved",
        );
      }
    }
    checkCommitTargets(rec);
    return checkCommitCandidates(rec);
  });
}

const TRIGGER_ROOT_KEYS = new Set([
  "plane",
  "tenant_id",
  "workspace_id",
  "policy",
  "local_activity",
  "watermarks",
  "context_saturation_event",
  "remote_triggers",
  "sync_barrier",
  "late_sync_slices",
]);
const TRIGGER_ROOT_REQUIRED = ["plane", "tenant_id", "policy"];
const LOCAL_ONLY_KEYS = new Set(["local_activity", "context_saturation_event"]);
const REMOTE_ONLY_KEYS = new Set(["remote_triggers", "sync_barrier", "late_sync_slices"]);
const LOCAL_WM_KEYS = new Set(["nightly", "midday", "context_saturation"]);
const REMOTE_WM_KEYS = new Set(["weekly", "monthly", "cross_repository"]);

function parseActivity(
  value: PlainDreamingValue,
  path: string,
): {
  readonly current: string;
  readonly turns: number;
  readonly bytes: number;
  readonly closed: number;
  readonly closedToday: number;
  readonly lastMs: number | undefined;
  readonly hasLast: boolean;
} {
  if (!isPlainDreamingRecord(value)) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", path, `${path} must be a record`);
  }
  const allowed = new Set([
    "current_journal_cursor",
    "noted_turns_since_cursor",
    "noted_turn_text_bytes_since_cursor",
    "closed_sessions_since_cursor",
    "closed_sessions_today",
    "last_interactive_activity_at",
  ]);
  const required = [
    "current_journal_cursor",
    "noted_turns_since_cursor",
    "noted_turn_text_bytes_since_cursor",
    "closed_sessions_since_cursor",
    "closed_sessions_today",
  ];
  assertClosedKeys(value, path, allowed, required);
  const current = parseCursorBigInt(
    value.current_journal_cursor!,
    `${path}.current_journal_cursor`,
  ).cursor;
  const turns = parseIntInRange(
    value.noted_turns_since_cursor!,
    `${path}.noted_turns_since_cursor`,
    0,
    1000000000,
  );
  const bytes = parseIntInRange(
    value.noted_turn_text_bytes_since_cursor!,
    `${path}.noted_turn_text_bytes_since_cursor`,
    0,
    1000000000,
  );
  const closed = parseIntInRange(
    value.closed_sessions_since_cursor!,
    `${path}.closed_sessions_since_cursor`,
    0,
    1000000000,
  );
  const closedToday = parseIntInRange(
    value.closed_sessions_today!,
    `${path}.closed_sessions_today`,
    0,
    1000000000,
  );
  if (!Object.hasOwn(value, "last_interactive_activity_at")) {
    return { current, turns, bytes, closed, closedToday, lastMs: undefined, hasLast: false };
  }
  const rawLast = value.last_interactive_activity_at!;
  if (rawLast === null) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", `${path}.last_interactive_activity_at`, "must be time");
  }
  if (typeof rawLast === "undefined") {
    refuseDreaming("DREAMING_INVALID_SCHEMA", `${path}.last_interactive_activity_at`, "must be time");
  }
  const parsed = parseInstantMs(rawLast, `${path}.last_interactive_activity_at`);
  return { current, turns, bytes, closed, closedToday, lastMs: parsed.ms, hasLast: true };
}

function assertWindowIdForTrigger(win: string, expectedTrigger: string, path: string): string {
  const rev = "(?::rev\\d+)?";
  if (expectedTrigger === "nightly") {
    if (!new RegExp(`^local-day:\\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\\d|3[01])${rev}$`).test(win)) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", `${path}.last_completed_window_id`, "bad nightly window");
    }
    return win;
  }
  if (expectedTrigger === "mid-day") {
    if (!new RegExp(`^local-midday:\\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\\d|3[01])${rev}$`).test(win)) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", `${path}.last_completed_window_id`, "bad mid-day window");
    }
    return win;
  }
  if (expectedTrigger === "weekly") {
    if (!new RegExp(`^iso-week:\\d{4}-W(0[1-9]|[1-4]\\d|5[0-3])${rev}$`).test(win)) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", `${path}.last_completed_window_id`, "bad weekly window");
    }
    return win;
  }
  if (expectedTrigger === "monthly") {
    if (!new RegExp(`^utc-month:\\d{4}-(0[1-9]|1[0-2])${rev}$`).test(win)) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", `${path}.last_completed_window_id`, "bad monthly window");
    }
    return win;
  }
  if (expectedTrigger === "cross-repository") {
    if (!new RegExp(`^cross-repo:\\d{4}-W(0[1-9]|[1-4]\\d|5[0-3])${rev}$`).test(win)) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", `${path}.last_completed_window_id`, "bad cross window");
    }
    return win;
  }
  return win;
}

function parseWatermarkRow(
  value: PlainDreamingValue,
  path: string,
  expectedTrigger: string,
): {
  readonly det: string;
  readonly syn: string;
  readonly win: string | undefined;
  readonly lastPassMs: number | undefined;
} {
  if (!isPlainDreamingRecord(value)) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", path, `${path} must be a record`);
  }
  const allowed = new Set([
    "trigger",
    "last_completed_window_id",
    "deterministic_through_cursor",
    "model_synthesis_through_cursor",
    "last_pass_at",
  ]);
  const required = ["trigger", "deterministic_through_cursor", "model_synthesis_through_cursor"];
  assertClosedKeys(value, path, allowed, required);
  const statedTrigger = parseNonBlankId(value.trigger!, `${path}.trigger`);
  if (statedTrigger !== expectedTrigger) {
    refuseDreaming(
      "DREAMING_INVALID_SCHEMA",
      `${path}.trigger`,
      `${path}.trigger must be ${expectedTrigger}`,
    );
  }
  const det = parseCursorBigInt(
    value.deterministic_through_cursor!,
    `${path}.deterministic_through_cursor`,
  ).cursor;
  const syn = parseCursorBigInt(
    value.model_synthesis_through_cursor!,
    `${path}.model_synthesis_through_cursor`,
  ).cursor;
  const winRaw = Object.hasOwn(value, "last_completed_window_id")
    ? value.last_completed_window_id!
    : undefined;
  const winUnchecked = winRaw === undefined
    ? undefined
    : parseNonBlankId(winRaw, `${path}.last_completed_window_id`);
  const win = winUnchecked === undefined
    ? undefined
    : assertWindowIdForTrigger(winUnchecked, expectedTrigger, path);
  const lastRaw = Object.hasOwn(value, "last_pass_at")
    ? value.last_pass_at!
    : undefined;
  const lastPassMs = lastRaw === undefined
    ? undefined
    : parseInstantMs(lastRaw, `${path}.last_pass_at`).ms;
  return { det, syn, win, lastPassMs };
}

function parseSaturationEvent(
  value: PlainDreamingValue,
  path: string,
): {
  readonly session: string;
  readonly recorded: boolean;
  readonly sweep: boolean;
  readonly ratio: number;
  readonly ordinal: number;
  readonly cursor: string;
  readonly turns: number;
  readonly bytes: number;
  readonly lastOrd: number | undefined;
} {
  if (!isPlainDreamingRecord(value)) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", path, `${path} must be a record`);
  }
  const allowed = new Set([
    "session_id",
    "event_recorded",
    "extraction_sweep_scheduled",
    "observed_token_ratio",
    "through_ordinal",
    "event_cursor",
    "turns_since_last_saturation",
    "bytes_since_last_saturation",
    "last_saturation_ordinal",
  ]);
  const required = [
    "session_id",
    "event_recorded",
    "extraction_sweep_scheduled",
    "observed_token_ratio",
    "through_ordinal",
    "event_cursor",
    "turns_since_last_saturation",
    "bytes_since_last_saturation",
  ];
  assertClosedKeys(value, path, allowed, required);
  const session = parseNonBlankId(value.session_id!, `${path}.session_id`);
  const recorded = value.event_recorded!;
  const sweep = value.extraction_sweep_scheduled!;
  if (typeof recorded !== "boolean" || typeof sweep !== "boolean") {
    refuseDreaming("DREAMING_INVALID_SCHEMA", `${path}.event_recorded`, "must be booleans");
  }
  const ratioRaw = value.observed_token_ratio!;
  if (typeof ratioRaw !== "number" || !Number.isFinite(ratioRaw)) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", `${path}.observed_token_ratio`, "must be number");
  }
  const ordinal = parseIntInRange(value.through_ordinal!, `${path}.through_ordinal`, 0, 9007199254740991);
  const cursor = parseCursorBigInt(value.event_cursor!, `${path}.event_cursor`).cursor;
  const turns = parseIntInRange(
    value.turns_since_last_saturation!,
    `${path}.turns_since_last_saturation`,
    0,
    1000000000,
  );
  const bytes = parseIntInRange(
    value.bytes_since_last_saturation!,
    `${path}.bytes_since_last_saturation`,
    0,
    1000000000,
  );
  const lastRaw = Object.hasOwn(value, "last_saturation_ordinal")
    ? value.last_saturation_ordinal!
    : undefined;
  if (lastRaw === null) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", `${path}.last_saturation_ordinal`, "must be int");
  }
  if (typeof lastRaw === "string" && lastRaw === "unknown") {
    refuseDreaming("DREAMING_INVALID_SCHEMA", `${path}.last_saturation_ordinal`, "must be int");
  }
  const lastOrd = lastRaw === undefined
    ? undefined
    : parseIntInRange(lastRaw, `${path}.last_saturation_ordinal`, 0, 9007199254740991);
  return {
    session,
    recorded: recorded as boolean,
    sweep: sweep as boolean,
    ratio: ratioRaw as number,
    ordinal,
    cursor,
    turns,
    bytes,
    lastOrd,
  };
}

function localDateParts(ms: number, tz: string): { readonly ymd: string; readonly hour: number } {
  const dtf = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const parts = dtf.formatToParts(new Date(ms));
  const get = (t: string): string => parts.find((p) => p.type === t)?.value ?? "00";
  const ymd = `${get("year")}-${get("month")}-${get("day")}`;
  const hour = Number(get("hour") === "24" ? "00" : get("hour"));
  return { ymd, hour };
}

function addDaysYmd(ymd: string, delta: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  dt.setUTCDate(dt.getUTCDate() + delta);
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

function stripRevision(win: string): string {
  const idx = win.lastIndexOf(":rev");
  if (idx === -1) return win;
  const tail = win.slice(idx + 4);
  if (/^\d+$/.test(tail)) return win.slice(0, idx);
  return win;
}

function listMissedLocalDays(
  lastWin: string | undefined,
  currentWin: string,
  maxWindows: number,
): string[] {
  const cur = stripRevision(currentWin).replace("local-day:", "");
  if (lastWin === undefined) return [currentWin];
  const last = stripRevision(lastWin).replace("local-day:", "");
  if (last >= cur) return [];
  const out: string[] = [];
  let day = addDaysYmd(last, 1);
  let guard = 0;
  while (day <= cur && guard < maxWindows) {
    out.push(`local-day:${day}`);
    day = addDaysYmd(day, 1);
    guard += 1;
  }
  if (day <= cur) {
    refuseDreaming(
      "DREAMING_INVALID_SCHEMA",
      "trigger.watermarks.nightly.last_completed_window_id",
      "nightly missed span exceeds max_coalesced_windows",
    );
  }
  return out;
}

function isoWeekParts(ms: number): { readonly year: number; readonly week: number } {
  const dt = new Date(ms);
  const day = (dt.getUTCDay() + 6) % 7;
  const thursday = new Date(dt);
  thursday.setUTCDate(dt.getUTCDate() - day + 3);
  const year = thursday.getUTCFullYear();
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const janDay = (jan4.getUTCDay() + 6) % 7;
  const week1 = new Date(jan4);
  week1.setUTCDate(jan4.getUTCDate() - janDay + 3);
  const week = 1 + Math.round((thursday.getTime() - week1.getTime()) / 604800000);
  return { year, week };
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function currentLocalDayWindow(
  nowMs: number,
  tz: string,
  nightlyHour: number,
): string {
  const { ymd, hour } = localDateParts(nowMs, tz);
  const boundary = hour < nightlyHour ? addDaysYmd(ymd, -1) : ymd;
  return `local-day:${boundary}`;
}

function currentMiddayWindow(nowMs: number, tz: string): string {
  return `local-midday:${localDateParts(nowMs, tz).ymd}`;
}

function makeScopeDigest(workspaceId: string): Digest {
  return `sha256:${sha256JcsHex([workspaceId])}` as Digest;
}

function makePassKeyBody(
  plane: string,
  tenant: string,
  scopeDigest: Digest,
  trigger: string,
  windowId: string,
  from: string,
  through: string,
  policyDigest: Digest,
): string {
  const body = {
    plane,
    tenant_id: tenant,
    workspace_scope_digest: scopeDigest,
    trigger,
    canonical_window_id: windowId,
    from_journal_cursor: from,
    through_journal_cursor: through,
    policy_digest: policyDigest,
  };
  return `idem:dream:v1:${sha256JcsHex(body)}`;
}

function makeEmptyReceipt(
  plane: "embedded-local" | "external-host",
  trigger: import("./dreaming-contracts.js").DreamingTriggerKindV1,
  windowId: string,
  coalesced: readonly string[],
  through: string,
  nowIso: string,
): import("./dreaming-contracts.js").DreamingEmptyWindowReceiptV1 {
  const body = {
    schema_version: 1 as const,
    plane,
    trigger,
    canonical_window_id: windowId,
    coalesced_window_ids: coalesced,
    through_cursor: through,
    model_calls: 0 as const,
    recorded_at: nowIso,
  };
  const digest = `sha256:${sha256JcsHex(body)}` as Digest;
  return Object.freeze({ ...body, receipt_digest: digest });
}

function evaluateLocalNightly(opts: {
  readonly tenant: string;
  readonly policy: AdmittedSchedulePolicyV1;
  readonly clockMs: number;
  readonly clockIso: string;
  readonly activity: { readonly current: string };
  readonly quiescence: number;
  readonly needQuiescence: number;
  readonly nightlyWm:
    | { readonly det: string; readonly syn: string; readonly win: string | undefined }
    | undefined;
  readonly scopeDigest: Digest;
  readonly policyDigest: Digest;
  readonly scheduled: import("./dreaming-contracts.js").DreamingScheduledPassV1[];
  readonly emptyReceipts: import("./dreaming-contracts.js").DreamingEmptyWindowReceiptV1[];
  readonly deferred: import("./dreaming-contracts.js").DreamingDeferredTriggerV1[];
}): { readonly missed: string[]; readonly min: string; readonly current: string; readonly catchup: boolean } {
  const nightlyCurrent = currentLocalDayWindow(
    opts.clockMs,
    opts.policy.local_iana_timezone,
    opts.policy.local_nightly_hour,
  );
  const nightlyMissed = listMissedLocalDays(
    opts.nightlyWm?.win,
    nightlyCurrent,
    opts.policy.max_coalesced_windows,
  );
  const nightlyMin = opts.nightlyWm === undefined
    ? "0"
    : (BigInt(opts.nightlyWm.det) < BigInt(opts.nightlyWm.syn)
      ? opts.nightlyWm.det
      : opts.nightlyWm.syn);
  if (nightlyMissed.length === 0) {
    return { missed: nightlyMissed, min: nightlyMin, current: nightlyCurrent, catchup: false };
  }
  if (BigInt(opts.activity.current) === BigInt(nightlyMin)) {
    opts.emptyReceipts.push(
      makeEmptyReceipt(
        "embedded-local",
        "nightly",
        nightlyCurrent,
        nightlyMissed,
        opts.activity.current,
        opts.clockIso,
      ),
    );
    return { missed: nightlyMissed, min: nightlyMin, current: nightlyCurrent, catchup: false };
  }
  if (opts.quiescence < opts.needQuiescence) {
    opts.deferred.push({
      trigger: "nightly",
      reason: "quiescence_not_met",
      remaining_quiescence_ms: opts.needQuiescence - opts.quiescence,
    });
    return { missed: nightlyMissed, min: nightlyMin, current: nightlyCurrent, catchup: false };
  }
  const from = nightlyMin;
  const through = opts.activity.current;
  if (BigInt(from) > BigInt(through)) {
    refuseDreaming("DREAMING_CURSOR_REGRESSION", "trigger.local_activity", "from beyond through");
  }
  opts.scheduled.push(
    Object.freeze({
      plane: "embedded-local" as const,
      trigger: "nightly" as const,
      priority: "backfill" as const,
      canonical_window_id: nightlyMissed[nightlyMissed.length - 1]!,
      coalesced_window_ids: Object.freeze([...nightlyMissed]),
      is_catchup: nightlyMissed.length > 1,
      from_journal_cursor: from,
      through_journal_cursor: through,
      idempotency_key: makePassKeyBody(
        "embedded-local",
        opts.tenant,
        opts.scopeDigest,
        "nightly",
        nightlyMissed[nightlyMissed.length - 1]!,
        from,
        through,
        opts.policyDigest,
      ) as import("./dreaming-contracts.js").AdmittedPassIdempotencyKeyV1,
    }),
  );
  return {
    missed: nightlyMissed,
    min: nightlyMin,
    current: nightlyCurrent,
    catchup: nightlyMissed.length > 1,
  };
}

function evaluateLocalMidday(opts: {
  readonly policy: AdmittedSchedulePolicyV1;
  readonly clockMs: number;
  readonly clockIso: string;
  readonly activity: {
    readonly current: string;
    readonly turns: number;
    readonly bytes: number;
    readonly closed: number;
    readonly closedToday: number;
  };
  readonly quiescence: number;
  readonly needQuiescence: number;
  readonly middayWm:
    | {
      readonly det: string;
      readonly syn: string;
      readonly win: string | undefined;
      readonly lastPassMs: number | undefined;
    }
    | undefined;
  readonly nightlyWm:
    | {
      readonly det: string;
      readonly syn: string;
      readonly win: string | undefined;
      readonly lastPassMs: number | undefined;
    }
    | undefined;
  readonly nightlyMissed: readonly string[];
  readonly nightlyCatchup: boolean;
  readonly tenant: string;
  readonly scopeDigest: Digest;
  readonly policyDigest: Digest;
  readonly scheduled: import("./dreaming-contracts.js").DreamingScheduledPassV1[];
  readonly emptyReceipts: import("./dreaming-contracts.js").DreamingEmptyWindowReceiptV1[];
  readonly deferred: import("./dreaming-contracts.js").DreamingDeferredTriggerV1[];
  readonly superseded: import("./dreaming-contracts.js").DreamingSupersededWindowV1[];
}): void {
  const middayCurrent = currentMiddayWindow(opts.clockMs, opts.policy.local_iana_timezone);
  const maxWindows = opts.policy.max_coalesced_windows;
  const middayMissed = (() => {
    const last = opts.middayWm?.win;
    if (last === undefined) return opts.nightlyMissed.length > 0 ? [middayCurrent] : [];
    const lastDate = stripRevision(last).replace("local-midday:", "");
    const curDate = stripRevision(middayCurrent).replace("local-midday:", "");
    if (lastDate >= curDate) return [];
    const out: string[] = [];
    let day = addDaysYmd(lastDate, 1);
    let guard = 0;
    while (day <= curDate && guard < maxWindows) {
      out.push(`local-midday:${day}`);
      day = addDaysYmd(day, 1);
      guard += 1;
    }
    if (day <= curDate) {
      refuseDreaming(
        "DREAMING_INVALID_SCHEMA",
        "trigger.watermarks.midday.last_completed_window_id",
        "mid-day missed span exceeds max_coalesced_windows",
      );
    }
    return out;
  })();
  if (middayMissed.length > 0 && opts.nightlyCatchup) {
    for (const wid of middayMissed) {
      opts.superseded.push({ trigger: "mid-day", window_id: wid, reason: "superseded_by_nightly" });
    }
    return;
  }
  if (opts.nightlyMissed.length !== 0 && opts.nightlyCatchup) return;
  const { hour } = localDateParts(opts.clockMs, opts.policy.local_iana_timezone);
  const [start, end] = opts.policy.local_midday_window_hours;
  const inWindow = hour >= start && hour < end;
  const lastPassCandidates = [opts.middayWm?.lastPassMs, opts.nightlyWm?.lastPassMs];
  const latestPassMs = lastPassCandidates.reduce<number | undefined>(
    (acc, cur) => (cur === undefined ? acc : acc === undefined || cur > acc ? cur : acc),
    undefined,
  );
  const burst = latestPassMs !== undefined &&
    opts.clockMs - latestPassMs >= opts.policy.midday_burst_min_elapsed_ms &&
    opts.activity.closedToday >= opts.policy.midday_burst_min_closed_sessions_today;
  const hit = opts.activity.turns >= opts.policy.midday_min_noted_turns_delta ||
    opts.activity.bytes >= opts.policy.midday_min_noted_text_bytes_delta ||
    opts.activity.closed >= opts.policy.midday_min_closed_sessions_delta;
  const midMin = opts.middayWm === undefined
    ? "0"
    : (BigInt(opts.middayWm.det) < BigInt(opts.middayWm.syn)
      ? opts.middayWm.det
      : opts.middayWm.syn);
  const done = opts.middayWm?.win === middayCurrent;
  // S3:269-270: time+activity hit and inter-session burst are independent
  // alternatives. Absent last_pass_at never bursts: the elapsed-since-pass
  // predicate is undecidable without a stored pass.
  if (done) return;
  const fire = (inWindow && hit) || burst;
  if (!fire) return;
  if (BigInt(opts.activity.current) === BigInt(midMin) && middayMissed.length > 0) {
    opts.emptyReceipts.push(
      makeEmptyReceipt("embedded-local", "mid-day", middayCurrent, middayMissed, opts.activity.current, opts.clockIso),
    );
    return;
  }
  if (opts.quiescence < opts.needQuiescence) {
    opts.deferred.push({
      trigger: "mid-day",
      reason: "quiescence_not_met",
      remaining_quiescence_ms: opts.needQuiescence - opts.quiescence,
    });
    return;
  }
  opts.scheduled.push(
    Object.freeze({
      plane: "embedded-local" as const,
      trigger: "mid-day" as const,
      priority: "interactive" as const,
      canonical_window_id: middayCurrent,
      coalesced_window_ids: Object.freeze([middayCurrent]),
      is_catchup: false,
      from_journal_cursor: midMin,
      through_journal_cursor: opts.activity.current,
      idempotency_key: makePassKeyBody(
        "embedded-local",
        opts.tenant,
        opts.scopeDigest,
        "mid-day",
        middayCurrent,
        midMin,
        opts.activity.current,
        opts.policyDigest,
      ) as import("./dreaming-contracts.js").AdmittedPassIdempotencyKeyV1,
      trigger_reason: ((inWindow && hit) ? "midday_window_activity" : "inter_session_burst") as
        | "midday_window_activity"
        | "inter_session_burst",
    }),
  );
}

function evaluateLocalSaturation(opts: {
  readonly rec: ReadDreamingRecord;
  readonly policy: AdmittedSchedulePolicyV1;
  readonly activity: { readonly current: string };
  readonly quiescence: number;
  readonly needQuiescence: number;
  readonly nightlyCatchup: boolean;
  readonly tenant: string;
  readonly scopeDigest: Digest;
  readonly policyDigest: Digest;
  readonly scheduled: import("./dreaming-contracts.js").DreamingScheduledPassV1[];
  readonly deferred: import("./dreaming-contracts.js").DreamingDeferredTriggerV1[];
  readonly superseded: import("./dreaming-contracts.js").DreamingSupersededWindowV1[];
}): void {
  if (!Object.hasOwn(opts.rec, "context_saturation_event")) return;
  const satRaw = opts.rec.context_saturation_event!;
  if (satRaw === null || typeof satRaw === "undefined" || satRaw === "unknown") {
    refuseDreaming(
      "DREAMING_INVALID_SCHEMA",
      "trigger.context_saturation_event",
      "saturation event must be a record when present",
    );
  }
  const sat = parseSaturationEvent(satRaw, "trigger.context_saturation_event");
  const lastOrd = sat.lastOrd ?? -1;
  const hysteresis = sat.turns >= opts.policy.saturation_min_turn_delta ||
    sat.bytes >= opts.policy.saturation_min_byte_delta;
  const fires = sat.recorded === true &&
    sat.sweep === true &&
    sat.ratio >= opts.policy.saturation_token_ratio_threshold &&
    sat.ordinal > lastOrd &&
    hysteresis;
  if (!fires) return;
  if (opts.nightlyCatchup) {
    opts.superseded.push({
      trigger: "context-saturation",
      window_id: `sat:${sat.session}:${sat.ordinal}`,
      reason: "superseded_by_nightly",
    });
    return;
  }
  void opts.quiescence;
  void opts.needQuiescence;
  const from = sat.cursor;
  const through = opts.activity.current;
  if (BigInt(from) > BigInt(through)) {
    refuseDreaming("DREAMING_CURSOR_REGRESSION", "trigger.context_saturation_event", "sat beyond");
  }
  opts.scheduled.push(
    Object.freeze({
      plane: "embedded-local" as const,
      trigger: "context-saturation" as const,
      priority: "interactive" as const,
      canonical_window_id: `sat:${sat.session}:${sat.ordinal}`,
      coalesced_window_ids: Object.freeze([`sat:${sat.session}:${sat.ordinal}`]),
      is_catchup: false,
      from_journal_cursor: from,
      through_journal_cursor: through,
      idempotency_key: makePassKeyBody(
        "embedded-local",
        opts.tenant,
        opts.scopeDigest,
        "context-saturation",
        `sat:${sat.session}:${sat.ordinal}`,
        from,
        through,
        opts.policyDigest,
      ) as import("./dreaming-contracts.js").AdmittedPassIdempotencyKeyV1,
    }),
  );
}

function evaluateLocal(
  rec: ReadDreamingRecord,
  tenant: string,
  workspace: string,
  policy: AdmittedSchedulePolicyV1,
  clockMs: number,
  clockIso: string,
): {
  readonly scheduled: import("./dreaming-contracts.js").DreamingScheduledPassV1[];
  readonly emptyReceipts: import("./dreaming-contracts.js").DreamingEmptyWindowReceiptV1[];
  readonly deferred: import("./dreaming-contracts.js").DreamingDeferredTriggerV1[];
  readonly superseded: import("./dreaming-contracts.js").DreamingSupersededWindowV1[];
} {
  for (const key of ["remote_triggers", "sync_barrier", "late_sync_slices"]) {
    if (Object.hasOwn(rec, key)) {
      refuseDreaming("DREAMING_PLANE_TRIGGER_MISMATCH", `trigger.${key}`, "local forbids remote key");
    }
  }
  if (!Object.hasOwn(rec, "local_activity")) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", "trigger.local_activity", "local requires activity");
  }
  const activity = parseActivity(rec.local_activity!, "trigger.local_activity");
  if (activity.hasLast && activity.lastMs! > clockMs) {
    refuseDreaming("DREAMING_CLOCK_REGRESSION", "trigger.local_activity", "activity ahead of clock");
  }
  const quiescence = activity.hasLast ? clockMs - activity.lastMs! : 0;
  const needQuiescence = policy.min_quiescence_before_scheduled_ms;
  const wmRaw = Object.hasOwn(rec, "watermarks") ? rec.watermarks! : undefined;
  let nightlyWm:
    | {
      readonly det: string;
      readonly syn: string;
      readonly win: string | undefined;
      readonly lastPassMs: number | undefined;
    }
    | undefined;
  let middayWm:
    | {
      readonly det: string;
      readonly syn: string;
      readonly win: string | undefined;
      readonly lastPassMs: number | undefined;
    }
    | undefined;
  if (wmRaw !== undefined) {
    if (!isPlainDreamingRecord(wmRaw)) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "trigger.watermarks", "must be a record");
    }
    assertClosedKeys(wmRaw, "trigger.watermarks", LOCAL_WM_KEYS, []);
    for (const k of ["weekly", "monthly", "cross_repository"]) {
      if (Object.hasOwn(wmRaw, k)) {
        refuseDreaming("DREAMING_PLANE_TRIGGER_MISMATCH", `trigger.watermarks.${k}`, "local forbids");
      }
    }
    if (Object.hasOwn(wmRaw, "nightly")) {
      nightlyWm = parseWatermarkRow(wmRaw.nightly!, "trigger.watermarks.nightly", "nightly");
    }
    if (Object.hasOwn(wmRaw, "midday")) {
      middayWm = parseWatermarkRow(wmRaw.midday!, "trigger.watermarks.midday", "mid-day");
    }
    if (Object.hasOwn(wmRaw, "context_saturation")) {
      parseWatermarkRow(
        wmRaw.context_saturation!,
        "trigger.watermarks.context_saturation",
        "context-saturation",
      );
    }
  }
  for (const wm of [nightlyWm, middayWm]) {
    if (wm === undefined) continue;
    if (BigInt(wm.det) > BigInt(activity.current) || BigInt(wm.syn) > BigInt(activity.current)) {
      refuseDreaming("DREAMING_WATERMARK_AHEAD_OF_CLOCK", "trigger.local_activity", "watermark ahead");
    }
  }
  const scopeDigest = makeScopeDigest(workspace);
  const policyDigest = policy.policy_digest;
  const scheduled: import("./dreaming-contracts.js").DreamingScheduledPassV1[] = [];
  const emptyReceipts: import("./dreaming-contracts.js").DreamingEmptyWindowReceiptV1[] = [];
  const deferred: import("./dreaming-contracts.js").DreamingDeferredTriggerV1[] = [];
  const superseded: import("./dreaming-contracts.js").DreamingSupersededWindowV1[] = [];
  const absorbed: import("./dreaming-contracts.js").DreamingAbsorbedWindowV1[] = [];
  void absorbed;
  const nightlyRes = evaluateLocalNightly({
    tenant,
    policy,
    clockMs,
    clockIso,
    activity,
    quiescence,
    needQuiescence,
    nightlyWm,
    scopeDigest,
    policyDigest,
    scheduled,
    emptyReceipts,
    deferred,
  });
  const nightlyMissed = nightlyRes.missed;
  const nightlyMin = nightlyRes.min;
  const nightlyCurrent = nightlyRes.current;
  const nightlyCatchup = scheduled.some((p) => p.trigger === "nightly" && p.is_catchup);
  evaluateLocalMidday({
    policy,
    clockMs,
    clockIso,
    activity,
    quiescence,
    needQuiescence,
    middayWm,
    nightlyWm,
    nightlyMissed,
    nightlyCatchup,
    tenant,
    scopeDigest,
    policyDigest,
    scheduled,
    emptyReceipts,
    deferred,
    superseded,
  });
  evaluateLocalSaturation({
    rec,
    policy,
    activity,
    quiescence,
    needQuiescence,
    nightlyCatchup,
    tenant,
    scopeDigest,
    policyDigest,
    scheduled,
    deferred,
    superseded,
  });
  return { scheduled, emptyReceipts, deferred, superseded } as unknown as {
    readonly scheduled: import("./dreaming-contracts.js").DreamingScheduledPassV1[];
    readonly emptyReceipts: import("./dreaming-contracts.js").DreamingEmptyWindowReceiptV1[];
    readonly deferred: import("./dreaming-contracts.js").DreamingDeferredTriggerV1[];
    readonly superseded: import("./dreaming-contracts.js").DreamingSupersededWindowV1[];
  };
}

function parseRemoteTriggers(value: PlainDreamingValue, path: string): string[] {
  if (!Array.isArray(value) || value.length === 0) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", path, `${path} must be a non-empty list`);
  }
  const out: string[] = [];
  for (let i = 0; i < (value as readonly unknown[]).length; i += 1) {
    const kind = parseRemoteTrigger((value as readonly PlainDreamingValue[])[i]!, `${path}[${i}]`);
    if (out.includes(kind)) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", `${path}[${i}]`, `${path} must not repeat ${kind}`);
    }
    out.push(kind);
  }
  return out;
}

function parseLateSlices(
  value: PlainDreamingValue,
  path: string,
): {
  readonly base: string;
  readonly prev: number;
  readonly prior: string;
  readonly next: string;
  readonly admitted: number;
  readonly closedMs: number;
  readonly closedIso: string;
}[] {
  if (!Array.isArray(value)) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", path, `${path} must be a list`);
  }
  const arr = value as readonly PlainDreamingValue[];
  const out: {
    readonly base: string;
    readonly prev: number;
    readonly prior: string;
    readonly next: string;
    readonly admitted: number;
    readonly closedMs: number;
    readonly closedIso: string;
  }[] = [];
  for (let i = 0; i < arr.length; i += 1) {
    const item = arr[i]!;
    if (!isPlainDreamingRecord(item)) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", `${path}[${i}]`, "must be a record");
    }
    const allowed = new Set([
      "base_window_id",
      "previous_revision",
      "prior_through_cursor",
      "new_through_cursor",
      "admitted_record_count",
      "window_closed_at",
    ]);
    const required = [...allowed];
    assertClosedKeys(item, `${path}[${i}]`, allowed, required);
    const base = parseNonBlankId(item.base_window_id!, `${path}[${i}].base_window_id`);
    const prev = parseIntInRange(item.previous_revision!, `${path}[${i}].previous_revision`, 0, 100);
    const prior = parseCursorBigInt(item.prior_through_cursor!, `${path}[${i}].prior_through_cursor`).cursor;
    const next = parseCursorBigInt(item.new_through_cursor!, `${path}[${i}].new_through_cursor`).cursor;
    if (BigInt(prior) > BigInt(next)) {
      refuseDreaming("DREAMING_CURSOR_REGRESSION", `${path}[${i}].new_through_cursor`, "must advance");
    }
    const admitted = parseIntInRange(
      item.admitted_record_count!,
      `${path}[${i}].admitted_record_count`,
      0,
      1000000000,
    );
    const closed = parseInstantMs(item.window_closed_at!, `${path}[${i}].window_closed_at`);
    out.push({ base, prev, prior, next, admitted, closedMs: closed.ms, closedIso: closed.iso });
  }
  return out;
}

function mondayOfIsoWeek(year: number, week: number): number {
  const jan4 = Date.UTC(year, 0, 4);
  const janDay = (new Date(jan4).getUTCDay() + 6) % 7;
  const week1Monday = jan4 - janDay * 86_400_000;
  return week1Monday + (week - 1) * 7 * 86_400_000;
}

function parseWeekWindow(win: string): { readonly year: number; readonly week: number } | undefined {
  const base = stripRevision(win);
  const m = base.match(/:(\d{4})-W(0[1-9]|[1-4]\d|5[0-3])$/);
  if (m === null) return undefined;
  return { year: Number(m[1]), week: Number(m[2]) };
}

function weekWindowMondayMs(win: string): number | undefined {
  const parsed = parseWeekWindow(win);
  if (parsed === undefined) return undefined;
  return mondayOfIsoWeek(parsed.year, parsed.week);
}

function formatWeekWindow(prefix: string, mondayMs: number): string {
  const { year, week } = isoWeekParts(mondayMs);
  return `${prefix}:${year}-W${pad2(week)}:rev0`;
}

function currentWeekWindow(nowMs: number, prefix: string): string {
  const { year, week } = isoWeekParts(nowMs);
  return `${prefix}:${year}-W${pad2(week)}:rev0`;
}

function currentMonthWindow(nowMs: number): string {
  const dt = new Date(nowMs);
  return `utc-month:${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}:rev0`;
}

function parseMonthWindow(win: string): { readonly year: number; readonly month: number } | undefined {
  const base = stripRevision(win);
  const m = base.match(/:(\d{4})-(0[1-9]|1[0-2])$/);
  if (m === null) return undefined;
  return { year: Number(m[1]), month: Number(m[2]) };
}

function monthWindowIndex(win: string): number {
  const parsed = parseMonthWindow(win);
  if (parsed === undefined) return 0;
  return parsed.year * 12 + parsed.month;
}

function formatMonthWindow(idx: number): string {
  const year = Math.floor((idx - 1) / 12);
  const month = ((idx - 1) % 12) + 1;
  return `utc-month:${year}-${pad2(month)}:rev0`;
}

function listMissedPrefixed(
  last: string | undefined,
  current: string,
  prefix: string,
  maxWindows: number,
): string[] {
  if (last === undefined) return [current];
  const lastMs = weekWindowMondayMs(last);
  const curMs = weekWindowMondayMs(current);
  if (lastMs === undefined || curMs === undefined) {
    if (stripRevision(last) >= stripRevision(current)) return [];
    return [current];
  }
  if (lastMs >= curMs) return [];
  const out: string[] = [];
  let cursor = lastMs + 7 * 86_400_000;
  let guard = 0;
  while (cursor <= curMs && guard < maxWindows) {
    out.push(formatWeekWindow(prefix, cursor));
    cursor += 7 * 86_400_000;
    guard += 1;
  }
  if (cursor <= curMs) {
    refuseDreaming(
      "DREAMING_INVALID_SCHEMA",
      "trigger.watermarks.weekly.last_completed_window_id",
      "remote missed span exceeds max_coalesced_windows",
    );
  }
  return out.length > 0 ? out : [current];
}

function listMissedMonths(
  last: string | undefined,
  current: string,
  maxWindows: number,
): string[] {
  if (last === undefined) return [current];
  const lastIdx = monthWindowIndex(last);
  const curIdx = monthWindowIndex(current);
  if (lastIdx === 0 || curIdx === 0) {
    if (stripRevision(last) >= stripRevision(current)) return [];
    return [current];
  }
  if (lastIdx >= curIdx) return [];
  const out: string[] = [];
  let idx = lastIdx + 1;
  let guard = 0;
  while (idx <= curIdx && guard < maxWindows) {
    out.push(formatMonthWindow(idx));
    idx += 1;
    guard += 1;
  }
  if (idx <= curIdx) {
    refuseDreaming(
      "DREAMING_INVALID_SCHEMA",
      "trigger.watermarks.monthly.last_completed_window_id",
      "remote missed span exceeds max_coalesced_windows",
    );
  }
  return out.length > 0 ? out : [current];
}

function requireBarrier(
  rec: ReadDreamingRecord,
  triggerName: string,
): AdmittedSyncBarrierV1 {
  if (!Object.hasOwn(rec, "sync_barrier")) {
    refuseDreaming("MISSING_GRAPH_SYNC_BARRIER", "trigger.sync_barrier", "barrier absent");
  }
  const raw = rec.sync_barrier!;
  if (raw === null) {
    refuseDreaming("MISSING_GRAPH_SYNC_BARRIER", "trigger.sync_barrier", "barrier null");
  }
  if (typeof raw === "undefined") {
    refuseDreaming("MISSING_GRAPH_SYNC_BARRIER", "trigger.sync_barrier", "barrier undefined");
  }
  if (raw === "unknown") {
    refuseDreaming("MISSING_GRAPH_SYNC_BARRIER", "trigger.sync_barrier", "barrier unknown");
  }
  const checked = verifyGraphSyncBarrierReceiptV1(raw);
  if (checked.ok === false) {
    refuseDreaming("MISSING_GRAPH_SYNC_BARRIER", "trigger.sync_barrier", "barrier invalid");
  }
  return (checked as { readonly ok: true; readonly value: AdmittedSyncBarrierV1 }).value;
}

function makeCohortDigest(sortedIds: readonly string[]): Digest {
  return `sha256:${sha256JcsHex([...sortedIds])}` as Digest;
}

function weeklyAnchorMs(currentWin: string, dayHour: readonly [number, number]): number {
  const monday = weekWindowMondayMs(currentWin) ?? 0;
  const offsetDays = (dayHour[0] + 6) % 7;
  return monday + offsetDays * 86_400_000 + dayHour[1] * 3_600_000;
}

function monthlyAnchorMs(currentWin: string, dayHour: readonly [number, number]): number {
  const parsed = parseMonthWindow(currentWin) ?? { year: 1970, month: 1 };
  return Date.UTC(parsed.year, parsed.month - 1, dayHour[0], dayHour[1]);
}

function pushWeeklyLikeRemote(opts: {
  readonly kind: "weekly" | "monthly" | "cross-repository";
  readonly current: string;
  readonly missed: string[];
  readonly wm: { readonly det: string; readonly syn: string } | undefined;
  readonly syncThrough: string;
  readonly tenant: string;
  readonly scopeKey: string;
  readonly scopeDigest: Digest;
  readonly policy: AdmittedSchedulePolicyV1;
  readonly policyDigest: Digest;
  readonly barrierDigest: Digest;
  readonly anchorMs: number;
  readonly clockIso: string;
  readonly scheduled: import("./dreaming-contracts.js").DreamingScheduledPassV1[];
  readonly emptyReceipts: import("./dreaming-contracts.js").DreamingEmptyWindowReceiptV1[];
}): void {
  const minThrough = opts.wm === undefined
    ? "0"
    : (BigInt(opts.wm.det) < BigInt(opts.wm.syn) ? opts.wm.det : opts.wm.syn);
  if (opts.wm !== undefined) {
    if (BigInt(opts.wm.det) > BigInt(opts.syncThrough) || BigInt(opts.wm.syn) > BigInt(opts.syncThrough)) {
      refuseDreaming("DREAMING_WATERMARK_AHEAD_OF_CLOCK", "trigger.watermarks", "watermark ahead");
    }
  } else if (BigInt(minThrough) > BigInt(opts.syncThrough)) {
    refuseDreaming("DREAMING_WATERMARK_AHEAD_OF_CLOCK", "trigger.watermarks", "watermark ahead");
  }
  if (opts.missed.length === 0) return;
  const bothEqual = opts.wm !== undefined &&
    BigInt(opts.wm.det) === BigInt(opts.syncThrough) &&
    BigInt(opts.wm.syn) === BigInt(opts.syncThrough);
  const emptyCase = opts.wm === undefined
    ? BigInt(opts.syncThrough) === BigInt(minThrough)
    : bothEqual;
  if (emptyCase) {
    opts.emptyReceipts.push(
      makeEmptyReceipt("external-host", opts.kind, opts.current, opts.missed, opts.syncThrough, opts.clockIso),
    );
    return;
  }
  if (BigInt(opts.syncThrough) < BigInt(minThrough)) {
    refuseDreaming("DREAMING_CURSOR_REGRESSION", "trigger.watermarks", "sync behind watermark");
  }
  const jitter = specJitterRawBytes(
    opts.tenant,
    opts.scopeKey,
    opts.kind,
    opts.policy.max_schedule_jitter_ms,
  );
  const notBeforeMs = opts.anchorMs + jitter;
  const notBeforeIso = new Date(notBeforeMs).toISOString();
  opts.scheduled.push(
    Object.freeze({
      plane: "external-host" as const,
      trigger: opts.kind,
      priority: "backfill" as const,
      canonical_window_id: opts.missed[opts.missed.length - 1]!,
      coalesced_window_ids: Object.freeze([...opts.missed]),
      is_catchup: opts.missed.length > 1,
      from_journal_cursor: minThrough,
      through_journal_cursor: opts.syncThrough,
      idempotency_key: makePassKeyBody(
        "external-host",
        opts.tenant,
        opts.scopeDigest,
        opts.kind,
        opts.missed[opts.missed.length - 1]!,
        minThrough,
        opts.syncThrough,
        opts.policyDigest,
      ) as import("./dreaming-contracts.js").AdmittedPassIdempotencyKeyV1,
      schedule_offset_ms: jitter,
      not_before_at: notBeforeIso as import("./dreaming-contracts.js").DreamingScheduledPassV1["not_before_at"],
      barrier_digest: opts.barrierDigest,
    }),
  );
}

function evaluateRemoteLateSync(opts: {
  readonly rec: ReadDreamingRecord;
  readonly policy: AdmittedSchedulePolicyV1;
  readonly tenant: string;
  readonly scopeKey: string;
  readonly scopeDigest: Digest;
  readonly barrierDigest: Digest;
  readonly triggers: readonly string[];
  readonly scheduled: import("./dreaming-contracts.js").DreamingScheduledPassV1[];
  readonly absorbed: import("./dreaming-contracts.js").DreamingAbsorbedWindowV1[];
}): void {
  if (!opts.triggers.includes("late-sync-amendment")) return;
  const hasSlices = Object.hasOwn(opts.rec, "late_sync_slices");
  const rawSlices = hasSlices ? opts.rec.late_sync_slices! : [];
  if (rawSlices === null || typeof rawSlices === "undefined" || rawSlices === "unknown") {
    refuseDreaming("MISSING_GRAPH_SYNC_BARRIER", "trigger.late_sync_slices", "slices invalid");
  }
  const slices = parseLateSlices(rawSlices, "trigger.late_sync_slices");
  const byBase = new Map<string, typeof slices>();
  for (const s of slices) {
    const key = stripRevision(s.base);
    const list = byBase.get(key) ?? [];
    list.push(s);
    byBase.set(key, list);
  }
  const grouped: {
    readonly base: string;
    readonly rev: number;
    readonly from: string;
    readonly through: string;
    readonly admitted: number;
    readonly count: number;
    readonly closedMs: number;
  }[] = [];
  const absorbedRev: import("./dreaming-contracts.js").DreamingAbsorbedWindowV1[] = [];
  for (const [base, list] of byBase) {
    const maxPrev = Math.max(...list.map((s) => s.prev));
    const rev = maxPrev + 1;
    if (rev > opts.policy.max_late_sync_revisions_per_window) {
      absorbedRev.push({
        base_window_id: base,
        reason: "revision_cap_exceeded",
        previous_revision: maxPrev,
        coalesced_slice_count: list.length,
      });
      continue;
    }
    const minPrior = list.map((s) => BigInt(s.prior)).reduce((a, b) => (a < b ? a : b)).toString();
    const maxNext = list.map((s) => BigInt(s.next)).reduce((a, b) => (a > b ? a : b)).toString();
    const admittedSum = list.reduce((a, s) => a + s.admitted, 0);
    const closedMs = Math.max(...list.map((s) => s.closedMs));
    grouped.push({
      base,
      rev,
      from: minPrior,
      through: maxNext,
      admitted: admittedSum,
      count: list.length,
      closedMs,
    });
  }
  grouped.sort((a, b) => b.closedMs - a.closedMs);
  const cap = opts.policy.max_amended_windows_per_cycle;
  const take = grouped.slice(0, cap);
  const rest = grouped.slice(cap);
  for (const g of rest) {
    opts.absorbed.push({
      base_window_id: g.base,
      reason: "cycle_window_cap_exceeded",
      previous_revision: g.rev - 1,
      coalesced_slice_count: g.count,
    });
  }
  for (const g of take) {
    const canon = `${g.base}:rev${g.rev}`;
    const jitter = specJitterRawBytes(
      opts.tenant,
      opts.scopeKey,
      "late-sync-amendment",
      opts.policy.max_schedule_jitter_ms,
    );
    const notBeforeIso = new Date(g.closedMs + jitter).toISOString();
    opts.scheduled.push(
      Object.freeze({
        plane: "external-host" as const,
        trigger: "late-sync-amendment" as const,
        priority: "backfill" as const,
        canonical_window_id: canon,
        coalesced_window_ids: Object.freeze([g.base]),
        is_catchup: true,
        from_journal_cursor: g.from,
        through_journal_cursor: g.through,
        idempotency_key: makePassKeyBody(
          "external-host",
          opts.tenant,
          opts.scopeDigest,
          "late-sync-amendment",
          canon,
          g.from,
          g.through,
          opts.policy.policy_digest,
        ) as import("./dreaming-contracts.js").AdmittedPassIdempotencyKeyV1,
        schedule_offset_ms: jitter,
        not_before_at: notBeforeIso as import("./dreaming-contracts.js").DreamingScheduledPassV1["not_before_at"],
        barrier_digest: opts.barrierDigest,
        coalesced_slice_count: g.count,
        total_admitted_records: g.admitted,
      }),
    );
  }
  for (const a of absorbedRev) opts.absorbed.push(a);
}

function evaluateRemoteWeeklyMonthly(opts: {
  readonly clockMs: number;
  readonly policy: AdmittedSchedulePolicyV1;
  readonly triggers: readonly string[];
  readonly barrier: AdmittedSyncBarrierV1;
  readonly weeklyWm:
    | { readonly det: string; readonly syn: string; readonly win: string | undefined }
    | undefined;
  readonly monthlyWm:
    | { readonly det: string; readonly syn: string; readonly win: string | undefined }
    | undefined;
  readonly crossWm:
    | { readonly det: string; readonly syn: string; readonly win: string | undefined }
    | undefined;
  readonly workspaceSyncThrough: string | undefined;
  readonly workspaceScopeDigest: Digest | undefined;
  readonly workspaceId: string | undefined;
  readonly cohortSyncThrough: string;
  readonly cohortDigest: Digest;
  readonly tenant: string;
  readonly policyDigest: Digest;
  readonly clockIso: string;
  readonly scheduled: import("./dreaming-contracts.js").DreamingScheduledPassV1[];
  readonly emptyReceipts: import("./dreaming-contracts.js").DreamingEmptyWindowReceiptV1[];
}): void {
  for (const kind of opts.triggers) {
    if (kind === "weekly") {
      if (opts.workspaceSyncThrough === undefined || opts.workspaceScopeDigest === undefined) continue;
      const cur = currentWeekWindow(opts.clockMs, "iso-week");
      pushWeeklyLikeRemote({
        kind: "weekly",
        current: cur,
        missed: listMissedPrefixed(
          opts.weeklyWm?.win,
          cur,
          "iso-week",
          opts.policy.max_coalesced_windows,
        ),
        wm: opts.weeklyWm,
        syncThrough: opts.workspaceSyncThrough,
        tenant: opts.tenant,
        scopeKey: opts.workspaceId!,
        scopeDigest: opts.workspaceScopeDigest,
        policy: opts.policy,
        policyDigest: opts.policyDigest,
        barrierDigest: opts.barrier.barrier_digest,
        anchorMs: weeklyAnchorMs(cur, opts.policy.remote_weekly_utc_day_hour),
        clockIso: opts.clockIso,
        scheduled: opts.scheduled,
        emptyReceipts: opts.emptyReceipts,
      });
    } else if (kind === "monthly") {
      if (opts.workspaceSyncThrough === undefined || opts.workspaceScopeDigest === undefined) continue;
      const cur = currentMonthWindow(opts.clockMs);
      pushWeeklyLikeRemote({
        kind: "monthly",
        current: cur,
        missed: listMissedMonths(
          opts.monthlyWm?.win,
          cur,
          opts.policy.max_coalesced_windows,
        ),
        wm: opts.monthlyWm,
        syncThrough: opts.workspaceSyncThrough,
        tenant: opts.tenant,
        scopeKey: opts.workspaceId!,
        scopeDigest: opts.workspaceScopeDigest,
        policy: opts.policy,
        policyDigest: opts.policyDigest,
        barrierDigest: opts.barrier.barrier_digest,
        anchorMs: monthlyAnchorMs(cur, opts.policy.remote_monthly_utc_day_hour),
        clockIso: opts.clockIso,
        scheduled: opts.scheduled,
        emptyReceipts: opts.emptyReceipts,
      });
    } else if (kind === "cross-repository") {
      if (
        opts.barrier.synced_workspace_ids.length < opts.policy.min_cross_repo_workspaces ||
        opts.barrier.synced_workspace_ids.length > opts.policy.max_cross_repo_workspaces
      ) continue;
      const cur = currentWeekWindow(opts.clockMs, "cross-repo");
      pushWeeklyLikeRemote({
        kind: "cross-repository",
        current: cur,
        missed: listMissedPrefixed(
          opts.crossWm?.win,
          cur,
          "cross-repo",
          opts.policy.max_coalesced_windows,
        ),
        wm: opts.crossWm,
        syncThrough: opts.cohortSyncThrough,
        tenant: opts.tenant,
        scopeKey: ":cross-repo",
        scopeDigest: opts.cohortDigest,
        policy: opts.policy,
        policyDigest: opts.policyDigest,
        barrierDigest: opts.barrier.barrier_digest,
        anchorMs: weeklyAnchorMs(cur, opts.policy.remote_cross_repo_utc_day_hour),
        clockIso: opts.clockIso,
        scheduled: opts.scheduled,
        emptyReceipts: opts.emptyReceipts,
      });
    }
  }
}

function parseRemoteWatermarks(wmRaw: PlainDreamingValue | undefined): {
  readonly weekly:
    | { readonly det: string; readonly syn: string; readonly win: string | undefined }
    | undefined;
  readonly monthly:
    | { readonly det: string; readonly syn: string; readonly win: string | undefined }
    | undefined;
  readonly cross:
    | { readonly det: string; readonly syn: string; readonly win: string | undefined }
    | undefined;
} {
  let weekly:
    | { readonly det: string; readonly syn: string; readonly win: string | undefined }
    | undefined;
  let monthly:
    | { readonly det: string; readonly syn: string; readonly win: string | undefined }
    | undefined;
  let cross:
    | { readonly det: string; readonly syn: string; readonly win: string | undefined }
    | undefined;
  if (wmRaw === undefined) return { weekly, monthly, cross };
  if (wmRaw === null || typeof wmRaw === "undefined" || wmRaw === "unknown") {
    refuseDreaming("MISSING_GRAPH_SYNC_BARRIER", "trigger.watermarks", "watermarks invalid");
  }
  if (!isPlainDreamingRecord(wmRaw)) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", "trigger.watermarks", "must be a record");
  }
  assertClosedKeys(wmRaw, "trigger.watermarks", REMOTE_WM_KEYS, []);
  for (const k of ["nightly", "midday", "context_saturation"]) {
    if (Object.hasOwn(wmRaw, k)) {
      refuseDreaming("DREAMING_PLANE_TRIGGER_MISMATCH", `trigger.watermarks.${k}`, "remote forbids");
    }
  }
  if (Object.hasOwn(wmRaw, "weekly")) {
    weekly = parseWatermarkRow(wmRaw.weekly!, "trigger.watermarks.weekly", "weekly");
  }
  if (Object.hasOwn(wmRaw, "monthly")) {
    monthly = parseWatermarkRow(wmRaw.monthly!, "trigger.watermarks.monthly", "monthly");
  }
  if (Object.hasOwn(wmRaw, "cross_repository")) {
    cross = parseWatermarkRow(
      wmRaw.cross_repository!,
      "trigger.watermarks.cross_repository",
      "cross-repository",
    );
  }
  return { weekly, monthly, cross };
}

export function evaluateDreamingTriggersV1(
  input: unknown,
  clock: unknown,
): DreamingResultV1<import("./dreaming-contracts.js").DreamingTriggerEvaluationOutcomeV1> {
  return enterDreaming("trigger", () => {
    const rec = readRootRecordOnce(input, "trigger");
    assertClosedKeys(rec, "trigger", TRIGGER_ROOT_KEYS, TRIGGER_ROOT_REQUIRED);
    const plane = parsePlane(rec.plane!, "trigger.plane");
    const tenant = parseNonBlankId(rec.tenant_id!, "trigger.tenant_id");
    const policyRaw = rec.policy!;
    const policyChecked = verifyDreamingSchedulePolicyV1(policyRaw);
    if (policyChecked.ok === false) {
      refuseDreaming(policyChecked.refusal.code, policyChecked.refusal.path, policyChecked.refusal.message);
    }
    const policy = (policyChecked as { readonly ok: true; readonly value: AdmittedSchedulePolicyV1 }).value;
    const instant = readClockInstantOnce(clock, "clock");
    const clockMs = instant.ms;
    const clockIso = instant.iso;
    if (plane === "embedded-local") {
      if (!Object.hasOwn(rec, "workspace_id")) {
        refuseDreaming("DREAMING_INVALID_SCHEMA", "trigger.workspace_id", "local requires workspace");
      }
      const workspace = parseNonBlankId(rec.workspace_id!, "trigger.workspace_id");
      const parts = evaluateLocal(rec, tenant, workspace, policy, clockMs, clockIso);
      return Object.freeze({
        evaluated_at: clockIso,
        plane: "embedded-local" as const,
        scheduled_passes: Object.freeze(parts.scheduled),
        empty_window_receipts: Object.freeze(parts.emptyReceipts),
        deferred_triggers: Object.freeze(parts.deferred),
        superseded_windows: Object.freeze(parts.superseded),
        absorbed_windows: Object.freeze([]),
      });
    }
    for (const key of ["local_activity", "context_saturation_event"]) {
      if (Object.hasOwn(rec, key)) {
        refuseDreaming("DREAMING_PLANE_TRIGGER_MISMATCH", `trigger.${key}`, "remote forbids local key");
      }
    }
    if (!Object.hasOwn(rec, "remote_triggers")) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "trigger.remote_triggers", "remote requires triggers");
    }
    const triggers = parseRemoteTriggers(rec.remote_triggers!, "trigger.remote_triggers");
    const barrier = requireBarrier(rec, triggers[0]!);
    if (barrier.tenant_id !== tenant) {
      refuseDreaming("MISSING_GRAPH_SYNC_BARRIER", "trigger.sync_barrier", "tenant mismatch");
    }
    const needsWorkspace = triggers.some((k) =>
      k === "weekly" || k === "monthly" || k === "late-sync-amendment"
    );
    const hasWorkspace = Object.hasOwn(rec, "workspace_id");
    const workspaceRaw = hasWorkspace ? rec.workspace_id! : undefined;
    if (workspaceRaw === null || workspaceRaw === "unknown") {
      refuseDreaming("MISSING_GRAPH_SYNC_BARRIER", "trigger.workspace_id", "workspace invalid");
    }
    if (workspaceRaw === undefined && needsWorkspace) {
      refuseDreaming("MISSING_GRAPH_SYNC_BARRIER", "trigger.workspace_id", "workspace required");
    }
    if (typeof workspaceRaw !== "undefined" && typeof workspaceRaw !== "string") {
      refuseDreaming("MISSING_GRAPH_SYNC_BARRIER", "trigger.workspace_id", "workspace invalid");
    }
    const workspace = typeof workspaceRaw === "undefined"
      ? undefined
      : parseNonBlankId(workspaceRaw, "trigger.workspace_id");
    const wmRaw = Object.hasOwn(rec, "watermarks") ? rec.watermarks! : undefined;
    const parsedWm = parseRemoteWatermarks(wmRaw);
    const weeklyWm = parsedWm.weekly;
    const monthlyWm = parsedWm.monthly;
    const crossWm = parsedWm.cross;
    const cohortIds = [...barrier.synced_workspace_ids].sort();
    const cohortDigest = makeCohortDigest(cohortIds);
    const cohortThrough = barrier.high_water_cursors
      .map((e) => BigInt(e.through_cursor))
      .reduce((a, b) => (a < b ? a : b))
      .toString();
    let workspaceSyncThrough: string | undefined;
    let workspaceScopeDigest: Digest | undefined;
    if (workspace !== undefined) {
      const hwcForWorkspace = barrier.high_water_cursors.find(
        (entry) => entry.workspace_id === workspace,
      );
      if (hwcForWorkspace === undefined) {
        refuseDreaming("MISSING_GRAPH_SYNC_BARRIER", "trigger.sync_barrier", "workspace absent");
      }
      workspaceSyncThrough = (hwcForWorkspace as { readonly through_cursor: string }).through_cursor;
      workspaceScopeDigest = makeScopeDigest(workspace);
    }
    const scopeDigestRemote = workspaceScopeDigest ?? cohortDigest;
    const scheduled: import("./dreaming-contracts.js").DreamingScheduledPassV1[] = [];
    const emptyReceipts: import("./dreaming-contracts.js").DreamingEmptyWindowReceiptV1[] = [];
    const absorbed: import("./dreaming-contracts.js").DreamingAbsorbedWindowV1[] = [];
    evaluateRemoteWeeklyMonthly({
      clockMs,
      policy,
      triggers,
      barrier,
      weeklyWm,
      monthlyWm,
      crossWm,
      workspaceSyncThrough,
      workspaceScopeDigest,
      workspaceId: workspace,
      cohortSyncThrough: cohortThrough,
      cohortDigest,
      tenant,
      policyDigest: policy.policy_digest,
      clockIso,
      scheduled,
      emptyReceipts,
    });
    evaluateRemoteLateSync({
      rec,
      policy,
      tenant,
      scopeKey: workspace ?? ":cross-repo",
      scopeDigest: scopeDigestRemote,
      barrierDigest: barrier.barrier_digest,
      triggers,
      scheduled,
      absorbed,
    });
    return Object.freeze({
      evaluated_at: clockIso,
      plane: "external-host" as const,
      scheduled_passes: Object.freeze(scheduled),
      empty_window_receipts: Object.freeze(emptyReceipts),
      deferred_triggers: Object.freeze([]),
      superseded_windows: Object.freeze([]),
      absorbed_windows: Object.freeze(absorbed),
    });
  });
}

/** Compile-time proof that trigger helpers require branded inputs. Never called. */
function triggerBrandsAreRequired(
  rawRec: PlainDreamingRecord,
  rawPolicy: import("./dreaming-contracts.js").DreamingPassSchedulePolicyV1,
  rawBarrier: import("./dreaming-contracts.js").GraphSyncBarrierReceiptV1,
  rawInstant: { readonly iso: string; readonly ms: number },
): void {
  // @ts-expect-error unbranded record cannot enter local evaluation
  const r: ReadDreamingRecord = rawRec;
  void r;
  // @ts-expect-error unbranded record cannot enter barrier gate
  requireBarrier(rawRec, "weekly");
  // @ts-expect-error schedule policy brand cannot be forged for local evaluation
  const p: AdmittedSchedulePolicyV1 = rawPolicy;
  void p;
  // @ts-expect-error sync barrier brand cannot be forged for remote evaluation
  const b: AdmittedSyncBarrierV1 = rawBarrier;
  void b;
  // @ts-expect-error clock brand cannot be forged
  const t: AdmittedClockInstantV1 = rawInstant;
  void t;
  void triggerBrandsAreRequired;
}
