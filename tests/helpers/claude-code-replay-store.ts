import type {
  SessionFrontCommitV1,
  SessionFrontStoreV1,
} from "../../engram-memory/session-front-engine.js";
import {
  deriveSessionFrontIdempotencyKey,
  type RawSessionEventEnvelope,
  type SessionContextRequestV1,
  type SessionContextWatermarkV1,
} from "../../src/session-front-contracts.js";
import {
  CLONE_ID,
  CREDENTIAL,
  TENANT_ID,
  WORKSPACE_ID,
  type ClaudeCodeReplayPlan,
  type PlannedReplayStep,
} from "./claude-code-replay-types.js";

export function createReplayFrontStore(): {
  readonly store: SessionFrontStoreV1;
  readonly commits: SessionFrontCommitV1[];
} {
  const commits: SessionFrontCommitV1[] = [];
  let tail = Promise.resolve();

  const store: SessionFrontStoreV1 = {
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
            const entry = commits.find(
              (c) => c.kind === "event" && c.receipt.eventRecordId === id,
            );
            if (entry?.kind !== "event") return undefined;
            const latest = commits.findLast(
              (c) => c.kind === "extraction" && Object.hasOwn(c.receipt.sourceDispositions, id),
            );
            return {
              scope: entry.scope,
              disposition:
                latest?.kind === "extraction"
                  ? latest.receipt.sourceDispositions[id]!
                  : entry.receipt.extractionDisposition,
              ...(entry.ordinal !== undefined ? { ordinal: entry.ordinal.throughOrdinal } : {}),
              sessionRef: entry.event.sessionRef,
              ...(entry.contextRecord !== undefined
                ? { contextRecord: structuredClone(entry.contextRecord) }
                : {}),
            };
          },
          async write(commit) {
            writes.push(structuredClone(commit));
          },
        });
        if (outcome.ok) commits.push(...writes);
        return outcome;
      });
      tail = completion.then(
        () => undefined,
        () => undefined,
      );
      return completion;
    },
  };

  return { store, commits };
}

export function resolveContextRequest(
  step: PlannedReplayStep,
  stepIndex: number,
  heldWatermark: SessionContextWatermarkV1 | undefined,
): SessionContextRequestV1 | undefined {
  if (step.requestMode === "restart") {
    return {
      reset: "restart",
      ...(step.hostSignal !== undefined ? { hostSignal: step.hostSignal } : {}),
    };
  }
  if (step.requestMode === "compaction") {
    return {
      reset: "compaction",
      ...(step.hostSignal !== undefined ? { hostSignal: step.hostSignal } : {}),
    };
  }
  if (step.requestMode === "held") {
    if (!heldWatermark) {
      throw new Error(`Replay step ${stepIndex} expected a prior watermark`);
    }
    return { held: heldWatermark };
  }
  return undefined;
}

export function buildReplayEnvelope(
  plan: ClaudeCodeReplayPlan,
  step: PlannedReplayStep,
  contextRequest: SessionContextRequestV1 | undefined,
): RawSessionEventEnvelope {
  const deadlineAt = new Date(Date.parse(step.occurredAt) + 60_000).toISOString();
  return {
    schemaVersion: "engram.session-event/v1",
    idempotencyKey: deriveSessionFrontIdempotencyKey({
      sourceKind: "claude-code-replay",
      sourceId: step.sourceId,
    }),
    tenantId: TENANT_ID,
    workspaceId: WORKSPACE_ID,
    derivedWorktreeId: plan.derivedWorktreeId,
    cloneId: CLONE_ID,
    sessionPseudoId: plan.sessionPseudoId,
    actorPseudoId: plan.actorPseudoId,
    mandateRef: null,
    purposeRef: "memory.capture.session/v1",
    retention: { derivative_rule: "retain" },
    occurredAt: step.occurredAt,
    payload: step.payload,
    authorization: { credential: CREDENTIAL },
    deadlineAt,
    ...(contextRequest !== undefined ? { contextRequest } : {}),
  };
}
