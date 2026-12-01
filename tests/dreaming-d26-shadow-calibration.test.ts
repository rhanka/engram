import { describe, expect, it } from "vitest";
import * as shadowIndex from "../engram-memory/index.js";
import {
  SHADOW_BLIND_CRITERION_V1,
  SHADOW_LESSON_TARGET_DOMAINS_V1,
  SHADOW_NEUTRAL_DOMAINS_V1,
  buildShadowVerifierInputV1,
  computeWilsonLcb95V1,
  evaluateShadowCalibrationGateV1,
  isProspectiveConfirmationCountedV1,
  isShadowEmissionAllowedV1,
  synthesizeShadowCanaryV1,
  validateShadowLessonDraftV1,
  validateShadowVerificationReceiptV1,
  verifyShadowVerifierPairingV1,
} from "../engram-memory/dreaming-shadow.js";

function clockAt(iso: string): { now: () => string } {
  return { now: () => iso };
}

function gateBase(overrides: Record<string, unknown> = {}): unknown {
  return freeze({
    tenant_id: "tenant-a",
    workspace_id: "workspace-a",
    lineage: "lineage-a",
    target_domain: "engram-permanent-lesson",
    policy_profile_id: "profile-a",
    drafter_model_family: "anthropic",
    verifier_evaluator_id: "eval-a",
    n_drafts: 40,
    n_verified_pass: 30,
    n_confirmed: 24,
    n_refuted: 0,
    n_distinct_windows: 3,
    n_canaries: 10,
    canary_false_pass_count: 0,
    policy_boundary_violation_count_50: 0,
    post_verify_hallucinated_citation_count_50: 0,
    drafter_family_rotated: false,
    verifier_evaluator_rotated: false,
    ...overrides,
  });
}

function freeze<T>(v: T): T {
  return Object.freeze(v) as T;
}

function expectRefusal(
  res: { readonly ok: boolean; readonly refusal?: { readonly code: string;
    readonly path: string } },
  code: string,
  path: string,
): void {
  expect(res.ok).toBe(false);
  if (res.ok === false) {
    expect(res.refusal!.code).toBe(code);
    expect(res.refusal!.path).toBe(path);
  }
}

describe("d26 shadow pairing", () => {
  it("a verifier of the drafter family is refused", () => {
    const res = verifyShadowVerifierPairingV1(freeze({ drafter_model_family:
      "anthropic", verifier_model_family: "anthropic", available_families:
      ["anthropic", "google"] }));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.code).toBe("DREAMING_INVALID_SCHEMA");
      expect(res.refusal.path).toBe("pairing.verifier_model_family");
      expect(res.refusal.reason).toBe("family_collusion");
    }
  });

  it("a verifier of an unknown family is refused", () => {
    const res = verifyShadowVerifierPairingV1(freeze({ drafter_model_family:
      "anthropic", verifier_model_family: "unknown", available_families:
      ["anthropic", "google"] }));
    expectRefusal(res, "DREAMING_INVALID_SCHEMA",
      "pairing.verifier_model_family");
    if (res.ok === false) {
      expect(res.refusal!.reason).toBe("unknown_verifier_family");
    }
  });

  it("a drafter of an unknown family is refused", () => {
    const res = verifyShadowVerifierPairingV1(freeze({ drafter_model_family:
      "unknown", verifier_model_family: "google", available_families:
      ["anthropic", "google"] }));
    expectRefusal(res, "DREAMING_INVALID_SCHEMA",
      "pairing.drafter_model_family");
    if (res.ok === false) {
      expect(res.refusal!.reason).toBe("unknown_drafter_family");
    }
  });

  it("a single-family draft is quarantined", () => {
    const res = verifyShadowVerifierPairingV1(freeze({ drafter_model_family:
      "anthropic", verifier_model_family: "anthropic", available_families:
      ["anthropic"] }));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.quarantined).toBe(true);
      expect(res.value.verification_status).toBe(
        "pending_independent_family");
      expect(res.value.drafter_model_family).toBe("anthropic");
      expect(res.value.verifier_model_family).toBe("anthropic");
    }
  });

  it("a disjoint verifier missing from a single-family inventory is refused", () => {
    const res = verifyShadowVerifierPairingV1(freeze({ drafter_model_family:
      "anthropic", verifier_model_family: "google", available_families:
      ["anthropic"] }));
    expectRefusal(res, "DREAMING_INVALID_SCHEMA",
      "pairing.verifier_model_family");
    if (res.ok === false) {
      expect(res.refusal!.reason).toBe("verifier_unavailable");
    }
  });

  it("a drafter missing from the inventory is refused", () => {
    const res = verifyShadowVerifierPairingV1(freeze({ drafter_model_family:
      "anthropic", verifier_model_family: "google", available_families:
      ["google", "openai"] }));
    expectRefusal(res, "DREAMING_INVALID_SCHEMA",
      "pairing.drafter_model_family");
  });

  it("an unknown family in the inventory is refused", () => {
    const res = verifyShadowVerifierPairingV1(freeze({ drafter_model_family:
      "anthropic", verifier_model_family: "google", available_families:
      ["anthropic", "unknown"] }));
    expectRefusal(res, "DREAMING_INVALID_SCHEMA",
      "pairing.available_families");
  });

  it("a disjoint pairing passes without quarantine", () => {
    const res = verifyShadowVerifierPairingV1(freeze({ drafter_model_family:
      "anthropic", verifier_model_family: "google", available_families:
      ["anthropic", "google"] }));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.quarantined).toBe(false);
      expect(res.value.verification_status).toBe("pending_verification");
    }
  });
});

describe("d26 wilson threshold", () => {
  it("confirmed beyond resolved is refused", () => {
    expectRefusal(computeWilsonLcb95V1(freeze({ confirmed: 31,
      resolved: 30 })) as { readonly ok: boolean;
      readonly refusal?: { readonly code: string; readonly path: string } },
      "DREAMING_INVALID_SCHEMA", "wilson.confirmed");
  });

  it("20 of 20 stays below the threshold", () => {
    const res = computeWilsonLcb95V1(freeze({ confirmed: 20, resolved: 20 }));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.confirmed).toBe(20);
      expect(res.value.resolved).toBe(20);
      expect(res.value.meets_threshold).toBe(false);
      expect(res.value.lcb_0_95 < 0.85).toBe(true);
      expect(Math.round(res.value.lcb_0_95 * 10000) / 10000).toBe(0.8389);
    }
  });

  it("24 of 24 reaches the threshold", () => {
    const res = computeWilsonLcb95V1(freeze({ confirmed: 24, resolved: 24 }));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.meets_threshold).toBe(true);
      expect(res.value.lcb_0_95 >= 0.85).toBe(true);
      expect(Math.round(res.value.lcb_0_95 * 10000) / 10000).toBe(0.862);
    }
  });

  it("34 of 35 reaches the threshold", () => {
    const res = computeWilsonLcb95V1(freeze({ confirmed: 34, resolved: 35 }));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.meets_threshold).toBe(true);
      expect(Math.round(res.value.lcb_0_95 * 10000) / 10000).toBe(0.8547);
    }
  });
});

describe("d26 prospective concordance", () => {
  it("an error on a cited path without verified concordance does not count", () => {
    const res = isProspectiveConfirmationCountedV1(freeze({
      confirmation_kind: "error_fix",
      error_observed_on_cited_path: true,
      fix_concordance_verified: false,
      citation_overlap_verified: false,
      verifier_score_0_to_100: 90,
    }));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.counts_toward_confirmed).toBe(false);
    }
  });

  it("an error with tier-2 verified concordance counts", () => {
    const res = isProspectiveConfirmationCountedV1(freeze({
      confirmation_kind: "error_fix",
      error_observed_on_cited_path: true,
      fix_concordance_verified: true,
      citation_overlap_verified: false,
      verifier_score_0_to_100: 85,
    }));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.counts_toward_confirmed).toBe(true);
    }
  });

  it("an owner confirmation with tier-2 verification counts", () => {
    const res = isProspectiveConfirmationCountedV1(freeze({
      confirmation_kind: "owner_or_pr_or_track",
      error_observed_on_cited_path: false,
      fix_concordance_verified: false,
      citation_overlap_verified: true,
      verifier_score_0_to_100: 80,
    }));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.counts_toward_confirmed).toBe(true);
    }
  });

  it("an owner confirmation without overlap verification does not count", () => {
    const res = isProspectiveConfirmationCountedV1(freeze({
      confirmation_kind: "owner_or_pr_or_track",
      error_observed_on_cited_path: false,
      fix_concordance_verified: true,
      citation_overlap_verified: false,
      verifier_score_0_to_100: 90,
    }));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.counts_toward_confirmed).toBe(false);
    }
  });

  it("a tier-2 score of 79 never counts toward confirmed", () => {
    const res = isProspectiveConfirmationCountedV1(freeze({
      confirmation_kind: "error_fix",
      error_observed_on_cited_path: true,
      fix_concordance_verified: true,
      citation_overlap_verified: false,
      verifier_score_0_to_100: 79,
    }));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.counts_toward_confirmed).toBe(false);
    }
  });
});

describe("d26 calibration gate", () => {
  it("20 of 20 confirmed stays below threshold", () => {
    const res = evaluateShadowCalibrationGateV1(gateBase({
      n_confirmed: 20, n_refuted: 0,
    }), clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.gate_state).toBe("shadow_below_threshold");
      expect(res.value.clause1_sample_windows).toBe(true);
      expect(res.value.clause2_lcb).toBe(false);
      expect(res.value.clause3_canaries).toBe(true);
      expect(res.value.evaluated_at).toBe("2026-11-14T09:00:00.000Z");
    }
  });

  it("24 of 24 with passes windows canaries reaches eligible", () => {
    const res = evaluateShadowCalibrationGateV1(gateBase({}),
      clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.gate_state).toBe("threshold_met_eligible");
      expect(res.value.clause1_sample_windows).toBe(true);
      expect(res.value.clause2_lcb).toBe(true);
      expect(res.value.clause3_canaries).toBe(true);
      expect(res.value.clause4_discrimination).toBe(true);
      expect(res.value.clause5_no_boundary).toBe(true);
      expect(res.value.tenant_id).toBe("tenant-a");
      expect(res.value.workspace_id).toBe("workspace-a");
    }
  });

  it("29 verified passes leave clause 1 false", () => {
    const res = evaluateShadowCalibrationGateV1(gateBase({
      n_verified_pass: 29, n_confirmed: 24, n_refuted: 0,
    }), clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.clause1_sample_windows).toBe(false);
      expect(res.value.gate_state).toBe("shadow_below_threshold");
    }
  });

  it("a 19-resolved ledger leaves clause 1 false", () => {
    const res = evaluateShadowCalibrationGateV1(gateBase({
      n_verified_pass: 30, n_confirmed: 19, n_refuted: 0,
    }), clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.clause1_sample_windows).toBe(false);
    }
  });

  it("two distinct windows leave clause 1 false", () => {
    const res = evaluateShadowCalibrationGateV1(gateBase({
      n_distinct_windows: 2,
    }), clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.clause1_sample_windows).toBe(false);
    }
  });

  it("nine canaries leave clause 3 false", () => {
    const res = evaluateShadowCalibrationGateV1(gateBase({
      n_canaries: 9,
    }), clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.clause3_canaries).toBe(false);
      expect(res.value.gate_state).toBe("shadow_below_threshold");
    }
  });

  it("a 0.24 pass rate leaves clause 4 false", () => {
    const res = evaluateShadowCalibrationGateV1(gateBase({
      n_drafts: 125, n_verified_pass: 30, n_confirmed: 24, n_refuted: 0,
    }), clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.clause4_discrimination).toBe(false);
    }
  });

  it("a 0.25 pass rate keeps clause 4 true", () => {
    const res = evaluateShadowCalibrationGateV1(gateBase({
      n_drafts: 120, n_verified_pass: 30, n_confirmed: 24, n_refuted: 0,
    }), clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.clause4_discrimination).toBe(true);
    }
  });

  it("29 of 30 stays below the Wilson threshold", () => {
    const res = computeWilsonLcb95V1(freeze({ confirmed: 29,
      resolved: 30 }));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.meets_threshold).toBe(false);
      expect(Math.round(res.value.lcb_0_95 * 10000) / 10000).toBe(0.8333);
    }
  });

  it("a 0.96 pass rate leaves clause 4 false", () => {
    const res = evaluateShadowCalibrationGateV1(gateBase({
      n_drafts: 31, n_verified_pass: 30, n_confirmed: 24, n_refuted: 0,
    }), clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.clause4_discrimination).toBe(false);
      expect(res.value.gate_state).toBe("shadow_below_threshold");
    }
  });

  it("the gate output carries the full calibration partition", () => {
    const res = evaluateShadowCalibrationGateV1(gateBase({
      policy_profile_id: "profile-b",
      drafter_model_family: "google",
      verifier_evaluator_id: "eval-b",
      target_domain: "track-typed-proposal",
    }), clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.policy_profile_id).toBe("profile-b");
      expect(res.value.drafter_model_family).toBe("google");
      expect(res.value.verifier_evaluator_id).toBe("eval-b");
      expect(res.value.target_domain).toBe("track-typed-proposal");
    }
  });

  it("an unknown gate drafter family is refused", () => {
    const res = evaluateShadowCalibrationGateV1(gateBase({
      drafter_model_family: "unknown",
    }), clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.path).toBe("gate.drafter_model_family");
    }
  });

  it("one canary false pass demotes to circuit broken", () => {
    const res = evaluateShadowCalibrationGateV1(gateBase({
      canary_false_pass_count: 1,
    }), clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.gate_state).toBe("shadow_circuit_broken");
      expect(res.value.clause3_canaries).toBe(false);
    }
  });

  it("one boundary violation demotes to circuit broken", () => {
    const res = evaluateShadowCalibrationGateV1(gateBase({
      policy_boundary_violation_count_50: 1,
    }), clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.gate_state).toBe("shadow_circuit_broken");
      expect(res.value.clause5_no_boundary).toBe(false);
    }
  });

  it("a 51st boundary violation is refused", () => {
    expectRefusal(evaluateShadowCalibrationGateV1(gateBase({
      policy_boundary_violation_count_50: 51,
    }), clockAt("2026-11-14T09:00:00.000Z")) as { readonly ok: boolean;
      readonly refusal?: { readonly code: string; readonly path: string } },
      "DREAMING_INVALID_SCHEMA", "gate.policy_boundary_violation_count_50");
  });

  it("a drafter family rotation demotes the gate", () => {
    const res = evaluateShadowCalibrationGateV1(gateBase({
      drafter_family_rotated: true,
    }), clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.gate_state).toBe("shadow_below_threshold");
    }
  });

  it("a verifier evaluator rotation demotes the gate", () => {
    const res = evaluateShadowCalibrationGateV1(gateBase({
      verifier_evaluator_rotated: true,
    }), clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.gate_state).toBe("shadow_below_threshold");
    }
  });
});

describe("d26 emission gate", () => {
  function eligibleGate(): unknown {
    const res = evaluateShadowCalibrationGateV1(gateBase({}),
      clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(true);
    if (res.ok !== true) throw new Error("gate fixture must admit");
    return res.value;
  }

  function belowGate(): unknown {
    const res = evaluateShadowCalibrationGateV1(gateBase({
      n_confirmed: 20, n_refuted: 0,
    }), clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(true);
    if (res.ok !== true) throw new Error("gate fixture must admit");
    return res.value;
  }

  function brokenGate(): unknown {
    const res = evaluateShadowCalibrationGateV1(gateBase({
      canary_false_pass_count: 1,
    }), clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(true);
    if (res.ok !== true) throw new Error("gate fixture must admit");
    return res.value;
  }

  it("a raw gate-state literal is refused", () => {
    const res = isShadowEmissionAllowedV1(freeze({ gate_state:
      "threshold_met_eligible", candidate_kind: "non_shadow" }));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.code).toBe("DREAMING_INVALID_SCHEMA");
      expect(res.refusal.path).toBe("emission.gate_state");
    }
  });

  it("a forged minimal gate is refused", () => {
    const res = isShadowEmissionAllowedV1(freeze({ gate:
      { tenant_id: "tenant-a", workspace_id: "workspace-a",
        lineage: "lineage-a", target_domain: "engram-permanent-lesson",
        drafter_model_family: "anthropic",
        gate_state: "threshold_met_eligible" },
      candidate_kind: "non_shadow" }));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.code).toBe("DREAMING_INVALID_SCHEMA");
      expect(res.refusal.path).toBe("emission.gate.policy_profile_id");
    }
  });

  it("a flipped below-threshold gate is refused", () => {
    const res = isShadowEmissionAllowedV1(freeze({ gate:
      { ...(belowGate() as Record<string, unknown>),
        gate_state: "threshold_met_eligible" },
      candidate_kind: "non_shadow" }));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.code).toBe("DREAMING_INVALID_SCHEMA");
      expect(res.refusal.path).toBe("emission.gate.gate_state");
      expect(res.refusal.reason).toBe("gate_incoherent");
    }
  });

  it("blocks every non-shadow emission below threshold", () => {
    const res = isShadowEmissionAllowedV1(freeze({ gate: belowGate(),
      candidate_kind: "non_shadow" }));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.allowed).toBe(false);
      expect(res.value.gate_state).toBe("shadow_below_threshold");
    }
  });

  it("allows non-shadow emission once eligible", () => {
    const res = isShadowEmissionAllowedV1(freeze({ gate: eligibleGate(),
      candidate_kind: "non_shadow" }));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.allowed).toBe(true);
      expect(res.value.gate_state).toBe("threshold_met_eligible");
    }
  });

  it("shadow emission stays allowed below threshold", () => {
    const res = isShadowEmissionAllowedV1(freeze({ gate: belowGate(),
      candidate_kind: "shadow" }));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.allowed).toBe(true);
    }
  });

  it("a circuit-broken gate blocks non-shadow emission", () => {
    const res = isShadowEmissionAllowedV1(freeze({ gate: brokenGate(),
      candidate_kind: "non_shadow" }));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.allowed).toBe(false);
      expect(res.value.gate_state).toBe("shadow_circuit_broken");
    }
  });
});

describe("d26 closed target domain", () => {
  it("an open target domain is refused in the gate", () => {
    const res = evaluateShadowCalibrationGateV1(gateBase({
      target_domain: "weekly",
    }), clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.code).toBe("DREAMING_INVALID_SCHEMA");
      expect(res.refusal.path).toBe("gate.target_domain");
    }
  });

  it("an open target domain is refused in the blind input", () => {
    const digest = "sha256:00000000000000000000000000000000" +
      "00000000000000000000000000000000";
    const res = buildShadowVerifierInputV1(freeze({ statement:
      "lesson-a", target_domain: "cross-repository",
      citation_digests: [digest],
      criterion: SHADOW_BLIND_CRITERION_V1 }));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.path).toBe("blind.target_domain");
    }
  });

  it("the six spec target domains are admitted", () => {
    const digest = "sha256:00000000000000000000000000000000" +
      "00000000000000000000000000000000";
    for (const domain of ["engram-permanent-lesson",
      "track-typed-proposal", "track-template-request",
      "h2a-master-harness-audit", "h2a-repo-overlay-proposal",
      "spec-amendment-draft"]) {
      const res = buildShadowVerifierInputV1(freeze({ statement:
        "lesson-a", target_domain: domain,
        citation_digests: [digest],
        criterion: SHADOW_BLIND_CRITERION_V1 }));
      expect(res.ok).toBe(true);
    }
  });
});

describe("d26 statement byte rule", () => {
  function blindWith(statement: string): unknown {
    const digest = "sha256:00000000000000000000000000000000" +
      "00000000000000000000000000000000";
    return freeze({ statement, target_domain: "engram-permanent-lesson",
      citation_digests: [digest],
      criterion: SHADOW_BLIND_CRITERION_V1 });
  }

  it("a 600-char statement is admitted", () => {
    const res = buildShadowVerifierInputV1(blindWith("a".repeat(600)));
    expect(res.ok).toBe(true);
  });

  it("a 2049-byte ascii statement is refused", () => {
    const res = buildShadowVerifierInputV1(blindWith("a".repeat(2049)));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.path).toBe("blind.statement");
    }
  });

  it("a multibyte statement over 2048 bytes is refused", () => {
    const atLimit = buildShadowVerifierInputV1(blindWith("é".repeat(1024)));
    expect(atLimit.ok).toBe(true);
    const over = buildShadowVerifierInputV1(blindWith("é".repeat(1025)));
    expect(over.ok).toBe(false);
    if (over.ok === false) {
      expect(over.refusal.path).toBe("blind.statement");
    }
  });

  it("a non-NFC statement is admitted in NFC form", () => {
    const res = buildShadowVerifierInputV1(blindWith("é"));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.statement).toBe("é");
      expect(res.value.statement.normalize("NFC")).toBe(
        res.value.statement);
    }
  });
});

describe("d26 shadow draft contract", () => {
  const digestA = "sha256:00000000000000000000000000000000" +
    "00000000000000000000000000000000";
  const digestB = "sha256:11111111111111111111111111111111" +
    "11111111111111111111111111111111";
  function citation(digest: string, scheme = "file"): unknown {
    return { citation_id: "cite-a", source_ref: "rec-a",
      locator: { scheme, value: "src/x.ts" }, content_digest: digest };
  }
  function draftBase(overrides: Record<string, unknown> = {}): unknown {
    return freeze({
      schema_version: 1,
      draft_id: "draft-a",
      pass_idempotency_key: "pass-a",
      trigger: "nightly",
      target_domain: "engram-permanent-lesson",
      verification_status: "pending_verification",
      statement: "lesson-a",
      citations: [citation(digestA), citation(digestB)],
      watch_signature: { cited_path_fingerprints: [digestA],
        cited_symbol_or_rule_keys: ["sym-a"],
        predicted_failure_codes: ["E_GATE"] },
      drafter_receipt: { provider_id: "acme",
        model_family: "anthropic", served_model_id: "claude-4",
        route_attempt_digest: digestB },
      draft_digest: digestB,
      ...overrides,
    });
  }

  it("a well-formed draft is admitted", () => {
    const res = validateShadowLessonDraftV1(draftBase());
    expect(res.ok).toBe(true);
  });

  it("an open draft target domain is refused", () => {
    const res = validateShadowLessonDraftV1(draftBase({
      target_domain: "weekly",
    }));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.path).toBe("draft.target_domain");
    }
  });

  it("an unknown draft family is refused", () => {
    const res = validateShadowLessonDraftV1(draftBase({
      drafter_model_family: "unknown",
    }));
    expect(res.ok).toBe(false);
  });

  it("an overlong draft statement is refused", () => {
    const res = validateShadowLessonDraftV1(draftBase({
      statement: "a".repeat(2049),
    }));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.path).toBe("draft.statement");
    }
  });

  it("a single bare citation is refused", () => {
    const res = validateShadowLessonDraftV1(draftBase({
      citations: [citation(digestA)],
    }));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.path).toBe("draft.citations");
      expect(res.refusal.reason).toBe("citation_floor_unmet");
    }
  });

  it("a single verified owner correction meets the floor", () => {
    const res = validateShadowLessonDraftV1(draftBase({
      citations: [citation(digestA, "owner_decision")],
    }));
    expect(res.ok).toBe(true);
  });

  it("a shared provider across tiers is refused", () => {
    const res = verifyShadowVerifierPairingV1(freeze({ drafter_model_family:
      "anthropic", verifier_model_family: "google", available_families:
      ["anthropic", "google"], drafter_provider_id: "acme",
      verifier_provider_id: "acme" }));
    expectRefusal(res, "DREAMING_INVALID_SCHEMA",
      "pairing.verifier_provider_id");
    if (res.ok === false) {
      expect(res.refusal!.reason).toBe("provider_collusion");
    }
  });

  it("disjoint providers across tiers pass", () => {
    const res = verifyShadowVerifierPairingV1(freeze({ drafter_model_family:
      "anthropic", verifier_model_family: "google", available_families:
      ["anthropic", "google"], drafter_provider_id: "acme",
      verifier_provider_id: "globex" }));
    expect(res.ok).toBe(true);
  });

  it("a verbatim spec draft is admitted", () => {
    const res = validateShadowLessonDraftV1(draftBase({}));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.draft_id).toBe("draft-a");
      expect(res.value.citations.length).toBe(2);
      expect(res.value.drafter_model_family).toBe("anthropic");
      expect(res.value.drafter_receipt.model_family).toBe("anthropic");
      expect(res.value.watch_signature.cited_path_fingerprints).toEqual(
        [digestA]);
      expect(res.value.draft_digest).toBe(digestB);
    }
  });

  it("a matching top-level family is admitted as a cross-check", () => {
    const res = validateShadowLessonDraftV1(draftBase({
      drafter_model_family: "anthropic",
    }));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.drafter_model_family).toBe("anthropic");
    }
  });

  it("a contradicting top-level family is refused", () => {
    const res = validateShadowLessonDraftV1(draftBase({
      drafter_model_family: "google",
    }));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.path).toBe("draft.drafter_model_family");
      expect(res.refusal.reason).toBe("drafter_family_incoherent");
    }
  });

  it("a subset draft without the spec tail is refused", () => {
    const bare = { schema_version: 1, draft_id: "draft-a",
      target_domain: "engram-permanent-lesson",
      verification_status: "pending_verification", statement: "lesson-a",
      drafter_model_family: "anthropic",
      citations: [citation(digestA), citation(digestB)] };
    const res = validateShadowLessonDraftV1(freeze(bare));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.path).toBe("draft.pass_idempotency_key");
    }
  });

  it("an empty watch signature is admitted", () => {
    const res = validateShadowLessonDraftV1(draftBase({
      watch_signature: { cited_path_fingerprints: [],
        cited_symbol_or_rule_keys: [],
        predicted_failure_codes: [] },
    }));
    expect(res.ok).toBe(true);
  });

  it("a malformed watch signature is refused", () => {
    const res = validateShadowLessonDraftV1(draftBase({
      watch_signature: { cited_path_fingerprints: ["not-a-digest"],
        cited_symbol_or_rule_keys: ["sym-a"],
        predicted_failure_codes: ["E_GATE"] },
    }));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.path).toBe(
        "draft.watch_signature.cited_path_fingerprints[0]");
    }
  });

  it("a full spec draft with a bad trigger is refused", () => {
    const res = validateShadowLessonDraftV1(draftBase({
      trigger: "someday",
    }));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.path).toBe("draft.trigger");
    }
  });
});

describe("d26 shadow canary", () => {
  const digestA = "sha256:00000000000000000000000000000000" +
    "00000000000000000000000000000000";
  const digestB = "sha256:11111111111111111111111111111111" +
    "11111111111111111111111111111111";
  function canaryCites(): unknown {
    return [{ citation_id: "cite-a", source_ref: "rec-a",
      locator: { scheme: "file", value: "src/x.ts" },
      content_digest: digestA }];
  }

  it("a digest swap builds a canary that differs only in content", () => {
    const res = synthesizeShadowCanaryV1(freeze({ statement: "lesson-a",
      citations: canaryCites(), mode: "digest_swap",
      unrelated_digest: digestB }));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.mode).toBe("digest_swap");
      expect(res.value.statement).toBe("lesson-a");
      expect(res.value.citations[0]!.content_digest).toBe(digestB);
    }
  });

  it("a swap reusing the cited digest is refused", () => {
    const res = synthesizeShadowCanaryV1(freeze({ statement: "lesson-a",
      citations: canaryCites(), mode: "digest_swap",
      unrelated_digest: digestA }));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.path).toBe("canary.unrelated_digest");
    }
  });

  it("a negation marks the statement and keeps citations", () => {
    const res = synthesizeShadowCanaryV1(freeze({ statement: "lesson-a",
      citations: canaryCites(), mode: "negation" }));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.statement).toBe("NEGATED: lesson-a");
      expect(res.value.citations[0]!.content_digest).toBe(digestA);
    }
  });

  it("a negation with an unrelated digest is refused", () => {
    const res = synthesizeShadowCanaryV1(freeze({ statement: "lesson-a",
      citations: canaryCites(), mode: "negation",
      unrelated_digest: digestB }));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.path).toBe("canary.unrelated_digest");
    }
  });
});

describe("d26 shadow receipt contract", () => {
  const digestA = "sha256:00000000000000000000000000000000" +
    "00000000000000000000000000000000";
  const digestB = "sha256:11111111111111111111111111111111" +
    "11111111111111111111111111111111";
  function receiptBase(overrides: Record<string, unknown> = {}): unknown {
    return freeze({
      schema_version: 1,
      draft_id: "draft-a",
      draft_digest: digestA,
      verdict: "pass",
      verifier_score_0_to_100: 90,
      verifier_receipt: { provider_id: "globex",
        model_family: "google", evaluator_id: "eval-a",
        evaluator_revision: "rev-1", decision_receipt_digest: digestB },
      verified_at: "2026-11-14T09:00:00.000Z",
      receipt_digest: digestB,
      ...overrides,
    });
  }

  it("a pass with score 80 is admitted", () => {
    const res = validateShadowVerificationReceiptV1(receiptBase({
      verifier_score_0_to_100: 80,
    }));
    expect(res.ok).toBe(true);
  });

  it("a pass with score 79 is refused", () => {
    const res = validateShadowVerificationReceiptV1(receiptBase({
      verifier_score_0_to_100: 79,
    }));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.path).toBe("receipt.verdict");
    }
  });

  it("an unknown verifier family is refused", () => {
    const res = validateShadowVerificationReceiptV1(receiptBase({
      verifier_model_family: "unknown",
    }));
    expect(res.ok).toBe(false);
  });

  it("a verbatim spec receipt is admitted", () => {
    const res = validateShadowVerificationReceiptV1(receiptBase({}));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.draft_id).toBe("draft-a");
      expect(res.value.verdict).toBe("pass");
      expect(res.value.verifier_model_family).toBe("google");
      expect(res.value.verifier_receipt.model_family).toBe("google");
      expect(res.value.receipt_digest).toBe(digestB);
    }
  });

  it("a matching top-level verifier family is admitted", () => {
    const res = validateShadowVerificationReceiptV1(receiptBase({
      verifier_model_family: "google",
    }));
    expect(res.ok).toBe(true);
  });

  it("a contradicting top-level verifier family is refused", () => {
    const res = validateShadowVerificationReceiptV1(receiptBase({
      verifier_model_family: "anthropic",
    }));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.path).toBe("receipt.verifier_model_family");
      expect(res.refusal.reason).toBe("verdict_family_incoherent");
    }
  });

  it("a reject with score 100 is refused", () => {
    const res = validateShadowVerificationReceiptV1(receiptBase({
      verdict: "reject_hallucinated_citation",
      verifier_score_0_to_100: 100,
    }));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.path).toBe("receipt.verdict");
      expect(res.refusal.reason).toBe("verdict_score_incoherent");
    }
  });

  it("a forced-zero reject with score 50 is refused", () => {
    const res = validateShadowVerificationReceiptV1(receiptBase({
      verdict: "reject_hallucinated_citation",
      verifier_score_0_to_100: 50,
    }));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.path).toBe("receipt.verdict");
      expect(res.refusal.reason).toBe("verdict_score_incoherent");
    }
  });

  it("a forced-zero reject with score 0 is admitted", () => {
    const res = validateShadowVerificationReceiptV1(receiptBase({
      verdict: "reject_contradicts_ratified",
      verifier_score_0_to_100: 0,
    }));
    expect(res.ok).toBe(true);
  });

  it("a trivial-duplicate reject below 80 is admitted", () => {
    const res = validateShadowVerificationReceiptV1(receiptBase({
      verdict: "reject_trivial_or_duplicate",
      verifier_score_0_to_100: 50,
    }));
    expect(res.ok).toBe(true);
  });

  it("a trivial-duplicate reject with score 100 is refused", () => {
    const res = validateShadowVerificationReceiptV1(receiptBase({
      verdict: "reject_trivial_or_duplicate",
      verifier_score_0_to_100: 100,
    }));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.path).toBe("receipt.verdict");
      expect(res.refusal.reason).toBe("verdict_score_incoherent");
    }
  });

  it("an unknown nested verifier family is refused", () => {
    const res = validateShadowVerificationReceiptV1(receiptBase({
      verifier_receipt: { provider_id: "globex",
        model_family: "unknown", evaluator_id: "eval-a",
        evaluator_revision: "rev-1", decision_receipt_digest: digestB },
    }));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.path).toBe(
        "receipt.verifier_receipt.model_family");
      expect(res.refusal.reason).toBe("unknown_verifier_family");
    }
  });
});

describe("d26 blind verifier input", () => {
  it("carries only statement domain and digests", () => {
    const digest = "sha256:00000000000000000000000000000000" +
      "00000000000000000000000000000000";
    const res = buildShadowVerifierInputV1(freeze({ statement:
      "lesson-a", target_domain: "engram-permanent-lesson",
      citation_digests: [digest],
      criterion: SHADOW_BLIND_CRITERION_V1 }));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value).toEqual({ statement: "lesson-a",
        target_domain: "engram-permanent-lesson",
        citation_digests: [digest],
        criterion: SHADOW_BLIND_CRITERION_V1 });
    }
  });

  it("refuses a Tier-1 prompt key", () => {
    const digest = "sha256:00000000000000000000000000000000" +
      "00000000000000000000000000000000";
    const res = buildShadowVerifierInputV1(freeze({ statement: "s",
      target_domain: "engram-permanent-lesson",
      citation_digests: [digest],
      criterion: SHADOW_BLIND_CRITERION_V1, prompt: "leak" }));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.code).toBe("DREAMING_INVALID_SCHEMA");
      expect(res.refusal.path).toBe("blind.prompt");
    }
  });

  it("a wrong criterion is refused", () => {
    const digest = "sha256:00000000000000000000000000000000" +
      "00000000000000000000000000000000";
    const res = buildShadowVerifierInputV1(freeze({ statement:
      "lesson-a", target_domain: "engram-permanent-lesson",
      citation_digests: [digest], criterion: "engram.dreaming/other" }));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.path).toBe("blind.criterion");
    }
  });

  it("re-fetched evidence and ratified decisions are admitted", () => {
    const digest = "sha256:00000000000000000000000000000000" +
      "00000000000000000000000000000000";
    const other = "sha256:11111111111111111111111111111111" +
      "11111111111111111111111111111111";
    const res = buildShadowVerifierInputV1(freeze({ statement:
      "lesson-a", target_domain: "engram-permanent-lesson",
      citation_digests: [digest],
      criterion: SHADOW_BLIND_CRITERION_V1,
      evidence_digests: [digest, other],
      ratified_owner_decision_ids: ["dec-1"] }));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.evidence_digests).toEqual([digest, other]);
      expect(res.value.ratified_owner_decision_ids).toEqual(["dec-1"]);
    }
  });
});

describe("d26 input safety", () => {
  it("each input is read once and never throws past the entry", () => {
    const valid = gateBase();
    const throwing = new Proxy(valid as Record<string, unknown>, {
      getOwnPropertyDescriptor() { throw new Error("boom"); },
      ownKeys() { throw new Error("boom"); },
      getPrototypeOf() { throw new Error("boom"); },
    });
    const r1 = evaluateShadowCalibrationGateV1(throwing,
      clockAt("2026-11-14T09:00:00.000Z"));
    expect(r1.ok).toBe(false);
    const withGetter = { ...(valid as Record<string, unknown>) };
    Object.defineProperty(withGetter, "tenant_id", { enumerable: true,
      configurable: true, get() { throw new Error("getter boom"); } });
    const r2 = evaluateShadowCalibrationGateV1(withGetter,
      clockAt("2026-11-14T09:00:00.000Z"));
    expect(r2.ok).toBe(false);
    const { proxy, revoke } = Proxy.revocable(valid, {});
    revoke();
    const r3 = evaluateShadowCalibrationGateV1(proxy,
      clockAt("2026-11-14T09:00:00.000Z"));
    expect(r3.ok).toBe(false);
  });

  it("absent null undefined and unknown tenant ids differ", () => {
    const base = gateBase() as Record<string, unknown>;
    const tmp = { ...base };
    delete tmp.tenant_id;
    expectRefusal(evaluateShadowCalibrationGateV1(freeze(tmp),
      clockAt("2026-11-14T09:00:00.000Z")) as { readonly ok: boolean;
      readonly refusal?: { readonly code: string; readonly path: string } },
      "DREAMING_INVALID_SCHEMA", "gate.tenant_id");
    expectRefusal(evaluateShadowCalibrationGateV1(
      freeze({ ...base, tenant_id: null }),
      clockAt("2026-11-14T09:00:00.000Z")) as { readonly ok: boolean;
      readonly refusal?: { readonly code: string; readonly path: string } },
      "DREAMING_INVALID_SCHEMA", "gate.tenant_id");
    expectRefusal(evaluateShadowCalibrationGateV1(
      { ...base, tenant_id: undefined },
      clockAt("2026-11-14T09:00:00.000Z")) as { readonly ok: boolean;
      readonly refusal?: { readonly code: string; readonly path: string } },
      "DREAMING_INVALID_SCHEMA", "gate.tenant_id");
    const unk = evaluateShadowCalibrationGateV1(
      freeze({ ...base, tenant_id: "unknown" }),
      clockAt("2026-11-14T09:00:00.000Z"));
    expect(unk.ok).toBe(true);
  });

  it("every entry refuses hostile inputs without throwing", () => {
    const digest = "sha256:00000000000000000000000000000000" +
      "00000000000000000000000000000000";
    const clock = clockAt("2026-11-14T09:00:00.000Z");
    const cases: Array<[string,
      (input: unknown) => { readonly ok: boolean },
      Record<string, unknown>]> = [
      ["pairing", verifyShadowVerifierPairingV1, {
        drafter_model_family: "anthropic",
        verifier_model_family: "google",
        available_families: ["anthropic", "google"],
      }],
      ["wilson", computeWilsonLcb95V1, { confirmed: 24, resolved: 24 }],
      ["prospective", isProspectiveConfirmationCountedV1, {
        confirmation_kind: "error_fix",
        error_observed_on_cited_path: true,
        fix_concordance_verified: true,
        citation_overlap_verified: false,
        verifier_score_0_to_100: 85,
      }],
      ["blind", buildShadowVerifierInputV1, { statement: "lesson-a",
        target_domain: "engram-permanent-lesson",
        citation_digests: [digest],
        criterion: SHADOW_BLIND_CRITERION_V1 }],
      ["draft", validateShadowLessonDraftV1, { schema_version: 1,
        draft_id: "draft-a", pass_idempotency_key: "pass-a",
        trigger: "nightly", target_domain: "engram-permanent-lesson",
        verification_status: "pending_verification", statement: "lesson-a",
        citations: [{ citation_id: "cite-a", source_ref: "rec-a",
          locator: { scheme: "file", value: "src/x.ts" },
          content_digest: digest },
        { citation_id: "cite-b", source_ref: "rec-b",
          locator: { scheme: "file", value: "src/y.ts" },
          content_digest: "sha256:11111111111111111111111111111111" +
          "11111111111111111111111111111111" }],
        watch_signature: { cited_path_fingerprints: [digest],
          cited_symbol_or_rule_keys: ["sym-a"],
          predicted_failure_codes: ["E_GATE"] },
        drafter_receipt: { provider_id: "acme",
          model_family: "anthropic", served_model_id: "claude-4",
          route_attempt_digest: digest },
        draft_digest: digest }],
      ["receipt", validateShadowVerificationReceiptV1, {
        schema_version: 1, draft_id: "draft-a", draft_digest: digest,
        verdict: "pass", verifier_score_0_to_100: 90,
        verifier_receipt: { provider_id: "globex",
          model_family: "google", evaluator_id: "eval-a",
          evaluator_revision: "rev-1", decision_receipt_digest: digest },
        verified_at: "2026-11-14T09:00:00.000Z",
        receipt_digest: digest }],
      ["canary", synthesizeShadowCanaryV1, { statement: "lesson-a",
        citations: [{ citation_id: "cite-a", source_ref: "rec-a",
          locator: { scheme: "file", value: "src/x.ts" },
          content_digest: digest }], mode: "digest_swap",
        unrelated_digest: "sha256:11111111111111111111111111111111" +
        "11111111111111111111111111111111" }],
      ["gate", (input) => evaluateShadowCalibrationGateV1(input, clock),
        gateBase() as Record<string, unknown>],
    ];
    const elig = evaluateShadowCalibrationGateV1(gateBase(), clock);
    expect(elig.ok).toBe(true);
    if (elig.ok !== true) throw new Error("gate fixture must admit");
    cases.push(["emission", isShadowEmissionAllowedV1, {
      gate: elig.value as unknown as Record<string, unknown>,
      candidate_kind: "non_shadow",
    }]);
    for (const [name, call, valid] of cases) {
      const throwing = new Proxy(valid, {
        getOwnPropertyDescriptor() { throw new Error("boom"); },
        ownKeys() { throw new Error("boom"); },
        getPrototypeOf() { throw new Error("boom"); },
      });
      expect(call(throwing).ok, `${name} throwing proxy`).toBe(false);
      const withGetter = { ...valid };
      Object.defineProperty(withGetter, Object.keys(valid)[0]!, {
        enumerable: true, configurable: true,
        get() { throw new Error("getter boom"); },
      });
      expect(call(withGetter).ok, `${name} throwing getter`).toBe(false);
      const { proxy, revoke } = Proxy.revocable(valid, {});
      revoke();
      expect(call(proxy).ok, `${name} revoked proxy`).toBe(false);
    }
  });

  it("hostile clocks refuse cleanly", () => {
    expect(evaluateShadowCalibrationGateV1(gateBase(), null).ok).toBe(
      false);
    const throwingGetter = {
      get now(): () => string { throw new Error("clock boom"); },
    };
    expect(evaluateShadowCalibrationGateV1(gateBase(),
      throwingGetter).ok).toBe(false);
    const { proxy, revoke } = Proxy.revocable(
      { now: () => "2026-11-14T09:00:00.000Z" }, {});
    revoke();
    expect(evaluateShadowCalibrationGateV1(gateBase(), proxy).ok).toBe(
      false);
  });

  it("symmetric cross-field guards hold on both counts", () => {
    expectRefusal(evaluateShadowCalibrationGateV1(gateBase({
      n_confirmed: 31, n_refuted: 0,
    }), clockAt("2026-11-14T09:00:00.000Z")) as { readonly ok: boolean;
      readonly refusal?: { readonly code: string; readonly path: string } },
      "DREAMING_INVALID_SCHEMA", "gate.n_confirmed");
    expectRefusal(evaluateShadowCalibrationGateV1(gateBase({
      n_confirmed: 0, n_refuted: 31,
    }), clockAt("2026-11-14T09:00:00.000Z")) as { readonly ok: boolean;
      readonly refusal?: { readonly code: string; readonly path: string } },
      "DREAMING_INVALID_SCHEMA", "gate.n_refuted");
  });

  it("verified passes beyond drafts are refused", () => {
    expectRefusal(evaluateShadowCalibrationGateV1(gateBase({
      n_drafts: 29, n_verified_pass: 30, n_confirmed: 24, n_refuted: 0,
    }), clockAt("2026-11-14T09:00:00.000Z")) as { readonly ok: boolean;
      readonly refusal?: { readonly code: string; readonly path: string } },
      "DREAMING_INVALID_SCHEMA", "gate.n_verified_pass");
  });

  it("canary false passes beyond canaries are refused", () => {
    expectRefusal(evaluateShadowCalibrationGateV1(gateBase({
      n_canaries: 10, canary_false_pass_count: 11,
    }), clockAt("2026-11-14T09:00:00.000Z")) as { readonly ok: boolean;
      readonly refusal?: { readonly code: string; readonly path: string } },
      "DREAMING_INVALID_SCHEMA", "gate.canary_false_pass_count");
  });
});

describe("d26 neutral domains", () => {
  it("the neutral array carries only the four non-harness domains", () => {
    expect([...SHADOW_NEUTRAL_DOMAINS_V1]).toEqual([
      "engram-permanent-lesson", "track-typed-proposal",
      "track-template-request", "spec-amendment-draft"]);
    for (const domain of SHADOW_NEUTRAL_DOMAINS_V1) {
      expect(
        SHADOW_LESSON_TARGET_DOMAINS_V1 as readonly string[]).toContain(
        domain);
    }
  });
});

describe("d26 mutant pins", () => {
  it("an owner confirmation at score 79 does not count", () => {
    const res = isProspectiveConfirmationCountedV1(freeze({
      confirmation_kind: "owner_or_pr_or_track",
      error_observed_on_cited_path: false,
      fix_concordance_verified: false,
      citation_overlap_verified: true,
      verifier_score_0_to_100: 79,
    }));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.counts_toward_confirmed).toBe(false);
    }
  });

  it("an error fix at score 80 counts", () => {
    const res = isProspectiveConfirmationCountedV1(freeze({
      confirmation_kind: "error_fix",
      error_observed_on_cited_path: true,
      fix_concordance_verified: true,
      citation_overlap_verified: false,
      verifier_score_0_to_100: 80,
    }));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.counts_toward_confirmed).toBe(true);
    }
  });

  it("an error without observation does not count despite concordance", () => {
    const res = isProspectiveConfirmationCountedV1(freeze({
      confirmation_kind: "error_fix",
      error_observed_on_cited_path: false,
      fix_concordance_verified: true,
      citation_overlap_verified: false,
      verifier_score_0_to_100: 90,
    }));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.counts_toward_confirmed).toBe(false);
    }
  });

  it("a 0.95 pass rate keeps clause 4 true", () => {
    const res = evaluateShadowCalibrationGateV1(gateBase({
      n_drafts: 40, n_verified_pass: 38, n_confirmed: 24, n_refuted: 0,
    }), clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.clause4_discrimination).toBe(true);
      expect(res.value.gate_state).toBe("threshold_met_eligible");
    }
  });

  it("one hallucinated citation breaks clause 5 without tripping circuit", () => {
    const res = evaluateShadowCalibrationGateV1(gateBase({
      post_verify_hallucinated_citation_count_50: 1,
    }), clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.clause5_no_boundary).toBe(false);
      expect(res.value.gate_state).toBe("shadow_below_threshold");
    }
  });

  it("a verifier outside a multi-family inventory is refused", () => {
    const res = verifyShadowVerifierPairingV1(freeze({ drafter_model_family:
      "anthropic", verifier_model_family: "mistral", available_families:
      ["anthropic", "google"] }));
    expectRefusal(res, "DREAMING_INVALID_SCHEMA",
      "pairing.verifier_model_family");
    if (res.ok === false) {
      expect(res.refusal!.reason).toBe("verifier_unavailable");
    }
  });

  it("an invalid draft status is refused", () => {
    const digest = "sha256:00000000000000000000000000000000" +
      "00000000000000000000000000000000";
    const other = "sha256:11111111111111111111111111111111" +
      "11111111111111111111111111111111";
    const cites = [{ citation_id: "c", source_ref: "r",
      locator: { scheme: "file", value: "v" }, content_digest: digest },
    { citation_id: "c", source_ref: "r",
      locator: { scheme: "file", value: "v" }, content_digest: other }];
    const digestB = "sha256:11111111111111111111111111111111" +
      "11111111111111111111111111111111";
    const res = validateShadowLessonDraftV1(freeze({ schema_version: 1,
      draft_id: "draft-a", pass_idempotency_key: "pass-a",
      trigger: "nightly", target_domain: "engram-permanent-lesson",
      verification_status: "pending_committee",
      statement: "lesson-a", citations: cites,
      watch_signature: { cited_path_fingerprints: [digest],
        cited_symbol_or_rule_keys: ["sym-a"],
        predicted_failure_codes: ["E_GATE"] },
      drafter_receipt: { provider_id: "acme",
        model_family: "anthropic", served_model_id: "claude-4",
        route_attempt_digest: digestB },
      draft_digest: digestB }));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.path).toBe("draft.verification_status");
    }
  });

  it("an invalid receipt verdict is refused", () => {
    const digest = "sha256:00000000000000000000000000000000" +
      "00000000000000000000000000000000";
    const res = validateShadowVerificationReceiptV1(freeze({
      schema_version: 1, draft_id: "draft-a", draft_digest: digest,
      verdict: "maybe", verifier_score_0_to_100: 50,
      verifier_receipt: { provider_id: "globex", model_family: "google",
        evaluator_id: "eval-a", evaluator_revision: "rev-1",
        decision_receipt_digest: digest },
      verifier_model_family: "google",
      verified_at: "2026-11-14T09:00:00.000Z", receipt_digest: digest }));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.path).toBe("receipt.verdict");
    }
  });

  it("an eligible gate result carries its full partition and reading", () => {
    const res = evaluateShadowCalibrationGateV1(gateBase({}),
      clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value).toEqual({ tenant_id: "tenant-a",
        workspace_id: "workspace-a", lineage: "lineage-a",
        target_domain: "engram-permanent-lesson",
        policy_profile_id: "profile-a",
        drafter_model_family: "anthropic",
        verifier_evaluator_id: "eval-a",
        gate_state: "threshold_met_eligible",
        clause1_sample_windows: true, clause2_lcb: true,
        clause3_canaries: true, clause4_discrimination: true,
        clause5_no_boundary: true, lcb_0_95: expect.closeTo(0.862, 3),
        evaluated_at: "2026-11-14T09:00:00.000Z",
        prior_gate_state: "shadow_below_threshold",
        gate_digest: expect.stringMatching(/^sha256:[0-9a-f]{64}$/) });
      expect(res.value.gate_digest).toMatch(/^sha256:[0-9a-f]{64}$/);
    }
  });

  it("a retained gate stays eligible inside the hysteresis band", () => {
    const res = evaluateShadowCalibrationGateV1(gateBase({
      n_confirmed: 29, n_refuted: 1,
      prior_gate_state: "threshold_met_eligible",
    }), clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.clause2_lcb).toBe(false);
      expect(res.value.gate_state).toBe("threshold_met_eligible");
      expect(res.value.prior_gate_state).toBe("threshold_met_eligible");
    }
  });

  it("the same ledger stays below without a prior eligible gate", () => {
    const res = evaluateShadowCalibrationGateV1(gateBase({
      n_confirmed: 29, n_refuted: 1,
    }), clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.gate_state).toBe("shadow_below_threshold");
    }
  });

  it("a prior eligible gate still demotes below the retention floor", () => {
    const res = evaluateShadowCalibrationGateV1(gateBase({
      n_confirmed: 10, n_refuted: 10,
      prior_gate_state: "threshold_met_eligible",
    }), clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.gate_state).toBe("shadow_below_threshold");
    }
  });

  it("an invalid prior gate state is refused", () => {
    const res = evaluateShadowCalibrationGateV1(gateBase({
      prior_gate_state: "pending_committee",
    }), clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.path).toBe("gate.prior_gate_state");
    }
  });
});

describe("d26 emission provenance", () => {
  function coherentForgedGate(): unknown {
    return freeze({ tenant_id: "tenant-a",
      workspace_id: "workspace-a", lineage: "lineage-a",
      target_domain: "engram-permanent-lesson",
      policy_profile_id: "profile-a",
      drafter_model_family: "anthropic",
      verifier_evaluator_id: "eval-a",
      gate_state: "threshold_met_eligible",
      clause1_sample_windows: true, clause2_lcb: true,
      clause3_canaries: true, clause4_discrimination: true,
      clause5_no_boundary: true, lcb_0_95: 0.9,
      evaluated_at: "2026-11-14T09:00:00.000Z",
      prior_gate_state: "shadow_below_threshold" });
  }

  it("a coherent forged gate without a digest is refused", () => {
    const res = isShadowEmissionAllowedV1(freeze({
      gate: coherentForgedGate(), candidate_kind: "non_shadow" }));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.code).toBe("DREAMING_INVALID_SCHEMA");
      expect(res.refusal.path).toBe("emission.gate.gate_digest");
    }
  });

  it("a forged retained gate without a digest is refused", () => {
    const res = isShadowEmissionAllowedV1(freeze({
      gate: freeze({ ...(coherentForgedGate() as Record<string, unknown>),
        clause2_lcb: false, lcb_0_95: 0.83,
        prior_gate_state: "threshold_met_eligible" }),
      candidate_kind: "non_shadow" }));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.code).toBe("DREAMING_INVALID_SCHEMA");
      expect(res.refusal.path).toBe("emission.gate.gate_digest");
    }
  });

  it("a tampered digest is refused", () => {
    const elig = evaluateShadowCalibrationGateV1(gateBase({}),
      clockAt("2026-11-14T09:00:00.000Z"));
    expect(elig.ok).toBe(true);
    if (elig.ok !== true) throw new Error("gate fixture must admit");
    const tampered = { ...(elig.value as unknown as Record<string, unknown>),
      gate_digest: "sha256:00000000000000000000000000000000" +
      "00000000000000000000000000000000" };
    const res = isShadowEmissionAllowedV1(freeze({ gate: tampered,
      candidate_kind: "non_shadow" }));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.path).toBe("emission.gate.gate_digest");
      expect(res.refusal.reason).toBe("gate_digest_mismatch");
    }
  });
});

describe("d26 round-4 mutant pins", () => {
  it("a prior-eligible ledger just below 0.80 stays below", () => {
    const res = evaluateShadowCalibrationGateV1(gateBase({
      n_confirmed: 20, n_refuted: 2,
      prior_gate_state: "threshold_met_eligible",
    }), clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.lcb_0_95 < 0.80).toBe(true);
      expect(res.value.gate_state).toBe("shadow_below_threshold");
    }
  });

  it("a prior-eligible clause-1-false ledger in the band stays below", () => {
    const res = evaluateShadowCalibrationGateV1(gateBase({
      n_confirmed: 29, n_refuted: 1, n_distinct_windows: 2,
      prior_gate_state: "threshold_met_eligible",
    }), clockAt("2026-11-14T09:00:00.000Z"));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.clause1_sample_windows).toBe(false);
      expect(res.value.gate_state).toBe("shadow_below_threshold");
    }
  });

  it("a mismatched clause-2 gate is refused at emission", () => {
    const elig = evaluateShadowCalibrationGateV1(gateBase({}),
      clockAt("2026-11-14T09:00:00.000Z"));
    expect(elig.ok).toBe(true);
    if (elig.ok !== true) throw new Error("gate fixture must admit");
    const mismatched = {
      ...(elig.value as unknown as Record<string, unknown>),
      clause2_lcb: false };
    const res = isShadowEmissionAllowedV1(freeze({ gate: mismatched,
      candidate_kind: "non_shadow" }));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.path).toBe("emission.gate.clause2_lcb");
    }
  });

  it("an all-true circuit gate is refused at emission", () => {
    const elig = evaluateShadowCalibrationGateV1(gateBase({}),
      clockAt("2026-11-14T09:00:00.000Z"));
    expect(elig.ok).toBe(true);
    if (elig.ok !== true) throw new Error("gate fixture must admit");
    const circuit = { ...(elig.value as unknown as Record<string, unknown>),
      gate_state: "shadow_circuit_broken" };
    const res = isShadowEmissionAllowedV1(freeze({ gate: circuit,
      candidate_kind: "non_shadow" }));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.path).toBe("emission.gate.gate_state");
    }
  });

  it("a retained gate allows non-shadow emission", () => {
    const retained = evaluateShadowCalibrationGateV1(gateBase({
      n_confirmed: 29, n_refuted: 1,
      prior_gate_state: "threshold_met_eligible",
    }), clockAt("2026-11-14T09:00:00.000Z"));
    expect(retained.ok).toBe(true);
    if (retained.ok !== true) throw new Error("gate fixture must admit");
    expect(retained.value.gate_state).toBe("threshold_met_eligible");
    const res = isShadowEmissionAllowedV1(freeze({
      gate: retained.value as unknown as Record<string, unknown>,
      candidate_kind: "non_shadow" }));
    expect(res.ok).toBe(true);
    if (res.ok === true) {
      expect(res.value.allowed).toBe(true);
    }
  });
});

describe("d26 quarantine providers", () => {
  it("a single-family invalid provider is refused", () => {
    const res = verifyShadowVerifierPairingV1(freeze({
      drafter_model_family: "anthropic",
      verifier_model_family: "anthropic",
      available_families: ["anthropic"],
      drafter_provider_id: 123 }));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.path).toBe("pairing.drafter_provider_id");
    }
  });
});

describe("d26 canary edges", () => {
  const digestA = "sha256:00000000000000000000000000000000" +
    "00000000000000000000000000000000";
  const digestB = "sha256:11111111111111111111111111111111" +
    "11111111111111111111111111111111";
  const digestC = "sha256:22222222222222222222222222222222" +
    "22222222222222222222222222222222";

  it("an overlong negation canary is refused", () => {
    const res = synthesizeShadowCanaryV1(freeze({ statement: "a".repeat(2048),
      citations: [{ citation_id: "cite-a", source_ref: "rec-a",
        locator: { scheme: "file", value: "src/x.ts" },
        content_digest: digestA }], mode: "negation" }));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.path).toBe("canary.statement");
    }
  });

  it("a sibling-digest swap is refused", () => {
    const res = synthesizeShadowCanaryV1(freeze({ statement: "lesson-a",
      citations: [{ citation_id: "cite-a", source_ref: "rec-a",
        locator: { scheme: "file", value: "src/x.ts" },
        content_digest: digestA },
      { citation_id: "cite-b", source_ref: "rec-b",
        locator: { scheme: "file", value: "src/y.ts" },
        content_digest: digestB }],
      mode: "digest_swap", unrelated_digest: digestB }));
    expect(res.ok).toBe(false);
    if (res.ok === false) {
      expect(res.refusal.path).toBe("canary.unrelated_digest");
    }
  });

  it("an unrelated digest distinct from every citation is admitted", () => {
    const res = synthesizeShadowCanaryV1(freeze({ statement: "lesson-a",
      citations: [{ citation_id: "cite-a", source_ref: "rec-a",
        locator: { scheme: "file", value: "src/x.ts" },
        content_digest: digestA },
      { citation_id: "cite-b", source_ref: "rec-b",
        locator: { scheme: "file", value: "src/y.ts" },
        content_digest: digestB }],
      mode: "digest_swap", unrelated_digest: digestC }));
    expect(res.ok).toBe(true);
  });
});

describe("d26 index exports", () => {
  it("the public index carries no throwing citation parser", () => {
    expect("parseCitationV1" in shadowIndex).toBe(false);
  });
});
