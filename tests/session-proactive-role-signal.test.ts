import { describe, expect, it } from "vitest";
import {
  createEngramSessionIngestFront,
  deriveSessionFrontIdempotencyKey,
  type EngramSessionIngestFrontOptionsV1,
  type RawSessionEventEnvelope,
  type RawSessionEventPayload,
  type SessionDbCitationTuple,
  type SessionFrontCommitV1,
} from "../src/session-front-contracts.js";

const TENANT_ID = "tenant-sj16e";
const WORKSPACE_ID = "workspace-sj16e";
const WORKTREE_ID = `wt:${"a".repeat(64)}`;
const SESSION_A = "sess_pseudo:aaaa000011112222";
const ACTOR_A = "actor_pseudo:1111222233334444";
const CLONE_ID = "clone:sj16e-local";
const NOW = "2026-11-22T17:00:00.000Z";
const DEADLINE = "2026-11-22T17:05:00.000Z";
const DIGEST = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const CREDENTIAL = "verified-sj16e-credential";
const ID_A = "prp_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

function citationFor(sessionId: string, ordinal: number): SessionDbCitationTuple {
  return {
    sessionId,
    entryId: `entry-${sessionId}-${ordinal}`,
    ordinal,
    contentDigest: DIGEST as SessionDbCitationTuple["contentDigest"],
  };
}

function speechPayload(sessionId: string, ordinal: number): RawSessionEventPayload {
  return {
    kind: "speech_turn",
    speakerRole: "owner",
    hostId: "claude",
    deliveryPath: "push-hook",
    sessionCitation: citationFor(sessionId, ordinal),
    triggerTurnSweep: false,
  };
}

function makeEnvelope(sourceId: string): RawSessionEventEnvelope {
  return {
    schemaVersion: "engram.session-event/v1",
    idempotencyKey: deriveSessionFrontIdempotencyKey({ sourceKind: "sj16e-event", sourceId }),
    tenantId: TENANT_ID,
    workspaceId: WORKSPACE_ID,
    derivedWorktreeId: WORKTREE_ID,
    cloneId: CLONE_ID,
    sessionPseudoId: SESSION_A,
    actorPseudoId: ACTOR_A,
    mandateRef: null,
    purposeRef: "memory.capture.session/v1",
    retention: { derivative_rule: "retain" },
    occurredAt: NOW,
    payload: speechPayload(SESSION_A, 1),
    authorization: { credential: CREDENTIAL },
    deadlineAt: DEADLINE,
  };
}

function createHarness(overrides: Partial<EngramSessionIngestFrontOptionsV1> = {}) {
  const commits: SessionFrontCommitV1[] = [];
  let tail = Promise.resolve();
  const front = createEngramSessionIngestFront({
    store: {
      transact(scopeArg, apply) {
        const completion = tail.then(async () => {
          const writes: SessionFrontCommitV1[] = [];
          const outcome = await apply({
            cursor: String(commits.length + 1),
            async readReplay(kind, idempotencyKey) {
              return commits.find((c) => c.kind === kind && c.idempotencyKey === idempotencyKey);
            },
            async readEvent() {
              return undefined;
            },
            async write(commit) {
              writes.push(structuredClone(commit));
            },
          });
          if (outcome.ok) commits.push(...writes);
          return outcome;
        });
        tail = completion.then(() => undefined, () => undefined);
        return completion;
      },
    },
    authorize: async ({ input }) => ({
      ok: true,
      value: { hasMemoryIdentity: input.authorization.credential === CREDENTIAL },
    }),
    getReadySlices: () => ({ readySlices: ["track"] }),
    screenCandidate: () => ({ ok: true, value: "allow" as const }),
    ...overrides,
  });
  return { front, commits };
}

function successful<T>(result: { readonly ok: true; readonly value: T } | { readonly ok: false }): T {
  if (result.ok === true) return (result as { readonly value: T }).value;
  throw new Error("expected ok result");
}

describe("tests/session-proactive-role-signal.test.ts", () => {
  it(
    "t1: a proposal ready for the session's workspace is named once, "
      + "in pendingProactiveRoleProposalId of the next receipt",
    async () => {
      let pending: string | undefined = ID_A;
      let calls = 0;
      const { front } = createHarness({
        getPendingProactiveRoleProposalId: (scope) => {
          calls += 1;
          expect(scope).toEqual({ tenantId: TENANT_ID, workspaceId: WORKSPACE_ID });
          return pending;
        },
      });
      const first = successful(await front.recordSessionEvent(makeEnvelope("sj16e-t1-first")));
      expect(first.pendingProactiveRoleProposalId).toBe("prp_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
      expect(Object.hasOwn(first, "pendingProactiveRoleProposalId")).toBe(true);
      expect(calls).toBe(1);
      const second = successful(await front.recordSessionEvent(makeEnvelope("sj16e-t1-second")));
      expect(Object.hasOwn(second, "pendingProactiveRoleProposalId")).toBe(false);
      expect(second.pendingProactiveRoleProposalId).toBe(undefined);
      expect(calls).toBe(2);
    },
  );
});
