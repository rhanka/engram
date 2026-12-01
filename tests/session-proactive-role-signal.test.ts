import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import ts from "typescript";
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
const OTHER_WORKSPACE_ID = "workspace-sj16e-other";
const WORKTREE_ID = `wt:${"a".repeat(64)}`;
const SESSION_A = "sess_pseudo:aaaa000011112222";
const SESSION_B = "sess_pseudo:bbbb000033334444";
const ACTOR_A = "actor_pseudo:1111222233334444";
const CLONE_ID = "clone:sj16e-local";
const NOW = "2026-11-22T17:00:00.000Z";
const DEADLINE = "2026-11-22T17:05:00.000Z";
const DIGEST = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const CREDENTIAL = "verified-sj16e-credential";
const ID_A = "prp_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const ID_B = "prp_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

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

function makeEnvelope(overrides: {
  readonly sourceId: string;
  readonly sessionPseudoId?: string;
  readonly workspaceId?: string;
  readonly tenantId?: string;
}): RawSessionEventEnvelope {
  return {
    schemaVersion: "engram.session-event/v1",
    idempotencyKey: deriveSessionFrontIdempotencyKey({
      sourceKind: "sj16e-event",
      sourceId: overrides.sourceId,
    }),
    tenantId: overrides.tenantId ?? TENANT_ID,
    workspaceId: overrides.workspaceId ?? WORKSPACE_ID,
    derivedWorktreeId: WORKTREE_ID,
    cloneId: CLONE_ID,
    sessionPseudoId: overrides.sessionPseudoId ?? SESSION_A,
    actorPseudoId: ACTOR_A,
    mandateRef: null,
    purposeRef: "memory.capture.session/v1",
    retention: { derivative_rule: "retain" },
    occurredAt: NOW,
    payload: speechPayload(overrides.sessionPseudoId ?? SESSION_A, 1),
    authorization: { credential: CREDENTIAL },
    deadlineAt: DEADLINE,
  };
}

function createHarness(overrides: Partial<EngramSessionIngestFrontOptionsV1> = {}) {
  const commits: SessionFrontCommitV1[] = [];
  let tail = Promise.resolve();
  const base: EngramSessionIngestFrontOptionsV1 = {
    store: {
      transact(scopeArg, apply) {
        const completion = tail.then(async () => {
          const writes: SessionFrontCommitV1[] = [];
          const outcome = await apply({
            cursor: String(commits.length + 1),
            async readReplay(kind, idempotencyKey) {
              return commits.find(
                (c) =>
                  c.kind === kind &&
                  c.idempotencyKey === idempotencyKey &&
                  c.scope.tenantId === scopeArg.tenantId &&
                  c.scope.workspaceId === scopeArg.workspaceId,
              );
            },
            async readEvent(id) {
              const entry = commits.find((c) => c.kind === "event" && c.receipt.eventRecordId === id);
              if (entry?.kind !== "event") return undefined;
              return { scope: entry.scope, disposition: entry.receipt.extractionDisposition };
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
  };
  for (const key of Reflect.ownKeys(overrides)) {
    const desc = Reflect.getOwnPropertyDescriptor(overrides, key);
    if (desc !== undefined) Reflect.defineProperty(base, key, desc);
  }
  const front = createEngramSessionIngestFront(base);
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
    const first = successful(await front.recordSessionEvent(makeEnvelope({ sourceId: "sj16e-t1-first" })));
    expect(first.pendingProactiveRoleProposalId).toBe("prp_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
    expect(Object.hasOwn(first, "pendingProactiveRoleProposalId")).toBe(true);
    expect(calls).toBe(1);
    const second = successful(await front.recordSessionEvent(makeEnvelope({ sourceId: "sj16e-t1-second" })));
    expect(Object.hasOwn(second, "pendingProactiveRoleProposalId")).toBe(false);
    expect(second.pendingProactiveRoleProposalId).toBe(undefined);
    expect(calls).toBe(2);
    const third = successful(await front.recordSessionEvent(makeEnvelope({ sourceId: "sj16e-t1-third" })));
    expect(Object.hasOwn(third, "pendingProactiveRoleProposalId")).toBe(false);
    expect(pending).toBe("prp_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
    },
  );

  it("t2: with none ready the field is absent, never null", async () => {
    const { front } = createHarness();
    const first = successful(await front.recordSessionEvent(makeEnvelope({ sourceId: "sj16e-t2-none" })));
    expect("pendingProactiveRoleProposalId" in first).toBe(false);
    expect(Object.hasOwn(first, "pendingProactiveRoleProposalId")).toBe(false);
    expect(first.pendingProactiveRoleProposalId).toBe(undefined);
    expect(first.pendingProactiveRoleProposalId).not.toBe(null);
    const { front: noPort } = createHarness({ getPendingProactiveRoleProposalId: () => undefined });
    const second = successful(await noPort.recordSessionEvent(makeEnvelope({ sourceId: "sj16e-t2-undef" })));
    expect("pendingProactiveRoleProposalId" in second).toBe(false);
    expect(second.pendingProactiveRoleProposalId).toBe(undefined);
    expect(second.pendingProactiveRoleProposalId).not.toBe(null);
  });

  it("isolates the signal by workspace and never leaks across tenants", async () => {
    const { front } = createHarness({
      getPendingProactiveRoleProposalId: (scope) => {
        if (scope.workspaceId === WORKSPACE_ID) return ID_A;
        return undefined;
      },
    });
    const other = successful(
      await front.recordSessionEvent(makeEnvelope({ sourceId: "sj16e-iso-other", workspaceId: OTHER_WORKSPACE_ID })),
    );
    expect("pendingProactiveRoleProposalId" in other).toBe(false);
    const own = successful(await front.recordSessionEvent(makeEnvelope({ sourceId: "sj16e-iso-own" })));
    expect(own.pendingProactiveRoleProposalId).toBe("prp_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
    const otherAgain = successful(
      await front.recordSessionEvent(makeEnvelope({ sourceId: "sj16e-iso-other2", workspaceId: OTHER_WORKSPACE_ID })),
    );
    expect("pendingProactiveRoleProposalId" in otherAgain).toBe(false);
  });

  it("treats malformed proposal ids as none ready and keeps the next valid id", async () => {
    const badValues: readonly unknown[] = [
      "bad",
      "",
      "prp_SHORT",
      "prp_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      "prp_gggggggggggggggggggggggggggggggg",
      42,
      null,
    ];
    for (let index = 0; index < badValues.length; index += 1) {
      const bad = badValues[index];
      const { front } = createHarness({
        getPendingProactiveRoleProposalId: () => bad as unknown as string,
      });
      const receipt = successful(await front.recordSessionEvent(makeEnvelope({ sourceId: `sj16e-bad-${index}` })));
      expect("pendingProactiveRoleProposalId" in receipt).toBe(false);
      expect(receipt.pendingProactiveRoleProposalId).toBe(undefined);
    }
    let pending: string | undefined = ID_B;
    const { front } = createHarness({ getPendingProactiveRoleProposalId: () => pending });
    const valid = successful(await front.recordSessionEvent(makeEnvelope({ sourceId: "sj16e-bad-valid" })));
    expect(valid.pendingProactiveRoleProposalId).toBe("prp_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb");
  });

  it("signals each new proposal id once and suppresses a stateless repeat", async () => {
    let pending: string | undefined = ID_A;
    const { front } = createHarness({ getPendingProactiveRoleProposalId: () => pending });
    const first = successful(await front.recordSessionEvent(makeEnvelope({ sourceId: "sj16e-new-first" })));
    expect(first.pendingProactiveRoleProposalId).toBe("prp_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
    pending = ID_B;
    const second = successful(await front.recordSessionEvent(makeEnvelope({ sourceId: "sj16e-new-second" })));
    expect(second.pendingProactiveRoleProposalId).toBe("prp_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb");
    const third = successful(await front.recordSessionEvent(makeEnvelope({ sourceId: "sj16e-new-third" })));
    expect("pendingProactiveRoleProposalId" in third).toBe(false);
  });

  it("supports an async port and keeps duplicate_exact to a single signal", async () => {
    const { front } = createHarness({
      getPendingProactiveRoleProposalId: async () => ID_A,
    });
    const envelope = makeEnvelope({ sourceId: "sj16e-dup-once" });
    const first = successful(await front.recordSessionEvent(envelope));
    expect(first.status).toBe("recorded");
    expect(first.pendingProactiveRoleProposalId).toBe("prp_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
    const replay = successful(await front.recordSessionEvent(envelope));
    expect(replay.status).toBe("duplicate_exact");
    expect("pendingProactiveRoleProposalId" in replay).toBe(false);
    expect(replay.pendingProactiveRoleProposalId).toBe(undefined);
  });

  it("reads each public input once and never throws past the entry", async () => {
    const { front } = createHarness({ getPendingProactiveRoleProposalId: () => ID_A });
    const valid = makeEnvelope({ sourceId: "sj16e-once-valid" });
    const throwingProxy = new Proxy(valid as unknown as Record<string, unknown>, {
      getOwnPropertyDescriptor() {
        throw new Error("proxy boom");
      },
      ownKeys() {
        throw new Error("proxy boom");
      },
      getPrototypeOf() {
        throw new Error("proxy boom");
      },
    });
    const refused = await front.recordSessionEvent(throwingProxy as unknown as typeof valid);
    expect(refused.ok).toBe(false);
    let getterHits = 0;
    const withGetter = { ...(valid as unknown as Record<string, unknown>) };
    Object.defineProperty(withGetter, "tenantId", {
      enumerable: true,
      configurable: true,
      get() {
        getterHits += 1;
        throw new Error("getter boom");
      },
    });
    const refusedGetter = await front.recordSessionEvent(withGetter as unknown as typeof valid);
    expect(refusedGetter.ok).toBe(false);
    expect(getterHits).toBe(0);
    const { proxy, revoke } = Proxy.revocable(valid, {});
    revoke();
    const refusedRevoked = await front.recordSessionEvent(proxy);
    expect(refusedRevoked.ok).toBe(false);
  });

  it("fails closed on hostile signal ports without losing the record", async () => {
    let getterHits = 0;
    const hostileOptions = {};
    Object.defineProperty(hostileOptions, "getPendingProactiveRoleProposalId", {
      enumerable: true,
      configurable: true,
      get() {
        getterHits += 1;
        throw new Error("getter boom");
      },
    });
    const { front: getterFront } = createHarness(hostileOptions);
    const getterReceipt = successful(
      await getterFront.recordSessionEvent(makeEnvelope({ sourceId: "sj16e-hostile-getter" })),
    );
    expect("pendingProactiveRoleProposalId" in getterReceipt).toBe(false);
    expect(getterHits).toBe(0);
    const { proxy: revokedPort, revoke } = Proxy.revocable(() => ID_A, {});
    revoke();
    const { front: revokedFront } = createHarness({
      getPendingProactiveRoleProposalId: revokedPort as unknown as () => string,
    });
    const revokedReceipt = successful(
      await revokedFront.recordSessionEvent(makeEnvelope({ sourceId: "sj16e-hostile-revoked" })),
    );
    expect("pendingProactiveRoleProposalId" in revokedReceipt).toBe(false);
    const { front: throwingFront } = createHarness({
      getPendingProactiveRoleProposalId: () => {
        throw new Error("port boom");
      },
    });
    const throwingReceipt = successful(
      await throwingFront.recordSessionEvent(makeEnvelope({ sourceId: "sj16e-hostile-throw" })),
    );
    expect("pendingProactiveRoleProposalId" in throwingReceipt).toBe(false);
  });

  it("keeps a closed envelope schema and stable refusal codes", async () => {
    const { front } = createHarness({ getPendingProactiveRoleProposalId: () => ID_A });
    const withExtra = {
      ...makeEnvelope({ sourceId: "sj16e-closed-extra" }),
      pendingProactiveRoleProposalId: ID_A,
    };
    expect(await front.recordSessionEvent(withExtra)).toMatchObject({
      ok: false,
      error: { code: "INVALID_SCHEMA" },
    });
    const { front: badAuth } = createHarness({
      authorize: async () => ({ ok: true, value: { hasMemoryIdentity: false } }),
      getPendingProactiveRoleProposalId: () => ID_A,
    });
    expect(await badAuth.recordSessionEvent(makeEnvelope({ sourceId: "sj16e-closed-auth" }))).toMatchObject({
      ok: false,
      error: { code: "UNAUTHORIZED" },
    });
    const okReceipt = successful(await front.recordSessionEvent(makeEnvelope({ sourceId: "sj16e-closed-ok" })));
    const allowedKeys = new Set([
      "status",
      "eventRecordId",
      "recordDigest",
      "cursor",
      "extractionDisposition",
      "syncState",
      "readySlices",
      "h2aProactiveRoleAnalysisQueued",
      "extractionSweepScheduled",
      "transactionReceiptDigest",
      "pendingProactiveRoleProposalId",
    ]);
    for (const key of Object.keys(okReceipt)) expect(allowedKeys.has(key)).toBe(true);
  });

});
