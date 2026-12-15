import { expect, it } from "vitest";
import { createMemoryReadFacetsV1, createSessionFrontEngineV1, type Result, type SessionFrontCommitV1 } from "../../engram-memory/index.js";
import { captureRequest, lifecycleCommand } from "../memory-l3-fixture.js";
import { buildMemory, DEADLINE, DIGEST, NOW, recallRequest, seedAccepted, type FixtureOptions } from "../memory-l7-fixture.js";
const authorization = { credential: "credential:l7" };
const scope = { tenantId: "tenant:ft1", workspaceId: "workspace:ft1" };
const common = {
  scope, worktreeId: "wt:" + "1".repeat(64), sessionRef: "sess_pseudo:1111",
  purposeRef: "memory.capture.session/v1", retention: { derivative_rule: "retain" },
} as const;
const scope_ref = [scope.tenantId, scope.workspaceId, common.worktreeId].join("/");
const token = "qualification";
function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(result.error.code + ": " + result.error.message);
  return result.value;
}
function sessionFront() {
  const commits: SessionFrontCommitV1[] = [];
  const engine = createSessionFrontEngineV1({
    async transact(requestScope, apply) {
      const local = commits.filter(({ scope }) => scope.tenantId === requestScope.tenantId && scope.workspaceId === requestScope.workspaceId);
      const writes: SessionFrontCommitV1[] = [];
      const result = await apply({
        cursor: String(local.length + 1),
        async readReplay(kind, key) { return local.find((commit) => commit.kind === kind && commit.idempotencyKey === key); },
        async readEvent(id) {
          const commit = local.find((entry) => entry.kind === "event" && entry.receipt.eventRecordId === id);
          return commit?.kind === "event" ? { scope: commit.scope, disposition: commit.receipt.extractionDisposition } : undefined;
        },
        async write(commit) { writes.push(commit); },
      });
      if (result.ok) commits.push(...writes);
      return result;
    },
  });
  const recordRaw = async () => unwrap(await engine.recordEvent({
    ...common, idempotencyKey: "ft1-event", actorRef: "actor_pseudo:2222", cloneId: "clone:ft1",
    assignmentDigest: null, occurredAt: NOW, queueExtraction: true, text: token + " raw",
    citation: { sessionId: "session-ft1", entryId: "entry-ft1", ordinal: 1, contentDigest: DIGEST, branchEpoch: 1 },
    payload: { kind: "speech_turn", speakerRole: "owner", hostId: "codex", deliveryPath: "mcp-opportunistic" },
  }, { syncState: "local-only" }));
  const recordProposal = async (id: string) => {
    const sourceEventRecordIds = [id];
    return unwrap(await engine.recordExtraction({
      ...common, idempotencyKey: "ft1-extract", sourceEventRecordIds,
      extractor: { kind: "session-llm", modelOrAdapterId: "ft1", extractionSemanticsVersion: "ft1-v1", llmMeshAttemptRef: "ft1-attempt" },
      candidates: [{ localCandidateKey: "ft1-proposal", domain: "project", sourceEventRecordIds, attributes: { text: token + " proposed" } }],
    }, () => ({ ok: true, value: "allow" })));
  };
  return { commits, recordRaw, recordProposal };
}
function canonicalMemory(authorizationLog?: FixtureOptions["authorizationLog"]) {
  const { memory, dependencies } = buildMemory({ scope: scope_ref, scopeResolver: () => scope_ref, authorizationLog, authorizationExpiresAt: "2026-08-16T12:39:56.789Z" });
  const { recallPort, readPort } = createMemoryReadFacetsV1(dependencies, { scope_ref, store_id: "memory:canonical" });
  const search = async (...expected: string[]) => {
    const { records, next_page_cursor } = unwrap(await recallPort.recall(recallRequest(token)));
    expect(records.map(({ record }) => record.record_id).sort()).toEqual(expected.sort()); expect(next_page_cursor).toBeUndefined();
  };
  const get = (record_id: string) => readPort.readCurrent({ record_id, authorization, deadline_at: DEADLINE, purpose_ref: "purpose:l7", max_packet_bytes: 65_536 });
  const absent = async (id: string, code: "INVALID_SCHEMA" | "NOT_FOUND") => expect(await get(id)).toMatchObject({ ok: false, error: { code } });
  const visible = async (id: string) => expect(unwrap(await get(id)).record.record_id).toBe(id);
  const admit = (text: string) => seedAccepted(memory, `${token} ${text}`, { scope: scope_ref });
  const capture = async (sequence: number, text: string) => {
    const input = captureRequest("idempotency-key-ft1-000" + sequence, String(sequence + 1), text);
    return unwrap(await memory.capture({ ...input, authorization, payload: { ...input.payload, scope_ref } }));
  };
  return { memory, search, absent, visible, admit, capture };
}
it("r3_session_commits_do_not_create_synthetic_canonical_candidates", async () => {
  const authorizationLog: NonNullable<FixtureOptions["authorizationLog"]> = [];
  const { search, absent, admit } = canonicalMemory(authorizationLog);
  const current = await admit("current");
  const journal = sessionFront();
  authorizationLog.length = 0;
  const raw = await journal.recordRaw();
  expect(raw.extractionDisposition).toBe("pending_extraction");
  expect(authorizationLog).toEqual([]);
  await search(current);
  await absent(raw.eventRecordId, "INVALID_SCHEMA");
  authorizationLog.length = 0;
  const proposed = await journal.recordProposal(raw.eventRecordId);
  expect(proposed).toMatchObject({ status: "committed", sourceDispositions: { [raw.eventRecordId]: "proposed" } });
  expect(proposed.outcomes).toEqual([expect.objectContaining({ candidateId: expect.any(String) })]);
  expect(journal.commits).toMatchObject([{ kind: "event", receipt: raw }, { kind: "extraction", receipt: proposed }]);
  expect(authorizationLog).toEqual([]);
  await search(current);
  await absent(proposed.outcomes[0]!.candidateId, "INVALID_SCHEMA");
});
it("r3_missing_turn_text_cannot_pass_as_a_forwarded_candidate", async () => {
  const journal = sessionFront();
  const raw = await journal.recordRaw();
  await journal.recordProposal(raw.eventRecordId);
  const [event, extraction] = journal.commits;
  expect(event).toMatchObject({ kind: "event", turnText: { text: token + " raw" } });
  expect(extraction).toMatchObject({ kind: "extraction", candidates: [{ attributes: { text: token + " proposed" } }] });
  // Independent canonical controls for the same payloads.
  const { memory, search, absent, visible, capture } = canonicalMemory();
  const accepted: string[] = [];
  for (const [index, label] of ["raw", "proposed"].entries()) {
    const pending = await capture(index, token + " " + label);
    expect(pending).toMatchObject({ status: "committed_pending", candidate_id: expect.stringMatching(/^candidate_[0-9a-f]{64}$/) });
    const candidate_id = pending.candidate_id!;
    await search(...accepted);
    await absent(candidate_id, "INVALID_SCHEMA");
    const admitted = unwrap(await memory.requestAdmission({ candidate_id, authorization, deadline_at: DEADLINE }));
    expect(admitted).toMatchObject({ status: "accepted", record_id: expect.any(String) });
    accepted.push(admitted.record_id!);
    await search(...accepted);
    await visible(admitted.record_id!);
  }
});
it("pendingWithdrawnAndRewoundItemsAreInvisible", async () => {
  const { memory, search, absent, visible, admit, capture } = canonicalMemory();
  const current = await admit("current");
  for (const [index, operation] of (["reject", "withdraw"] as const).entries()) {
    const pending = await capture(index, token + " " + operation);
    expect(pending).toMatchObject({ status: "committed_pending", candidate_id: expect.any(String) });
    const candidate_id = pending.candidate_id!;
    await search(current);
    await absent(candidate_id, "INVALID_SCHEMA");
    const { record_id: _record, ...command } = lifecycleCommand("mark_non_current", current, `event:ft1-${operation}`);
    expect(unwrap(await memory.transition({ ...command, operation, candidate_id, authorization })).to_state).toBe(operation === "reject" ? "rejected" : "withdrawn");
    await search(current);
    await absent(candidate_id, "INVALID_SCHEMA");
  }
  const predecessor = await admit("predecessor");
  const successor = await admit("successor");
  await search(current, predecessor, successor);
  await visible(predecessor);
  await visible(successor);
  const command = lifecycleCommand("mark_non_current", predecessor, "event:ft1-supersede");
  expect(unwrap(await memory.transition({ ...command, operation: "supersede", related_record_id: successor, authorization })).to_state).toBe("historical");
  await search(current, successor);
  await absent(predecessor, "NOT_FOUND");
  expect(unwrap(await memory.transition({ ...command, event_id: "event:ft1-rewind", operation: "rewind", related_record_id: successor, authorization })).to_state).toBe("accepted_current");
  await search(current, predecessor);
  await absent(successor, "NOT_FOUND");
  await visible(predecessor);
  const forgotten = await admit("forgotten");
  await search(current, predecessor, forgotten);
  await visible(forgotten);
  expect(unwrap(await memory.transition({ ...lifecycleCommand("tombstone", forgotten), authorization })).to_state).toBe("tombstoned");
  await search(current, predecessor);
  await absent(forgotten, "NOT_FOUND");
  await visible(current);
});

it.todo("production visibility of raw events and extraction proposals after journal persistence — no public journal-to-canonical adapter in this checkout");
it.todo("persisted validation-only journal state — both wire validators call validated (src/session-front-contracts.ts:762), which normalizes and checks input without a store; the public journal wrapper delegates persistence to ingest");
