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
  "threshold_met_eligible" as const;
const DREAMING_RECALL_GATE_STATES_V1: ReadonlySet<string> = new Set([
  "shadow_below_threshold",
  "threshold_met_eligible",
  "shadow_circuit_broken",
]);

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
  const out: string[] = [];
  for (let i = 0; i < value.length; i += 1) {
    const item = (value as readonly unknown[])[i];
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

