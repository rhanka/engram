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
import type { PromotionCandidateKindV1 } from "./promotion-contracts.js";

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

const ROUTE_KEYS = new Set(["candidate_kind", "checks"]);
const CHECK_KEYS = new Set(["overwrite", "eligibility", "authorship",
  "resubmission", "template_request"]);

const ROUTE_KINDS: readonly string[] = ["permanent-lesson", "track-proposal",
  "track-template-evolution", "spec-or-harness-amendment"];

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
 * Routes the four promotion paths of `S3 §3.2` to the L0 verifiers in order
 * and returns the first refusal, or a clearance naming the routed kind.
 */
export function routeDreamingPromotionV1(input: unknown)
  : DreamingPromotionRouteResultV1 {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return routeRefusal("DREAMING_INVALID_SCHEMA", "route", "route must be a plain object");
  }
  for (const key of Object.keys(input)) {
    if (!ROUTE_KEYS.has(key)) {
      return routeRefusal("DREAMING_INVALID_SCHEMA", `route.${key}`,
        `route.${key} is not allowed`);
    }
  }
  const rec = input as Record<string, unknown>;
  if (!Object.hasOwn(input, "candidate_kind") || !Object.hasOwn(input, "checks")) {
    return routeRefusal("DREAMING_INVALID_SCHEMA", "route",
      "route requires candidate_kind and checks");
  }
  const kind = rec.candidate_kind as string;
  if (!ROUTE_KINDS.includes(kind)) {
    return routeRefusal("DREAMING_INVALID_SCHEMA", "route.candidate_kind",
      "route.candidate_kind must be a promotion candidate kind");
  }
  const checksRaw = rec.checks;
  if (typeof checksRaw !== "object" || checksRaw === null || Array.isArray(checksRaw)) {
    return routeRefusal("DREAMING_INVALID_SCHEMA", "route.checks",
      "route.checks must be a plain object");
  }
  for (const key of Object.keys(checksRaw)) {
    if (!CHECK_KEYS.has(key)) {
      return routeRefusal("DREAMING_INVALID_SCHEMA", `route.checks.${key}`,
        `route.checks.${key} is not allowed`);
    }
  }
  const checks = checksRaw as DreamingPromotionRouteChecksV1;
  const run = (name: keyof DreamingPromotionRouteChecksV1,
    fn: (value: unknown) => { readonly ok: boolean; readonly refusal?: {
      readonly code: string; readonly path: string;
      readonly message: string; readonly reason?: string } })
    : DreamingPromotionRouteResultV1 | null => {
    if (checks[name] === undefined) {
      return routeRefusal("DREAMING_INVALID_SCHEMA", `route.checks.${name}`,
        `route.checks.${name} is required for ${kind}`);
    }
    const out = fn(checks[name]);
    return out.ok ? null : { ok: false as const, refusal: out.refusal! };
  };
  const steps: Array<() => DreamingPromotionRouteResultV1 | null> = [];
  if (kind === "permanent-lesson") {
    steps.push(() => run("overwrite", verifyPromotionOverwriteGuardV1));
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
