import { expect, it } from "vitest";
import { createMemoryReadFacetsV1, type MemoryPortV2 } from "../../engram-memory/index.js";
import { createEngramSessionIngestFront, deriveSessionFrontIdempotencyKey, type Result, type SessionFrontCommitV1 } from "../../src/session-front-contracts.js";
import { captureRequest, lifecycleCommand } from "../memory-l3-fixture.js";
import { buildMemory, DEADLINE, DIGEST, NOW, recallRequest, seedAccepted } from "../memory-l7-fixture.js";

const authorization = { credential: "credential:l7" };
const scope = { tenantId: "tenant:ft1", workspaceId: "workspace:ft1" };
const common = {
  ...scope, derivedWorktreeId: `wt:${"1".repeat(64)}`, sessionPseudoId: "sess_pseudo:1111", purposeRef: "memory.capture.session/v1", retention: { derivative_rule: "retain" }, authorization, deadlineAt: DEADLINE,
} as const;
const token = "qualification";

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`); return result.value;
}

function sessionFront(memory: MemoryPortV2, scope_ref: string) {
  const commits: SessionFrontCommitV1[] = [];
  const forwarded = new Map<string, string>();
  let sequence = 100;
  const forward = async (id: string, text: string) => {
    const input = captureRequest(`idempotency-key-ft1-fwd-${sequence}`, String(sequence++), text);
    const pending = unwrap(await memory.capture({ ...input, authorization, payload: { ...input.payload, scope_ref } }));
    forwarded.set(id, pending.candidate_id!);
  };
  const ingest = createEngramSessionIngestFront({
    clock: { now: () => Date.parse(NOW) },
    authorize: ({ input }) => ({ ok: true, value: { hasMemoryIdentity: input.tenantId === scope.tenantId && input.workspaceId === scope.workspaceId && input.derivedWorktreeId === common.derivedWorktreeId && input.authorization.credential === authorization.credential } }),
    getReadySlices: () => ({ readySlices: [], readySlicePayloads: {} }),
    screenCandidate: () => ({ ok: true, value: "allow" }),
    store: {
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
        if (result.ok) {
          commits.push(...writes);
          for (const write of writes) {
            if (write.kind === "event") { if (write.turnText) await forward(write.receipt.eventRecordId, write.turnText.text); }
            else for (const [index, candidate] of write.candidates.entries())
              await forward(write.receipt.outcomes[index]!.candidateId, String((candidate.attributes as { text?: unknown } | undefined)?.text ?? ""));
          }
        }
        return result;
      },
    },
  });
  return { ingest, forwarded };
}

it("pendingWithdrawnAndRewoundItemsAreInvisible", async () => {
  const scope_ref = `${scope.tenantId}/${scope.workspaceId}/${common.derivedWorktreeId}`;
  const { memory, dependencies } = buildMemory({ scope: scope_ref, scopeResolver: () => scope_ref, authorizationExpiresAt: "2026-08-16T12:39:56.789Z" });
  const { recallPort, readPort } = createMemoryReadFacetsV1(dependencies, { scope_ref, store_id: "memory:canonical" });
  const search = async (...expected: string[]) => {
    const { records, next_page_cursor } = unwrap(await recallPort.recall(recallRequest(token)));
    expect(records.map(({ record }) => record.record_id).sort()).toEqual(expected.sort()); expect(next_page_cursor).toBeUndefined();
  };
  const get = (record_id: string) => readPort.readCurrent({ record_id, authorization, deadline_at: DEADLINE, purpose_ref: "purpose:l7", max_packet_bytes: 65_536 });
  const absent = async (id: string, code: "INVALID_SCHEMA" | "NOT_FOUND") => expect(await get(id)).toMatchObject({ ok: false, error: { code } });
  const visible = async (id: string) => expect(unwrap(await get(id)).record.record_id).toBe(id);
  const admit = (text: string) => seedAccepted(memory, `${token} ${text}`, { scope: scope_ref });
  const current = await admit("current");
  const { ingest: front, forwarded } = sessionFront(memory, scope_ref);
  const citation = { sessionId: "session-ft1", entryId: "entry-ft1", ordinal: 1, contentDigest: DIGEST, branchEpoch: 1 };
  const raw = unwrap(await front.recordSessionEvent({
    ...common, schemaVersion: "engram.session-event/v1",
    idempotencyKey: deriveSessionFrontIdempotencyKey({ sourceKind: "event", sourceId: "ft1-event" }),
    actorPseudoId: "actor_pseudo:2222", cloneId: "clone:ft1", mandateRef: null, occurredAt: NOW,
    payload: { kind: "speech_turn", speakerRole: "owner", hostId: "codex", deliveryPath: "mcp-opportunistic", sessionCitation: citation, boundedTurnText: `${token} raw`, triggerTurnSweep: true },
  }));
  expect(raw.extractionDisposition).toBe("pending_extraction");
  await search(current);
  await absent(raw.eventRecordId, "INVALID_SCHEMA");
  await absent(forwarded.get(raw.eventRecordId)!, "INVALID_SCHEMA");

  const sourceEventRecordIds = [raw.eventRecordId];
  const proposed = unwrap(await front.recordExtraction({
    ...common, schemaVersion: "engram.session-extraction/v1",
    idempotencyKey: deriveSessionFrontIdempotencyKey({ sourceKind: "extraction", sourceId: "ft1-extract" }),
    sourceEventRecordIds,
    extractor: { kind: "session-llm", modelOrAdapterId: "ft1", extractionSemanticsVersion: "ft1-v1", llmMeshAttemptRef: "ft1-attempt" },
    candidates: [{
      localCandidateKey: "ft1-proposal", domain: "project", templateRef: { lineage: "track", templateId: "decision", templateVersion: "1.0.0", templateDigestSha256: DIGEST },
      candidateEntityTypeId: "decision", candidateRelations: [], attributes: { text: `${token} proposed` }, validTime: { t: 1 }, sourceEventRecordIds, citations: [],
    }],
  }));
  expect(proposed).toMatchObject({ status: "committed", outcomes: [{ reviewStatus: "proposed" }] });
  await search(current);
  await absent(proposed.outcomes[0]!.candidateId, "INVALID_SCHEMA");
  await absent(forwarded.get(proposed.outcomes[0]!.candidateId)!, "INVALID_SCHEMA");

  for (const [index, operation] of (["reject", "withdraw"] as const).entries()) {
    const input = captureRequest(`idempotency-key-ft1-000${index}`, String(index + 1), `${token} ${operation}`);
    const pending = unwrap(await memory.capture({ ...input, authorization, payload: { ...input.payload, scope_ref } }));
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

  const admitted = unwrap(await memory.requestAdmission({
    candidate_id: forwarded.get(proposed.outcomes[0]!.candidateId)!, authorization, deadline_at: DEADLINE,
  }));
  expect(admitted).toMatchObject({ status: "accepted", record_id: expect.any(String) });
  await search(current, predecessor, admitted.record_id!);
  await visible(admitted.record_id!);
});

it.todo("validation-only journal state is invisible — validateRawSessionEventEnvelope (src/session-front-contracts.ts:773) and validateSessionExtractionProposalBatch (src/session-front-contracts.ts:857) are side-effect-free, so no validation-only state is persisted");
