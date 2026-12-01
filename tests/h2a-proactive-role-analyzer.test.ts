import { describe, expect, it } from "vitest";
import {
  admitProactiveEvent,
  isUnassignedTrigger,
} from "../src/h2a-lineage/proactive-role-analyzer.js";
import {
  PROACTIVE_ROLE_AMBIGUITY_MARGIN_BPS,
  PROACTIVE_ROLE_MAX_TIEBREAK_OPTIONS,
  PROACTIVE_ROLE_MIN_TIEBREAK_OPTIONS,
  PROACTIVE_ROLE_TIEBREAK_TIMEOUT_MS,
  PROACTIVE_ROLE_TOP1_FLOOR_BPS,
  PROACTIVE_TIEBREAK_REFUSAL_CODES,
  isAmbiguousTopTwo,
} from "../src/h2a-lineage/role-decision-port.js";

const ROLES_DIGEST = "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
const HARNESS_DIGEST = "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd";

function baseActivity(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    editsCode: false,
    runsTestRunner: false,
    insideFeatureBranch: false,
    orchestratesMultiInstance: false,
    plansWorkpackage: false,
    reconcilesMultiPeerReview: false,
    verificationCategory: "none",
    presentsDecisionDossier: false,
    signsNormativeArtifact: false,
    issuesMandate: false,
    ...overrides,
  };
}

function baseEvent(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    tenantId: "tenant-a",
    workspaceId: "workspace-a",
    derivedWorktreeId: `wt:${"a".repeat(64)}`,
    sessionPseudoId: "sess_pseudo_1",
    actorPseudoId: "actor_pseudo_1",
    occurredAt: "2026-11-15T10:00:00.000Z",
    mandate: null,
    payloadKind: "session-event",
    unboundRoleAnalysisRequested: false,
    parentScopes: [],
    declaredCapabilities: [],
    activity: baseActivity(),
    ruleScope: {
      allowedScopes: ["workspace-a"],
      allowedPathGlobs: ["src/**"],
      skillGraphIds: ["harness/test"],
      overlayPaths: [".h2a/overlays/repo/harness-overlay.json"],
      harnessTemplate: {
        templateId: "sentropic.h2a-harness-and-skills",
        templateVersion: "1.0.0",
        templateDigestSha256: HARNESS_DIGEST,
      },
    },
    roleTemplate: {
      templateId: "sentropic.h2a-roles-and-activities",
      templateVersion: "1.0.0",
      templateDigestSha256: ROLES_DIGEST,
    },
    ...overrides,
  };
}

function admittedEvent(overrides: Record<string, unknown> = {}) {
  const admitted = admitProactiveEvent(baseEvent(overrides));
  if (admitted.ok !== true) throw new Error(`fixture must admit: ${JSON.stringify(admitted)}`);
  return admitted.value;
}

describe("proactive role tie-break port", () => {
  it("pins the Stage-2 gate constants of S4 section 2.2 and OQ-S4-2", () => {
    expect(PROACTIVE_ROLE_TOP1_FLOOR_BPS).toBe(4_500);
    expect(PROACTIVE_ROLE_AMBIGUITY_MARGIN_BPS).toBe(1_500);
    expect(PROACTIVE_ROLE_TIEBREAK_TIMEOUT_MS).toBe(300);
    expect(PROACTIVE_ROLE_MIN_TIEBREAK_OPTIONS).toBe(2);
    expect(PROACTIVE_ROLE_MAX_TIEBREAK_OPTIONS).toBe(6);
    expect(PROACTIVE_TIEBREAK_REFUSAL_CODES).toEqual([
      "TIEBREAK_PROVIDER_UNAVAILABLE",
      "TIEBREAK_TIMEOUT",
      "TIEBREAK_AMBIGUOUS_DISPATCH",
      "TIEBREAK_DEGRADED",
    ]);
  });

  it("opens Stage-2 only for top1 >= 4500 with 0 < top1 - top2 < 1500", () => {
    expect(isAmbiguousTopTwo(4_500, 4_499)).toBe(true);
    expect(isAmbiguousTopTwo(5_999, 4_500)).toBe(true);
    expect(isAmbiguousTopTwo(4_500, 4_500)).toBe(false);
    expect(isAmbiguousTopTwo(4_499, 0)).toBe(false);
    expect(isAmbiguousTopTwo(6_000, 4_500)).toBe(false);
    expect(isAmbiguousTopTwo(4_000, 3_999)).toBe(false);
    expect(isAmbiguousTopTwo(9_000, 0)).toBe(false);
    expect(isAmbiguousTopTwo(9_000, 8_999)).toBe(true);
    expect(isAmbiguousTopTwo(Number.NaN, 0)).toBe(false);
    expect(isAmbiguousTopTwo(4_500.5, 4_000)).toBe(false);
  });
});

describe("proactive role trigger alternatives", () => {
  it("fires on a null mandate with a session-event payload", () => {
    expect(isUnassignedTrigger(admittedEvent())).toBe(true); // Kills mutant: drop mandate === null
  });

  it("fires on a null mandate role with a bound-looking payload", () => {
    expect(isUnassignedTrigger(admittedEvent({ mandate: { role: null } }))).toBe(true);
  }); // Kills mutant: drop mandate.role === null

  it("fires on a mandate_binding that asks for analysis", () => {
    const value = admittedEvent({
      mandate: null,
      payloadKind: "mandate_binding",
      unboundRoleAnalysisRequested: true,
    });
    expect(isUnassignedTrigger(value)).toBe(true); // Kills mutant: drop binding alternative
  });

  it("stays quiet on a bound mandate even when analysis is requested", () => {
    const value = admittedEvent({
      mandate: { role: "AGENTS" },
      payloadKind: "mandate_binding",
      unboundRoleAnalysisRequested: true,
    });
    expect(isUnassignedTrigger(value)).toBe(false); // Kills mutant: trigger on any mandate_binding
  });
});
