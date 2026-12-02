import {
  computePromotionExtinctionDigestV1,
  invalidateRecalledMarksV1,
  selectForgottenPermanentFactsV1,
  verifyPromotionAuthorshipV1,
  verifyPromotionEligibilityV1,
  verifyPromotionOverwriteGuardV1,
  verifyPromotionResubmissionV1,
  verifyTrackTemplateEvolutionRequestV1,
  FORGOTTEN_DELIVERY_WINDOW_V1,
  DREAMING_SERVICE_NHI_ID_V1,
} from "../../engram-memory/dist/dreaming-promotion.js";
import { readPlainOnce } from "../../engram-memory/dist/dreaming-contracts.js";
import {
  SHADOW_GATE_STATES_V1,
  type ShadowGateStateV1,
} from "../../engram-memory/dist/dreaming-shadow.js";
import {
  PROMOTION_CANDIDATE_KINDS_V1,
  type PromotionCandidateKindV1,
} from "./promotion-contracts.js";

export * from "./promotion-contracts.js";
export {
  computePromotionExtinctionDigestV1,
  invalidateRecalledMarksV1,
  selectForgottenPermanentFactsV1,
  verifyPromotionAuthorshipV1,
  verifyPromotionEligibilityV1,
  verifyPromotionOverwriteGuardV1,
  verifyPromotionResubmissionV1,
  verifyTrackTemplateEvolutionRequestV1,
  FORGOTTEN_DELIVERY_WINDOW_V1,
  DREAMING_SERVICE_NHI_ID_V1,
};

export const DREAMING_RECALL_ELIGIBLE_GATE_STATE_V1 =
  "threshold_met_eligible" as const satisfies ShadowGateStateV1;
// Row 68 vocabulary reuse (PD-08): the gate literals come from
// engram-memory/dreaming-shadow.ts SHADOW_GATE_STATES_V1, not a local copy.
// The hand-off trusts a bare caller string at this in-process composition
// layer; the evaluated digest-bound check isShadowEmissionAllowedV1
// (tenant/workspace/lineage/domain/drafter binding) stays in row 68.
const DREAMING_RECALL_GATE_STATES_V1: ReadonlySet<string> = new Set(
  SHADOW_GATE_STATES_V1,
);

declare const DREAMING_RECALL_BRAND: unique symbol;
export type AdmittedDreamingRecallV1 = {
  readonly schema_version: 1;
  readonly record_id: string;
  readonly pass_idempotency_key: string;
  readonly source_digest_sha256: string;
  readonly created_at: string;
  readonly authored_by: "dreaming";
  readonly disclosure: "ref";
  readonly record_text: string;
  readonly source_event_ids: readonly string[];
} & { readonly [DREAMING_RECALL_BRAND]: "recall" };

export type DreamingRecallResultV1 =
  | { readonly ok: true; readonly value: {
    readonly withheld: boolean; readonly window_size: number;
    readonly recalls: readonly AdmittedDreamingRecallV1[] } }
  | { readonly ok: false; readonly refusal: { readonly code: string;
    readonly path: string; readonly message: string;
    readonly reason?: string } };

function recallRefusal(code: string, path: string, message: string,
  reason?: string): DreamingRecallResultV1 {
  return reason === undefined
    ? { ok: false as const, refusal: { code, path, message } }
    : { ok: false as const, refusal: { code, path, message, reason } };
}

const RECALL_TOP_KEYS: ReadonlySet<string> = new Set(["session_id",
  "memory_identity", "pass_idempotency_key", "stored_requests",
  "candidate_records", "shadow_gate_state", "session_files"]);
const RECALL_CAND_KEYS: ReadonlySet<string> = new Set(["record_id", "state",
  "retention_expires_at", "valid_time_t_end", "source_digest_sha256",
  "record_text", "record_files", "source_event_ids"]);

function isRecallId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 512 &&
    value.trim() === value && !UNPAIRED_RECALL_RE.test(value) && !CONTROL_RECALL_RE.test(value);
}

const UNPAIRED_RECALL_RE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const CONTROL_RECALL_RE = /[\u0000-\u001F\u007F]/;

function readFileList(value: unknown, path: string): readonly string[] {
  if (!Array.isArray(value)) throw new Error(`${path} must be a file list`);
  // Descriptor-based dense-array read (MAJOR-2): never invoke getters, refuse
  // extra own array properties, symbols, holes and non-data descriptors, so
  // hostile nested shapes never execute. L0 enforces the same discipline plus
  // the total-size cap; the entry snapshot below already applied it once.
  if (Reflect.getPrototypeOf(value) !== Array.prototype) {
    throw new Error(`${path} must be a plain array`);
  }
  const keys = Reflect.ownKeys(value);
  const count = keys.length - 1;
  const lenDesc = Reflect.getOwnPropertyDescriptor(value, "length");
  if (!lenDesc || lenDesc.value !== count || keys[count] !== "length") {
    throw new Error(`${path} must be a dense array`);
  }
  const out: string[] = [];
  for (let i = 0; i < count; i += 1) {
    if (keys[i] !== String(i)) throw new Error(`${path} must be a dense array`);
    const desc = Reflect.getOwnPropertyDescriptor(value, String(i));
    if (!desc || !("value" in desc) || desc.enumerable !== true) {
      throw new Error(`${path}[${i}] must be an enumerable data element`);
    }
    const item = desc.value;
    if (!isRecallId(item)) throw new Error(`${path}[${i}] must be a file id`);
    out.push(item);
  }
  return Object.freeze(out);
}

export interface DreamingPromotionRouteChecksV1 {
  readonly overwrite?: unknown;
  readonly eligibility?: unknown;
  readonly authorship?: unknown;
  readonly resubmission?: unknown;
  readonly template_request?: unknown;
}

export interface DreamingPromotionRouteInputV1 {
  readonly candidate_kind: PromotionCandidateKindV1;
  readonly checks: DreamingPromotionRouteChecksV1;
}

const ROUTE_KEYS: ReadonlySet<string> = new Set(["candidate_kind", "checks"]);
const CHECK_KEYS: ReadonlySet<string> = new Set(["overwrite", "eligibility", "authorship",
  "resubmission", "template_request"]);

export interface DreamingPromotionRouteClearanceV1 {
  readonly candidate_kind: PromotionCandidateKindV1;
}

export type DreamingPromotionRouteResultV1 =
  | { readonly ok: true; readonly value: DreamingPromotionRouteClearanceV1 }
  | { readonly ok: false; readonly refusal: { readonly code: string;
    readonly path: string; readonly message: string; readonly reason?: string } };

function routeRefusal(code: string, path: string, message: string,
  reason?: string): DreamingPromotionRouteResultV1 {
  return reason === undefined
    ? { ok: false as const, refusal: { code, path, message } }
    : { ok: false as const, refusal: { code, path, message, reason } };
}

/**
 * Snapshots one object level through its descriptors, reading each property
 * exactly once and never invoking getters. Mirrors the L0 entry discipline
 * (`readRootRecordOnce`): revoked Proxies throw on the descriptor read,
 * getters and symbol keys are not plain data. Any failure throws and the
 * caller maps it to a `DREAMING_INVALID_SCHEMA` refusal, so the router never
 * throws past its entry (B1).
 */
function snapshotRouteLevel(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("route level must be a plain object");
  }
  const proto = Reflect.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    throw new Error("route level must be a plain object");
  }
  const out: Record<string, unknown> = {};
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string" || key === "__proto__") {
      throw new Error("route level forbids symbol and __proto__ keys");
    }
    const desc = Reflect.getOwnPropertyDescriptor(value, key);
    if (!desc || !("value" in desc) || desc.enumerable !== true) {
      throw new Error("route level must hold enumerable data properties");
    }
    out[key] = desc.value;
  }
  return out;
}

/**
 * Routes the four promotion paths of `S3 §3.2` to the L0 verifiers in order
 * and returns the first refusal, or a clearance naming the routed kind.
 * Path 1 (cross-session permanent lesson) runs the overwrite guard and the
 * `D1` authorship gate: the service drafts, a third party reviews, and the
 * service never admits (`S3 matrix` row 1). Resubmission stays exclusive to
 * the Track-gated paths, whose terminal refusals carry extinction markers.
 */
export function routeDreamingPromotionV1(input: unknown)
  : DreamingPromotionRouteResultV1 {
  try {
    return routeOnce(input);
  } catch {
    return routeRefusal("DREAMING_INVALID_SCHEMA", "route",
      "route must be readable as plain data");
  }
}

function routeOnce(input: unknown): DreamingPromotionRouteResultV1 {
  const rec = snapshotRouteLevel(input);
  for (const key of Object.keys(rec)) {
    if (!ROUTE_KEYS.has(key)) {
      return routeRefusal("DREAMING_INVALID_SCHEMA", `route.${key}`,
        `route.${key} is not allowed`);
    }
  }
  if (!Object.hasOwn(rec, "candidate_kind") || !Object.hasOwn(rec, "checks")) {
    return routeRefusal("DREAMING_INVALID_SCHEMA", "route",
      "route requires candidate_kind and checks");
  }
  const kind = rec.candidate_kind as string;
  if (!(PROMOTION_CANDIDATE_KINDS_V1 as readonly string[]).includes(kind)) {
    return routeRefusal("DREAMING_INVALID_SCHEMA", "route.candidate_kind",
      "route.candidate_kind must be a promotion candidate kind");
  }
  const checks = snapshotRouteLevel(rec.checks);
  for (const key of Object.keys(checks)) {
    if (!CHECK_KEYS.has(key)) {
      return routeRefusal("DREAMING_INVALID_SCHEMA", `route.checks.${key}`,
        `route.checks.${key} is not allowed`);
    }
  }
  const run = (name: keyof DreamingPromotionRouteChecksV1,
    fn: (value: unknown) => { readonly ok: boolean; readonly refusal?: {
      readonly code: string; readonly path: string;
      readonly message: string; readonly reason?: string } })
    : DreamingPromotionRouteResultV1 | null => {
    // Each check slot was snapshotted exactly once above; the local read
    // below verifies the value that was snapshotted (B1).
    const slot = checks[name] as unknown;
    if (slot === undefined) {
      return routeRefusal("DREAMING_INVALID_SCHEMA", `route.checks.${name}`,
        `route.checks.${name} is required for ${kind}`);
    }
    const out = fn(slot);
    return out.ok ? null : { ok: false as const, refusal: out.refusal! };
  };
  const steps: Array<() => DreamingPromotionRouteResultV1 | null> = [];
  if (kind === "permanent-lesson") {
    steps.push(() => run("overwrite", verifyPromotionOverwriteGuardV1));
    steps.push(() => run("authorship", verifyPromotionAuthorshipV1));
  } else if (kind === "track-proposal") {
    steps.push(() => run("overwrite", verifyPromotionOverwriteGuardV1));
    steps.push(() => run("eligibility", verifyPromotionEligibilityV1));
    steps.push(() => run("authorship", verifyPromotionAuthorshipV1));
    steps.push(() => run("resubmission", verifyPromotionResubmissionV1));
  } else if (kind === "track-template-evolution") {
    steps.push(() => run("template_request", verifyTrackTemplateEvolutionRequestV1));
  } else {
    steps.push(() => run("authorship", verifyPromotionAuthorshipV1));
    steps.push(() => run("resubmission", verifyPromotionResubmissionV1));
  }
  for (const step of steps) {
    const refusal = step();
    if (refusal !== null) return refusal;
  }
  return { ok: true, value: { candidate_kind: kind as PromotionCandidateKindV1 } };
}

export function selectDreamingRecallForDeliveryV1(input: unknown, clock: unknown)
  : DreamingRecallResultV1 {
  try {
    return recallOnce(input, clock);
  } catch {
    return recallRefusal("DREAMING_INVALID_SCHEMA", "recall",
      "recall must be readable as plain data");
  }
}
function recallOnce(input: unknown, clock: unknown): DreamingRecallResultV1 {
  // MAJOR-2: snapshot the full selector input through the L0 descriptor-based
  // plain reader before any field use. readPlainOnce detaches every data
  // descriptor once without invoking getters, refuses revoked proxies, symbol
  // keys, non-dense arrays and extra own array properties, enforces the L0
  // total-size discipline (1M cap, 64 depth) and well-formed Unicode, and
  // normalizes every string to NFC (MAJOR-1). All reads below run on the
  // frozen normalized snapshot, so hostile nested shapes never execute.
  let normalized: unknown;
  try {
    normalized = readPlainOnce(input, "recall");
  } catch {
    return recallRefusal("DREAMING_INVALID_SCHEMA", "recall",
      "recall must be readable as plain data");
  }
  const rec = snapshotRouteLevel(normalized);
  for (const key of Object.keys(rec)) {
    if (!RECALL_TOP_KEYS.has(key)) {
      return recallRefusal("DREAMING_INVALID_SCHEMA", `recall.${key}`,
        `recall.${key} is not allowed`);
    }
  }
  for (const key of RECALL_TOP_KEYS) {
    if (!Object.hasOwn(rec, key)) {
      return recallRefusal("DREAMING_INVALID_SCHEMA", `recall.${key}`,
        `recall.${key} is required`);
    }
  }
  const gateState = rec.shadow_gate_state as unknown;
  if (typeof gateState !== "string" || !DREAMING_RECALL_GATE_STATES_V1.has(gateState)) {
    return recallRefusal("DREAMING_INVALID_SCHEMA", "recall.shadow_gate_state",
      "recall.shadow_gate_state must be a shadow gate state");
  }
  let sessionFiles: readonly string[];
  try {
    sessionFiles = readFileList(rec.session_files, "recall.session_files");
  } catch {
    return recallRefusal("DREAMING_INVALID_SCHEMA", "recall.session_files",
      "recall.session_files must be a file list");
  }
  if (!Array.isArray(rec.stored_requests)) {
    return recallRefusal("DREAMING_INVALID_SCHEMA", "recall.stored_requests",
      "recall.stored_requests must be a request list");
  }
  if (!Array.isArray(rec.candidate_records)) {
    return recallRefusal("DREAMING_INVALID_SCHEMA", "recall.candidate_records",
      "recall.candidate_records must be a record list");
  }
  const rawCands = rec.candidate_records as readonly unknown[];
  const l0Cands: Record<string, unknown>[] = [];
  const extras = new Map<string, { text: string; files: readonly string[]; events: readonly string[] }>();
  for (let i = 0; i < rawCands.length; i += 1) {
    const base = `recall.candidate_records[${i}]`;
    let cand: Record<string, unknown>;
    try {
      cand = snapshotRouteLevel(rawCands[i]);
    } catch {
      return recallRefusal("DREAMING_INVALID_SCHEMA", base, `${base} must be plain data`);
    }
    for (const key of Object.keys(cand)) {
      if (!RECALL_CAND_KEYS.has(key)) {
        return recallRefusal("DREAMING_INVALID_SCHEMA", `${base}.${key}`,
          `${base}.${key} is not allowed`);
      }
    }
    for (const key of RECALL_CAND_KEYS) {
      if (!Object.hasOwn(cand, key)) {
        return recallRefusal("DREAMING_INVALID_SCHEMA", `${base}.${key}`,
          `${base}.${key} is required`);
      }
    }
    const text = cand.record_text as unknown;
    if (typeof text !== "string" || text.length < 1 || text.length > 65536) {
      return recallRefusal("DREAMING_INVALID_SCHEMA", `${base}.record_text`,
        `${base}.record_text must be 1..65536 chars`);
    }
    // MAJOR-2: refuse malformed Unicode like every sibling string path
    // (snapshot already enforces it; this keeps the builder-owned field
    // explicit so a lone unpaired surrogate never reaches view text).
    if (UNPAIRED_RECALL_RE.test(text)) {
      return recallRefusal("DREAMING_INVALID_SCHEMA", `${base}.record_text`,
        `${base}.record_text must be well-formed Unicode`);
    }
    let files: readonly string[];
    try {
      files = readFileList(cand.record_files, `${base}.record_files`);
    } catch {
      return recallRefusal("DREAMING_INVALID_SCHEMA", `${base}.record_files`,
        `${base}.record_files must be a file list`);
    }
    const rawEvents = cand.source_event_ids as unknown;
    if (!Array.isArray(rawEvents) || rawEvents.length < 1) {
      return recallRefusal("DREAMING_INVALID_SCHEMA", `${base}.source_event_ids`,
        `${base}.source_event_ids needs at least one cited event`);
    }
    const events: string[] = [];
    for (let j = 0; j < rawEvents.length; j += 1) {
      const ev = (rawEvents as readonly unknown[])[j];
      if (!isRecallId(ev)) {
        return recallRefusal("DREAMING_INVALID_SCHEMA", `${base}.source_event_ids[${j}]`,
          `${base}.source_event_ids[${j}] must be an event id`);
      }
      events.push(ev);
    }
    const rid = cand.record_id as unknown;
    if (!isRecallId(rid)) {
      return recallRefusal("DREAMING_INVALID_SCHEMA", `${base}.record_id`,
        `${base}.record_id must be an event id`);
    }
    // MAJOR-1: extras keyed by the NFC form (entry snapshot normalizes, L0
    // marks are NFC), so the join below matches decomposed input and the
    // duplicate check runs on the normalized form.
    if (extras.has(rid)) {
      return recallRefusal("DREAMING_INVALID_SCHEMA", `${base}.record_id`,
        `${base}.record_id is duplicated`, "duplicate_record_id");
    }
    extras.set(rid, { text, files: files, events: Object.freeze(events) });
    l0Cands.push({ record_id: cand.record_id, state: cand.state,
      retention_expires_at: cand.retention_expires_at,
      valid_time_t_end: cand.valid_time_t_end,
      source_digest_sha256: cand.source_digest_sha256 });
  }
  const l0Input = { session_id: rec.session_id, memory_identity: rec.memory_identity,
    pass_idempotency_key: rec.pass_idempotency_key,
    stored_requests: rec.stored_requests, candidate_records: l0Cands };
  const l0 = selectForgottenPermanentFactsV1(l0Input, clock);
  if (l0.ok === false) {
    const r = l0.refusal as { readonly code: string; readonly path: string;
      readonly message: string; readonly reason?: string };
    return r.reason === undefined
      ? { ok: false as const, refusal: { code: r.code, path: r.path, message: r.message } }
      : { ok: false as const, refusal: { code: r.code, path: r.path, message: r.message, reason: r.reason } };
  }
  // MINOR-2: SJ-13 treats every hand-off recall as a non-shadow emission gated
  // here (S3:352 deterministic recall versus S3:353 quarantined lessons, SJ
  // section 7 point 4; row 68 blocks every non-shadow emission when
  // circuit-broken). Permanent facts and drafted lessons alike wait for
  // threshold_met_eligible at this layer; no split predicate is built.
  if (l0.value.withheld === true || gateState !== DREAMING_RECALL_ELIGIBLE_GATE_STATE_V1) {
    return { ok: true, value: { withheld: l0.value.withheld,
      window_size: l0.value.window_size, recalls: Object.freeze([]) } };
  }
  // MINOR-6: file reach is exact NFC string intersection. session_files is
  // the already-expanded reach set supplied by the caller; the S3:547
  // citation/entity hop expansion is owned by the caller, not recomputed here.
  const sessionSet = new Set(sessionFiles);
  const recalls: AdmittedDreamingRecallV1[] = [];
  for (const mark of l0.value.marks) {
    const extra = extras.get(mark.record_id);
    if (extra === undefined) continue;
    let within = false;
    for (const f of extra.files) {
      if (sessionSet.has(f)) { within = true; break; }
    }
    if (!within) continue;
    recalls.push(Object.freeze({ schema_version: 1 as const, record_id: mark.record_id,
      pass_idempotency_key: mark.pass_idempotency_key,
      source_digest_sha256: mark.source_digest_sha256, created_at: mark.created_at,
      authored_by: "dreaming" as const, disclosure: "ref" as const,
      record_text: extra.text, source_event_ids: extra.events }) as AdmittedDreamingRecallV1);
  }
  return { ok: true, value: { withheld: false,
    window_size: l0.value.window_size, recalls: Object.freeze(recalls) } };
}
function __dreamingRecallBrandProof(): void {
  const take = (r: AdmittedDreamingRecallV1): AdmittedDreamingRecallV1 => r;
  // @ts-expect-error - a plain object is not a branded dreaming recall
  take({ schema_version: 1, record_id: "rec-a", pass_idempotency_key: "k",
    source_digest_sha256: "sha256:00", created_at: "2026-11-20T02:00:00.000Z",
    authored_by: "dreaming", disclosure: "ref", record_text: "t",
    source_event_ids: ["raw-1"] });
}
void __dreamingRecallBrandProof;
