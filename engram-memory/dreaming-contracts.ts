import { createHash } from "node:crypto";
import { canonicalizeJcs } from "./canonical-json.js";
import type { ClockPort, Cursor, Digest, IdempotencyKey, Instant } from "./contracts/index.js";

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

/** DREAMING_WATERMARK_AHEAD_OF_CLOCK covers watermark-ahead-of-cursor
 * comparisons (stored deterministic/synthesis cursors beyond the evaluated
 * journal or barrier cursor), not wall-clock comparisons. */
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

const INSTANT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const DIGEST_RE = /^sha256:[0-9a-f]{64}$/;
const CURSOR_RE = /^(0|[1-9][0-9]*)$/;
const MAX_U64 = 18_446_744_073_709_551_615n;

export function isPlainDreamingRecord(value: PlainDreamingValue): value is PlainDreamingRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function readRootRecordOnce(raw: unknown, root: string): ReadDreamingRecord {
  const plain = readPlainOnce(raw, root);
  if (!isPlainDreamingRecord(plain)) badSchema(root, `${root} must be a plain object`);
  return plain as ReadDreamingRecord;
}

export function assertClosedKeys(
  rec: PlainDreamingRecord, path: string, allowed: ReadonlySet<string>, required: readonly string[],
  code: DreamingErrorCodeV1 = "DREAMING_INVALID_SCHEMA", reason?: string,
): void {
  for (const key of Object.keys(rec)) {
    if (!allowed.has(key)) refuseDreaming(code, `${path}.${key}`, `${path}.${key} is not allowed`, reason);
  }
  for (const key of required) {
    if (!Object.hasOwn(rec, key)) refuseDreaming(code, `${path}.${key}`, `${path}.${key} is required`, reason);
  }
}

export function parseInstantMs(
  value: PlainDreamingValue, path: string,
  code: DreamingErrorCodeV1 = "DREAMING_INVALID_SCHEMA", reason?: string,
): { readonly iso: Instant; readonly ms: number } {
  if (typeof value !== "string" || !INSTANT_RE.test(value)) {
    refuseDreaming(code, path, `${path} must be an RFC 3339 UTC ms instant`, reason);
  }
  const ms = Date.parse(value);
  if (!Number.isSafeInteger(ms) || new Date(ms).toISOString() !== value) {
    refuseDreaming(code, path, `${path} must be a valid RFC 3339 UTC ms instant`, reason);
  }
  return Object.freeze({ iso: value, ms });
}

export function readClockInstantOnce(rawClock: unknown, path = "clock"): AdmittedClockInstantV1 {
  if (typeof rawClock !== "object" || rawClock === null || Array.isArray(rawClock)) {
    refuseDreaming("DREAMING_INVALID_CLOCK", path, `${path} must be a ClockPort object`);
  }
  let nowFn: unknown;
  try { nowFn = Reflect.get(rawClock, "now"); } catch {
    refuseDreaming("DREAMING_INVALID_CLOCK", `${path}.now`, `${path}.now threw on read`);
  }
  if (typeof nowFn !== "function") {
    refuseDreaming("DREAMING_INVALID_CLOCK", `${path}.now`, `${path}.now must be a function`);
  }
  let rawNow: unknown;
  try { rawNow = Reflect.apply(nowFn, rawClock as ClockPort, []); } catch {
    refuseDreaming("DREAMING_INVALID_CLOCK", `${path}.now`, `${path}.now() threw`);
  }
  if (typeof rawNow !== "string") {
    refuseDreaming("DREAMING_INVALID_CLOCK", `${path}.now`, `${path}.now() must return a string`);
  }
  return parseInstantMs(rawNow, `${path}.now`, "DREAMING_INVALID_CLOCK") as AdmittedClockInstantV1;
}

export function parseNonBlankId(
  value: PlainDreamingValue, path: string,
  code: DreamingErrorCodeV1 = "DREAMING_INVALID_SCHEMA", reason?: string,
): string {
  if (typeof value !== "string" || value.trim().length === 0 || value.includes("\0") || value.length > 512) {
    refuseDreaming(code, path, `${path} must be a non-blank identifier`, reason);
  }
  return value;
}

export function parseDigest(
  value: PlainDreamingValue, path: string,
  code: DreamingErrorCodeV1 = "DREAMING_INVALID_SCHEMA", reason?: string,
): Digest {
  if (typeof value !== "string" || !DIGEST_RE.test(value)) {
    refuseDreaming(code, path, `${path} must be a sha256:<64 hex> digest`, reason);
  }
  return value as Digest;
}

export function parseCursorBigInt(
  value: PlainDreamingValue, path: string,
  code: DreamingErrorCodeV1 = "DREAMING_INVALID_SCHEMA", reason?: string,
): { readonly cursor: Cursor; readonly n: bigint } {
  if (typeof value !== "string" || !CURSOR_RE.test(value)) {
    refuseDreaming(code, path, `${path} must be a canonical unsigned u64 cursor`, reason);
  }
  const n = BigInt(value);
  if (n > MAX_U64) refuseDreaming(code, path, `${path} exceeds u64 max cursor`, reason);
  return { cursor: value, n };
}

export function parseIntInRange(
  value: PlainDreamingValue, path: string, min: number, max: number,
  code: DreamingErrorCodeV1 = "DREAMING_INVALID_SCHEMA", reason?: string,
): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) {
    refuseDreaming(code, path, `${path} must be an integer in [${min}, ${max}]`, reason);
  }
  return value;
}

export function sha256JcsHex(value: unknown, domain?: string): string {
  const hash = createHash("sha256");
  if (domain !== undefined) hash.update(domain, "utf8");
  hash.update(canonicalizeJcs(value), "utf8");
  return hash.digest("hex");
}

export function assertValidIanaTimezone(value: PlainDreamingValue, path: string): string {
  const tz = parseNonBlankId(value, path, "DREAMING_INVALID_TIMEZONE");
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
  } catch {
    refuseDreaming("DREAMING_INVALID_TIMEZONE", path, `${path} is not a recognized IANA timezone`);
  }
  return tz;
}

export interface DreamingPassSchedulePolicyV1 {
  readonly schema_version: 1;
  readonly policy_profile_id: string;
  readonly local_iana_timezone: string;
  readonly local_nightly_hour: number;
  readonly local_midday_window_hours: readonly [number, number];
  readonly min_quiescence_before_scheduled_ms: number;
  readonly saturation_token_ratio_threshold: number;
  readonly saturation_min_turn_delta: number;
  readonly saturation_min_byte_delta: number;
  readonly midday_min_noted_turns_delta: number;
  readonly midday_min_noted_text_bytes_delta: number;
  readonly midday_min_closed_sessions_delta: number;
  readonly midday_burst_min_elapsed_ms: number;
  readonly midday_burst_min_closed_sessions_today: number;
  readonly remote_weekly_utc_day_hour: readonly [number, number];
  readonly remote_monthly_utc_day_hour: readonly [number, number];
  readonly remote_cross_repo_utc_day_hour: readonly [number, number];
  readonly max_schedule_jitter_ms: number;
  readonly max_concurrent_remote_passes_global: number;
  readonly max_concurrent_remote_passes_per_tenant: number;
  readonly max_late_sync_revisions_per_window: number;
  readonly max_amended_windows_per_cycle: number;
  readonly min_cross_repo_workspaces: number;
  readonly max_cross_repo_workspaces: number;
  readonly max_coalesced_windows: number;
  readonly policy_digest: Digest;
}

export type DreamingPassSchedulePolicyInputV1 =
  Pick<DreamingPassSchedulePolicyV1, "policy_profile_id" | "local_iana_timezone">
  & Partial<Omit<
    DreamingPassSchedulePolicyV1,
    "schema_version" | "policy_profile_id" | "local_iana_timezone" | "policy_digest"
  >>;

export type AdmittedSchedulePolicyV1 =
  DreamingAdmitted<"schedule_policy", DreamingPassSchedulePolicyV1>;

const POLICY_DOMAIN = "engram-memory/dreaming-schedule-policy/v1\0";
const POLICY_INPUT_KEYS = new Set([
  "policy_profile_id", "local_iana_timezone", "local_nightly_hour", "local_midday_window_hours",
  "min_quiescence_before_scheduled_ms", "saturation_token_ratio_threshold",
  "saturation_min_turn_delta", "saturation_min_byte_delta",
  "midday_min_noted_turns_delta", "midday_min_noted_text_bytes_delta",
  "midday_min_closed_sessions_delta", "midday_burst_min_elapsed_ms",
  "midday_burst_min_closed_sessions_today",
  "remote_weekly_utc_day_hour",
  "remote_monthly_utc_day_hour", "remote_cross_repo_utc_day_hour", "max_schedule_jitter_ms",
  "max_concurrent_remote_passes_global", "max_concurrent_remote_passes_per_tenant",
  "max_late_sync_revisions_per_window", "max_amended_windows_per_cycle",
  "min_cross_repo_workspaces", "max_cross_repo_workspaces", "max_coalesced_windows",
]);
const POLICY_WIRE_KEYS = new Set(["schema_version", "policy_digest", ...POLICY_INPUT_KEYS]);
const POLICY_WIRE_REQUIRED = [...POLICY_WIRE_KEYS];

function parseTuple2(
  value: PlainDreamingValue, path: string, min0: number, max0: number, min1: number, max1: number,
): readonly [number, number] {
  if (!Array.isArray(value) || value.length !== 2) badSchema(path, `${path} must be a 2-tuple`);
  const a = parseIntInRange(value[0]!, `${path}[0]`, min0, max0);
  const b = parseIntInRange(value[1]!, `${path}[1]`, min1, max1);
  return Object.freeze([a, b] as const);
}

function parsePolicyBody(
  rec: ReadDreamingRecord, path: string, allowDefaults: boolean,
): Omit<DreamingPassSchedulePolicyV1, "policy_digest"> {
  const d = DREAMING_POLICY_DEFAULTS_V1;
  const optInt = (k: string, def: number, min: number, max: number): number =>
    Object.hasOwn(rec, k) ? parseIntInRange(rec[k]!, `${path}.${k}`, min, max)
      : allowDefaults ? def : badSchema(`${path}.${k}`, `${path}.${k} is required`);
  const optTuple = (
    k: string, def: readonly [number, number], min0: number, max0: number, min1: number, max1: number,
  ): readonly [number, number] =>
    Object.hasOwn(rec, k) ? parseTuple2(rec[k]!, `${path}.${k}`, min0, max0, min1, max1)
      : allowDefaults ? def : badSchema(`${path}.${k}`, `${path}.${k} is required`);
  const midday = optTuple("local_midday_window_hours", d.local_midday_window_hours, 0, 23, 1, 24);
  if (midday[0] >= midday[1]) {
    badSchema(`${path}.local_midday_window_hours`, "start hour must be strictly less than end hour");
  }
  const satRaw = Object.hasOwn(rec, "saturation_token_ratio_threshold")
    ? rec.saturation_token_ratio_threshold! : d.saturation_token_ratio_threshold;
  if (
    typeof satRaw !== "number"
    || satRaw < d.saturation_token_ratio_min
    || satRaw > d.saturation_token_ratio_max
  ) {
    badSchema(`${path}.saturation_token_ratio_threshold`, "must be in [0.70, 0.95]");
  }
  const maxGlobal = optInt(
    "max_concurrent_remote_passes_global", d.max_concurrent_remote_passes_global, 1, 10_000,
  );
  const maxTenant = optInt(
    "max_concurrent_remote_passes_per_tenant", d.max_concurrent_remote_passes_per_tenant, 1, 10_000,
  );
  if (maxTenant > maxGlobal) {
    badSchema(`${path}.max_concurrent_remote_passes_per_tenant`, "per-tenant cap cannot exceed global cap");
  }
  const minCrossCheck = Object.hasOwn(rec, "min_cross_repo_workspaces")
    ? parseIntInRange(rec.min_cross_repo_workspaces!, `${path}.min_cross_repo_workspaces`, 1, 1_000)
    : d.min_cross_repo_workspaces;
  const maxCrossCheck = Object.hasOwn(rec, "max_cross_repo_workspaces")
    ? parseIntInRange(rec.max_cross_repo_workspaces!, `${path}.max_cross_repo_workspaces`, 1, 1_000)
    : d.max_cross_repo_workspaces;
  if (minCrossCheck > maxCrossCheck) {
    badSchema(`${path}.min_cross_repo_workspaces`, "cross-repo floor cannot exceed ceiling");
  }
  return Object.freeze({
    schema_version: 1 as const,
    policy_profile_id: parseNonBlankId(rec.policy_profile_id!, `${path}.policy_profile_id`),
    local_iana_timezone: assertValidIanaTimezone(rec.local_iana_timezone!, `${path}.local_iana_timezone`),
    local_nightly_hour: optInt("local_nightly_hour", d.local_nightly_hour, 0, 23),
    local_midday_window_hours: midday,
    min_quiescence_before_scheduled_ms: optInt(
      "min_quiescence_before_scheduled_ms", d.min_quiescence_before_scheduled_ms, 0, 86_400_000,
    ),
    saturation_token_ratio_threshold: satRaw,
    saturation_min_turn_delta: optInt("saturation_min_turn_delta", d.saturation_min_turn_delta, 1, 100_000),
    saturation_min_byte_delta: optInt("saturation_min_byte_delta", d.saturation_min_byte_delta, 1, 100_000_000),
    midday_min_noted_turns_delta: optInt(
      "midday_min_noted_turns_delta", d.midday_min_noted_turns_delta, 1, 100_000,
    ),
    midday_min_noted_text_bytes_delta: optInt(
      "midday_min_noted_text_bytes_delta", d.midday_min_noted_text_bytes_delta, 1, 100_000_000,
    ),
    midday_min_closed_sessions_delta: optInt(
      "midday_min_closed_sessions_delta", d.midday_min_closed_sessions_delta, 1, 100_000,
    ),
    midday_burst_min_elapsed_ms: optInt(
      "midday_burst_min_elapsed_ms", d.midday_burst_min_elapsed_ms, 3_600_000, 86_400_000,
    ),
    midday_burst_min_closed_sessions_today: optInt(
      "midday_burst_min_closed_sessions_today", d.midday_burst_min_closed_sessions_today, 1, 100_000,
    ),
    remote_weekly_utc_day_hour: optTuple("remote_weekly_utc_day_hour", d.remote_weekly_utc_day_hour, 0, 6, 0, 23),
    remote_monthly_utc_day_hour: optTuple("remote_monthly_utc_day_hour", d.remote_monthly_utc_day_hour, 1, 28, 0, 23),
    remote_cross_repo_utc_day_hour: optTuple(
      "remote_cross_repo_utc_day_hour", d.remote_cross_repo_utc_day_hour, 0, 6, 0, 23,
    ),
    max_schedule_jitter_ms: optInt("max_schedule_jitter_ms", d.max_schedule_jitter_ms, 1, 86_400_000),
    max_concurrent_remote_passes_global: maxGlobal,
    max_concurrent_remote_passes_per_tenant: maxTenant,
    max_late_sync_revisions_per_window: optInt(
      "max_late_sync_revisions_per_window", d.max_late_sync_revisions_per_window, 1, 100,
    ),
    max_amended_windows_per_cycle: optInt("max_amended_windows_per_cycle", d.max_amended_windows_per_cycle, 1, 100),
    min_cross_repo_workspaces: optInt(
      "min_cross_repo_workspaces", d.min_cross_repo_workspaces, 1, 1_000,
    ),
    max_cross_repo_workspaces: optInt(
      "max_cross_repo_workspaces", d.max_cross_repo_workspaces, 1, 1_000,
    ),
    max_coalesced_windows: optInt(
      "max_coalesced_windows", d.max_coalesced_windows, 1, 10_000,
    ),
  });
}

export function verifyPolicyRecord(rec: ReadDreamingRecord, path: string): AdmittedSchedulePolicyV1 {
  assertClosedKeys(rec, path, POLICY_WIRE_KEYS, POLICY_WIRE_REQUIRED);
  if (rec.schema_version !== 1) badSchema(`${path}.schema_version`, "schema_version must be 1");
  const body = parsePolicyBody(rec, path, false);
  const expected = `sha256:${sha256JcsHex(body, POLICY_DOMAIN)}` as Digest;
  const stated = parseDigest(rec.policy_digest!, `${path}.policy_digest`);
  if (stated !== expected) {
    refuseDreaming("DREAMING_INVALID_POLICY_DIGEST", `${path}.policy_digest`, "policy_digest mismatch");
  }
  return Object.freeze({ ...body, policy_digest: stated }) as AdmittedSchedulePolicyV1;
}

export function createDreamingSchedulePolicyV1(input: unknown): DreamingResultV1<AdmittedSchedulePolicyV1> {
  return enterDreaming("policy", () => {
    const rec = readRootRecordOnce(input, "policy");
    assertClosedKeys(rec, "policy", POLICY_INPUT_KEYS, ["policy_profile_id", "local_iana_timezone"]);
    const body = parsePolicyBody(rec, "policy", true);
    const policy_digest = `sha256:${sha256JcsHex(body, POLICY_DOMAIN)}` as Digest;
    return Object.freeze({ ...body, policy_digest }) as AdmittedSchedulePolicyV1;
  });
}

export function verifyDreamingSchedulePolicyV1(rawPolicy: unknown): DreamingResultV1<AdmittedSchedulePolicyV1> {
  return enterDreaming("policy", () => verifyPolicyRecord(readRootRecordOnce(rawPolicy, "policy"), "policy"));
}

export interface GraphSyncHighWaterCursorV1 {
  readonly workspace_id: string;
  readonly through_cursor: Cursor;
  readonly kernel_tx_digest: Digest;
  readonly synced_at: Instant;
}

export interface GraphSyncBarrierReceiptV1 {
  readonly schema_version: 1;
  readonly tenant_id: string;
  readonly synced_workspace_ids: readonly string[];
  readonly high_water_cursors: readonly GraphSyncHighWaterCursorV1[];
  readonly lagging_replica_ids: readonly string[];
  readonly kernel_fencing_epoch: number;
  readonly barrier_digest: Digest;
}

export type GraphSyncBarrierInputV1 = Omit<
  GraphSyncBarrierReceiptV1,
  "schema_version" | "barrier_digest"
>;

export type AdmittedSyncBarrierV1 =
  DreamingAdmitted<"sync_barrier", GraphSyncBarrierReceiptV1>;

const BARRIER_DOMAIN = "engram-memory/dreaming-sync-barrier/v1\0";
const BARRIER_INPUT_KEYS = new Set([
  "tenant_id", "synced_workspace_ids", "high_water_cursors",
  "lagging_replica_ids", "kernel_fencing_epoch",
]);
const BARRIER_INPUT_REQUIRED = [...BARRIER_INPUT_KEYS];
const BARRIER_WIRE_KEYS = new Set(["schema_version", "barrier_digest", ...BARRIER_INPUT_KEYS]);
const BARRIER_WIRE_REQUIRED = [...BARRIER_WIRE_KEYS];
const HWC_KEYS = new Set(["workspace_id", "through_cursor", "kernel_tx_digest", "synced_at"]);
const HWC_REQUIRED = [...HWC_KEYS];

export function parseSortedUniqueIds(
  value: PlainDreamingValue, path: string, min: number, max: number,
  code: DreamingErrorCodeV1 = "DREAMING_INVALID_SCHEMA", reason?: string,
): readonly string[] {
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    refuseDreaming(code, path, `${path} must have [${min}, ${max}] entries`, reason);
  }
  const out: string[] = [];
  for (let i = 0; i < value.length; i += 1) {
    const id = parseNonBlankId(value[i]!, `${path}[${i}]`, code, reason);
    if (i > 0 && out[i - 1]! >= id) {
      refuseDreaming(code, `${path}[${i}]`, `${path} must be strictly sorted and unique`, reason);
    }
    out.push(id);
  }
  return Object.freeze(out);
}

function parseBarrierBody(
  rec: ReadDreamingRecord, path: string, code: DreamingErrorCodeV1, reason?: string,
): Omit<GraphSyncBarrierReceiptV1, "barrier_digest"> {
  const tenant_id = parseNonBlankId(rec.tenant_id!, `${path}.tenant_id`, code, reason);
  const synced_workspace_ids = parseSortedUniqueIds(
    rec.synced_workspace_ids!, `${path}.synced_workspace_ids`, 1, 1_000, code, reason,
  );
  const rawHwc = rec.high_water_cursors!;
  if (!Array.isArray(rawHwc) || rawHwc.length !== synced_workspace_ids.length) {
    refuseDreaming(code, `${path}.high_water_cursors`, "must match synced_workspace_ids length", reason);
  }
  const high_water_cursors: GraphSyncHighWaterCursorV1[] = [];
  for (let i = 0; i < rawHwc.length; i += 1) {
    const itemPath = `${path}.high_water_cursors[${i}]`;
    const entry = rawHwc[i]!;
    if (!isPlainDreamingRecord(entry)) refuseDreaming(code, itemPath, "must be a plain object", reason);
    assertClosedKeys(entry, itemPath, HWC_KEYS, HWC_REQUIRED, code, reason);
    const workspace_id = parseNonBlankId(entry.workspace_id!, `${itemPath}.workspace_id`, code, reason);
    if (workspace_id !== synced_workspace_ids[i]) {
      refuseDreaming(code, `${itemPath}.workspace_id`, "must align 1-to-1 with synced_workspace_ids", reason);
    }
    const { cursor: through_cursor } = parseCursorBigInt(
      entry.through_cursor!, `${itemPath}.through_cursor`, code, reason,
    );
    const kernel_tx_digest = parseDigest(entry.kernel_tx_digest!, `${itemPath}.kernel_tx_digest`, code, reason);
    const { iso: synced_at } = parseInstantMs(entry.synced_at!, `${itemPath}.synced_at`, code, reason);
    high_water_cursors.push(Object.freeze({ workspace_id, through_cursor, kernel_tx_digest, synced_at }));
  }
  const lagging_replica_ids = parseSortedUniqueIds(
    rec.lagging_replica_ids!, `${path}.lagging_replica_ids`, 0, 1_000, code, reason,
  );
  const kernel_fencing_epoch = parseIntInRange(
    rec.kernel_fencing_epoch!, `${path}.kernel_fencing_epoch`, 1, Number.MAX_SAFE_INTEGER, code, reason,
  );
  return Object.freeze({
    schema_version: 1 as const,
    tenant_id,
    synced_workspace_ids,
    high_water_cursors: Object.freeze(high_water_cursors),
    lagging_replica_ids,
    kernel_fencing_epoch,
  });
}

export function verifyBarrierRecord(
  rec: ReadDreamingRecord, path: string, failCode: DreamingErrorCodeV1 = "DREAMING_INVALID_SCHEMA",
): AdmittedSyncBarrierV1 {
  const schemaReason = failCode === "MISSING_GRAPH_SYNC_BARRIER" ? "barrier_schema_invalid" : undefined;
  assertClosedKeys(rec, path, BARRIER_WIRE_KEYS, BARRIER_WIRE_REQUIRED, failCode, schemaReason);
  if (rec.schema_version !== 1) {
    refuseDreaming(failCode, `${path}.schema_version`, "schema_version must be 1", schemaReason);
  }
  const body = parseBarrierBody(rec, path, failCode, schemaReason);
  const stated = parseDigest(rec.barrier_digest!, `${path}.barrier_digest`, failCode, schemaReason);
  const expected = `sha256:${sha256JcsHex(body, BARRIER_DOMAIN)}` as Digest;
  if (stated !== expected) {
    refuseDreaming(
      "MISSING_GRAPH_SYNC_BARRIER", `${path}.barrier_digest`, "barrier_digest mismatch", "barrier_digest_mismatch",
    );
  }
  return Object.freeze({ ...body, barrier_digest: stated }) as AdmittedSyncBarrierV1;
}

export function createGraphSyncBarrierReceiptV1(input: unknown): DreamingResultV1<AdmittedSyncBarrierV1> {
  return enterDreaming("barrier", () => {
    const rec = readRootRecordOnce(input, "barrier");
    assertClosedKeys(rec, "barrier", BARRIER_INPUT_KEYS, BARRIER_INPUT_REQUIRED);
    const body = parseBarrierBody(rec, "barrier", "DREAMING_INVALID_SCHEMA");
    const barrier_digest = `sha256:${sha256JcsHex(body, BARRIER_DOMAIN)}` as Digest;
    return Object.freeze({ ...body, barrier_digest }) as AdmittedSyncBarrierV1;
  });
}

export function verifyGraphSyncBarrierReceiptV1(rawBarrier: unknown): DreamingResultV1<AdmittedSyncBarrierV1> {
  return enterDreaming("barrier", () => verifyBarrierRecord(readRootRecordOnce(rawBarrier, "barrier"), "barrier"));
}

export interface DreamingWatermarkRowV1 {
  readonly trigger: DreamingTriggerKindV1;
  readonly last_completed_window_id?: string;
  readonly deterministic_through_cursor: Cursor;
  readonly model_synthesis_through_cursor: Cursor;
  readonly last_pass_at?: Instant;
}

export interface DreamingLocalActivitySnapshotV1 {
  readonly current_journal_cursor: Cursor;
  readonly noted_turns_since_cursor: number;
  readonly noted_turn_text_bytes_since_cursor: number;
  readonly closed_sessions_since_cursor: number;
  readonly closed_sessions_today: number;
  readonly last_interactive_activity_at?: Instant;
}

export interface DreamingContextSaturationEventV1 {
  readonly session_id: string;
  readonly event_recorded: boolean;
  readonly extraction_sweep_scheduled: boolean;
  readonly observed_token_ratio: number;
  readonly through_ordinal: number;
  readonly event_cursor: Cursor;
  readonly turns_since_last_saturation: number;
  readonly bytes_since_last_saturation: number;
  readonly last_saturation_ordinal?: number;
}

export interface DreamingLateSyncSliceV1 {
  readonly base_window_id: string;
  readonly previous_revision: number;
  readonly prior_through_cursor: Cursor;
  readonly new_through_cursor: Cursor;
  readonly admitted_record_count: number;
  readonly window_closed_at: Instant;
}

export interface DreamingLocalTriggerInputV1 {
  readonly plane: "embedded-local";
  readonly tenant_id: string;
  readonly workspace_id: string;
  readonly policy: DreamingPassSchedulePolicyV1;
  readonly local_activity: DreamingLocalActivitySnapshotV1;
  readonly watermarks?: {
    readonly nightly?: DreamingWatermarkRowV1;
    readonly midday?: DreamingWatermarkRowV1;
    readonly context_saturation?: DreamingWatermarkRowV1;
  };
  readonly context_saturation_event?: DreamingContextSaturationEventV1;
}

/** Canonical remote window ids carry an explicit revision suffix:
 * non-amendment weekly/monthly/cross-repository passes use `:rev0`
 * (for example `iso-week:2026-W46:rev0`), and late-sync amendments use
 * `:rev<n>` with n >= 1. Watermark window ids accept both the suffixed
 * and the legacy unsuffixed forms. */
export interface DreamingRemoteTriggerInputV1 {
  readonly plane: "external-host";
  readonly tenant_id: string;
  readonly workspace_id?: string;
  readonly policy: DreamingPassSchedulePolicyV1;
  readonly remote_triggers: readonly RemoteDreamingTriggerKindV1[];
  readonly sync_barrier?: GraphSyncBarrierReceiptV1;
  readonly watermarks?: {
    readonly weekly?: DreamingWatermarkRowV1;
    readonly monthly?: DreamingWatermarkRowV1;
    readonly cross_repository?: DreamingWatermarkRowV1;
  };
  readonly late_sync_slices?: readonly DreamingLateSyncSliceV1[];
}

export type DreamingTriggerEvaluationInputV1 =
  | DreamingLocalTriggerInputV1
  | DreamingRemoteTriggerInputV1;

export interface DreamingScheduledPassV1 {
  readonly plane: DreamingExecutionPlaneV1;
  readonly trigger: DreamingPassExecutionTriggerKindV1;
  readonly priority: "backfill" | "interactive";
  readonly canonical_window_id: string;
  readonly coalesced_window_ids: readonly string[];
  readonly is_catchup: boolean;
  readonly from_journal_cursor: Cursor;
  readonly through_journal_cursor: Cursor;
  readonly idempotency_key: AdmittedPassIdempotencyKeyV1;
  readonly trigger_reason?: "midday_window_activity" | "inter_session_burst";
  readonly schedule_offset_ms?: number;
  readonly not_before_at?: Instant;
  readonly barrier_digest?: Digest;
  readonly coalesced_slice_count?: number;
  readonly total_admitted_records?: number;
}

export interface DreamingEmptyWindowReceiptV1 {
  readonly schema_version: 1;
  readonly plane: DreamingExecutionPlaneV1;
  readonly trigger: DreamingTriggerKindV1;
  readonly canonical_window_id: string;
  readonly coalesced_window_ids: readonly string[];
  readonly through_cursor: Cursor;
  readonly model_calls: 0;
  readonly recorded_at: Instant;
  readonly receipt_digest: Digest;
}

export interface DreamingDeferredTriggerV1 {
  readonly trigger: DreamingPassExecutionTriggerKindV1;
  readonly reason: string;
  readonly remaining_quiescence_ms?: number;
}

export interface DreamingSupersededWindowV1 {
  readonly trigger: "mid-day" | "context-saturation";
  readonly window_id: string;
  readonly reason: "superseded_by_nightly";
}

export interface DreamingAbsorbedWindowV1 {
  readonly base_window_id: string;
  readonly reason: "revision_cap_exceeded" | "cycle_window_cap_exceeded";
  readonly previous_revision: number;
  readonly coalesced_slice_count: number;
}

export interface DreamingTriggerEvaluationOutcomeV1 {
  readonly evaluated_at: Instant;
  readonly plane: DreamingExecutionPlaneV1;
  readonly scheduled_passes: readonly DreamingScheduledPassV1[];
  readonly empty_window_receipts: readonly DreamingEmptyWindowReceiptV1[];
  readonly deferred_triggers: readonly DreamingDeferredTriggerV1[];
  readonly superseded_windows: readonly DreamingSupersededWindowV1[];
  readonly absorbed_windows: readonly DreamingAbsorbedWindowV1[];
}

export interface DreamingPassIdempotencyInputV1 {
  readonly plane: DreamingExecutionPlaneV1;
  readonly tenant_id: string;
  readonly workspace_scope_digest: Digest;
  readonly trigger: DreamingPassExecutionTriggerKindV1;
  readonly canonical_window_id: string;
  readonly from_journal_cursor: Cursor;
  readonly through_journal_cursor: Cursor;
  readonly policy_digest: Digest;
}

export interface DreamingArtifactIdempotencyInputV1 {
  readonly pass_idempotency_key: IdempotencyKey;
  readonly artifact_kind: DreamingArtifactKindV1;
  readonly canonical_subject_key: string;
  readonly sorted_citation_digests: readonly Digest[];
}

export interface DreamingRefusalExtinctionInputV1 {
  readonly target_domain: string;
  readonly canonical_subject_key: string;
  readonly sorted_citation_digests: readonly Digest[];
  readonly track_template_version: string;
}

export interface DreamingScheduleJitterInputV1 {
  readonly tenant_id: string;
  readonly workspace_scope_key: string;
  readonly trigger: RemoteDreamingTriggerKindV1;
  readonly max_schedule_jitter_ms: number;
}

export interface DreamingCommitTargetV1 {
  readonly record_id: string;
  readonly operation: DreamingCommitOperationV1;
  readonly track_controlled: boolean;
}

export interface DreamingCommitCitationStatusV1 {
  readonly source_record_id: string;
  readonly live_status: DreamingSourceLiveStatusV1;
  readonly deny_list_matched: boolean;
}

export interface DreamingCommitCandidateV1 {
  readonly candidate_id: string;
  readonly citations: readonly DreamingCommitCitationStatusV1[];
}

export interface DreamingCommitPreconditionInputV1 {
  readonly plane: DreamingExecutionPlaneV1;
  readonly acquired_storage_fencing_epoch: number;
  readonly live_storage_fencing_epoch: number;
  readonly acquired_scheduler_fencing_epoch?: number;
  readonly live_scheduler_fencing_epoch?: number;
  readonly targets: readonly DreamingCommitTargetV1[];
  readonly candidates: readonly DreamingCommitCandidateV1[];
}

export interface DreamingDroppedCandidateV1 {
  readonly candidate_id: string;
  readonly reason: "omitted_source_invalidated";
  readonly invalidated_source_record_ids: readonly string[];
}

export interface DreamingCommitPreconditionOutcomeV1 {
  readonly admitted_candidate_ids: readonly string[];
  readonly dropped_candidates: readonly DreamingDroppedCandidateV1[];
}

/** Compile-time proof that internal contract helpers reject unbranded inputs. Never called. */
function contractBrandsAreRequired(
  rawRec: PlainDreamingRecord, rawPolicy: DreamingPassSchedulePolicyV1,
  rawBarrier: GraphSyncBarrierReceiptV1, rawInstant: { readonly iso: Instant; readonly ms: number },
): void {
  // @ts-expect-error unbranded plain record cannot enter parsePolicyBody
  parsePolicyBody(rawRec, "policy", true);
  // @ts-expect-error unbranded plain record cannot enter verifyPolicyRecord
  verifyPolicyRecord(rawRec, "policy");
  // @ts-expect-error unbranded plain record cannot enter parseBarrierBody
  parseBarrierBody(rawRec, "barrier", "DREAMING_INVALID_SCHEMA");
  // @ts-expect-error unbranded plain record cannot enter verifyBarrierRecord
  verifyBarrierRecord(rawRec, "barrier");
  // @ts-expect-error schedule policy brand cannot be forged structurally
  const p: AdmittedSchedulePolicyV1 = rawPolicy;
  // @ts-expect-error sync barrier brand cannot be forged structurally
  const b: AdmittedSyncBarrierV1 = rawBarrier;
  // @ts-expect-error clock instant brand cannot be forged structurally
  const t: AdmittedClockInstantV1 = rawInstant;
  void [p, b, t, contractBrandsAreRequired];
}
