import { describe, expect, expectTypeOf, it } from "vitest";
import type { SessionFrontCommitV1 } from "../engram-memory/session-front-engine.js";
import {
  createEngramSessionIngestFront,
  type RawSessionEventPayload,
  type SessionDbCitationTuple,
  type SpeechTurnJournalFieldsV1,
  type ToolResultJournalFieldsV1,
} from "../src/session-front-contracts.js";
import {
  EXPECTED_AUTHOR_MODEL_REF,
  EXPECTED_SESSION_ID,
  independentSha256,
  makeBaseCitation,
  makeEnvelope,
} from "./helpers/claude-code-replay-test-fixtures.js";

describe("tests/session-context-replay.test.ts", () => {
  it("planCitation, the fourth member of SpeechTurnJournalFieldsV1, round-trips too", async () => {
    // Type-level check: all six optional journal fields of S1-b and S1-c are declared on the contract types.
    expectTypeOf<SpeechTurnJournalFieldsV1>().toEqualTypeOf<{
      readonly promptCitation?: SessionDbCitationTuple;
      readonly reasoningCitations?: readonly SessionDbCitationTuple[];
      readonly planCitation?: SessionDbCitationTuple;
      readonly authorModelRef?: string;
    }>();
    expectTypeOf<ToolResultJournalFieldsV1>().toEqualTypeOf<{
      readonly callCitation?: SessionDbCitationTuple;
      readonly durationMs?: number;
    }>();

    const commits: SessionFrontCommitV1[] = [];
    const front = createEngramSessionIngestFront({
      authorize: async () => ({ ok: true, value: { hasMemoryIdentity: true } }),
      getReadySlices: () => ({ readySlices: [] }),
      screenCandidate: () => ({ ok: true, value: "allow" }),
      store: {
        async transact(scope, apply) {
          const writes: SessionFrontCommitV1[] = [];
          const outcome = await apply({
            cursor: String(commits.length + 1),
            async readReplay(kind, idempotencyKey) {
              return commits.find(
                (c) =>
                  c.kind === kind &&
                  c.idempotencyKey === idempotencyKey &&
                  c.scope.tenantId === scope.tenantId &&
                  c.scope.workspaceId === scope.workspaceId,
              );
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
        },
      },
    });

    const planCitation: SessionDbCitationTuple = {
      sessionId: EXPECTED_SESSION_ID,
      entryId: "plan-block-entry-1",
      ordinal: 12,
      contentDigest: independentSha256("plan: step 1 update retry limit"),
      branchEpoch: 1,
      parentEntryId: "assistant-turn-entry-11",
    };
    const promptCitation = makeBaseCitation("prompt-entry-1", 1);
    const reasoningCitation = makeBaseCitation("thinking-entry-2", 2);

    const envelope = makeEnvelope(
      {
        kind: "speech_turn",
        speakerRole: "assistant",
        hostId: "claude",
        deliveryPath: "push-hook",
        sessionCitation: makeBaseCitation("assistant-entry-3", 3),
        boundedTurnText: "Plan recorded.",
        triggerTurnSweep: false,
        promptCitation,
        reasoningCitations: [reasoningCitation],
        planCitation,
        authorModelRef: EXPECTED_AUTHOR_MODEL_REF,
      },
      "plan-citation-roundtrip",
    );

    const res = await front.recordSessionEvent(envelope);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(commits).toHaveLength(1);
    const committed = commits[0]!;
    expect(committed.kind).toBe("event");
    if (committed.kind !== "event") return;
    expect(committed.event.payload).toMatchObject({
      kind: "speech_turn",
      promptCitation,
      reasoningCitations: [reasoningCitation],
      planCitation,
      authorModelRef: EXPECTED_AUTHOR_MODEL_REF,
    });

    // Mutating planCitation on the same idempotencyKey triggers DIGEST_CONFLICT.
    const conflict = await front.recordSessionEvent({
      ...envelope,
      payload: {
        ...(envelope.payload as Extract<RawSessionEventPayload, { readonly kind: "speech_turn" }>),
        planCitation: { ...planCitation, entryId: "plan-block-entry-2" },
      },
    });
    expect(conflict.ok).toBe(false);
    if (conflict.ok) return;
    expect(conflict.error.code).toBe("DIGEST_CONFLICT");
    expect(conflict.error.operation).toBe("capture");
    expect(conflict.error.retryable).toBe(false);
  });
});
