import { expect, it } from "vitest";
import type { SessionFrontCommitV1, SessionFrontStoreV1 } from "../engram-memory/session-front-engine.js";
import { createLineageRegistryStore } from "../src/lineage-registry/store.js";
import { LinkedRefusal } from "../src/retrieval/linked/refusal.js";
import { createSessionContextEngineV1, withSessionContextNoteV1 } from "../src/session-context/engine.js";
import { createEngramSessionIngestFront, deriveSessionFrontIdempotencyKey, type SessionContextRequestV1, type Sha256Digest } from "../src/session-front-contracts.js";
import { createEngramSessionJournalPort } from "../src/session-front/journal.js";
const tenantId = "tenant-sj15", workspaceId = "workspace-sj15", derivedWorktreeId = `wt:${"a".repeat(64)}`;
const actorRef = "actor_pseudo:1111222233334444", cloneId = "clone:sj15";
const sessionA = "sess_pseudo:aaaa000011112222", sessionB = "sess_pseudo:bbbb000033334444";
const now = "2026-12-18T17:00:00.000Z", deadlineAt = "2026-12-18T17:05:00.000Z";
const digestA: Sha256Digest = `sha256:${"a".repeat(64)}`, digestB: Sha256Digest = `sha256:${"b".repeat(64)}`;
const key = { tenantId, workspaceId, derivedWorktreeId, sessionId: sessionA, roleRef: "AGENTS" };
const roleQueryId = "query_hrnh5maz24hvpvsa";
const trackScope = [{ repoKey: "sentropic/engram", workspace: "infra", aggregateId: "US-42", role: "builder", aggregateKind: "custom_story" }];
const loop = { objectiveLoopId: "objective-7", trackScope };
const restart = { reset: "restart" } as const;
function setup(registry = createLineageRegistryStore({ clock: { now: () => now } })) {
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
  const engineOptions = {
    store, actorRef, cloneId, now: () => now,
    lineageRegistryForWorkspace: (scope: { workspaceId: string }) => scope.workspaceId === workspaceId ? registry : undefined,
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
  async function note(id: string, request?: SessionContextRequestV1, session = sessionA, digest: Sha256Digest | null = digestA) {
    const mandate = digest === null ? null : {
      mandateId: "mandate-sj15", instance: "instance-sj15", role: "AGENTS", scope: "scope-sj15",
      rights: ["memory:context:assemble"], envelopeDigest: digest,
      signatures: [{ by: "issuer", alg: "ed25519", value: "signature" }],
    } as const;
    const { recorded } = await journal.noteSessionEvent({
      schemaVersion: "engram.session-event/v1",
      idempotencyKey: deriveSessionFrontIdempotencyKey({ sourceKind: "sj15-event", sourceId: id }),
      tenantId, workspaceId, derivedWorktreeId, cloneId, sessionPseudoId: session,
      actorPseudoId: actorRef, mandateRef: mandate, purposeRef: "memory.capture.session/v1",
      retention: { derivative_rule: "retain" }, occurredAt: now, deadlineAt,
      authorization: { credential: "verified-sj15" },
      payload: { kind: "mandate_binding", mandate, unboundRoleAnalysisRequested: mandate === null },
      ...(request === undefined ? {} : { contextRequest: request }),
    }, { binding: {
      tenant_id: tenantId, workspace_id: workspaceId, derived_worktree_id: derivedWorktreeId,
      session_pseudo_id: session, reader_is_local: true, reader_content_authorized: true,
      ...(digest === null ? {} : { role_ref: "AGENTS", mandate_digest: digest }),
    } });
    if (!recorded.ok) throw new Error(`${recorded.error.code}: ${recorded.error.message}`);
    return recorded.value;
  }
  return { engine, note, registry };
}
it("t1: a loop advances the query once and omitting it clears the scope", async () => {
  const { engine, note } = setup();
  await note("start");
  const scoped = await note("scope", { ...restart, loop });
  const repeated = await note("repeat", { ...restart, loop: structuredClone(loop) });
  await note("metadata-only");
  const cleared = await note("clear", restart);
  expect(scoped.contextDelivery?.watermark).toMatchObject({ queryId: roleQueryId, queryVersion: 2 });
  expect(repeated.contextDelivery?.watermark).toMatchObject({ queryId: roleQueryId, queryVersion: 2 });
  expect(cleared.contextDelivery?.watermark).toMatchObject({ queryId: roleQueryId, queryVersion: 3 });
  expect(engine.getQuery(roleQueryId, 2)).toMatchObject(loop);
  expect(engine.getQuery(roleQueryId, 3)?.trackScope).toEqual([]);
  expect(engine.getQuery(roleQueryId, 3)).not.toHaveProperty("objectiveLoopId");
  expect((await note("scope", { ...restart, loop })).contextDelivery?.watermark.queryVersion).toBe(2);
  expect((await engine.prepareQuery(key)).version).toBe(3);
});

it("refuses a registry integrity failure before preparing a journal query", async () => {
  const { engine } = setup(createLineageRegistryStore({ storage: { putRow() {}, getRow: () => null, listRows: () => [] } }));
  for (const otherKey of [{ ...key, sessionId: sessionB }, { ...key, derivedWorktreeId: `wt:${"b".repeat(64)}` }]) {
    await expect(withSessionContextNoteV1({ key, idempotencyKey: "other", request: restart }, () =>
      engine.prepareQuery(otherKey))).resolves.toMatchObject({ derivedWorktreeId: otherKey.derivedWorktreeId, version: 1 });
  }
  await expect(withSessionContextNoteV1({ key, idempotencyKey: "refusal", request: restart }, () => engine.prepareQuery(key)))
    .rejects.toSatisfy((error: unknown) => error instanceof LinkedRefusal && error.code === "integrity_failure");
});
it("t2: workspace registry templates are included and registration advances the query", async () => {
  const { engine, note, registry } = setup();
  await note("before-registration", restart);
  const registered = await registry.registerTemplateVersion({
    template: {
      metamodel_version: "engram.metamodel/v1", lineage: "engram", id: "journal-test", version: "1.0.0",
      node_types: { JournalNote: { definition: "A journal note.", id_prefix: "JN" } },
      relation_types: {},
    },
    callerProvider: "engram",
    provenance: { sourceRepo: "engram", sourcePath: "profiles/journal.yaml", sourceRevision: "rev-1" },
    originTxId: "tx:engram:sj15",
  });
  expect(registered.status, JSON.stringify(registered)).toBe("accepted");
  const after = await note("after-registration", restart);
  expect(after.contextDelivery?.watermark).toMatchObject({ queryId: roleQueryId, queryVersion: 2 });
  const keys = (version: number) => engine.getQuery(roleQueryId, version)?.ontologies.map(
    ({ lineage, templateId, templateVersion }) => [lineage, templateId, templateVersion],
  );
  expect(keys(1)).toEqual([["archi", "archi", "1.0.0"]]);
  expect(keys(2)).toEqual([["archi", "archi", "1.0.0"], ["engram", "journal-test", "1.0.0"]]);
});
it("t3: Track items from the scope appear in tier 3", async () => {
  const { note, engine } = setup();
  const receipt = await note("track", { ...restart, loop });
  expect(receipt.readySlicePayloads?.track).toBe("track:sentropic/engram:infra:US-42: custom_story US-42 (builder)");
  expect(engine.evaluateView(key)?.tierByRef?.get("track:sentropic/engram:infra:US-42")).toBe(3);
});

it("t4: binding supplies mandate and role, with inheritance only for the shared role", async () => {
  const { note, engine } = setup();
  await note("binding");
  const [inherited, changed] = await Promise.all([note("switch-cli", restart, sessionB), note("new-mandate", restart, sessionB, digestB)]);
  const unboundA = await note("unbound-a", restart, sessionA, null);
  const unboundB = await note("unbound-b", restart, sessionB, null);
  expect(inherited.contextDelivery?.watermark).toMatchObject({ queryId: roleQueryId, queryVersion: 1 });
  expect(changed.contextDelivery?.watermark).toMatchObject({ queryId: roleQueryId, queryVersion: 2 });
  expect(engine.getQuery(roleQueryId, 1)).toMatchObject({ roleRef: "AGENTS", mandateDigest: digestA });
  expect(engine.getQuery(roleQueryId, 2)).toMatchObject({ roleRef: "AGENTS", mandateDigest: digestB });
  expect(unboundA.contextDelivery?.watermark.queryId).toBe("query_z2xczztrj5ytteyj");
  expect(unboundB.contextDelivery?.watermark.queryId).toBe("query_oqkvizb3hcfz5d6r");
  expect(engine.getQuery("query_z2xczztrj5ytteyj", 1)).not.toHaveProperty("roleRef");
  expect(engine.getQuery("query_oqkvizb3hcfz5d6r", 1)).not.toHaveProperty("mandateDigest");
});
