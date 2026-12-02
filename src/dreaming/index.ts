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
