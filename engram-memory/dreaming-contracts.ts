import type { Digest, IdempotencyKey, Instant } from "./contracts/index.js";

export const WORKSPACE_DREAMING_TRIGGER_KINDS_V1 = [
  "nightly", "mid-day", "context-saturation", "weekly", "monthly",
] as const;
export type WorkspaceDreamingTriggerKindV1 = (typeof WORKSPACE_DREAMING_TRIGGER_KINDS_V1)[number];

export const DREAMING_TRIGGER_KINDS_V1 = [
  ...WORKSPACE_DREAMING_TRIGGER_KINDS_V1, "cross-repository",
] as const;
export type DreamingTriggerKindV1 = (typeof DREAMING_TRIGGER_KINDS_V1)[number];

export const DREAMING_PASS_EXECUTION_TRIGGER_KINDS_V1 = [
  ...DREAMING_TRIGGER_KINDS_V1, "late-sync-amendment",
] as const;
export type DreamingPassExecutionTriggerKindV1 =
  (typeof DREAMING_PASS_EXECUTION_TRIGGER_KINDS_V1)[number];

export const LOCAL_DREAMING_TRIGGER_KINDS_V1 = [
  "nightly", "mid-day", "context-saturation",
] as const;
export type LocalDreamingTriggerKindV1 = (typeof LOCAL_DREAMING_TRIGGER_KINDS_V1)[number];

export const REMOTE_DREAMING_TRIGGER_KINDS_V1 = [
  "weekly", "monthly", "cross-repository", "late-sync-amendment",
] as const;
export type RemoteDreamingTriggerKindV1 = (typeof REMOTE_DREAMING_TRIGGER_KINDS_V1)[number];

export const DREAMING_EXECUTION_PLANES_V1 = ["embedded-local", "external-host"] as const;
export type DreamingExecutionPlaneV1 = (typeof DREAMING_EXECUTION_PLANES_V1)[number];

export const DREAMING_ARTIFACT_KINDS_V1 = [
  "recall-boost", "shadow-draft", "typed-proposal", "template-evolution-request",
  "cross-repo-harness-audit", "repo-overlay-proposal", "spec-amendment",
] as const;
export type DreamingArtifactKindV1 = (typeof DREAMING_ARTIFACT_KINDS_V1)[number];

export const DREAMING_COMMIT_OPERATIONS_V1 = ["mutate", "supersede", "propose_separate"] as const;
export type DreamingCommitOperationV1 = (typeof DREAMING_COMMIT_OPERATIONS_V1)[number];

export const DREAMING_SOURCE_LIVE_STATUSES_V1 = [
  "active", "tombstoned", "withdrawn", "rejected",
] as const;
export type DreamingSourceLiveStatusV1 = (typeof DREAMING_SOURCE_LIVE_STATUSES_V1)[number];

export const DREAMING_ERROR_CODES_V1 = [
  "DREAMING_INVALID_SCHEMA", "DREAMING_FORBIDDEN_PROTO_KEY", "DREAMING_INVALID_CLOCK",
  "DREAMING_INVALID_TIMEZONE", "DREAMING_INVALID_POLICY_DIGEST", "DREAMING_PLANE_TRIGGER_MISMATCH",
  "DREAMING_CURSOR_REGRESSION", "DREAMING_CLOCK_REGRESSION", "DREAMING_WATERMARK_AHEAD_OF_CLOCK",
  "MISSING_GRAPH_SYNC_BARRIER", "FENCE_LOST", "TRACK_CONTROLLED_IMMUTABLE",
] as const;
export type DreamingErrorCodeV1 = (typeof DREAMING_ERROR_CODES_V1)[number];

export const DREAMING_POLICY_DEFAULTS_V1 = Object.freeze({
  local_nightly_hour: 2,
  local_midday_window_hours: Object.freeze([12, 14] as const),
  min_quiescence_before_scheduled_ms: 900_000,
  saturation_token_ratio_threshold: 0.8,
  saturation_token_ratio_min: 0.7,
  saturation_token_ratio_max: 0.95,
  saturation_min_turn_delta: 8,
  saturation_min_byte_delta: 16_384,
  midday_min_noted_turns_delta: 24,
  midday_min_noted_text_bytes_delta: 65_536,
  midday_min_closed_sessions_delta: 1,
  midday_burst_min_elapsed_ms: 14_400_000,
  midday_burst_min_closed_sessions_today: 3,
  remote_weekly_utc_day_hour: Object.freeze([1, 3] as const),
  remote_monthly_utc_day_hour: Object.freeze([1, 4] as const),
  remote_cross_repo_utc_day_hour: Object.freeze([0, 5] as const),
  max_schedule_jitter_ms: 3_600_000,
  max_concurrent_remote_passes_global: 16,
  max_concurrent_remote_passes_per_tenant: 2,
  max_late_sync_revisions_per_window: 3,
  max_amended_windows_per_cycle: 2,
  min_cross_repo_workspaces: 3,
  max_cross_repo_workspaces: 30,
  max_coalesced_windows: 400,
} as const);

export interface DreamingRefusalV1 {
  readonly code: DreamingErrorCodeV1;
  readonly path: string;
  readonly message: string;
  readonly reason?: string;
}

export type DreamingResultV1<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly refusal: DreamingRefusalV1 };

declare const DREAMING_BRAND: unique symbol;
export type DreamingAdmitted<Kind extends string, Shape> =
  Shape & { readonly [DREAMING_BRAND]: Kind };
export type AdmittedClockInstantV1 =
  DreamingAdmitted<"clock_instant", { readonly iso: Instant; readonly ms: number }>;
export type AdmittedPassIdempotencyKeyV1 =
  DreamingAdmitted<"pass_idempotency_key", IdempotencyKey>;
export type AdmittedArtifactIdempotencyKeyV1 =
  DreamingAdmitted<"artifact_idempotency_key", IdempotencyKey>;
export type AdmittedRefusalExtinctionDigestV1 =
  DreamingAdmitted<"refusal_extinction_digest", Digest>;

export type PlainDreamingValue =
  | null
  | boolean
  | number
  | string
  | readonly PlainDreamingValue[]
  | PlainDreamingRecord;
export interface PlainDreamingRecord { readonly [key: string]: PlainDreamingValue }
export type ReadDreamingRecord = DreamingAdmitted<"read_record", PlainDreamingRecord>;

const MAX_DEPTH = 64;
const MAX_SIZE = 1_048_576;
const MAX_TEXT_CHARS = 65_536;

export class DreamingRefusalError {
  constructor(readonly refusal: DreamingRefusalV1) {}
}

export function refuseDreaming(
  code: DreamingErrorCodeV1, path: string, message: string, reason?: string,
): never {
  const refusal: DreamingRefusalV1 =
    reason === undefined ? { code, path, message } : { code, path, message, reason };
  throw new DreamingRefusalError(Object.freeze(refusal));
}

function badSchema(path: string, message: string): never {
  refuseDreaming("DREAMING_INVALID_SCHEMA", path, message);
}

export function enterDreaming<T>(root: string, fn: () => T): DreamingResultV1<T> {
  try {
    return Object.freeze({ ok: true as const, value: fn() });
  } catch (thrown) {
    if (thrown instanceof DreamingRefusalError) {
      return Object.freeze({ ok: false as const, refusal: thrown.refusal });
    }
    return Object.freeze({
      ok: false as const,
      refusal: Object.freeze({
        code: "DREAMING_INVALID_SCHEMA" as const, path: root,
        message: `${root} must be readable as plain data`,
      }),
    });
  }
}

function isWellFormedUnicode(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const unit = value.charCodeAt(i);
    if (unit >= 0xdc00 && unit <= 0xdfff) return false;
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
      i += 1;
    }
  }
  return true;
}

interface ReadState { readonly root: string; size: number; readonly inside: Set<object> }

function chargeRead(state: ReadState, cost: number): void {
  state.size += cost;
  if (state.size > MAX_SIZE) badSchema(state.root, `${state.root} exceeds size cap`);
}

function forbidProto(path: string): never {
  refuseDreaming("DREAMING_FORBIDDEN_PROTO_KEY", `${path}.__proto__`, "__proto__ is forbidden");
}

function readArrayOnce(raw: readonly unknown[], path: string, state: ReadState): PlainDreamingValue {
  if (Reflect.getPrototypeOf(raw) !== Array.prototype) badSchema(path, `${path} must be a plain array`);
  const keys = Reflect.ownKeys(raw);
  if (keys.includes("__proto__")) forbidProto(path);
  if (keys.some((key) => typeof key !== "string")) badSchema(path, `${path} forbids symbol keys`);
  const count = keys.length - 1;
  const lenDesc = Reflect.getOwnPropertyDescriptor(raw, "length");
  if (!lenDesc || lenDesc.value !== count || keys[count] !== "length") {
    badSchema(path, `${path} must be a dense array`);
  }
  chargeRead(state, count * 8);
  const out: PlainDreamingValue[] = [];
  for (let i = 0; i < count; i += 1) {
    const desc = keys[i] === String(i) ? Reflect.getOwnPropertyDescriptor(raw, String(i)) : undefined;
    if (!desc || !("value" in desc) || desc.enumerable !== true) {
      badSchema(`${path}[${i}]`, "must be enumerable data element");
    }
    out.push(readPlainOnce(desc.value, `${path}[${i}]`, state));
  }
  return Object.freeze(out);
}

function readObjectOnce(raw: object, path: string, state: ReadState): PlainDreamingValue {
  const proto = Reflect.getPrototypeOf(raw);
  if (proto !== Object.prototype && proto !== null) badSchema(path, `${path} must be a plain object`);
  const names: string[] = [];
  for (const key of Reflect.ownKeys(raw)) {
    if (typeof key !== "string") badSchema(path, `${path} forbids symbol keys`);
    names.push(key);
  }
  chargeRead(state, names.length * 8);
  const out = Object.create(null) as Record<string, PlainDreamingValue>;
  for (const rawKey of names.sort()) {
    if (rawKey.length > MAX_TEXT_CHARS) badSchema(path, `${path} key exceeds max length`);
    if (!isWellFormedUnicode(rawKey)) badSchema(path, `${path} key must be well-formed Unicode`);
    const key = rawKey.normalize("NFC");
    if (rawKey === "__proto__" || key === "__proto__") forbidProto(path);
    if (Object.hasOwn(out, key)) badSchema(`${path}.${key}`, `${path} has duplicate NFC key`);
    chargeRead(state, rawKey.length);
    const desc = Reflect.getOwnPropertyDescriptor(raw, rawKey);
    if (!desc || !("value" in desc) || desc.enumerable !== true) {
      badSchema(`${path}.${key}`, "must be enumerable data property");
    }
    out[key] = readPlainOnce(desc.value, `${path}.${key}`, state);
  }
  return Object.freeze(out);
}

export function readPlainOnce(
  raw: unknown,
  path: string,
  state: ReadState = { root: path, size: 0, inside: new Set() },
): PlainDreamingValue {
  chargeRead(state, 8);
  if (raw === null || typeof raw === "boolean") return raw;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || Object.is(raw, -0)) badSchema(path, `${path} must be finite`);
    if (Number.isInteger(raw) && !Number.isSafeInteger(raw)) badSchema(path, `${path} exceeds safe int`);
    return raw;
  }
  if (typeof raw === "string") {
    if (raw.length > MAX_TEXT_CHARS) badSchema(path, `${path} exceeds max text length`);
    if (!isWellFormedUnicode(raw)) badSchema(path, `${path} must be well-formed Unicode`);
    chargeRead(state, raw.length);
    return raw.normalize("NFC");
  }
  if (typeof raw !== "object") badSchema(path, `${path} must be valid JSON data`);
  if (state.inside.has(raw)) badSchema(path, `${path} must not contain cycles`);
  if (state.inside.size >= MAX_DEPTH) badSchema(path, `${path} exceeds nesting depth`);
  state.inside.add(raw);
  try {
    return Array.isArray(raw) ? readArrayOnce(raw, path, state) : readObjectOnce(raw, path, state);
  } finally {
    state.inside.delete(raw);
  }
}
