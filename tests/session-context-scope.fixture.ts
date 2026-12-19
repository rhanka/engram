import { vi } from "vitest";
import type { SessionFrontCommitV1, SessionFrontStoreV1 } from "../engram-memory/session-front-engine.js";
import { createLineageRegistryStore } from "../src/lineage-registry/store.js";
import { LinkedRefusal } from "../src/retrieval/linked/refusal.js";
import { createSessionContextEngineV1, withSessionContextNoteV1 } from "../src/session-context/engine.js";
import { createEngramSessionIngestFront, deriveSessionFrontIdempotencyKey, type SessionContextRequestV1, type Sha256Digest } from "../src/session-front-contracts.js";
import { createEngramSessionJournalPort } from "../src/session-front/journal.js";
export const tenantId = "tenant-sj15", workspaceId = "workspace-sj15", derivedWorktreeId = `wt:${"a".repeat(64)}`;
export const otherWorkspaceId = "other-workspace-sj15";
export const actorRef = "actor_pseudo:1111222233334444", cloneId = "clone:sj15";
export const sessionA = "sess_pseudo:aaaa000011112222", sessionB = "sess_pseudo:bbbb000033334444";
export const now = "2026-12-18T17:00:00.000Z", deadlineAt = "2026-12-18T17:05:00.000Z";
export const digestA: Sha256Digest = `sha256:${"a".repeat(64)}`, digestB: Sha256Digest = `sha256:${"b".repeat(64)}`;
export const key = { tenantId, workspaceId, derivedWorktreeId, sessionId: sessionA, roleRef: "AGENTS" };
export const roleQueryId = "query_hrnh5maz24hvpvsa";
export const trackScope = [{ repoKey: "sentropic/engram", workspace: "infra", aggregateId: "US-42", role: "builder", aggregateKind: "custom_story" }];
export const loop = { objectiveLoopId: "objective-7", trackScope };
export const restart = { reset: "restart" } as const;
export function setup(registry = createLineageRegistryStore({ clock: { now: () => now } })) {
  const commits: SessionFrontCommitV1[] = [];
  const store: SessionFrontStoreV1 = {
    async transact(scope, apply) {
      const staged: SessionFrontCommitV1[] = [];
      const result = await apply({
        cursor: String(commits.length + 1),
        async readReplay(kind, id) {
          return commits.find((entry) => entry.kind === kind && entry.idempotencyKey === id &&
            entry.scope.tenantId === scope.tenantId && entry.scope.workspaceId === scope.workspaceId);
        },
        async readEvent(id) {
          const entry = commits.find((commit) => commit.kind === "event" && commit.receipt.eventRecordId === id);
          if (entry?.kind === "event") return {
            scope: entry.scope, sessionRef: entry.event.sessionRef,
            disposition: entry.receipt.extractionDisposition, contextRecord: entry.contextRecord,
          };
        },
        async write(commit) { staged.push(structuredClone(commit)); },
      });
      if (result.ok) commits.push(...staged);
      return result;
    },
  };
  const otherRegistry = createLineageRegistryStore({ clock: { now: () => now } });
  const registries = new Map([[workspaceId, registry], [otherWorkspaceId, otherRegistry]]);
  const engineOptions = {
    store, actorRef, cloneId, now: () => now,
    lineageRegistryForWorkspace: vi.fn((scope: { tenantId: string; workspaceId: string }) =>
      scope.tenantId === tenantId ? registries.get(scope.workspaceId) : undefined),
  };
  const engine = createSessionContextEngineV1(engineOptions);
  const ingest = createEngramSessionIngestFront({
    store, contextEngine: engine, clock: { now: () => Date.parse(now) },
    authorize: () => ({ ok: true, value: { hasMemoryIdentity: true } }),
    getReadySlices: () => ({ readySlices: [] }),
    screenCandidate: () => ({ ok: true, value: "allow" }),
    journalPolicy: { journalEnabled: true },
  });
  const journal = createEngramSessionJournalPort({ ingest });
  async function record(id: string, request?: SessionContextRequestV1, session = sessionA, digest: Sha256Digest | null = digestA, workspace = workspaceId) {
    const mandate = digest === null ? null : {
      mandateId: "mandate-sj15", instance: "instance-sj15", role: "AGENTS", scope: "scope-sj15",
      rights: ["memory:context:assemble"], envelopeDigest: digest,
      signatures: [{ by: "issuer", alg: "ed25519", value: "signature" }],
    } as const;
    return journal.noteSessionEvent({
      schemaVersion: "engram.session-event/v1",
      idempotencyKey: deriveSessionFrontIdempotencyKey({ sourceKind: "sj15-event", sourceId: id }),
      tenantId, workspaceId: workspace, derivedWorktreeId, cloneId, sessionPseudoId: session,
      actorPseudoId: actorRef, mandateRef: mandate, purposeRef: "memory.capture.session/v1",
      retention: { derivative_rule: "retain" }, occurredAt: now, deadlineAt,
      authorization: { credential: "verified-sj15" },
      payload: { kind: "mandate_binding", mandate, unboundRoleAnalysisRequested: mandate === null },
      ...(request === undefined ? {} : { contextRequest: request }),
    }, { binding: {
      tenant_id: tenantId, workspace_id: workspace, derived_worktree_id: derivedWorktreeId,
      session_pseudo_id: session, reader_is_local: true, reader_content_authorized: true,
      ...(digest === null ? {} : { role_ref: "AGENTS", mandate_digest: digest }),
    } });
  }
  async function note(...args: Parameters<typeof record>) {
    const { recorded } = await record(...args);
    if (!recorded.ok) throw new Error(`${recorded.error.code}: ${recorded.error.message}`);
    return recorded.value;
  }
  return { commits, engine, note, record, registry, otherRegistry, resolveRegistry: engineOptions.lineageRegistryForWorkspace };
}
