import {
  assertClosedKeys,
  enterDreaming,
  isPlainDreamingRecord,
  parseDigest,
  parseInstantMs,
  parseIntInRange,
  parseNonBlankId,
  readClockInstantOnce,
  readRootRecordOnce,
  refuseDreaming,
  type DreamingResultV1,
  type PlainDreamingRecord,
  type PlainDreamingValue,
} from "./dreaming-contracts.js";
import { createHash } from "node:crypto";
import { canonicalizeJcs } from "./canonical-json.js";
import type { CitationV1, Digest, IdempotencyKey, Instant } from
  "./contracts/index.js";
import type { DreamingPassExecutionTriggerKindV1 } from
  "./dreaming-contracts.js";

export const SHADOW_WILSON_Z_95 = 1.96;
export const SHADOW_WILSON_THRESHOLD = 0.85;
export const SHADOW_WILSON_RETENTION_FLOOR = 0.80;
export const SHADOW_MIN_VERIFIED_PASS = 30;
export const SHADOW_MIN_RESOLVED = 20;
export const SHADOW_MIN_WINDOWS = 3;
export const SHADOW_MIN_CANARIES = 10;

export const CANONICAL_MODEL_FAMILIES_V1 = ["anthropic", "google", "openai",
  "mistral", "zai", "cohere", "unknown"] as const;
export type CanonicalModelFamilyIdV1 =
  (typeof CANONICAL_MODEL_FAMILIES_V1)[number];

declare const SHADOW_BRAND: unique symbol;
export type ShadowAdmitted<Kind extends string, Shape> =
  Shape & { readonly [SHADOW_BRAND]: Kind };
export type AdmittedShadowPairingV1 = ShadowAdmitted<"shadow_pairing", {
  readonly drafter_model_family: CanonicalModelFamilyIdV1;
  readonly verifier_model_family: CanonicalModelFamilyIdV1;
  readonly quarantined: boolean;
  readonly verification_status:
    | "pending_verification" | "pending_independent_family";
}>;

const PAIRING_KEYS = new Set(["drafter_model_family", "verifier_model_family",
  "available_families", "drafter_provider_id", "verifier_provider_id"]);
const PAIRING_REQUIRED = ["drafter_model_family", "verifier_model_family",
  "available_families"];

function parseFamily(value: PlainDreamingValue, path: string)
  : CanonicalModelFamilyIdV1 {
  if (typeof value !== "string" ||
    !(CANONICAL_MODEL_FAMILIES_V1 as readonly string[]).includes(value)) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", path,
      `${path} must be a canonical model family`);
  }
  return value as CanonicalModelFamilyIdV1;
}

function parseAvailable(value: PlainDreamingValue, path: string)
  : readonly CanonicalModelFamilyIdV1[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 7) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", path,
      `${path} must hold [1, 7] families`);
  }
  const out: CanonicalModelFamilyIdV1[] = [];
  for (let i = 0; i < value.length; i += 1) {
    const fam = parseFamily((value as readonly PlainDreamingValue[])[i]!,
      `${path}[${i}]`);
    if (i > 0 && out[i - 1]! >= fam) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", `${path}[${i}]`,
        `${path} must be strictly sorted and unique`);
    }
    out.push(fam);
  }
  return Object.freeze(out);
}

export function verifyShadowVerifierPairingV1(input: unknown)
  : DreamingResultV1<AdmittedShadowPairingV1> {
  return enterDreaming("pairing", () => {
    const rec = readRootRecordOnce(input, "pairing");
    assertClosedKeys(rec, "pairing", PAIRING_KEYS, PAIRING_REQUIRED);
    const drafter = parseFamily(rec.drafter_model_family!,
      "pairing.drafter_model_family");
    const verifier = parseFamily(rec.verifier_model_family!,
      "pairing.verifier_model_family");
    const available = parseAvailable(rec.available_families!,
      "pairing.available_families");
    if (drafter === "unknown") {
      refuseDreaming("DREAMING_INVALID_SCHEMA",
        "pairing.drafter_model_family", "drafter family unknown is refused",
        "unknown_drafter_family");
    }
    if (verifier === "unknown") {
      refuseDreaming("DREAMING_INVALID_SCHEMA",
        "pairing.verifier_model_family", "verifier family unknown is refused",
        "unknown_verifier_family");
    }
    if (!available.includes(drafter)) {
      refuseDreaming("DREAMING_INVALID_SCHEMA",
        "pairing.drafter_model_family",
        "drafter family must be in available families",
        "drafter_unavailable");
    }
    if (available.includes("unknown" as CanonicalModelFamilyIdV1)) {
      refuseDreaming("DREAMING_INVALID_SCHEMA",
        "pairing.available_families",
        "available families must not contain unknown",
        "unknown_available_family");
    }
    let drafter_provider: string | undefined;
    if (Object.hasOwn(rec, "drafter_provider_id")) {
      drafter_provider = parseNonBlankId(rec.drafter_provider_id!,
        "pairing.drafter_provider_id");
    }
    let verifier_provider: string | undefined;
    if (Object.hasOwn(rec, "verifier_provider_id")) {
      verifier_provider = parseNonBlankId(rec.verifier_provider_id!,
        "pairing.verifier_provider_id");
    }
    if (available.length < 2) {
      if (verifier !== drafter) {
        refuseDreaming("DREAMING_INVALID_SCHEMA",
          "pairing.verifier_model_family",
          "no disjoint verifier family is available",
          "verifier_unavailable");
      }
      return Object.freeze({ drafter_model_family: drafter,
        verifier_model_family: verifier, quarantined: true as const,
        verification_status: "pending_independent_family" as const,
      }) as AdmittedShadowPairingV1;
    }
    if (drafter_provider !== undefined &&
      verifier_provider !== undefined &&
      drafter_provider === verifier_provider) {
      refuseDreaming("DREAMING_INVALID_SCHEMA",
        "pairing.verifier_provider_id",
        "verifier provider must differ from drafter provider",
        "provider_collusion");
    }
    if (verifier === drafter) {
      refuseDreaming("DREAMING_INVALID_SCHEMA",
        "pairing.verifier_model_family", "verifier must differ from drafter",
        "family_collusion");
    }
    if (!available.includes(verifier)) {
      refuseDreaming("DREAMING_INVALID_SCHEMA",
        "pairing.verifier_model_family",
        "verifier family must be in available families",
        "verifier_unavailable");
    }
    return Object.freeze({ drafter_model_family: drafter,
      verifier_model_family: verifier, quarantined: false as const,
      verification_status: "pending_verification" as const,
    }) as AdmittedShadowPairingV1;
  });
}

export const SHADOW_LESSON_TARGET_DOMAINS_V1 = ["engram-permanent-lesson",
  "track-typed-proposal", "track-template-request",
  "h2a-master-harness-audit", "h2a-repo-overlay-proposal",
  "spec-amendment-draft"] as const;
export type ShadowLessonTargetDomainV1 =
  (typeof SHADOW_LESSON_TARGET_DOMAINS_V1)[number];
export const SHADOW_NEUTRAL_DOMAINS_V1 = ["engram-permanent-lesson",
  "track-typed-proposal", "track-template-request",
  "spec-amendment-draft"] as const;
export type ShadowNeutralDomainV1 =
  (typeof SHADOW_NEUTRAL_DOMAINS_V1)[number];

function parseTargetDomain(value: PlainDreamingValue, path: string)
  : ShadowLessonTargetDomainV1 {
  if (typeof value !== "string" ||
    !(SHADOW_LESSON_TARGET_DOMAINS_V1 as readonly string[]).includes(
      value)) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", path,
      `${path} must be a closed shadow target domain`);
  }
  return value as ShadowLessonTargetDomainV1;
}

function parseShadowStatement(value: PlainDreamingValue, path: string)
  : string {
  if (typeof value !== "string" || value.trim().length === 0 ||
    value.includes("\0")) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", path,
      `${path} must be a non-blank statement`);
  }
  // The L0 reader already NFC-normalizes every string on entry;
  // this stays as defense-in-depth for non-reader callers.
  if (value.normalize("NFC") !== value) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", path,
      `${path} must be NFC-normalized`);
  }
  const bytes = new TextEncoder().encode(value).length;
  if (bytes > 2048) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", path,
      `${path} must be <= 2048 UTF-8 bytes`);
  }
  return value;
}
export const SHADOW_GATE_STATES_V1 = ["shadow_below_threshold",
  "threshold_met_eligible", "shadow_circuit_broken"] as const;
export type ShadowGateStateV1 = (typeof SHADOW_GATE_STATES_V1)[number];

export type AdmittedWilsonV1 = ShadowAdmitted<"wilson", {
  readonly confirmed: number; readonly resolved: number;
  readonly lcb_0_95: number; readonly meets_threshold: boolean;
}>;
export type AdmittedProspectiveV1 = ShadowAdmitted<"prospective", {
  readonly counts_toward_confirmed: boolean;
}>;

const WILSON_KEYS = new Set(["confirmed", "resolved"]);
const WILSON_REQUIRED = [...WILSON_KEYS];

function wilsonLcb95(confirmed: number, resolved: number): number {
  if (resolved === 0) return 0;
  const p = confirmed / resolved;
  const z = SHADOW_WILSON_Z_95;
  const z2 = z * z;
  const denom = 1 + z2 / resolved;
  const center = p + z2 / (2 * resolved);
  const inner = (p * (1 - p)) / resolved + z2 / (4 * resolved * resolved);
  return (center - z * Math.sqrt(inner)) / denom;
}

export function computeWilsonLcb95V1(input: unknown)
  : DreamingResultV1<AdmittedWilsonV1> {
  return enterDreaming("wilson", () => {
    const rec = readRootRecordOnce(input, "wilson");
    assertClosedKeys(rec, "wilson", WILSON_KEYS, WILSON_REQUIRED);
    const confirmed = parseIntInRange(rec.confirmed!, "wilson.confirmed",
      0, 1_000_000);
    const resolved = parseIntInRange(rec.resolved!, "wilson.resolved",
      0, 1_000_000);
    if (confirmed > resolved) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "wilson.confirmed",
        "confirmed must not exceed resolved");
    }
    const lcb_0_95 = wilsonLcb95(confirmed, resolved);
    return Object.freeze({ confirmed, resolved, lcb_0_95,
      meets_threshold: lcb_0_95 >= SHADOW_WILSON_THRESHOLD,
    }) as AdmittedWilsonV1;
  });
}

const PROSPECTIVE_KEYS = new Set(["confirmation_kind",
  "error_observed_on_cited_path", "fix_concordance_verified",
  "citation_overlap_verified", "verifier_score_0_to_100"]);
const PROSPECTIVE_REQUIRED = [...PROSPECTIVE_KEYS];

function parseBool(value: PlainDreamingValue, path: string): boolean {
  if (typeof value !== "boolean") {
    refuseDreaming("DREAMING_INVALID_SCHEMA", path,
      `${path} must be a boolean`);
  }
  return value;
}

export function isProspectiveConfirmationCountedV1(input: unknown)
  : DreamingResultV1<AdmittedProspectiveV1> {
  return enterDreaming("prospective", () => {
    const rec = readRootRecordOnce(input, "prospective");
    assertClosedKeys(rec, "prospective", PROSPECTIVE_KEYS,
      PROSPECTIVE_REQUIRED);
    const kind = rec.confirmation_kind!;
    if (kind !== "owner_or_pr_or_track" && kind !== "error_fix") {
      refuseDreaming("DREAMING_INVALID_SCHEMA",
        "prospective.confirmation_kind",
        "must be a confirmation kind");
    }
    const observed = parseBool(rec.error_observed_on_cited_path!,
      "prospective.error_observed_on_cited_path");
    const concord = parseBool(rec.fix_concordance_verified!,
      "prospective.fix_concordance_verified");
    const overlap = parseBool(rec.citation_overlap_verified!,
      "prospective.citation_overlap_verified");
    const score = parseIntInRange(rec.verifier_score_0_to_100!,
      "prospective.verifier_score_0_to_100", 0, 100);
    if (kind === "owner_or_pr_or_track" && overlap === true &&
      score >= 80) {
      return Object.freeze({ counts_toward_confirmed: true as const,
      }) as AdmittedProspectiveV1;
    }
    if (kind === "error_fix" && observed === true && concord === true &&
      score >= 80) {
      return Object.freeze({ counts_toward_confirmed: true as const,
      }) as AdmittedProspectiveV1;
    }
    return Object.freeze({ counts_toward_confirmed: false as const,
    }) as AdmittedProspectiveV1;
  });
}

/** Blind-verifier criterion registered for Tier-2 execution (§2.2). */
export const SHADOW_BLIND_CRITERION_V1 =
  "engram.dreaming.shadow-lesson-verify/v1" as const;

/** Tier-1 shadow draft, verbatim §2.2 contract (S3:385). */
export interface ShadowLessonDraftV1 {
  readonly schema_version: 1;
  readonly draft_id: string;
  readonly pass_idempotency_key: IdempotencyKey;
  readonly trigger: DreamingPassExecutionTriggerKindV1;
  readonly target_domain: ShadowLessonTargetDomainV1;
  readonly verification_status: ShadowDraftVerificationStatusV1;
  readonly statement: string;
  readonly citations: readonly CitationV1[];
  readonly watch_signature: {
    readonly cited_path_fingerprints: readonly Digest[];
    readonly cited_symbol_or_rule_keys: readonly string[];
    readonly predicted_failure_codes: readonly string[];
  };
  readonly drafter_receipt: {
    readonly provider_id: string;
    readonly model_family: Exclude<CanonicalModelFamilyIdV1, "unknown">;
    readonly served_model_id: string;
    readonly route_attempt_digest: Digest;
  };
  readonly draft_digest: Digest;
}

/** Tier-2 verification receipt, verbatim §2.2 contract (S3:385). */
export interface ShadowVerificationReceiptV1 {
  readonly schema_version: 1;
  readonly draft_id: string;
  readonly draft_digest: Digest;
  readonly verdict: ShadowVerifierVerdictKindV1;
  readonly verifier_score_0_to_100: number;
  readonly verifier_receipt: {
    readonly provider_id: string;
    readonly model_family: Exclude<CanonicalModelFamilyIdV1, "unknown">;
    readonly evaluator_id: string;
    readonly evaluator_revision: string;
    readonly decision_receipt_digest: Digest;
  };
  readonly verified_at: Instant;
  readonly receipt_digest: Digest;
}

/** Blind Tier-2 verifier port shape (execution belongs to 3-S1b). */
export interface ShadowLessonVerifierPortV1 {
  readonly evaluator_id: string;
  readonly evaluator_revision: string;
  readonly criterion: typeof SHADOW_BLIND_CRITERION_V1;
  readonly verify: (
    input: AdmittedBlindInputV1,
  ) => ShadowVerificationReceiptV1;
}

/** Persisted per-scope calibration aggregate (§2.3). */
export interface DreamingShadowGateStateV1 {
  readonly tenant_id: string; readonly workspace_id: string;
  readonly lineage: string;
  readonly target_domain: ShadowLessonTargetDomainV1;
  readonly policy_profile_id: string;
  readonly drafter_model_family: CanonicalModelFamilyIdV1;
  readonly verifier_evaluator_id: string;
  readonly gate_state: ShadowGateStateV1;
  readonly clause1_sample_windows: boolean;
  readonly clause2_lcb: boolean; readonly clause3_canaries: boolean;
  readonly clause4_discrimination: boolean;
  readonly clause5_no_boundary: boolean;
  readonly lcb_0_95: number; readonly evaluated_at: string;
  readonly prior_gate_state: ShadowGateStateV1;
  readonly gate_digest: Digest;
}

function computeShadowGateDigestV1(input: {
  readonly tenant_id: string; readonly workspace_id: string;
  readonly lineage: string;
  readonly target_domain: ShadowLessonTargetDomainV1;
  readonly policy_profile_id: string;
  readonly drafter_model_family: CanonicalModelFamilyIdV1;
  readonly verifier_evaluator_id: string;
  readonly gate_state: ShadowGateStateV1;
  readonly clause1_sample_windows: boolean;
  readonly clause2_lcb: boolean; readonly clause3_canaries: boolean;
  readonly clause4_discrimination: boolean;
  readonly clause5_no_boundary: boolean;
  readonly lcb_0_95: number; readonly evaluated_at: string;
  readonly prior_gate_state: ShadowGateStateV1;
}): Digest {
  const hash = createHash("sha256");
  hash.update("engram.dreaming.shadow-gate/v1\0", "utf8");
  hash.update(canonicalizeJcs(input), "utf8");
  return `sha256:${hash.digest("hex")}` as Digest;
}

export type AdmittedGateV1 =
  ShadowAdmitted<"gate", DreamingShadowGateStateV1>;

const GATE_KEYS = new Set(["tenant_id", "workspace_id", "lineage",
  "target_domain", "policy_profile_id", "drafter_model_family",
  "verifier_evaluator_id", "n_drafts", "n_verified_pass", "n_confirmed",
  "n_refuted", "n_distinct_windows", "n_canaries",
  "canary_false_pass_count", "policy_boundary_violation_count_50",
  "post_verify_hallucinated_citation_count_50", "drafter_family_rotated",
  "verifier_evaluator_rotated", "prior_gate_state"]);
const GATE_REQUIRED = [...GATE_KEYS].filter((key) =>
  key !== "prior_gate_state");

export function evaluateShadowCalibrationGateV1(input: unknown,
  clock: unknown): DreamingResultV1<AdmittedGateV1> {
  return enterDreaming("gate", () => {
    const rec = readRootRecordOnce(input, "gate");
    assertClosedKeys(rec, "gate", GATE_KEYS, GATE_REQUIRED);
    const tenant_id = parseNonBlankId(rec.tenant_id!, "gate.tenant_id");
    const workspace_id = parseNonBlankId(rec.workspace_id!,
      "gate.workspace_id");
    const lineage = parseNonBlankId(rec.lineage!, "gate.lineage");
    const target_domain = parseTargetDomain(rec.target_domain!,
      "gate.target_domain");
    const policy_profile_id = parseNonBlankId(rec.policy_profile_id!,
      "gate.policy_profile_id");
    const gate_drafter = parseFamily(rec.drafter_model_family!,
      "gate.drafter_model_family");
    if (gate_drafter === "unknown") {
      refuseDreaming("DREAMING_INVALID_SCHEMA",
        "gate.drafter_model_family",
        "gate drafter family unknown is refused",
        "unknown_drafter_family");
    }
    const verifier_evaluator_id = parseNonBlankId(
      rec.verifier_evaluator_id!, "gate.verifier_evaluator_id");
    const n_drafts = parseIntInRange(rec.n_drafts!, "gate.n_drafts",
      0, 1_000_000);
    const n_verified_pass = parseIntInRange(rec.n_verified_pass!,
      "gate.n_verified_pass", 0, 1_000_000);
    const n_confirmed = parseIntInRange(rec.n_confirmed!,
      "gate.n_confirmed", 0, 1_000_000);
    const n_refuted = parseIntInRange(rec.n_refuted!, "gate.n_refuted",
      0, 1_000_000);
    const n_windows = parseIntInRange(rec.n_distinct_windows!,
      "gate.n_distinct_windows", 0, 10_000);
    const n_canaries = parseIntInRange(rec.n_canaries!,
      "gate.n_canaries", 0, 1_000_000);
    const canary_false = parseIntInRange(rec.canary_false_pass_count!,
      "gate.canary_false_pass_count", 0, 1_000_000);
    const boundary = parseIntInRange(
      rec.policy_boundary_violation_count_50!,
      "gate.policy_boundary_violation_count_50", 0, 50);
    const hallucinated = parseIntInRange(
      rec.post_verify_hallucinated_citation_count_50!,
      "gate.post_verify_hallucinated_citation_count_50", 0, 50);
    const drafter_rotated = parseBool(rec.drafter_family_rotated!,
      "gate.drafter_family_rotated");
    const verifier_rotated = parseBool(rec.verifier_evaluator_rotated!,
      "gate.verifier_evaluator_rotated");
    if (n_confirmed > n_verified_pass) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "gate.n_confirmed",
        "confirmed must not exceed verified passes");
    }
    if (n_refuted > n_verified_pass) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "gate.n_refuted",
        "refuted must not exceed verified passes");
    }
    if (n_verified_pass > n_drafts) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "gate.n_verified_pass",
        "verified passes must not exceed drafts");
    }
    if (canary_false > n_canaries) {
      refuseDreaming("DREAMING_INVALID_SCHEMA",
        "gate.canary_false_pass_count",
        "canary false passes must not exceed canaries");
    }
    const n_resolved = n_confirmed + n_refuted;
    if (n_resolved > n_verified_pass) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "gate.n_refuted",
        "resolved must not exceed verified passes");
    }
    const lcb_0_95 = wilsonLcb95(n_confirmed, n_resolved);
    const c1 = n_verified_pass >= SHADOW_MIN_VERIFIED_PASS &&
      n_resolved >= SHADOW_MIN_RESOLVED && n_windows >= SHADOW_MIN_WINDOWS;
    const c2 = lcb_0_95 >= SHADOW_WILSON_THRESHOLD;
    const c3 = n_canaries >= SHADOW_MIN_CANARIES && canary_false === 0;
    const rate = n_drafts === 0 ? 0 : n_verified_pass / n_drafts;
    const c4 = n_drafts > 0 && rate >= 0.25 && rate <= 0.95;
    const c5 = boundary === 0 && hallucinated === 0;
    const at = readClockInstantOnce(clock, "clock");
    let prior_gate_state: ShadowGateStateV1 = "shadow_below_threshold";
    if (Object.hasOwn(rec, "prior_gate_state")) {
      const stated = rec.prior_gate_state!;
      if (stated !== "shadow_below_threshold" &&
        stated !== "threshold_met_eligible" &&
        stated !== "shadow_circuit_broken") {
        refuseDreaming("DREAMING_INVALID_SCHEMA",
          "gate.prior_gate_state", "must be a shadow gate state");
      }
      prior_gate_state = stated;
    }
    // Hysteresis (§2.3 rule 3.1): once eligible, the gate stays
    // eligible while LCB remains inside [0.80, 0.85), and demotes
    // below 0.80 or on any canary, boundary or rotation trigger.
    let gate_state: ShadowGateStateV1 = "shadow_below_threshold";
    if (canary_false > 0) {
      gate_state = "shadow_circuit_broken";
    } else if (boundary > 0) {
      gate_state = "shadow_circuit_broken";
    } else if (drafter_rotated === true) {
      gate_state = "shadow_below_threshold";
    } else if (verifier_rotated === true) {
      gate_state = "shadow_below_threshold";
    } else if (c1 === true && c2 === true && c3 === true && c4 === true &&
      c5 === true) {
      gate_state = "threshold_met_eligible";
    } else if (prior_gate_state === "threshold_met_eligible" &&
      c1 === true && c2 === false && c3 === true && c4 === true &&
      c5 === true && lcb_0_95 >= SHADOW_WILSON_RETENTION_FLOOR) {
      gate_state = "threshold_met_eligible";
    }
    const gate_digest = computeShadowGateDigestV1({ tenant_id,
      workspace_id, lineage, target_domain, policy_profile_id,
      drafter_model_family: gate_drafter, verifier_evaluator_id,
      gate_state, clause1_sample_windows: c1, clause2_lcb: c2,
      clause3_canaries: c3, clause4_discrimination: c4,
      clause5_no_boundary: c5, lcb_0_95, evaluated_at: at.iso,
      prior_gate_state });
    return Object.freeze({ tenant_id, workspace_id, lineage,
      target_domain, policy_profile_id,
      drafter_model_family: gate_drafter,
      verifier_evaluator_id, gate_state, clause1_sample_windows: c1,
      clause2_lcb: c2, clause3_canaries: c3, clause4_discrimination: c4,
      clause5_no_boundary: c5, lcb_0_95, evaluated_at: at.iso,
      prior_gate_state, gate_digest,
    }) as AdmittedGateV1;
  });
}

export const SHADOW_EMISSION_CANDIDATE_KINDS_V1 = ["shadow",
  "non_shadow"] as const;
export type ShadowEmissionCandidateKindV1 =
  (typeof SHADOW_EMISSION_CANDIDATE_KINDS_V1)[number];

export type AdmittedEmissionV1 = ShadowAdmitted<"emission", {
  readonly allowed: boolean;
  readonly candidate_kind: ShadowEmissionCandidateKindV1;
  readonly gate_state: ShadowGateStateV1;
}>;

const EMISSION_KEYS = new Set(["gate", "candidate_kind"]);
const EMISSION_REQUIRED = [...EMISSION_KEYS];

const EMISSION_GATE_KEYS = new Set(["tenant_id", "workspace_id", "lineage",
  "target_domain", "policy_profile_id", "drafter_model_family",
  "verifier_evaluator_id", "gate_state", "clause1_sample_windows",
  "clause2_lcb", "clause3_canaries", "clause4_discrimination",
  "clause5_no_boundary", "lcb_0_95", "evaluated_at",
  "prior_gate_state", "gate_digest"]);
const EMISSION_GATE_REQUIRED = [...EMISSION_GATE_KEYS];

function parseEmissionGate(gateRaw: PlainDreamingValue)
  : AdmittedGateV1 {
  if (!isPlainDreamingRecord(gateRaw)) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", "emission.gate",
      "emission gate must be an evaluated gate object");
  }
  const gate: PlainDreamingRecord = gateRaw;
  assertClosedKeys(gate, "emission.gate", EMISSION_GATE_KEYS,
    EMISSION_GATE_REQUIRED);
  const tenant_id = parseNonBlankId(gate.tenant_id!,
    "emission.gate.tenant_id");
  const workspace_id = parseNonBlankId(gate.workspace_id!,
    "emission.gate.workspace_id");
  const lineage = parseNonBlankId(gate.lineage!,
    "emission.gate.lineage");
  const target_domain = parseTargetDomain(gate.target_domain!,
    "emission.gate.target_domain");
  const policy_profile_id = parseNonBlankId(gate.policy_profile_id!,
    "emission.gate.policy_profile_id");
  const drafter_model_family = parseFamily(gate.drafter_model_family!,
    "emission.gate.drafter_model_family");
  if (drafter_model_family === "unknown") {
    refuseDreaming("DREAMING_INVALID_SCHEMA",
      "emission.gate.drafter_model_family",
      "emission gate drafter family must be known",
      "unknown_drafter_family");
  }
  const verifier_evaluator_id = parseNonBlankId(
    gate.verifier_evaluator_id!, "emission.gate.verifier_evaluator_id");
  const state = gate.gate_state!;
  if (state !== "shadow_below_threshold" &&
    state !== "threshold_met_eligible" &&
    state !== "shadow_circuit_broken") {
    refuseDreaming("DREAMING_INVALID_SCHEMA",
      "emission.gate.gate_state", "must be a shadow gate state");
  }
  const c1 = parseBool(gate.clause1_sample_windows!,
    "emission.gate.clause1_sample_windows");
  const c2 = parseBool(gate.clause2_lcb!, "emission.gate.clause2_lcb");
  const c3 = parseBool(gate.clause3_canaries!,
    "emission.gate.clause3_canaries");
  const c4 = parseBool(gate.clause4_discrimination!,
    "emission.gate.clause4_discrimination");
  const c5 = parseBool(gate.clause5_no_boundary!,
    "emission.gate.clause5_no_boundary");
  const lcbRaw = gate.lcb_0_95!;
  if (typeof lcbRaw !== "number" || !Number.isFinite(lcbRaw) ||
    lcbRaw < 0 || lcbRaw > 1) {
    refuseDreaming("DREAMING_INVALID_SCHEMA",
      "emission.gate.lcb_0_95",
      "emission gate lower bound must be a number in [0, 1]");
  }
  const evaluated_at = parseInstantMs(gate.evaluated_at!,
    "emission.gate.evaluated_at").iso;
  const priorRaw = gate.prior_gate_state!;
  if (priorRaw !== "shadow_below_threshold" &&
    priorRaw !== "threshold_met_eligible" &&
    priorRaw !== "shadow_circuit_broken") {
    refuseDreaming("DREAMING_INVALID_SCHEMA",
      "emission.gate.prior_gate_state",
      "must be a shadow gate state");
  }
  if (c2 !== (lcbRaw >= SHADOW_WILSON_THRESHOLD)) {
    refuseDreaming("DREAMING_INVALID_SCHEMA",
      "emission.gate.clause2_lcb",
      "clause 2 must match the carried lower bound",
      "gate_incoherent");
  }
  const retained = priorRaw === "threshold_met_eligible" &&
    c1 === true && c2 === false && c3 === true && c4 === true &&
    c5 === true && lcbRaw >= SHADOW_WILSON_RETENTION_FLOOR;
  if (state === "threshold_met_eligible" &&
    !(c1 && c2 && c3 && c4 && c5) && !retained) {
    refuseDreaming("DREAMING_INVALID_SCHEMA",
      "emission.gate.gate_state",
      "an eligible gate must satisfy every clause", "gate_incoherent");
  }
  if (state === "shadow_circuit_broken" && c3 && c5) {
    refuseDreaming("DREAMING_INVALID_SCHEMA",
      "emission.gate.gate_state",
      "a circuit-broken gate must fail a canary or boundary clause",
      "gate_incoherent");
  }
  const gate_digest = parseDigest(gate.gate_digest!,
    "emission.gate.gate_digest");
  const expected = computeShadowGateDigestV1({ tenant_id,
    workspace_id, lineage, target_domain, policy_profile_id,
    drafter_model_family, verifier_evaluator_id,
    gate_state: state as ShadowGateStateV1, clause1_sample_windows: c1,
    clause2_lcb: c2, clause3_canaries: c3, clause4_discrimination: c4,
    clause5_no_boundary: c5, lcb_0_95: lcbRaw, evaluated_at,
    prior_gate_state: priorRaw as ShadowGateStateV1 });
  if (gate_digest !== expected) {
    refuseDreaming("DREAMING_INVALID_SCHEMA",
      "emission.gate.gate_digest",
      "emission gate digest must match the evaluated gate",
      "gate_digest_mismatch");
  }
  return { tenant_id, workspace_id, lineage, target_domain,
    policy_profile_id, drafter_model_family, verifier_evaluator_id,
    gate_state: state as ShadowGateStateV1, clause1_sample_windows: c1,
    clause2_lcb: c2, clause3_canaries: c3, clause4_discrimination: c4,
    clause5_no_boundary: c5, lcb_0_95: lcbRaw, evaluated_at,
    prior_gate_state: priorRaw as ShadowGateStateV1, gate_digest,
  } as AdmittedGateV1;
}

export function isShadowEmissionAllowedV1(input: unknown)
  : DreamingResultV1<AdmittedEmissionV1> {
  return enterDreaming("emission", () => {
    const rec = readRootRecordOnce(input, "emission");
    assertClosedKeys(rec, "emission", EMISSION_KEYS, EMISSION_REQUIRED);
    const gate = parseEmissionGate(rec.gate!);
    const state = gate.gate_state;
    const kind = rec.candidate_kind!;
    if (kind !== "shadow" && kind !== "non_shadow") {
      refuseDreaming("DREAMING_INVALID_SCHEMA",
        "emission.candidate_kind", "must be a candidate kind");
    }
    if (kind === "shadow") {
      return Object.freeze({ allowed: true as const,
        candidate_kind: kind as ShadowEmissionCandidateKindV1,
        gate_state: state as ShadowGateStateV1,
      }) as AdmittedEmissionV1;
    }
    const allowed = (state as string) === "threshold_met_eligible";
    return Object.freeze({ allowed: allowed as boolean,
      candidate_kind: kind as ShadowEmissionCandidateKindV1,
      gate_state: state as ShadowGateStateV1,
    }) as AdmittedEmissionV1;
  });
}

export type AdmittedBlindInputV1 = ShadowAdmitted<"blind", {
  readonly statement: string;
  readonly target_domain: ShadowLessonTargetDomainV1;
  readonly citation_digests: readonly string[];
  readonly criterion: typeof SHADOW_BLIND_CRITERION_V1;
  readonly evidence_digests?: readonly Digest[];
  readonly ratified_owner_decision_ids?: readonly string[];
}>;

const BLIND_KEYS = new Set(["statement", "target_domain",
  "citation_digests", "criterion", "evidence_digests",
  "ratified_owner_decision_ids"]);
const BLIND_REQUIRED = ["statement", "target_domain",
  "citation_digests", "criterion"];

function parseSortedDigests(value: PlainDreamingValue, path: string)
  : readonly Digest[] {
  if (!Array.isArray(value) || value.length < 1 ||
    value.length > 100) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", path,
      `${path} must hold [1, 100] digests`);
  }
  const out: Digest[] = [];
  for (let i = 0; i < (value as readonly unknown[]).length; i += 1) {
    const d = parseDigest(
      (value as readonly PlainDreamingValue[])[i]!, `${path}[${i}]`);
    if (i > 0 && out[i - 1]! >= d) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", `${path}[${i}]`,
        "must be sorted and unique");
    }
    out.push(d);
  }
  return Object.freeze(out);
}

function parseSortedIds(value: PlainDreamingValue, path: string)
  : readonly string[] {
  if (!Array.isArray(value) || value.length < 1 ||
    value.length > 100) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", path,
      `${path} must hold [1, 100] ids`);
  }
  const out: string[] = [];
  for (let i = 0; i < (value as readonly unknown[]).length; i += 1) {
    const id = parseNonBlankId(
      (value as readonly PlainDreamingValue[])[i]!, `${path}[${i}]`);
    if (i > 0 && out[i - 1]! >= id) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", `${path}[${i}]`,
        "must be sorted and unique");
    }
    out.push(id);
  }
  return Object.freeze(out);
}

export function buildShadowVerifierInputV1(input: unknown)
  : DreamingResultV1<AdmittedBlindInputV1> {
  return enterDreaming("blind", () => {
    const rec = readRootRecordOnce(input, "blind");
    assertClosedKeys(rec, "blind", BLIND_KEYS, BLIND_REQUIRED);
    const statement = parseShadowStatement(rec.statement!,
      "blind.statement");
    const target_domain = parseTargetDomain(rec.target_domain!,
      "blind.target_domain");
    const raw = rec.citation_digests!;
    if (!Array.isArray(raw) || raw.length < 1 || raw.length > 100) {
      refuseDreaming("DREAMING_INVALID_SCHEMA",
        "blind.citation_digests", "must hold [1, 100] digests");
    }
    if (rec.criterion! !== SHADOW_BLIND_CRITERION_V1) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "blind.criterion",
        "blind criterion must be the registered verify criterion");
    }
    const digests: string[] = [];
    for (let i = 0; i < (raw as readonly unknown[]).length; i += 1) {
      const d = parseDigest(
        (raw as readonly PlainDreamingValue[])[i]!,
        `blind.citation_digests[${i}]`);
      if (i > 0 && digests[i - 1]! >= d) {
        refuseDreaming("DREAMING_INVALID_SCHEMA",
          `blind.citation_digests[${i}]`, "must be sorted and unique");
      }
      digests.push(d);
    }
    let evidence: readonly Digest[] | undefined;
    if (Object.hasOwn(rec, "evidence_digests")) {
      evidence = parseSortedDigests(rec.evidence_digests!,
        "blind.evidence_digests");
    }
    let decisions: readonly string[] | undefined;
    if (Object.hasOwn(rec, "ratified_owner_decision_ids")) {
      decisions = parseSortedIds(rec.ratified_owner_decision_ids!,
        "blind.ratified_owner_decision_ids");
    }
    return Object.freeze({ statement, target_domain,
      citation_digests: Object.freeze(digests),
      criterion: SHADOW_BLIND_CRITERION_V1,
      ...(evidence === undefined ? {} : { evidence_digests: evidence }),
      ...(decisions === undefined ? {} :
        { ratified_owner_decision_ids: decisions }),
    }) as AdmittedBlindInputV1;
  });
}

const CITATION_KEYS = new Set(["citation_id", "source_ref", "locator",
  "content_digest", "observed_at"]);
const CITATION_REQUIRED = ["citation_id", "source_ref", "locator",
  "content_digest"];
const CITATION_LOCATOR_KEYS = new Set(["scheme", "value"]);
const CITATION_LOCATOR_REQUIRED = [...CITATION_LOCATOR_KEYS];

function parseCitationV1(value: PlainDreamingValue, path: string)
  : CitationV1 {
  if (!isPlainDreamingRecord(value)) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", path,
      `${path} must be a plain citation object`);
  }
  assertClosedKeys(value, path, CITATION_KEYS, CITATION_REQUIRED);
  const citation_id = parseNonBlankId(value.citation_id!,
    `${path}.citation_id`);
  const source_ref = parseNonBlankId(value.source_ref!,
    `${path}.source_ref`);
  const locatorRaw = value.locator!;
  if (!isPlainDreamingRecord(locatorRaw)) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", `${path}.locator`,
      `${path}.locator must be a plain locator object`);
  }
  assertClosedKeys(locatorRaw, `${path}.locator`, CITATION_LOCATOR_KEYS,
    CITATION_LOCATOR_REQUIRED);
  const scheme = parseNonBlankId(locatorRaw.scheme!,
    `${path}.locator.scheme`);
  const locatorValue = parseNonBlankId(locatorRaw.value!,
    `${path}.locator.value`);
  const content_digest = parseDigest(value.content_digest!,
    `${path}.content_digest`);
  if (Object.hasOwn(value, "observed_at")) {
    const observed_at = parseInstantMs(value.observed_at!,
      `${path}.observed_at`).iso;
    return Object.freeze({ citation_id, source_ref,
      locator: { scheme, value: locatorValue }, content_digest,
      observed_at });
  }
  return Object.freeze({ citation_id, source_ref,
    locator: { scheme, value: locatorValue }, content_digest });
}

export const SHADOW_CANARY_MODES_V1 = ["digest_swap", "negation"] as const;
export type ShadowCanaryModeV1 =
  (typeof SHADOW_CANARY_MODES_V1)[number];

export type AdmittedShadowCanaryV1 = ShadowAdmitted<"shadow_canary", {
  readonly statement: string;
  readonly citations: readonly CitationV1[];
  readonly mode: ShadowCanaryModeV1;
}>;

const CANARY_KEYS = new Set(["statement", "citations", "mode",
  "unrelated_digest"]);
const CANARY_REQUIRED = ["statement", "citations", "mode"];

/** Pure seeded negative-control canary (§2.2 rule 4, never persisted). */
export function synthesizeShadowCanaryV1(input: unknown)
  : DreamingResultV1<AdmittedShadowCanaryV1> {
  return enterDreaming("canary", () => {
    const rec = readRootRecordOnce(input, "canary");
    assertClosedKeys(rec, "canary", CANARY_KEYS, CANARY_REQUIRED);
    const statement = parseShadowStatement(rec.statement!,
      "canary.statement");
    const raw = rec.citations!;
    if (!Array.isArray(raw) || raw.length < 1 || raw.length > 100) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "canary.citations",
        "canary citations must hold [1, 100] citations");
    }
    const citations = Object.freeze(
      (raw as readonly PlainDreamingValue[]).map((entry, index) =>
        parseCitationV1(entry, `canary.citations[${index}]`)));
    const mode = rec.mode!;
    if (mode !== "digest_swap" && mode !== "negation") {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "canary.mode",
        "canary mode must be digest_swap or negation");
    }
    const canaryMode = mode as ShadowCanaryModeV1;
    if (canaryMode === "digest_swap") {
      if (!Object.hasOwn(rec, "unrelated_digest")) {
        refuseDreaming("DREAMING_INVALID_SCHEMA",
          "canary.unrelated_digest",
          "digest_swap requires an unrelated digest");
      }
      const unrelated = parseDigest(rec.unrelated_digest!,
        "canary.unrelated_digest");
      for (const cited of citations) {
        if (unrelated === cited.content_digest) {
          refuseDreaming("DREAMING_INVALID_SCHEMA",
            "canary.unrelated_digest",
            "unrelated digest must differ from every cited digest");
        }
      }
      const swapped = Object.freeze({ ...citations[0]!,
        content_digest: unrelated });
      const out = Object.freeze([swapped, ...citations.slice(1)]);
      return Object.freeze({ statement, citations: out,
        mode: canaryMode,
      }) as AdmittedShadowCanaryV1;
    }
    if (Object.hasOwn(rec, "unrelated_digest")) {
      refuseDreaming("DREAMING_INVALID_SCHEMA",
        "canary.unrelated_digest",
        "negation takes no unrelated digest");
    }
    if (new TextEncoder().encode(`NEGATED: ${statement}`).length > 2048) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "canary.statement",
        "negated canary statement must stay within 2048 UTF-8 bytes");
    }
    return Object.freeze({ statement: `NEGATED: ${statement}`,
      citations, mode: canaryMode,
    }) as AdmittedShadowCanaryV1;
  });
}

export const SHADOW_DRAFT_VERIFICATION_STATUSES_V1 = [
  "pending_verification", "pending_independent_family", "verified_pass",
  "verified_rejected"] as const;
export type ShadowDraftVerificationStatusV1 =
  (typeof SHADOW_DRAFT_VERIFICATION_STATUSES_V1)[number];

export const SHADOW_VERIFIER_VERDICT_KINDS_V1 = ["pass",
  "reject_hallucinated_citation", "reject_trivial_or_duplicate",
  "reject_contradicts_ratified", "reject_policy_boundary"] as const;
export type ShadowVerifierVerdictKindV1 =
  (typeof SHADOW_VERIFIER_VERDICT_KINDS_V1)[number];

export type AdmittedShadowDraftV1 = ShadowAdmitted<"shadow_draft", {
  readonly draft_id: string;
  readonly pass_idempotency_key: IdempotencyKey;
  readonly trigger: DreamingPassExecutionTriggerKindV1;
  readonly target_domain: ShadowLessonTargetDomainV1;
  readonly verification_status: ShadowDraftVerificationStatusV1;
  readonly statement: string;
  readonly citations: readonly CitationV1[];
  readonly watch_signature: {
    readonly cited_path_fingerprints: readonly Digest[];
    readonly cited_symbol_or_rule_keys: readonly string[];
    readonly predicted_failure_codes: readonly string[];
  };
  readonly drafter_receipt: {
    readonly provider_id: string;
    readonly model_family: Exclude<CanonicalModelFamilyIdV1, "unknown">;
    readonly served_model_id: string;
    readonly route_attempt_digest: Digest;
  };
  readonly draft_digest: Digest;
  readonly drafter_model_family: CanonicalModelFamilyIdV1;
}>;

const WATCH_KEYS = new Set(["cited_path_fingerprints",
  "cited_symbol_or_rule_keys", "predicted_failure_codes"]);
const WATCH_REQUIRED = [...WATCH_KEYS];

function parseWatchSignature(value: PlainDreamingValue, path: string)
  : { readonly cited_path_fingerprints: readonly Digest[];
    readonly cited_symbol_or_rule_keys: readonly string[];
    readonly predicted_failure_codes: readonly string[] } {
  if (!isPlainDreamingRecord(value)) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", path,
      `${path} must be a plain watch signature object`);
  }
  assertClosedKeys(value, path, WATCH_KEYS, WATCH_REQUIRED);
  const fps = value.cited_path_fingerprints!;
  if (!Array.isArray(fps) || fps.length < 1 || fps.length > 100) {
    refuseDreaming("DREAMING_INVALID_SCHEMA",
      `${path}.cited_path_fingerprints`,
      "watch fingerprints must hold [1, 100] digests");
  }
  const fingerprints: Digest[] = [];
  for (let i = 0; i < (fps as readonly unknown[]).length; i += 1) {
    fingerprints.push(parseDigest(
      (fps as readonly PlainDreamingValue[])[i]!,
      `${path}.cited_path_fingerprints[${i}]`));
  }
  const out: Record<string, readonly string[]> = {};
  for (const key of ["cited_symbol_or_rule_keys",
    "predicted_failure_codes"] as const) {
    const list = value[key]!;
    if (!Array.isArray(list) || list.length < 1 || list.length > 100) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", `${path}.${key}`,
        `${path}.${key} must hold [1, 100] entries`);
    }
    const ids: string[] = [];
    for (let i = 0; i < (list as readonly unknown[]).length; i += 1) {
      ids.push(parseNonBlankId(
        (list as readonly PlainDreamingValue[])[i]!,
        `${path}.${key}[${i}]`));
    }
    out[key] = Object.freeze(ids);
  }
  return Object.freeze({ cited_path_fingerprints:
    Object.freeze(fingerprints),
    cited_symbol_or_rule_keys: out["cited_symbol_or_rule_keys"]!,
    predicted_failure_codes: out["predicted_failure_codes"]! });
}

const DRAFTER_RECEIPT_KEYS = new Set(["provider_id", "model_family",
  "served_model_id", "route_attempt_digest"]);
const DRAFTER_RECEIPT_REQUIRED = [...DRAFTER_RECEIPT_KEYS];

function parseDrafterReceipt(value: PlainDreamingValue, path: string)
  : { readonly provider_id: string;
    readonly model_family: Exclude<CanonicalModelFamilyIdV1, "unknown">;
    readonly served_model_id: string;
    readonly route_attempt_digest: Digest } {
  if (!isPlainDreamingRecord(value)) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", path,
      `${path} must be a plain drafter receipt object`);
  }
  assertClosedKeys(value, path, DRAFTER_RECEIPT_KEYS,
    DRAFTER_RECEIPT_REQUIRED);
  const provider_id = parseNonBlankId(value.provider_id!,
    `${path}.provider_id`);
  const family = parseFamily(value.model_family!,
    `${path}.model_family`);
  if (family === "unknown") {
    refuseDreaming("DREAMING_INVALID_SCHEMA", `${path}.model_family`,
      "drafter family unknown is refused", "unknown_drafter_family");
  }
  const served_model_id = parseNonBlankId(value.served_model_id!,
    `${path}.served_model_id`);
  const route_attempt_digest = parseDigest(value.route_attempt_digest!,
    `${path}.route_attempt_digest`);
  return Object.freeze({ provider_id,
    model_family: family as Exclude<CanonicalModelFamilyIdV1, "unknown">,
    served_model_id, route_attempt_digest });
}

const DRAFT_KEYS = new Set(["schema_version", "draft_id",
  "pass_idempotency_key", "trigger", "target_domain",
  "verification_status", "statement", "citations", "watch_signature",
  "drafter_receipt", "draft_digest", "drafter_model_family"]);
const DRAFT_REQUIRED = ["schema_version", "draft_id",
  "pass_idempotency_key", "trigger", "target_domain",
  "verification_status", "statement", "citations", "watch_signature",
  "drafter_receipt", "draft_digest"];

export function validateShadowLessonDraftV1(input: unknown)
  : DreamingResultV1<AdmittedShadowDraftV1> {
  return enterDreaming("draft", () => {
    const rec = readRootRecordOnce(input, "draft");
    assertClosedKeys(rec, "draft", DRAFT_KEYS, DRAFT_REQUIRED);
    if (rec.schema_version! !== 1) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "draft.schema_version",
        "draft schema_version must be 1");
    }
    const draft_id = parseNonBlankId(rec.draft_id!, "draft.draft_id");
    const target_domain = parseTargetDomain(rec.target_domain!,
      "draft.target_domain");
    const status = rec.verification_status!;
    if (typeof status !== "string" ||
      !(SHADOW_DRAFT_VERIFICATION_STATUSES_V1 as readonly string[])
        .includes(status)) {
      refuseDreaming("DREAMING_INVALID_SCHEMA",
        "draft.verification_status", "must be a draft status");
    }
    const statement = parseShadowStatement(rec.statement!,
      "draft.statement");
    const pass_idempotency_key = parseNonBlankId(
      rec.pass_idempotency_key!, "draft.pass_idempotency_key");
    const trigger = rec.trigger!;
    if (trigger !== "nightly" && trigger !== "mid-day" &&
      trigger !== "context-saturation" && trigger !== "weekly" &&
      trigger !== "monthly" && trigger !== "cross-repository" &&
      trigger !== "late-sync-amendment") {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "draft.trigger",
        "draft trigger must be a dreaming pass trigger");
    }
    const watch_signature = parseWatchSignature(rec.watch_signature!,
      "draft.watch_signature");
    const drafter_receipt = parseDrafterReceipt(rec.drafter_receipt!,
      "draft.drafter_receipt");
    const draft_digest = parseDigest(rec.draft_digest!,
      "draft.draft_digest");
    const drafter = drafter_receipt.model_family;
    if (Object.hasOwn(rec, "drafter_model_family")) {
      const stated = parseFamily(rec.drafter_model_family!,
        "draft.drafter_model_family");
      if (stated !== drafter) {
        refuseDreaming("DREAMING_INVALID_SCHEMA",
          "draft.drafter_model_family",
          "drafter family must match the drafter receipt",
          "drafter_family_incoherent");
      }
    }
    const rawCites = rec.citations!;
    if (!Array.isArray(rawCites) || rawCites.length < 1 ||
      rawCites.length > 100) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "draft.citations",
        "draft citations must hold [1, 100] citations");
    }
    // Citation floor (§2.2): >= 2 distinct primary citations, or a
    // single verified owner correction.
    const citations = Object.freeze(
      (rawCites as readonly PlainDreamingValue[]).map((entry, index) =>
        parseCitationV1(entry, `draft.citations[${index}]`)));
    const distinct = new Set(citations.map((entry) =>
      entry.content_digest));
    const ownerSingle = citations.length === 1 &&
      citations[0]!.locator.scheme === "owner_decision";
    if (distinct.size < 2 && !ownerSingle) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "draft.citations",
        "draft needs >= 2 distinct citations or one owner correction",
        "citation_floor_unmet");
    }
    return Object.freeze({ draft_id,
      pass_idempotency_key: pass_idempotency_key as IdempotencyKey,
      trigger: trigger as DreamingPassExecutionTriggerKindV1,
      target_domain,
      verification_status: status as ShadowDraftVerificationStatusV1,
      statement, citations, watch_signature, drafter_receipt,
      draft_digest, drafter_model_family: drafter,
    }) as AdmittedShadowDraftV1;
  });
}

export type AdmittedShadowReceiptV1 = ShadowAdmitted<"shadow_receipt", {
  readonly draft_id: string;
  readonly draft_digest: Digest;
  readonly verdict: ShadowVerifierVerdictKindV1;
  readonly verifier_score_0_to_100: number;
  readonly verifier_model_family: CanonicalModelFamilyIdV1;
  readonly verifier_receipt: {
    readonly provider_id: string;
    readonly model_family: Exclude<CanonicalModelFamilyIdV1, "unknown">;
    readonly evaluator_id: string;
    readonly evaluator_revision: string;
    readonly decision_receipt_digest: Digest;
  };
  readonly verified_at: Instant;
  readonly receipt_digest: Digest;
}>;

const VERIFIER_RECEIPT_KEYS = new Set(["provider_id", "model_family",
  "evaluator_id", "evaluator_revision", "decision_receipt_digest"]);
const VERIFIER_RECEIPT_REQUIRED = [...VERIFIER_RECEIPT_KEYS];

function parseVerifierReceipt(value: PlainDreamingValue, path: string)
  : { readonly provider_id: string;
    readonly model_family: Exclude<CanonicalModelFamilyIdV1, "unknown">;
    readonly evaluator_id: string;
    readonly evaluator_revision: string;
    readonly decision_receipt_digest: Digest } {
  if (!isPlainDreamingRecord(value)) {
    refuseDreaming("DREAMING_INVALID_SCHEMA", path,
      `${path} must be a plain verifier receipt object`);
  }
  assertClosedKeys(value, path, VERIFIER_RECEIPT_KEYS,
    VERIFIER_RECEIPT_REQUIRED);
  const provider_id = parseNonBlankId(value.provider_id!,
    `${path}.provider_id`);
  const family = parseFamily(value.model_family!,
    `${path}.model_family`);
  if (family === "unknown") {
    refuseDreaming("DREAMING_INVALID_SCHEMA", `${path}.model_family`,
      "verifier family unknown is refused", "unknown_verifier_family");
  }
  const evaluator_id = parseNonBlankId(value.evaluator_id!,
    `${path}.evaluator_id`);
  const evaluator_revision = parseNonBlankId(value.evaluator_revision!,
    `${path}.evaluator_revision`);
  const decision_receipt_digest = parseDigest(
    value.decision_receipt_digest!, `${path}.decision_receipt_digest`);
  return Object.freeze({ provider_id,
    model_family: family as Exclude<CanonicalModelFamilyIdV1, "unknown">,
    evaluator_id, evaluator_revision, decision_receipt_digest });
}

const RECEIPT_KEYS = new Set(["schema_version", "draft_id",
  "draft_digest", "verdict", "verifier_score_0_to_100",
  "verifier_receipt", "verifier_model_family", "verified_at",
  "receipt_digest"]);
const RECEIPT_REQUIRED = ["schema_version", "draft_id",
  "draft_digest", "verdict", "verifier_score_0_to_100",
  "verifier_receipt", "verified_at", "receipt_digest"];

export function validateShadowVerificationReceiptV1(input: unknown)
  : DreamingResultV1<AdmittedShadowReceiptV1> {
  return enterDreaming("receipt", () => {
    const rec = readRootRecordOnce(input, "receipt");
    assertClosedKeys(rec, "receipt", RECEIPT_KEYS, RECEIPT_REQUIRED);
    if (rec.schema_version! !== 1) {
      refuseDreaming("DREAMING_INVALID_SCHEMA",
        "receipt.schema_version", "receipt schema_version must be 1");
    }
    const draft_id = parseNonBlankId(rec.draft_id!, "receipt.draft_id");
    const draft_digest = parseDigest(rec.draft_digest!,
      "receipt.draft_digest");
    const verdict = rec.verdict!;
    if (typeof verdict !== "string" ||
      !(SHADOW_VERIFIER_VERDICT_KINDS_V1 as readonly string[])
        .includes(verdict)) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "receipt.verdict",
        "must be a verifier verdict");
    }
    const score = parseIntInRange(rec.verifier_score_0_to_100!,
      "receipt.verifier_score_0_to_100", 0, 100);
    const verifier_receipt = parseVerifierReceipt(rec.verifier_receipt!,
      "receipt.verifier_receipt");
    const verifier = verifier_receipt.model_family;
    if (Object.hasOwn(rec, "verifier_model_family")) {
      const stated = parseFamily(rec.verifier_model_family!,
        "receipt.verifier_model_family");
      if (stated !== verifier) {
        refuseDreaming("DREAMING_INVALID_SCHEMA",
          "receipt.verifier_model_family",
          "verifier family must match the verifier receipt",
          "verdict_family_incoherent");
      }
    }
    if (verdict === "pass" && score < 80) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "receipt.verdict",
        "a pass verdict requires score >= 80",
        "verdict_score_incoherent");
    }
    // Rule 3 coherence: a reject carries score < 80, and the
    // mismatch, contradiction and boundary verdicts force 0.
    if (verdict !== "pass" && score >= 80) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "receipt.verdict",
        "a reject verdict requires score < 80",
        "verdict_score_incoherent");
    }
    if ((verdict === "reject_hallucinated_citation" ||
      verdict === "reject_contradicts_ratified" ||
      verdict === "reject_policy_boundary") && score !== 0) {
      refuseDreaming("DREAMING_INVALID_SCHEMA", "receipt.verdict",
        "a forced-zero reject verdict requires score 0",
        "verdict_score_incoherent");
    }
    const verified_at =
      parseInstantMs(rec.verified_at!, "receipt.verified_at").iso;
    const receipt_digest = parseDigest(rec.receipt_digest!,
      "receipt.receipt_digest");
    return Object.freeze({ draft_id, draft_digest,
      verdict: verdict as ShadowVerifierVerdictKindV1,
      verifier_score_0_to_100: score, verifier_model_family: verifier,
      verifier_receipt, verified_at: verified_at as Instant,
      receipt_digest,
    }) as AdmittedShadowReceiptV1;
  });
}

/** Proof that the shadow brands cannot be forged. */
function shadowBrandsAreRequired(): void {
  // @ts-expect-error unbranded pairing cannot be forged structurally
  const p: AdmittedShadowPairingV1 = { drafter_model_family: "anthropic",
    verifier_model_family: "google", quarantined: false,
    verification_status: "pending_verification" };
  // @ts-expect-error unbranded wilson cannot be forged structurally
  const w: AdmittedWilsonV1 = { confirmed: 24, resolved: 24,
    lcb_0_95: 0.8617, meets_threshold: true };
  // @ts-expect-error unbranded prospective cannot be forged
  const q: AdmittedProspectiveV1 = { counts_toward_confirmed: true };
  // @ts-expect-error unbranded gate cannot be forged structurally
  const g: AdmittedGateV1 = { tenant_id: "t", workspace_id: "w",
    lineage: "l", target_domain: "engram-permanent-lesson",
    policy_profile_id: "p", drafter_model_family: "anthropic",
    verifier_evaluator_id: "e",
    gate_state: "threshold_met_eligible", clause1_sample_windows: true,
    clause2_lcb: true, clause3_canaries: true,
    clause4_discrimination: true, clause5_no_boundary: true,
    lcb_0_95: 0.8617, evaluated_at: "2026-11-14T09:00:00.000Z",
    prior_gate_state: "shadow_below_threshold" };
  // @ts-expect-error unbranded emission cannot be forged
  const e: AdmittedEmissionV1 = { allowed: true,
    candidate_kind: "shadow" as ShadowEmissionCandidateKindV1,
    gate_state: "shadow_below_threshold" };
  // @ts-expect-error unbranded blind input cannot be forged
  const b: AdmittedBlindInputV1 = { statement: "s",
    target_domain: "engram-permanent-lesson", citation_digests: [],
    criterion: "engram.dreaming.shadow-lesson-verify/v1" };
  // @ts-expect-error unbranded draft cannot be forged structurally
  const d: AdmittedShadowDraftV1 = { draft_id: "d",
    target_domain: "engram-permanent-lesson",
    verification_status: "pending_verification", statement: "s",
    drafter_model_family: "anthropic", citations: [] };
  // @ts-expect-error unbranded receipt cannot be forged structurally
  const r: AdmittedShadowReceiptV1 = { draft_id: "d",
    draft_digest: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
    verdict: "pass", verifier_score_0_to_100: 90,
    verifier_model_family: "google" };
  // @ts-expect-error unbranded canary cannot be forged structurally
  const c: AdmittedShadowCanaryV1 = { statement: "s", citations: [],
    mode: "digest_swap" };
  void [p, w, q, g, e, b, d, r, c, shadowBrandsAreRequired];
}
