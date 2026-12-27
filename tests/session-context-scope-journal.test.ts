import { expect, it, vi } from "vitest";
import { commitSessionFrontFrameV1, createSqliteSessionFrontJournalV1 } from "../engram-memory/dist/index.js";
import type { SessionFrontCommitV1, SessionFrontStoreV1 } from "../engram-memory/session-front-engine.js";
import { createLineageRegistryStore } from "../src/lineage-registry/store.js";
import { LinkedRefusal } from "../src/retrieval/linked/refusal.js";
import { createSessionContextEngineV1, withSessionContextNoteV1 } from "../src/session-context/engine.js";
import { createEngramSessionIngestFront, deriveSessionFrontIdempotencyKey, type SessionContextRequestV1, type Sha256Digest } from "../src/session-front-contracts.js";
import { commitSessionJournalFrameV1, createEngramSessionJournalPort, createSqliteSessionFrontJournalV1 as createHostSqliteJournal } from "../src/session-front/journal.js";
import { actorRef, cloneId, deadlineAt, derivedWorktreeId, digestA, digestB, key, loop, now, otherWorkspaceId, restart, roleQueryId, sessionA, sessionB, setup, tenantId, trackScope, workspaceId } from "./session-context-scope.fixture.js";

it("exposes the frame commit and SQLite journal through the host entry point", () => {
  expect(commitSessionJournalFrameV1).toBe(commitSessionFrontFrameV1);
  expect(createHostSqliteJournal).toBe(createSqliteSessionFrontJournalV1);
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
it("the journal refuses a corrupt registry before writing the event", async () => {
  const { commits, record } = setup(createLineageRegistryStore({ storage: { putRow() {}, getRow: () => null, listRows: () => [] } }));
  expect(await record("corrupt-registry", restart)).toEqual({
    recorded: { ok: false, error: {
      operation: "capture", code: "JOURNAL_CORRUPT", message: "Session context registry failed integrity verification.", retryable: false,
    } },
  });
  expect(commits).toEqual([]);
});

it("the journal keeps the head ontologies without a context request", async () => {
  const { commits, engine, note, resolveRegistry } = setup();
  await note("with-context", restart);
  const head = await engine.prepareQuery(key);
  expect(head.ontologies).toHaveLength(1);
  resolveRegistry.mockClear();
  resolveRegistry.mockImplementation(() => { throw new Error("registry unreachable"); });

  const receipt = await note("without-context", undefined, sessionA, digestB);
  expect(resolveRegistry).not.toHaveBeenCalled();
  expect(commits.some((commit) => commit.kind === "event" && commit.receipt.eventRecordId === receipt.eventRecordId)).toBe(true);
  expect(await engine.prepareQuery(key)).toMatchObject({
    mandateDigest: digestB, ontologies: head.ontologies, version: head.version + 1,
  });
});
