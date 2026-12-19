import { expect, it, vi } from "vitest";
import type { SessionFrontCommitV1, SessionFrontStoreV1 } from "../engram-memory/session-front-engine.js";
import { createLineageRegistryStore } from "../src/lineage-registry/store.js";
import { LinkedRefusal } from "../src/retrieval/linked/refusal.js";
import { createSessionContextEngineV1, withSessionContextNoteV1 } from "../src/session-context/engine.js";
import { createEngramSessionIngestFront, deriveSessionFrontIdempotencyKey, type SessionContextRequestV1, type Sha256Digest } from "../src/session-front-contracts.js";
import { createEngramSessionJournalPort } from "../src/session-front/journal.js";
import { actorRef, cloneId, deadlineAt, derivedWorktreeId, digestA, digestB, key, loop, now, otherWorkspaceId, restart, roleQueryId, sessionA, sessionB, setup, tenantId, trackScope, workspaceId } from "./session-context-scope.fixture.js";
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


async function registerTemplate(registry: ReturnType<typeof createLineageRegistryStore>, id: string) {
  const registered = await registry.registerTemplateVersion({
    template: {
      metamodel_version: "engram.metamodel/v1", lineage: "engram", id, version: "1.0.0",
      node_types: { JournalNote: { definition: "A journal note.", id_prefix: "JN" } },
      relation_types: {},
    },
    callerProvider: "engram",
    provenance: { sourceRepo: "engram", sourcePath: "profiles/journal.yaml", sourceRevision: "rev-1" },
    originTxId: "tx:engram:sj15",
  });
  expect(registered.status, JSON.stringify(registered)).toBe("accepted");
}

it("t2: registration advances the query using only the current workspace's templates", async () => {
  const { engine, note, registry, otherRegistry } = setup();
  await registerTemplate(otherRegistry, "other-journal-test");
  const other = await note("other-workspace", restart, sessionB, digestA, otherWorkspaceId);
  const otherWatermark = other.contextDelivery!.watermark;
  expect(engine.getQuery(otherWatermark.queryId, otherWatermark.queryVersion)?.ontologies.map(({ templateId }) => templateId))
    .toEqual(["archi", "other-journal-test"]);
  await note("before-registration", restart);
  await registerTemplate(registry, "journal-test");
  const after = await note("after-registration", restart);
  expect(after.contextDelivery?.watermark).toMatchObject({ queryId: roleQueryId, queryVersion: 2 });
  const keys = (version: number) => engine.getQuery(roleQueryId, version)?.ontologies.map(
    ({ lineage, templateId, templateVersion }) => [lineage, templateId, templateVersion],
  );
  expect(keys(1)).toEqual([["archi", "archi", "1.0.0"]]);
  expect(keys(2)).toEqual([["archi", "archi", "1.0.0"], ["engram", "journal-test", "1.0.0"]]);
});
it("a pinned request carries forward the loop, ontologies and mandate", async () => {
  const { note, engine } = setup();
  await note("scoped-context", { ...restart, loop });
  const head = await engine.prepareQuery(key);
  expect(head.ontologies).toHaveLength(1);
  const pinned = await engine.notePinnedRequest(key, "Keep the request with the scoped query");
  expect(pinned).toMatchObject({
    ...loop, ontologies: head.ontologies, mandateDigest: digestA, version: head.version + 1,
  });
  expect(pinned.pinnedEventRecordIds).toHaveLength(1);
});

it("t3: Track items enter tier 3 with the scope and leave when it is withdrawn", async () => {
  const { note, engine } = setup();
  const receipt = await note("track", { ...restart, loop });
  const ref = "track:sentropic/engram:infra:US-42";
  expect(receipt.readySlicePayloads?.track).toBe("track:sentropic/engram:infra:US-42: custom_story US-42 (builder)");
  expect(engine.evaluateView(key)?.tierByRef?.get(ref)).toBe(3);
  const withdrawn = await note("withdraw-track", restart);
  expect(withdrawn.readySlicePayloads?.track).toBeUndefined();
  expect(engine.evaluateView(key)?.tierByRef?.has(ref)).toBe(false);
});

it("t4: binding supplies mandate and role, with inheritance only for the shared role", async () => {
  const { note, engine } = setup();
  await note("binding", restart);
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
