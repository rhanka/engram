import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import {
  admitProactiveEvent,
  analyzeProactiveRole,
  decideStageTwo,
  isUnassignedTrigger,
  resolveProactiveRole,
  scoreProactiveRoles,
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
    pathClasses: [],
    artifactClasses: [],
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

function clockAt(...isos: string[]): { now: () => string } {
  let calls = 0;
  return {
    now: () => {
      const iso = isos[Math.min(calls, isos.length - 1)] ?? isos[0];
      calls += 1;
      return iso as string;
    },
  };
}

function baseContext(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    clock: clockAt("2026-11-15T10:00:00.000Z", "2026-11-15T10:00:00.010Z"),
    ...overrides,
  };
}

function analyzedOk(event: Record<string, unknown>, context: Record<string, unknown>) {
  const out = analyzeProactiveRole(event, context);
  if (out.ok !== true) throw new Error(`fixture must analyze: ${JSON.stringify(out)}`);
  return out.value;
}

function expectRefusal(
  out: { readonly ok: boolean; readonly refusal?: { readonly code: string; readonly path: string } },
  code: string,
  path: string,
  expected: string,
): void {
  expect(out.ok).toBe(false);
  if (out.ok === false) expect(out.refusal).toEqual({ code, path, message: `${path} must ${expected}` });
}

function jcs(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) as string;
  if (Array.isArray(value)) return `[${value.map(jcs).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>).filter(([, item]) => item !== undefined);
  entries.sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${jcs(item)}`).join(",")}}`;
}

const sha256Of = (bytes: string): string => createHash("sha256").update(bytes, "utf8").digest("hex");
const digestOf = (value: unknown): `sha256:${string}` => `sha256:${sha256Of(jcs(value))}`;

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

  it("never lets the request flag gate a null mandate, on any payload kind", () => {
    for (const payloadKind of ["session-event", "mandate_binding"] as const) {
      for (const unboundRoleAnalysisRequested of [true, false]) {
        const value = admittedEvent({ mandate: null, payloadKind, unboundRoleAnalysisRequested });
        expect(isUnassignedTrigger(value)).toBe(true); // Kills mutant: flag gates null mandates
      }
    }
  });

  it("stays quiet on a bound mandate on any kind, whether or not analysis is requested", () => {
    for (const payloadKind of ["session-event", "mandate_binding"] as const) {
      for (const unboundRoleAnalysisRequested of [true, false]) {
        const value = admittedEvent({
          mandate: { role: "AGENTS" },
          payloadKind,
          unboundRoleAnalysisRequested,
        });
        expect(isUnassignedTrigger(value)).toBe(false); // Kills mutant: kind or flag triggers bound
      }
    }
  });
});

function countingPort() {
  let calls = 0;
  return {
    calls: () => calls,
    port: {
      isHealthy: () => true,
      decide: () => {
        calls += 1;
        return { ok: false, code: "TIEBREAK_DEGRADED" };
      },
    },
  };
}

describe("proactive role RED1: commit first, deterministic proposal", () => {
  it("commits the null-mandate event first, queues the analysis, and proposes AGENTS by scoring", () => {
    const event = baseEvent({
      activity: baseActivity({ editsCode: true, runsTestRunner: true, insideFeatureBranch: true }),
    });
    const tie = countingPort();
    const first = analyzedOk(event, baseContext({ tieBreak: tie.port }));
    const second = analyzedOk(baseEvent({
      activity: baseActivity({ editsCode: true, runsTestRunner: true, insideFeatureBranch: true }),
    }), baseContext());
    expect(second).toEqual(first); // Kills mutant: nondeterministic id or digest
    expect(tie.calls()).toBe(0); // Kills mutant: model call on the stage-1 path
    const admittedLiteral = {
      ...event,
      actorAddress: "actor_pseudo_1",
      parentScopes: [],
      declaredCapabilities: [],
      verifiedPrincipalMatch: false,
    };
    const recordDigest = digestOf(admittedLiteral);
    const eventRecordId = `raw_${recordDigest.slice("sha256:".length).slice(0, 32)}`;
    expect(first.receipt).toEqual({
      eventRecordId,
      recordDigest,
      h2aProactiveRoleAnalysisQueued: true,
      elapsedMs: 10,
    });
    const body = {
      schemaVersion: "engram.h2a-proactive-role-proposal/v1",
      proposalKind: "unassigned-session-role",
      status: "proposed-advisory-only",
      authoritativeDecisionOwner: "h2a",
      tenantId: "tenant-a",
      workspaceId: "workspace-a",
      derivedWorktreeId: `wt:${"a".repeat(64)}`,
      sessionPseudoId: "sess_pseudo_1",
      actorPseudoId: "actor_pseudo_1",
      proposedActorClass: "h2a-standard",
      proposedRoleId: "AGENTS",
      proposedRuleScope: {
        masterHarnessPin: {
          templateId: "sentropic.h2a-harness-and-skills",
          templateVersion: "1.0.0",
          templateDigestSha256: HARNESS_DIGEST,
          lineage: "h2a",
        },
        recommendedScopes: ["workspace-a"],
        recommendedAllowedPathGlobs: ["src/**"],
        recommendedSkillGraphIds: ["harness/test"],
        applicableOverlayPaths: [".h2a/overlays/repo/harness-overlay.json"],
      },
      rationale: "stage1:AGENTS:code-test-branch",
      confidenceBps: 9_000,
      engineKind: "deterministic-rules-v1",
      roleTemplateEnvelope: {
        templateId: "sentropic.h2a-roles-and-activities",
        templateVersion: "1.0.0",
        templateDigestSha256: ROLES_DIGEST,
        lineage: "h2a",
      },
      supportingEventRecordIds: [eventRecordId],
      candidateInstanceRoleDelta: { rootScope: "workspace-a", role: "AGENTS", scopes: ["workspace-a"] },
      createdAt: "2026-11-15T10:00:00.010Z",
    } as const;
    const bodyDigest = digestOf(body);
    const proposalId = `prp_${sha256Of(`${recordDigest}|${bodyDigest}`).slice(0, 32)}`;
    expect(first.proposal).toEqual({ ...body, proposalId, proposalDigest: bodyDigest });
  });

  it("shapes the proposal id as prp_ plus 32 lowercase hex digits (S4 section 2.3)", () => {
    const event = baseEvent({
      activity: baseActivity({ editsCode: true, runsTestRunner: true, insideFeatureBranch: true }),
    });
    const out = analyzedOk(event, baseContext());
    const admittedLiteral = {
      ...event,
      actorAddress: "actor_pseudo_1",
      parentScopes: [],
      declaredCapabilities: [],
      verifiedPrincipalMatch: false,
    };
    const recordDigest = digestOf(admittedLiteral);
    const eventRecordId = `raw_${recordDigest.slice("sha256:".length).slice(0, 32)}`;
    const body = {
      schemaVersion: "engram.h2a-proactive-role-proposal/v1",
      proposalKind: "unassigned-session-role",
      status: "proposed-advisory-only",
      authoritativeDecisionOwner: "h2a",
      tenantId: "tenant-a",
      workspaceId: "workspace-a",
      derivedWorktreeId: `wt:${"a".repeat(64)}`,
      sessionPseudoId: "sess_pseudo_1",
      actorPseudoId: "actor_pseudo_1",
      proposedActorClass: "h2a-standard",
      proposedRoleId: "AGENTS",
      proposedRuleScope: {
        masterHarnessPin: {
          templateId: "sentropic.h2a-harness-and-skills",
          templateVersion: "1.0.0",
          templateDigestSha256: HARNESS_DIGEST,
          lineage: "h2a",
        },
        recommendedScopes: ["workspace-a"],
        recommendedAllowedPathGlobs: ["src/**"],
        recommendedSkillGraphIds: ["harness/test"],
        applicableOverlayPaths: [".h2a/overlays/repo/harness-overlay.json"],
      },
      rationale: "stage1:AGENTS:code-test-branch",
      confidenceBps: 9_000,
      engineKind: "deterministic-rules-v1",
      roleTemplateEnvelope: {
        templateId: "sentropic.h2a-roles-and-activities",
        templateVersion: "1.0.0",
        templateDigestSha256: ROLES_DIGEST,
        lineage: "h2a",
      },
      supportingEventRecordIds: [eventRecordId],
      candidateInstanceRoleDelta: { rootScope: "workspace-a", role: "AGENTS", scopes: ["workspace-a"] },
      createdAt: "2026-11-15T10:00:00.010Z",
    } as const;
    const expectedId = `prp_${sha256Of(`${recordDigest}|${digestOf(body)}`).slice(0, 32)}`;
    expect(out.proposal.proposalId).toBe(expectedId); // Kills mutant: prp: prefix
    expect(out.proposal.proposalId.slice(0, 4)).toBe("prp_");
    expect(out.proposal.proposalId.length).toBe(36);
  });
});

function deepFreeze<T>(value: T, seen = new WeakSet<object>()): T {
  if (typeof value !== "object" || value === null) return value;
  if (seen.has(value)) return value;
  seen.add(value);
  for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child, seen);
  return Object.freeze(value);
}

describe("proactive role RED2: capabilities, subagent clamp, ceiling", () => {
  it("gives self-declared capabilities zero weight on the score", () => {
    const activity = baseActivity({ editsCode: true, runsTestRunner: true, insideFeatureBranch: true });
    const plain = admittedEvent({ activity });
    const boastful = admittedEvent({
      activity,
      declaredCapabilities: ["PRINCIPAL", "EXECUTIF", "CONTROL", "AGENTS"],
    });
    expect(scoreProactiveRoles(boastful)).toEqual(scoreProactiveRoles(plain)); // Kills declaredCapabilities bias
    const plainOut = analyzedOk(baseEvent({ activity }), baseContext());
    const boastfulOut = analyzedOk(
      baseEvent({ activity, declaredCapabilities: ["PRINCIPAL", "EXECUTIF", "CONTROL", "AGENTS"] }),
      baseContext(),
    );
    expect(boastfulOut.proposal.proposedRoleId).toBe(plainOut.proposal.proposedRoleId);
    expect(boastfulOut.proposal.rationale).toBe(plainOut.proposal.rationale);
    expect(boastfulOut.proposal.confidenceBps).toBe(plainOut.proposal.confidenceBps);
    expect(resolveProactiveRole(boastful, scoreProactiveRoles(boastful))).toEqual(
      resolveProactiveRole(plain, scoreProactiveRoles(plain)),
    );
  });

  it("clamps a subagent session to AGENTS within its parent scopes", () => {
    const activity = baseActivity({ orchestratesMultiInstance: true });
    const free = analyzedOk(baseEvent({ activity }), baseContext());
    expect(free.proposal.proposedRoleId).toBe("CONDUCTOR");
    const clamped = analyzedOk(
      baseEvent({
        activity,
        actorAddress: "parent-inst~child",
        parentScopes: ["scope-b", "scope-a"],
        ruleScope: {
          ...(baseEvent().ruleScope as Record<string, unknown>),
          allowedScopes: ["scope-c", "scope-b"],
        },
      }),
      baseContext(),
    );
    expect(clamped.proposal.proposedRoleId).toBe("AGENTS"); // Kills mutant: role follows score under ~
    expect(clamped.proposal.proposedRuleScope.recommendedScopes).toEqual(["scope-b"]);
    expect(clamped.proposal.candidateInstanceRoleDelta).toEqual({
      rootScope: "scope-b",
      role: "AGENTS",
      scopes: ["scope-b"],
    });
    expectRefusal(analyzeProactiveRole(baseEvent({
      activity,
      actorAddress: "parent-inst~child",
      parentScopes: ["scope-a"],
      ruleScope: {
        ...(baseEvent().ruleScope as Record<string, unknown>),
        allowedScopes: ["scope-z"],
      },
    }), baseContext()), "PROACTIVE_ROLE_INVALID_SCHEMA",
    "event.ruleScope.allowedScopes", "intersect parentScopes for a subagent session");
  });

  it("refuses empty scopes without the subagent message when no clamp applies", () => {
    expectRefusal(analyzeProactiveRole(baseEvent({
      ruleScope: {
        ...(baseEvent().ruleScope as Record<string, unknown>),
        allowedScopes: [],
      },
    }), baseContext()), "PROACTIVE_ROLE_INVALID_SCHEMA",
    "event.ruleScope.allowedScopes", "be non-empty"); // Kills mutant: one message for both branches
  });

  it("never proposes PRINCIPAL or EXECUTIF from unauthenticated activity", () => {
    const activity = baseActivity({ issuesMandate: true });
    const capped = analyzedOk(baseEvent({ activity, verifiedPrincipalMatch: false }), baseContext());
    expect(capped.proposal.proposedRoleId).toBe("AGENTS");
    expect(capped.proposal.confidenceBps).toBe(4_000);
    expect(capped.proposal.rationale).toBe("stage1:AGENTS:executive-mandate+ceiling-unauthenticated");
    const lifted = analyzedOk(baseEvent({ activity, verifiedPrincipalMatch: true }), baseContext());
    expect(lifted.proposal.proposedRoleId).toBe("EXECUTIF"); // Kills mutant: verified match ignored
    expect(lifted.proposal.confidenceBps).toBe(9_000);
    expect(lifted.proposal.rationale).toBe("stage1:EXECUTIF:executive-mandate");
  });

  it("keeps the subagent clamp to AGENTS even for a verified principal match", () => {
    const out = analyzedOk(baseEvent({
      activity: baseActivity({ issuesMandate: true }),
      verifiedPrincipalMatch: true,
      actorAddress: "parent-inst~child",
      parentScopes: ["scope-b", "scope-a"],
      ruleScope: {
        ...(baseEvent().ruleScope as Record<string, unknown>),
        allowedScopes: ["workspace-a", "scope-b", "scope-a"],
      },
    }), baseContext());
    expect(out.proposal.proposedRoleId).toBe("AGENTS"); // Kills mutant: verified match skips clamp
    expect(out.proposal.candidateInstanceRoleDelta).toEqual({
      rootScope: "scope-a",
      role: "AGENTS",
      scopes: ["scope-a", "scope-b"],
    });
    expect(out.proposal.confidenceBps).toBe(9_000);
    expect(out.proposal.rationale).toBe("stage1:AGENTS:executive-mandate+subagent-clamp");
  });
});

function tieBreakPort(verdict: unknown, healthy = true) {
  let calls = 0;
  let seen: unknown;
  return {
    calls: () => calls,
    seen: () => seen,
    port: {
      isHealthy: () => healthy,
      decide: (request: unknown) => {
        calls += 1;
        seen = request;
        return verdict;
      },
    },
  };
}

const ambiguousVerifiedEvent = () => baseEvent({
  verifiedPrincipalMatch: true,
  activity: baseActivity({ issuesMandate: true, orchestratesMultiInstance: true }),
});

const ambiguousOpenEvent = () => baseEvent({
  activity: baseActivity({ presentsDecisionDossier: true, verificationCategory: "security" }),
});

describe("proactive role RED3: stage-2 tie-break with zero-retry fallback", () => {
  it("calls the injected port once on an ambiguous margin and takes its verdict", () => {
    const tie = tieBreakPort({ ok: true, roleId: "CONDUCTOR" });
    const out = analyzedOk(
      ambiguousVerifiedEvent(),
      baseContext({ stage2OptIn: true, clusterHealthy: true, tieBreak: tie.port }),
    );
    expect(tie.calls()).toBe(1); // Kills mutant: port never called or retried
    expect(out.proposal.proposedRoleId).toBe("CONDUCTOR");
    expect(out.proposal.engineKind).toBe("llm-mesh-decision-v1");
    expect(out.proposal.confidenceBps).toBe(8_000);
    expect(out.proposal.rationale).toBe("stage1:EXECUTIF:executive-mandate+conduct-orchestration|stage2:CONDUCTOR");
    const executiveTie = tieBreakPort({ ok: true, roleId: "EXECUTIF" });
    const executiveOut = analyzedOk(
      ambiguousVerifiedEvent(),
      baseContext({ stage2OptIn: true, clusterHealthy: true, tieBreak: executiveTie.port }),
    );
    expect(executiveOut.proposal.proposedRoleId).toBe("EXECUTIF");
    expect(executiveOut.proposal.engineKind).toBe("llm-mesh-decision-v1");
    expect(executiveOut.proposal.confidenceBps).toBe(9_000);
  });

  it("keeps the subagent clamp through an ambiguous stage-2 margin with no port call", () => {
    for (const roleId of ["EXECUTIF", "CONDUCTOR"] as const) {
      const tie = tieBreakPort({ ok: true, roleId });
      const out = analyzedOk(
        baseEvent({
          verifiedPrincipalMatch: true,
          activity: baseActivity({ issuesMandate: true, orchestratesMultiInstance: true }),
          actorAddress: "parent-inst~child",
          parentScopes: ["scope-a"],
          ruleScope: {
            ...(baseEvent().ruleScope as Record<string, unknown>),
            allowedScopes: ["scope-a"],
          },
        }),
        baseContext({ stage2OptIn: true, clusterHealthy: true, tieBreak: tie.port }),
      );
      expect(tie.calls()).toBe(0); // Kills mutant: stage-2 bypasses the subagent clamp
      expect(out.proposal.proposedRoleId).toBe("AGENTS");
      expect(out.proposal.engineKind).toBe("deterministic-rules-v1");
      expect(out.proposal.confidenceBps).toBe(9_000);
      expect(out.proposal.rationale).toBe("stage1:AGENTS:executive-mandate+conduct-orchestration+subagent-clamp");
    }
  });

  it("falls back when the port crowns outside the ambiguous top-2", () => {
    const outside = tieBreakPort({ ok: true, roleId: "AGENTS" });
    const out = analyzedOk(
      ambiguousVerifiedEvent(),
      baseContext({ stage2OptIn: true, clusterHealthy: true, tieBreak: outside.port }),
    );
    expect(outside.calls()).toBe(1);
    expect(out.proposal.proposedRoleId).toBe("EXECUTIF");
    expect(out.proposal.engineKind).toBe("deterministic-rules-v1");
    expect(out.proposal.confidenceBps).toBe(9_000);
    expect(out.proposal.rationale).toBe("stage1:EXECUTIF:executive-mandate+conduct-orchestration");
  });

  it("stays deterministic without a call when the gate is off", () => {
    const healthy = tieBreakPort({ ok: true, roleId: "CONDUCTOR" });
    const offOptIn = analyzedOk(ambiguousVerifiedEvent(), baseContext({ tieBreak: healthy.port }));
    expect(healthy.calls()).toBe(0);
    expect(offOptIn.proposal.proposedRoleId).toBe("EXECUTIF");
    const degraded = tieBreakPort({ ok: true, roleId: "CONDUCTOR" });
    const offDegraded = analyzedOk(
      ambiguousVerifiedEvent(),
      baseContext({ stage2OptIn: true, clusterHealthy: true, degradedActive: true, tieBreak: degraded.port }),
    );
    expect(degraded.calls()).toBe(0); // Kills mutant: degraded path calls out
    expect(offDegraded.proposal.proposedRoleId).toBe("EXECUTIF");
    expect(offDegraded.proposal.engineKind).toBe("deterministic-rules-v1");
    const unhealthy = tieBreakPort({ ok: true, roleId: "CONDUCTOR" }, false);
    const offHealth = analyzedOk(
      ambiguousVerifiedEvent(),
      baseContext({ stage2OptIn: true, clusterHealthy: true, tieBreak: unhealthy.port }),
    );
    expect(unhealthy.calls()).toBe(0);
    expect(offHealth.proposal.proposedRoleId).toBe("EXECUTIF");
  });

  it("falls back with no retry on timeout, throw, or ambiguous dispatch", () => {
    const timeout = tieBreakPort({ ok: false, code: "TIEBREAK_TIMEOUT" });
    const onTimeout = analyzedOk(
      ambiguousVerifiedEvent(),
      baseContext({ stage2OptIn: true, clusterHealthy: true, tieBreak: timeout.port }),
    );
    expect(timeout.calls()).toBe(1); // Kills mutant: retry on timeout
    expect(onTimeout.proposal.proposedRoleId).toBe("EXECUTIF");
    let throwingCalls = 0;
    const throwingPort = {
      isHealthy: () => true,
      decide: (_request: unknown): unknown => {
        throwingCalls += 1;
        throw new Error("mesh down");
      },
    };
    const onThrow = analyzedOk(
      ambiguousVerifiedEvent(),
      baseContext({ stage2OptIn: true, clusterHealthy: true, tieBreak: throwingPort }),
    );
    expect(throwingCalls).toBe(1); // Kills mutant: retry on throw
    expect(onThrow.proposal.proposedRoleId).toBe("EXECUTIF");
    const stray = tieBreakPort({ ok: true, roleId: "CONTROL" });
    const onStray = analyzedOk(
      ambiguousVerifiedEvent(),
      baseContext({ stage2OptIn: true, clusterHealthy: true, tieBreak: stray.port }),
    );
    expect(onStray.proposal.proposedRoleId).toBe("EXECUTIF"); // Kills mutant: off-candidate verdict
    const malformed = tieBreakPort({ ok: true });
    const onMalformed = analyzedOk(
      ambiguousVerifiedEvent(),
      baseContext({ stage2OptIn: true, clusterHealthy: true, tieBreak: malformed.port }),
    );
    expect(onMalformed.proposal.engineKind).toBe("deterministic-rules-v1");
  });

  it("falls back when the health check throws or the verdict is not a record", () => {
    let healthCalls = 0;
    let decideCalls = 0;
    const sickPort = {
      isHealthy: () => {
        healthCalls += 1;
        throw new Error("health boom");
      },
      decide: () => {
        decideCalls += 1;
        return { ok: true, roleId: "CONDUCTOR" };
      },
    };
    const onSick = analyzedOk(
      ambiguousVerifiedEvent(),
      baseContext({ stage2OptIn: true, clusterHealthy: true, tieBreak: sickPort }),
    );
    expect(healthCalls).toBe(1);
    expect(decideCalls).toBe(0); // Kills mutant: drop the isHealthy try/catch
    expect(onSick.proposal.proposedRoleId).toBe("EXECUTIF");
    expect(onSick.proposal.engineKind).toBe("deterministic-rules-v1");
    for (const verdict of [null, undefined, "CONDUCTOR", ["CONDUCTOR"]]) {
      const stray = tieBreakPort(verdict);
      const out = analyzedOk(
        ambiguousVerifiedEvent(),
        baseContext({ stage2OptIn: true, clusterHealthy: true, tieBreak: stray.port }),
      );
      expect(stray.calls()).toBe(1);
      expect(out.proposal.proposedRoleId).toBe("EXECUTIF"); // Kills mutant: drop the record check
      expect(out.proposal.engineKind).toBe("deterministic-rules-v1");
    }
  });

  it("falls back when the verdict getter throws or the verdict proxy is revoked", () => {
    const throwingGetter = {
      isHealthy: () => true,
      decide: () => ({
        get ok() { throw new Error("ok boom"); },
        roleId: "CONDUCTOR",
      }),
    };
    const onThrowingGetter = analyzedOk(
      ambiguousVerifiedEvent(),
      baseContext({ stage2OptIn: true, clusterHealthy: true, tieBreak: throwingGetter }),
    );
    expect(onThrowingGetter.proposal.proposedRoleId).toBe("EXECUTIF");
    expect(onThrowingGetter.proposal.engineKind).toBe("deterministic-rules-v1");
    const throwingRoleGetter = {
      isHealthy: () => true,
      decide: () => ({
        ok: true as const,
        get roleId(): string { throw new Error("role boom"); },
      }),
    };
    const onThrowingRole = analyzedOk(
      ambiguousVerifiedEvent(),
      baseContext({ stage2OptIn: true, clusterHealthy: true, tieBreak: throwingRoleGetter }),
    );
    expect(onThrowingRole.proposal.proposedRoleId).toBe("EXECUTIF");
    expect(onThrowingRole.proposal.engineKind).toBe("deterministic-rules-v1");
    const { proxy, revoke } = Proxy.revocable({ ok: true, roleId: "CONDUCTOR" }, {});
    revoke();
    const revokedPort = { isHealthy: () => true, decide: () => proxy };
    const onRevoked = analyzedOk(
      ambiguousVerifiedEvent(),
      baseContext({ stage2OptIn: true, clusterHealthy: true, tieBreak: revokedPort }),
    );
    expect(onRevoked.proposal.proposedRoleId).toBe("EXECUTIF");
    expect(onRevoked.proposal.engineKind).toBe("deterministic-rules-v1");
  });

  it("falls back on a verdict that is not closed-shape", () => {
    const superset = tieBreakPort({ ok: true, roleId: "CONDUCTOR", code: "BOGUS", extra: 1 });
    const onSuperset = analyzedOk(
      ambiguousVerifiedEvent(),
      baseContext({ stage2OptIn: true, clusterHealthy: true, tieBreak: superset.port }),
    );
    expect(superset.calls()).toBe(1);
    expect(onSuperset.proposal.proposedRoleId).toBe("EXECUTIF"); // Kills mutant: open-shape accept
    expect(onSuperset.proposal.engineKind).toBe("deterministic-rules-v1");
    const bogusRefusal = tieBreakPort({ ok: false, code: "TOTALLY_BOGUS" });
    const onBogus = analyzedOk(
      ambiguousVerifiedEvent(),
      baseContext({ stage2OptIn: true, clusterHealthy: true, tieBreak: bogusRefusal.port }),
    );
    expect(bogusRefusal.calls()).toBe(1);
    expect(onBogus.proposal.proposedRoleId).toBe("EXECUTIF"); // Kills mutant: unlisted code accept
    expect(onBogus.proposal.engineKind).toBe("deterministic-rules-v1");
  });

  it("refuses a degenerate candidate set without calling out", () => {
    const tie = tieBreakPort({ ok: true, roleId: "AGENTS" });
    const empty = decideStageTwo(
      {
        stage2OptIn: true,
        clusterHealthy: true,
        degradedActive: false,
        clock: clockAt("2026-11-15T10:00:00.000Z"),
        tieBreak: tie.port,
      },
      {
        role: "AGENTS",
        scores: { PRINCIPAL: 0, EXECUTIF: 0, CONDUCTOR: 0, AGENTS: 0, CONTROL: 0, MANDATAIRE: 0 },
        top1Bps: 9_000,
        top2Bps: 8_500,
        subagentClamped: false,
        ceilingApplied: false,
        matchedAlternatives: [],
      },
      digestOf({ kind: "degenerate-candidates" }),
    );
    expect(empty.calls).toBe(0); // Kills mutant: drop the 2..6 arity guard
    expect(empty.accepted).toBe(false);
    expect(empty.role).toBe("AGENTS");
    expect(empty.engineKind).toBe("deterministic-rules-v1");
  });

  it("never crowns PRINCIPAL, even when the injected port names it", () => {
    const refused = tieBreakPort({ ok: true, roleId: "PRINCIPAL" });
    const openOut = analyzedOk(
      ambiguousOpenEvent(),
      baseContext({ stage2OptIn: true, clusterHealthy: true, tieBreak: refused.port }),
    );
    expect(refused.calls()).toBe(1);
    expect(openOut.proposal.proposedRoleId).toBe("CONTROL"); // Kills mutant: port crowns PRINCIPAL
    expect(openOut.proposal.engineKind).toBe("deterministic-rules-v1");
    const verifiedTie = tieBreakPort({ ok: true, roleId: "PRINCIPAL" });
    const verifiedOut = analyzedOk(
      ambiguousVerifiedEvent(),
      baseContext({ stage2OptIn: true, clusterHealthy: true, tieBreak: verifiedTie.port }),
    );
    expect(verifiedOut.proposal.proposedRoleId).toBe("EXECUTIF"); // PRINCIPAL never scores, never proposed
    expect(verifiedOut.proposal.engineKind).toBe("deterministic-rules-v1");
    const cappedTie = tieBreakPort({ ok: true, roleId: "EXECUTIF" });
    const cappedOut = analyzedOk(
      ambiguousOpenEvent(),
      baseContext({ stage2OptIn: true, clusterHealthy: true, tieBreak: cappedTie.port }),
    );
    expect(cappedOut.proposal.proposedRoleId).toBe("CONTROL"); // Kills mutant: port crowns capped EXECUTIF
  });
});

const refusedEvent = (override: Record<string, unknown>) =>
  analyzeProactiveRole(baseEvent(override), baseContext());

describe("proactive role schema vectors: event scalars and mandate", () => {
  it("refuses a blank, null, or undefined tenantId and accepts the literal unknown", () => {
    expectRefusal(refusedEvent({ tenantId: "" }), "PROACTIVE_ROLE_INVALID_SCHEMA",
      "event.tenantId", "be a non-empty string"); // Kills mutant: drop tenantId check
    expectRefusal(refusedEvent({ tenantId: null }), "PROACTIVE_ROLE_INVALID_SCHEMA",
      "event.tenantId", "be a non-empty string");
    const noKey = baseEvent();
    delete noKey.tenantId;
    expectRefusal(analyzeProactiveRole(noKey, baseContext()), "PROACTIVE_ROLE_INVALID_SCHEMA",
      "event.tenantId", "be stated");
    expect(analyzeProactiveRole(baseEvent({ tenantId: "unknown" }), baseContext()).ok).toBe(true);
  });

  it("refuses malformed worktree, instant, and payload kinds", () => {
    expectRefusal(refusedEvent({ derivedWorktreeId: "wt:abc" }), "PROACTIVE_ROLE_INVALID_SCHEMA",
      "event.derivedWorktreeId", "be a worktree id of the form wt:<64 lowercase hex>");
    expectRefusal(refusedEvent({ derivedWorktreeId: "unknown" }), "PROACTIVE_ROLE_INVALID_SCHEMA",
      "event.derivedWorktreeId", "be a worktree id of the form wt:<64 lowercase hex>");
    expectRefusal(refusedEvent({ occurredAt: "15/11/2026" }), "PROACTIVE_ROLE_INVALID_SCHEMA",
      "event.occurredAt", "be an ISO 8601 UTC instant of the form YYYY-MM-DDTHH:mm:ss.sssZ");
    expectRefusal(refusedEvent({ payloadKind: "unknown" }), "PROACTIVE_ROLE_INVALID_SCHEMA",
      "event.payloadKind", "be one of: session-event, mandate_binding");
    expectRefusal(refusedEvent({ unboundRoleAnalysisRequested: "unknown" }),
      "PROACTIVE_ROLE_INVALID_SCHEMA", "event.unboundRoleAnalysisRequested", "be a boolean");
  });

  it("treats mandate absent, null, undefined, and unknown as four distinct inputs", () => {
    const noKey = baseEvent();
    delete noKey.mandate;
    expectRefusal(analyzeProactiveRole(noKey, baseContext()), "PROACTIVE_ROLE_INVALID_SCHEMA",
      "event.mandate", "be stated");
    expect(analyzeProactiveRole(baseEvent({ mandate: null }), baseContext()).ok).toBe(true);
    expectRefusal(refusedEvent({ mandate: undefined }), "PROACTIVE_ROLE_INVALID_SCHEMA",
      "event.mandate", "be stated or omitted, never undefined");
    expectRefusal(refusedEvent({ mandate: "unknown" }), "PROACTIVE_ROLE_INVALID_SCHEMA",
      "event.mandate", "be a plain object");
    expectRefusal(refusedEvent({ mandate: { role: "unknown" } }), "PROACTIVE_ROLE_INVALID_SCHEMA",
      "event.mandate.role", "be one of: PRINCIPAL, EXECUTIF, CONDUCTOR, AGENTS, CONTROL, MANDATAIRE");
  });

  it("refuses a bound mandate with the stable no-trigger code", () => {
    expectRefusal(refusedEvent({ mandate: { role: "AGENTS" } }), "PROACTIVE_ROLE_NO_TRIGGER",
      "event.mandate", "be null or carry a null role for D16"); // Kills mutant: analyze bound sessions
  });

  it("refuses non-boolean activity flags and unknown verification categories", () => {
    const noFlag = baseEvent({ activity: baseActivity({ editsCode: undefined }) });
    delete (noFlag.activity as Record<string, unknown>).editsCode;
    expectRefusal(analyzeProactiveRole(noFlag, baseContext()), "PROACTIVE_ROLE_INVALID_SCHEMA",
      "event.activity.editsCode", "be stated");
    expectRefusal(refusedEvent({ activity: baseActivity({ editsCode: null }) }),
      "PROACTIVE_ROLE_INVALID_SCHEMA", "event.activity.editsCode", "be a boolean");
    expectRefusal(refusedEvent({ activity: baseActivity({ editsCode: "unknown" }) }),
      "PROACTIVE_ROLE_INVALID_SCHEMA", "event.activity.editsCode", "be a boolean");
    expectRefusal(refusedEvent({ activity: baseActivity({ verificationCategory: "unknown" }) }),
      "PROACTIVE_ROLE_INVALID_SCHEMA", "event.activity.verificationCategory",
      "be one of: none, static, unit, security, ci, uat, integration, e2e");
  });

  it("screens rule-scope arrays, overlay escapes, and template pins", () => {
    const scope = (patch: Record<string, unknown>) => ({
      ...(baseEvent().ruleScope as Record<string, unknown>),
      ...patch,
    });
    expectRefusal(refusedEvent({ ruleScope: scope({ allowedScopes: "unknown" }) }),
      "PROACTIVE_ROLE_INVALID_SCHEMA", "event.ruleScope.allowedScopes", "be an array");
    expectRefusal(refusedEvent({ ruleScope: scope({ allowedScopes: [""] }) }),
      "PROACTIVE_ROLE_INVALID_SCHEMA", "event.ruleScope.allowedScopes[0]", "be a non-empty string");
    expectRefusal(refusedEvent({ ruleScope: scope({ overlayPaths: ["../escape.json"] }) }),
      "PROACTIVE_ROLE_INVALID_SCHEMA", "event.ruleScope.overlayPaths[0]",
      "stay under .h2a/overlays/ without escape");
    expectRefusal(refusedEvent({ ruleScope: scope({ overlayPaths: [".h2a/policies/x.json"] }) }),
      "PROACTIVE_ROLE_INVALID_SCHEMA", "event.ruleScope.overlayPaths[0]",
      "stay under .h2a/overlays/ without escape");
    expectRefusal(refusedEvent({ ruleScope: scope({ overlayPaths: [".h2a/overlays/../policies/x.json"] }) }),
      "PROACTIVE_ROLE_INVALID_SCHEMA", "event.ruleScope.overlayPaths[0]",
      "stay under .h2a/overlays/ without escape"); // Kills mutant: prefix check alone
    const harness = (templateId: string) => ({
      ...(baseEvent().ruleScope as Record<string, unknown>),
      harnessTemplate: {
        templateId,
        templateVersion: "1.0.0",
        templateDigestSha256: HARNESS_DIGEST,
      },
    });
    expectRefusal(refusedEvent({ ruleScope: harness("sentropic.other") }),
      "PROACTIVE_ROLE_INVALID_SCHEMA", "event.ruleScope.harnessTemplate.templateId",
      "be sentropic.h2a-harness-and-skills");
    expectRefusal(refusedEvent({
      roleTemplate: {
        templateId: "sentropic.h2a-roles-and-activities",
        templateVersion: "unknown",
        templateDigestSha256: ROLES_DIGEST,
      },
    }), "PROACTIVE_ROLE_INVALID_SCHEMA", "event.roleTemplate.templateVersion",
      "be exact SemVer MAJOR.MINOR.PATCH");
    expectRefusal(refusedEvent({
      roleTemplate: {
        templateId: "sentropic.h2a-harness-and-skills",
        templateVersion: "1.0.0",
        templateDigestSha256: HARNESS_DIGEST,
      },
    }), "PROACTIVE_ROLE_INVALID_SCHEMA", "event.roleTemplate.templateId",
      "be sentropic.h2a-roles-and-activities"); // Kills mutant: drop the role template pin
    expectRefusal(refusedEvent({
      roleTemplate: {
        templateId: "sentropic.h2a-roles-and-activities",
        templateVersion: "1.0.0",
        templateDigestSha256: "sha256:xyz",
      },
    }), "PROACTIVE_ROLE_INVALID_SCHEMA", "event.roleTemplate.templateDigestSha256",
      "be sha256:<64 lowercase hex digits>");
  });

  it("refuses extra keys and __proto__ at the event root", () => {
    expectRefusal(refusedEvent({ extra: 1 }), "PROACTIVE_ROLE_INVALID_SCHEMA",
      "event.extra", "not be stated: closed schema");
    const proto: Record<string, unknown> = JSON.parse('{"__proto__":{"x":1}}');
    expectRefusal(refusedEvent(proto), "MM_SYNTAX_FORBIDDEN_PROTO_KEY",
      "event.__proto__", "not be stated: __proto__ is forbidden");
  });
});

const refusedContext = (override: Record<string, unknown>) =>
  analyzeProactiveRole(baseEvent(), baseContext(override));

describe("proactive role schema vectors: context, clock, and single reads", () => {
  it("refuses a malformed clock and tie-break port with stable codes", () => {
    expectRefusal(refusedContext({ clock: null }), "PROACTIVE_ROLE_INVALID_SCHEMA",
      "context.clock", "be an object exposing now");
    expectRefusal(refusedContext({ clock: "unknown" }), "PROACTIVE_ROLE_INVALID_SCHEMA",
      "context.clock", "be an object exposing now");
    expectRefusal(refusedContext({ clock: {} }), "PROACTIVE_ROLE_INVALID_CLOCK",
      "context.clock.now", "be a function");
    expectRefusal(refusedContext({ tieBreak: { isHealthy: true } }),
      "PROACTIVE_ROLE_INVALID_SCHEMA", "context.tieBreak.isHealthy", "be a function");
    expectRefusal(refusedContext({ tieBreak: { isHealthy: () => true } }),
      "PROACTIVE_ROLE_INVALID_SCHEMA", "context.tieBreak.decide", "be a function");
    expectRefusal(refusedContext({ tieBreak: "unknown" }),
      "PROACTIVE_ROLE_INVALID_SCHEMA", "context.tieBreak", "be an object exposing isHealthy, decide");
  });

  it("reads each input once and never throws past the entry", () => {
    const valid = baseEvent();
    const throwingProxy = new Proxy(valid as Record<string, unknown>, {
      getOwnPropertyDescriptor() { throw new Error("proxy boom"); },
      ownKeys() { throw new Error("proxy boom"); },
      getPrototypeOf() { throw new Error("proxy boom"); },
    });
    const r1 = analyzeProactiveRole(throwingProxy, baseContext());
    expect(r1.ok).toBe(false); // Kills mutant: direct property reads bypassing readRecord
    const withGetter = { ...(valid as Record<string, unknown>) };
    Object.defineProperty(withGetter, "tenantId", {
      enumerable: true,
      configurable: true,
      get() { throw new Error("getter boom"); },
    });
    expectRefusal(analyzeProactiveRole(withGetter, baseContext()) as {
      readonly ok: boolean; readonly refusal?: { readonly code: string; readonly path: string };
    }, "MM_SYNTAX_NON_PLAIN_OBJECT", "event.tenantId", "be an enumerable data property");
    const { proxy, revoke } = Proxy.revocable(valid, {});
    revoke();
    const r3 = analyzeProactiveRole(proxy, baseContext());
    expect(r3.ok).toBe(false);
    const badClock = { now() { throw new Error("clock boom"); } };
    expectRefusal(analyzeProactiveRole(baseEvent(), baseContext({ clock: badClock })),
      "PROACTIVE_ROLE_INVALID_CLOCK", "context.clock.now", "return an instant without throwing");
    expectRefusal(analyzeProactiveRole(baseEvent(), baseContext({ clock: { now: () => "junk" } })),
      "PROACTIVE_ROLE_INVALID_CLOCK", "context.clock.now", "be an ISO 8601 UTC instant of the set form");
    const boundEvent = baseEvent({ mandate: { role: "AGENTS" } });
    expectRefusal(analyzeProactiveRole(boundEvent, baseContext({ clock: badClock })),
      "PROACTIVE_ROLE_INVALID_CLOCK", "context.clock.now", "return an instant without throwing");
  });

  it("reads the injected clock exactly twice per analysis and never the wall clock", () => {
    let reads = 0;
    const clock = {
      now: () => {
        reads += 1;
        return "2026-11-15T10:00:00.010Z";
      },
    };
    const out = analyzedOk(baseEvent({
      activity: baseActivity({ editsCode: true, runsTestRunner: true, insideFeatureBranch: true }),
    }), baseContext({ clock }));
    expect(reads).toBe(2); // Kills mutant: an extra or missing clock read
    expect(out.receipt.elapsedMs).toBe(0);
    expect(out.proposal.createdAt).toBe("2026-11-15T10:00:00.010Z");
  });

  it("treats optional address and flags as absent, null, undefined, and unknown", () => {
    expect(admittedEvent().actorAddress).toBe("actor_pseudo_1");
    expect(admittedEvent().verifiedPrincipalMatch).toBe(false);
    expectRefusal(refusedEvent({ actorAddress: null }), "PROACTIVE_ROLE_INVALID_SCHEMA",
      "event.actorAddress", "be an actor address without path separators");
    expectRefusal(refusedEvent({ actorAddress: undefined }), "PROACTIVE_ROLE_INVALID_SCHEMA",
      "event.actorAddress", "be stated or omitted, never undefined");
    expect(analyzeProactiveRole(baseEvent({ actorAddress: "unknown" }), baseContext()).ok).toBe(true);
    expectRefusal(refusedEvent({ verifiedPrincipalMatch: "unknown" }),
      "PROACTIVE_ROLE_INVALID_SCHEMA", "event.verifiedPrincipalMatch", "be a boolean");
    expectRefusal(refusedContext({ stage2OptIn: null }), "PROACTIVE_ROLE_INVALID_SCHEMA",
      "context.stage2OptIn", "be a boolean");
    expectRefusal(refusedContext({ clusterHealthy: "unknown" }), "PROACTIVE_ROLE_INVALID_SCHEMA",
      "context.clusterHealthy", "be a boolean");
    expectRefusal(refusedContext({ degradedActive: undefined }), "PROACTIVE_ROLE_INVALID_SCHEMA",
      "context.degradedActive", "be stated or omitted, never undefined");
  });

  it("validates subagent addresses through lastIndexOf and requires parent scopes", () => {
    expectRefusal(refusedEvent({ actorAddress: "parent~", parentScopes: ["scope-a"] }),
      "PROACTIVE_ROLE_INVALID_SCHEMA", "event.actorAddress", "match <parent>~<leaf> via lastIndexOf('~')");
    expectRefusal(refusedEvent({ actorAddress: "parent~child" }),
      "PROACTIVE_ROLE_INVALID_SCHEMA", "event.parentScopes",
      "be non-empty when actorAddress is a subagent address");
    const nested = admittedEvent({ actorAddress: "grand~parent~child", parentScopes: ["scope-a"] });
    expect(nested.actorAddress).toBe("grand~parent~child"); // Kills mutant: split on first '~'
    expect(analyzeProactiveRole(baseEvent({ actorAddress: "plain", parentScopes: [] }),
      baseContext()).ok).toBe(true);
  });
});

describe("proactive role alternatives: each predicate stands alone", () => {
  it("scores each conductor alternative independently, suppressed only by code edits", () => {
    const onlyOrchestrates = analyzedOk(
      baseEvent({ activity: baseActivity({ orchestratesMultiInstance: true }) }), baseContext());
    expect(onlyOrchestrates.proposal.proposedRoleId).toBe("CONDUCTOR");
    expect(onlyOrchestrates.proposal.confidenceBps).toBe(8_000);
    const onlyPlans = analyzedOk(baseEvent({ activity: baseActivity({ plansWorkpackage: true }) }), baseContext());
    expect(onlyPlans.proposal.proposedRoleId).toBe("CONDUCTOR");
    const onlyReconciles = analyzedOk(
      baseEvent({ activity: baseActivity({ reconcilesMultiPeerReview: true }) }), baseContext());
    expect(onlyReconciles.proposal.proposedRoleId).toBe("CONDUCTOR");
    const withEdits = analyzedOk(baseEvent({
      activity: baseActivity({ orchestratesMultiInstance: true, editsCode: true }),
    }), baseContext());
    expect(withEdits.proposal.proposedRoleId).toBe("AGENTS"); // Kills mutant: drop !editsCode
    expect(withEdits.proposal.confidenceBps).toBe(4_000);
  });

  it("scores each control category independently, never integration", () => {
    for (const category of ["security", "static", "ci", "uat"]) {
      const out = analyzedOk(baseEvent({ activity: baseActivity({ verificationCategory: category }) }), baseContext());
      expect(out.proposal.proposedRoleId).toBe("CONTROL"); expect(out.proposal.confidenceBps).toBe(7_000);
    }
    const integration = analyzedOk(baseEvent({
      activity: baseActivity({ verificationCategory: "integration" }),
    }), baseContext());
    expect(integration.proposal.proposedRoleId).toBe("AGENTS"); // Kills mutant: widen the gate list
    for (const category of ["e2e", "unit", "none"]) {
      const out = analyzedOk(baseEvent({
        activity: baseActivity({ verificationCategory: category }),
      }), baseContext());
      expect(out.proposal.proposedRoleId).toBe("AGENTS"); // Kills mutant: unit refused or gated
      expect(out.proposal.confidenceBps).toBe(4_000);
    }
  });

  it("separates dossier presentation from normative signing", () => {
    const presents = analyzedOk(
      baseEvent({ activity: baseActivity({ presentsDecisionDossier: true }) }), baseContext());
    expect(presents.proposal.proposedRoleId).toBe("MANDATAIRE");
    expect(presents.proposal.confidenceBps).toBe(6_000);
    const signs = analyzedOk(baseEvent({
      activity: baseActivity({ presentsDecisionDossier: true, signsNormativeArtifact: true }),
    }), baseContext());
    expect(signs.proposal.proposedRoleId).toBe("AGENTS"); // Kills mutant: drop !signs
  });

  it("resolves an exact top-two tie to AGENTS with no stage-2 call", () => {
    const tie = tieBreakPort({ ok: true, roleId: "CONDUCTOR" });
    const out = analyzedOk(baseEvent({
      verifiedPrincipalMatch: true,
      activity: baseActivity({ editsCode: true, runsTestRunner: true, insideFeatureBranch: true, issuesMandate: true }),
    }), baseContext({ stage2OptIn: true, clusterHealthy: true, tieBreak: tie.port }));
    expect(out.proposal.proposedRoleId).toBe("AGENTS"); // Kills mutant: order-dependent tie-break
    expect(tie.calls()).toBe(0);
    expect(out.proposal.engineKind).toBe("deterministic-rules-v1");
    expect(out.proposal.rationale).toBe("stage1:AGENTS:code-test-branch+executive-mandate");
  });

  it("sends a refs-only tie-break request with the committed state digest", () => {
    const tie = tieBreakPort({ ok: true, roleId: "CONDUCTOR" });
    analyzedOk(ambiguousVerifiedEvent(), baseContext({ stage2OptIn: true, clusterHealthy: true, tieBreak: tie.port }));
    const admittedLiteral = {
      ...ambiguousVerifiedEvent(),
      actorAddress: "actor_pseudo_1",
      parentScopes: [],
      declaredCapabilities: [],
      verifiedPrincipalMatch: true,
    };
    const seen = tie.seen() as Record<string, unknown>;
    expect(seen).toEqual({
      candidates: [
        { roleId: "EXECUTIF", description: "mandate issuance and enforcement-plan adoption" },
        { roleId: "CONDUCTOR", description: "multi-instance orchestration and workpackage planning" },
      ],
      stateDigest: digestOf(admittedLiteral),
      contentAuthorized: false,
      timeoutMs: 300,
    });
  });

  it("seeds the proposal id from the record digest and the proposal body digest", () => {
    const activity = baseActivity({ editsCode: true, runsTestRunner: true, insideFeatureBranch: true });
    const firstEvent = baseEvent({ activity });
    const secondEvent = baseEvent({ activity, occurredAt: "2026-11-15T10:00:01.000Z" });
    const first = analyzedOk(firstEvent, baseContext());
    const second = analyzedOk(secondEvent, baseContext());
    const firstAdmitted = {
      ...firstEvent,
      actorAddress: "actor_pseudo_1",
      parentScopes: [],
      declaredCapabilities: [],
      verifiedPrincipalMatch: false,
    };
    const secondAdmitted = {
      ...secondEvent,
      actorAddress: "actor_pseudo_1",
      parentScopes: [],
      declaredCapabilities: [],
      verifiedPrincipalMatch: false,
    };
    const firstRecord = digestOf(firstAdmitted);
    const secondRecord = digestOf(secondAdmitted);
    const expectedFirstBody = {
      schemaVersion: "engram.h2a-proactive-role-proposal/v1",
      proposalKind: "unassigned-session-role",
      status: "proposed-advisory-only",
      authoritativeDecisionOwner: "h2a",
      tenantId: "tenant-a",
      workspaceId: "workspace-a",
      derivedWorktreeId: `wt:${"a".repeat(64)}`,
      sessionPseudoId: "sess_pseudo_1",
      actorPseudoId: "actor_pseudo_1",
      proposedActorClass: "h2a-standard",
      proposedRoleId: "AGENTS",
      proposedRuleScope: first.proposal.proposedRuleScope,
      rationale: "stage1:AGENTS:code-test-branch",
      confidenceBps: 9_000,
      engineKind: "deterministic-rules-v1",
      roleTemplateEnvelope: first.proposal.roleTemplateEnvelope,
      supportingEventRecordIds: first.proposal.supportingEventRecordIds,
      candidateInstanceRoleDelta: first.proposal.candidateInstanceRoleDelta,
      createdAt: "2026-11-15T10:00:00.010Z",
    } as const;
    const expectedFirstId = `prp_${sha256Of(`${firstRecord}|${digestOf(expectedFirstBody)}`).slice(0, 32)}`;
    expect(first.proposal.proposalId).toBe(expectedFirstId); // Pins: distinct records, distinct ids
    expect(secondRecord).toEqual(digestOf(secondAdmitted));
    expect(firstRecord === secondRecord).toBe(false);
    expect(first.proposal.proposalId === second.proposal.proposalId).toBe(false);
    expect(first.proposal.proposalDigest === second.proposal.proposalDigest).toBe(false);
    expect(second.proposal.proposalId.slice(0, 4)).toBe("prp_");
    expect(second.proposal.proposalId.length).toBe(36);
  });

  it("sorts and dedupes the recommended scopes, globs, and skills", () => {
    const out = analyzedOk(baseEvent({
      ruleScope: {
        ...(baseEvent().ruleScope as Record<string, unknown>),
        allowedScopes: ["workspace-b", "workspace-a", "workspace-a"],
        allowedPathGlobs: ["src/**", "docs/**", "docs/**"],
        skillGraphIds: ["harness/test", "harness/plan", "harness/plan"],
      },
    }), baseContext());
    expect(out.proposal.proposedRuleScope.recommendedScopes).toEqual(["workspace-a", "workspace-b"]);
    expect(out.proposal.proposedRuleScope.recommendedAllowedPathGlobs).toEqual(["docs/**", "src/**"]);
    expect(out.proposal.proposedRuleScope.recommendedSkillGraphIds).toEqual(["harness/plan", "harness/test"]);
    expect(out.proposal.candidateInstanceRoleDelta).toEqual({
      rootScope: "workspace-a",
      role: "AGENTS",
      scopes: ["workspace-a", "workspace-b"],
    });
  });

  it("scores PathClass and artifact class evidence instead of ignoring it", () => {
    const codeActivity = baseActivity({ editsCode: true, runsTestRunner: true, insideFeatureBranch: true });
    const allowed = analyzedOk(baseEvent({ activity: codeActivity }), baseContext());
    expect(allowed.proposal.proposedRoleId).toBe("AGENTS");
    expect(allowed.proposal.confidenceBps).toBe(9_000);
    expect(allowed.proposal.rationale).toBe("stage1:AGENTS:code-test-branch");
    expect(allowed.proposal.proposedRuleScope.recommendedAllowedPathGlobs).toEqual(["src/**"]);
    const forbidden = analyzedOk(baseEvent({
      activity: baseActivity({
        editsCode: true,
        runsTestRunner: true,
        insideFeatureBranch: true,
        pathClasses: ["forbidden"],
        artifactClasses: ["forbidden-protected"],
      }),
    }), baseContext());
    expect(forbidden.proposal.proposedRoleId).toBe("AGENTS");
    expect(forbidden.proposal.confidenceBps).toBe(4_000);
    expect(forbidden.proposal.rationale).toBe("stage1:AGENTS:forbidden-protected-path");
    expect(forbidden.proposal.proposedRuleScope.recommendedAllowedPathGlobs).toEqual([]);
    expectRefusal(refusedEvent({
      activity: baseActivity({ pathClasses: ["bogus"] }),
    }), "PROACTIVE_ROLE_INVALID_SCHEMA", "event.activity.pathClasses[0]",
    "be one of: allowed, forbidden, conditional, unknown");
    expectRefusal(refusedEvent({
      activity: baseActivity({ artifactClasses: ["bogus"] }),
    }), "PROACTIVE_ROLE_INVALID_SCHEMA", "event.activity.artifactClasses[0]",
    "be one of: allowed-source, test, spec-doc, governance-config, forbidden-protected");
  });

  it("keeps the union proposal kind while emitting unassigned sessions only", () => {
    const out = analyzedOk(baseEvent({
      activity: baseActivity({ editsCode: true, runsTestRunner: true, insideFeatureBranch: true }),
    }), baseContext());
    expect(out.proposal.proposalKind).toBe("unassigned-session-role");
    expect(out.proposal.status).toBe("proposed-advisory-only");
  });

  it("pins the skill filter to owned skills with a literal drop", () => {
    const out = analyzedOk(baseEvent({
      ruleScope: {
        ...(baseEvent().ruleScope as Record<string, unknown>),
        skillGraphIds: ["harness/test", "track-operation", "bogus/skill"],
      },
    }), baseContext());
    expect(out.proposal.proposedRuleScope.recommendedSkillGraphIds).toEqual(["harness/test"]);
  });

  it("holds CONTROL pure and drops it on mandate, signing, planning, reconcile, orchestrate, edits", () => {
    const pure = analyzedOk(baseEvent({
      activity: baseActivity({ verificationCategory: "security" }),
    }), baseContext());
    expect(pure.proposal.proposedRoleId).toBe("CONTROL");
    expect(pure.proposal.confidenceBps).toBe(7_000);
    const impureEdits = analyzedOk(baseEvent({
      activity: baseActivity({ verificationCategory: "security", editsCode: true }),
    }), baseContext());
    expect(impureEdits.proposal.proposedRoleId).toBe("AGENTS"); // Kills mutant: CONTROL allows edits
    expect(impureEdits.proposal.confidenceBps).toBe(4_000);
    const impureMandate = analyzedOk(baseEvent({
      activity: baseActivity({
        verificationCategory: "security",
        issuesMandate: true,
        presentsDecisionDossier: true,
      }),
    }), baseContext());
    expect(impureMandate.proposal.proposedRoleId).toBe("MANDATAIRE");
    expect(impureMandate.proposal.confidenceBps).toBe(6_000);
    const mandateRationale =
      "stage1:MANDATAIRE:executive-mandate+decision-dossier+ceiling-unauthenticated";
    expect(impureMandate.proposal.rationale).toBe(mandateRationale);
    const impureOrchestration = analyzedOk(baseEvent({
      activity: baseActivity({ verificationCategory: "security", orchestratesMultiInstance: true }),
    }), baseContext());
    expect(impureOrchestration.proposal.proposedRoleId).toBe("CONDUCTOR");
    expect(impureOrchestration.proposal.confidenceBps).toBe(8_000);
    const signingOnly = baseActivity({ verificationCategory: "security", signsNormativeArtifact: true });
    expect(scoreProactiveRoles(admittedEvent({ activity: signingOnly })).CONTROL).toBe(0); // Kills T7
    const impureSigning = analyzedOk(baseEvent({ activity: signingOnly }), baseContext());
    expect(impureSigning.proposal.proposedRoleId).toBe("AGENTS");
    expect(impureSigning.proposal.confidenceBps).toBe(4_000);
    const planningOnly = baseActivity({ verificationCategory: "security", plansWorkpackage: true });
    expect(scoreProactiveRoles(admittedEvent({ activity: planningOnly })).CONTROL).toBe(0); // Kills T8
    const impurePlanning = analyzedOk(baseEvent({ activity: planningOnly }), baseContext());
    expect(impurePlanning.proposal.proposedRoleId).toBe("CONDUCTOR");
    expect(impurePlanning.proposal.confidenceBps).toBe(8_000);
    const reconcileOnly = baseActivity({ verificationCategory: "security", reconcilesMultiPeerReview: true });
    expect(scoreProactiveRoles(admittedEvent({ activity: reconcileOnly })).CONTROL).toBe(0); // Kills T13
    const impureReconcile = analyzedOk(baseEvent({ activity: reconcileOnly }), baseContext());
    expect(impureReconcile.proposal.proposedRoleId).toBe("CONDUCTOR");
    expect(impureReconcile.proposal.confidenceBps).toBe(8_000);
  });

  it("bounds the analysis under 25 ms on both sides of the budget", () => {
    const fast = analyzedOk(baseEvent({
      activity: baseActivity({ editsCode: true, runsTestRunner: true, insideFeatureBranch: true }),
    }), baseContext({ clock: clockAt("2026-11-15T10:00:00.000Z", "2026-11-15T10:00:00.024Z") }));
    expect(fast.receipt.elapsedMs).toBe(24);
    expect(fast.proposal.proposedRoleId).toBe("AGENTS");
    expectRefusal(analyzeProactiveRole(baseEvent({
      activity: baseActivity({ editsCode: true, runsTestRunner: true, insideFeatureBranch: true }),
    }), baseContext({ clock: clockAt("2026-11-15T10:00:00.000Z", "2026-11-15T10:00:00.025Z") })),
    "PROACTIVE_ROLE_INVALID_CLOCK", "context.clock.now", "complete within 25 ms of injected clock");
  });

  it("refuses when the injected clock moves backward between reads", () => {
    expectRefusal(analyzeProactiveRole(baseEvent({
      activity: baseActivity({ editsCode: true, runsTestRunner: true, insideFeatureBranch: true }),
    }), baseContext({ clock: clockAt("2026-11-15T10:00:00.010Z", "2026-11-15T10:00:00.000Z") })),
    "PROACTIVE_ROLE_INVALID_CLOCK", "context.clock.now", "not move backward between reads");
  });

  it("names distinct proposals by body digest across stage-1 and stage-2 contexts", () => {
    const event = ambiguousVerifiedEvent();
    const stage1Only = analyzedOk(event, baseContext());
    const stage2Accepted = analyzedOk(event, baseContext({
      stage2OptIn: true,
      clusterHealthy: true,
      tieBreak: tieBreakPort({ ok: true, roleId: "CONDUCTOR" }).port,
    }));
    expect(stage1Only.proposal.proposedRoleId).toBe("EXECUTIF");
    expect(stage2Accepted.proposal.proposedRoleId).toBe("CONDUCTOR");
    expect(stage1Only.proposal.proposalId.slice(0, 4)).toBe("prp_");
    expect(stage2Accepted.proposal.proposalId.slice(0, 4)).toBe("prp_");
    expect(stage1Only.proposal.proposalId.length).toBe(36);
    expect(stage2Accepted.proposal.proposalId.length).toBe(36);
    expect(stage1Only.proposal.proposalId === stage2Accepted.proposal.proposalId).toBe(false);
    expect(stage1Only.proposal.proposalDigest === stage2Accepted.proposal.proposalDigest).toBe(false);
  });

  it("checks the effective subagent address after defaulting the actor pseudo id", () => {
    expectRefusal(analyzeProactiveRole(baseEvent({
      actorPseudoId: "par~kid",
      parentScopes: [],
    }), baseContext()), "PROACTIVE_ROLE_INVALID_SCHEMA", "event.parentScopes",
    "be non-empty when actorAddress is a subagent address");
    const clamped = analyzedOk(baseEvent({
      actorPseudoId: "par~kid",
      parentScopes: ["scope-a"],
      activity: baseActivity({ orchestratesMultiInstance: true }),
      ruleScope: {
        ...(baseEvent().ruleScope as Record<string, unknown>),
        allowedScopes: ["scope-a"],
      },
    }), baseContext());
    expect(clamped.proposal.proposedRoleId).toBe("AGENTS");
    expect(clamped.proposal.candidateInstanceRoleDelta.scopes).toEqual(["scope-a"]);
    expect(clamped.proposal.candidateInstanceRoleDelta.rootScope).toBe("scope-a");
  });

  it("proves branded internals at compile time via @ts-expect-error", () => {
    const targetPath = fileURLToPath(new URL("../src/h2a-lineage/proactive-role-analyzer.ts", import.meta.url));
    const tsconfigPath = fileURLToPath(new URL("../tsconfig.json", import.meta.url));
    const source = readFileSync(targetPath, "utf8");
    const proofStart = source.indexOf("export function brandsAreRequired(");
    expect(proofStart).toBeGreaterThan(0);
    const lines = source.split("\n");
    const expectedErrorLines: number[] = [];
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i]!.includes("// @ts-expect-error")) expectedErrorLines.push(i + 2);
    }
    expect(expectedErrorLines.length).toBe(6);
    const cfg = ts.readConfigFile(tsconfigPath, ts.sys.readFile);
    const parsed = ts.parseJsonConfigFileContent(cfg.config, ts.sys, dirname(tsconfigPath));
    const compile = (overrideText?: string) => {
      const options: ts.CompilerOptions = { ...parsed.options, types: ["node"], noEmit: true };
      const host = ts.createCompilerHost(options);
      if (overrideText !== undefined) {
        const orig = host.getSourceFile.bind(host);
        host.getSourceFile = (fileName, lang, onErr, create) =>
          fileName === targetPath
            ? ts.createSourceFile(fileName, overrideText, lang, true)
            : orig(fileName, lang, onErr, create);
      }
      const prog = ts.createProgram([targetPath], options, host);
      return ts
        .getPreEmitDiagnostics(prog, prog.getSourceFile(targetPath))
        .filter((d) => d.file?.fileName === targetPath);
    };
    expect(compile()).toEqual([]);
    const stripped = source.replace(/^\s*\/\/ @ts-expect-error.*$/gm, "  // stripped");
    const strippedDiags = compile(stripped);
    const actualErrorLines = strippedDiags
      .map((d) => (d.file && d.start !== undefined ? d.file.getLineAndCharacterOfPosition(d.start).line + 1 : -1))
      .sort((x, y) => x - y);
    expect(actualErrorLines).toEqual(expectedErrorLines);
    expect(strippedDiags.every((d) => d.code === 2322 || d.code === 2345)).toBe(true);
  });
});

describe("proactive role GUARD: a proposal changes nothing", () => {
  it("leaves the event, context, role binding, mandate and D18 access untouched", () => {
    const event = deepFreeze(baseEvent({
      activity: baseActivity({ editsCode: true, runsTestRunner: true, insideFeatureBranch: true }),
    }));
    const context = deepFreeze(baseContext());
    const beforeEvent = JSON.parse(JSON.stringify(event));
    const beforeKeys = Object.keys(context).sort();
    const out = analyzedOk(event as Record<string, unknown>, context as Record<string, unknown>);
    expect(JSON.parse(JSON.stringify(event))).toEqual(beforeEvent);
    expect(Object.keys(context).sort()).toEqual(beforeKeys);
    expect(out.proposal).not.toBe(event);
    expect(out.proposal.status).toBe("proposed-advisory-only");
    expect(out.proposal.authoritativeDecisionOwner).toBe("h2a");
    expect("mandate" in out.proposal).toBe(false);
    expect("mandate" in out.receipt).toBe(false);
    expect("instance" in out.proposal.candidateInstanceRoleDelta).toBe(false);
  });
});

describe("proactive role plan titles row 62", () => {
  it("a raw event with a null mandate is committed first, queues the analysis, and gives an advisory proposal by deterministic scoring, in under 25 ms and with no model call", () => {
    const event = baseEvent({
      activity: baseActivity({ editsCode: true, runsTestRunner: true, insideFeatureBranch: true }),
    });
    const tie = countingPort();
    const out = analyzedOk(event, baseContext({ tieBreak: tie.port }));
    expect(tie.calls()).toBe(0);
    expect(out.receipt.h2aProactiveRoleAnalysisQueued).toBe(true);
    expect(out.receipt.elapsedMs).toBe(10);
    expect(out.proposal.status).toBe("proposed-advisory-only");
    expect(out.proposal.proposedRoleId).toBe("AGENTS");
    expect(out.proposal.confidenceBps).toBe(9_000);
    expect(out.proposal.engineKind).toBe("deterministic-rules-v1");
  });

  it("self-declared capabilities do not change the score, a subagent session is clamped to AGENTS within its parent's scopes, and an unauthenticated activity never proposes PRINCIPAL or EXECUTIF", () => {
    const activity = baseActivity({ editsCode: true, runsTestRunner: true, insideFeatureBranch: true });
    const plain = scoreProactiveRoles(admittedEvent({ activity }));
    const boastful = scoreProactiveRoles(admittedEvent({
      activity,
      declaredCapabilities: ["PRINCIPAL", "EXECUTIF"],
    }));
    expect(boastful).toEqual(plain);
    const clamped = analyzedOk(baseEvent({
      activity: baseActivity({ orchestratesMultiInstance: true }),
      actorAddress: "parent-inst~child",
      parentScopes: ["scope-a"],
      ruleScope: {
        ...(baseEvent().ruleScope as Record<string, unknown>),
        allowedScopes: ["scope-a"],
      },
    }), baseContext());
    expect(clamped.proposal.proposedRoleId).toBe("AGENTS");
    expect(clamped.proposal.candidateInstanceRoleDelta.scopes).toEqual(["scope-a"]);
    const capped = analyzedOk(baseEvent({
      activity: baseActivity({ issuesMandate: true }),
      verifiedPrincipalMatch: false,
    }), baseContext());
    expect(capped.proposal.proposedRoleId).toBe("AGENTS");
    expect((capped.proposal.proposedRoleId === "PRINCIPAL")).toBe(false);
    expect((capped.proposal.proposedRoleId === "EXECUTIF")).toBe(false);
  });

  it("with the stage-2 opt-in an ambiguous top-2 margin calls the injected tie-break port when it is healthy, and falls back to stage 1 with no retry otherwise", () => {
    const healthy = tieBreakPort({ ok: true, roleId: "CONDUCTOR" });
    const accepted = analyzedOk(
      ambiguousVerifiedEvent(),
      baseContext({ stage2OptIn: true, clusterHealthy: true, tieBreak: healthy.port }),
    );
    expect(healthy.calls()).toBe(1);
    expect(accepted.proposal.proposedRoleId).toBe("CONDUCTOR");
    expect(accepted.proposal.engineKind).toBe("llm-mesh-decision-v1");
    const degraded = tieBreakPort({ ok: true, roleId: "CONDUCTOR" });
    const fallback = analyzedOk(
      ambiguousVerifiedEvent(),
      baseContext({ stage2OptIn: true, clusterHealthy: true, degradedActive: true, tieBreak: degraded.port }),
    );
    expect(degraded.calls()).toBe(0);
    expect(fallback.proposal.proposedRoleId).toBe("EXECUTIF");
    expect(fallback.proposal.engineKind).toBe("deterministic-rules-v1");
  });

  it("creating a proposal never changes a role binding, a mandate or a D18 access", () => {
    const event = deepFreeze(baseEvent({
      activity: baseActivity({ editsCode: true, runsTestRunner: true, insideFeatureBranch: true }),
    }));
    const context = deepFreeze(baseContext());
    const beforeEvent = JSON.parse(JSON.stringify(event));
    const out = analyzedOk(event as Record<string, unknown>, context as Record<string, unknown>);
    expect(JSON.parse(JSON.stringify(event))).toEqual(beforeEvent);
    expect(out.proposal.status).toBe("proposed-advisory-only");
    expect(out.proposal.authoritativeDecisionOwner).toBe("h2a");
    expect("mandate" in out.proposal).toBe(false);
    expect("instance" in out.proposal.candidateInstanceRoleDelta).toBe(false);
  });
});
