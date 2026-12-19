import { describe, expect, it } from "vitest";
import type { SessionFrontCommitV1 } from "../engram-memory/session-front-engine.js";
import type { SessionDbCitationTuple } from "../src/session-front-contracts.js";
import { replayClaudeCodeSession } from "./helpers/claude-code-replay.js";
import {
  EXPECTED_AUTHOR_MODEL_REF,
  EXPECTED_PROMPT_1_TEXT,
  EXPECTED_PROMPT_2_TEXT,
  EXPECTED_RETRY_FILE_DIGEST,
  EXPECTED_SESSION_ID,
  fixtureBytes,
} from "./helpers/claude-code-replay-test-fixtures.js";

describe("tests/session-context-replay.test.ts", () => {
  it("t1: every prompt, assistant turn and tool result of the recording is in the journal, and the five journal fields round-trip", async () => {
    const raw = fixtureBytes();
    const run = await replayClaudeCodeSession(raw);
    const runAgain = await replayClaudeCodeSession(raw);

    // Exact recorded steps: 2 owner prompts, 3 assistant turns, 1 tool result, 1 compaction boundary.
    expect(run.steps).toHaveLength(7);
    expect(run.steps.map((s) => `${s.sourceLine}:${s.kind}:${s.role ?? s.toolName ?? s.hostSignal ?? ""}`)).toEqual([
      "6:speech_turn:owner",
      "41:speech_turn:assistant",
      "44:tool_result:Bash",
      "55:speech_turn:assistant",
      "68:context_saturation:compact_boundary:manual",
      "89:speech_turn:owner",
      "112:speech_turn:assistant",
    ]);

    // Every step recorded into the journal with status "recorded".
    expect(run.steps.every((s) => s.receipt.status === "recorded")).toBe(true);
    expect(run.steps.every((s) => /^raw_[a-z2-7]{52}$/.test(s.receipt.eventRecordId))).toBe(true);

    // Determinism paired with independent literal invariants (no self-referential-only check).
    expect(runAgain.steps.map((s) => s.receipt.eventRecordId)).toEqual(
      run.steps.map((s) => s.receipt.eventRecordId),
    );
    expect(runAgain.steps.map((s) => s.receipt.recordDigest)).toEqual(
      run.steps.map((s) => s.receipt.recordDigest),
    );

    const committedById = new Map(
      run.commits
        .filter((c): c is Extract<SessionFrontCommitV1, { readonly kind: "event" }> => c.kind === "event")
        .map((c) => [c.receipt.eventRecordId, c]),
    );

    // Prompt 1 (line 6)
    const prompt1Step = run.steps[0]!;
    const prompt1Commit = committedById.get(prompt1Step.receipt.eventRecordId);
    expect(prompt1Commit).toBeDefined();
    expect(prompt1Commit?.event.payload).toMatchObject({
      kind: "speech_turn",
      speakerRole: "owner",
      hostId: "claude",
      sessionCitation: {
        sessionId: EXPECTED_SESSION_ID,
        entryId: "a3e2cabd-e7da-49d8-8c41-1ff12d365fa5",
        ordinal: 1,
      },
    });
    expect(prompt1Commit?.turnText?.text).toBe(EXPECTED_PROMPT_1_TEXT);

    // Assistant turn 1 (line 41): promptCitation (L6), reasoningCitations ([L40]), authorModelRef.
    const assistant1Step = run.steps[1]!;
    const assistant1Commit = committedById.get(assistant1Step.receipt.eventRecordId);
    expect(assistant1Commit?.event.payload).toMatchObject({
      kind: "speech_turn",
      speakerRole: "assistant",
      hostId: "claude",
      authorModelRef: EXPECTED_AUTHOR_MODEL_REF,
      promptCitation: {
        sessionId: EXPECTED_SESSION_ID,
        entryId: "a3e2cabd-e7da-49d8-8c41-1ff12d365fa5",
        ordinal: 1,
      },
      reasoningCitations: [
        {
          sessionId: EXPECTED_SESSION_ID,
          entryId: "fa22a6b9-3d65-4315-b456-e12bb235b1eb",
        },
      ],
    });
    const a1Payload = assistant1Commit!.event.payload as {
      readonly promptCitation?: SessionDbCitationTuple;
      readonly reasoningCitations?: readonly SessionDbCitationTuple[];
      readonly authorModelRef?: string;
    };
    expect(a1Payload.promptCitation).toEqual(
      prompt1Step.envelope.payload.kind === "speech_turn"
        ? prompt1Step.envelope.payload.sessionCitation
        : undefined,
    );
    expect(a1Payload.reasoningCitations).toHaveLength(1);
    expect(a1Payload.reasoningCitations![0]!.contentDigest).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(a1Payload.authorModelRef).toBe(EXPECTED_AUTHOR_MODEL_REF);

    // Tool result 1 (line 44): callCitation (L42), durationMs (805), Bash failure, touched file src/retry.js.
    const toolStep = run.steps[2]!;
    const toolCommit = committedById.get(toolStep.receipt.eventRecordId);
    expect(toolCommit?.event.payload).toMatchObject({
      kind: "tool_result",
      hostId: "claude",
      toolName: "Bash",
      invocationId: "toolu_01FGX1m7VkDfM91UYqeG4F7a",
      succeeded: false,
      exitCode: 1,
      significance: "error",
      durationMs: 805,
      callCitation: {
        sessionId: EXPECTED_SESSION_ID,
        entryId: "66bfb11f-4d2f-49d7-a6fe-a841cf8f14e7",
      },
      touchedFiles: [
        {
          pathRef: "src/retry.js",
          contentFingerprint: EXPECTED_RETRY_FILE_DIGEST,
          contentDisclosureAuthorized: false,
        },
      ],
    });

    // Assistant turn 2 (line 55): promptCitation (L6), authorModelRef, no reasoningCitations.
    const assistant2Commit = committedById.get(run.steps[3]!.receipt.eventRecordId);
    expect(assistant2Commit?.event.payload).toMatchObject({
      kind: "speech_turn",
      speakerRole: "assistant",
      authorModelRef: EXPECTED_AUTHOR_MODEL_REF,
      promptCitation: {
        sessionId: EXPECTED_SESSION_ID,
        entryId: "a3e2cabd-e7da-49d8-8c41-1ff12d365fa5",
        ordinal: 1,
      },
    });
    expect(Object.hasOwn(assistant2Commit!.event.payload, "reasoningCitations")).toBe(false);

    // Prompt 2 (line 89)
    const prompt2Step = run.steps[5]!;
    const prompt2Commit = committedById.get(prompt2Step.receipt.eventRecordId);
    expect(prompt2Commit?.turnText?.text).toBe(EXPECTED_PROMPT_2_TEXT);

    // Assistant turn 3 (line 112): promptCitation (L89), reasoningCitations ([L111]), authorModelRef.
    const assistant3Commit = committedById.get(run.steps[6]!.receipt.eventRecordId);
    expect(assistant3Commit?.event.payload).toMatchObject({
      kind: "speech_turn",
      speakerRole: "assistant",
      authorModelRef: EXPECTED_AUTHOR_MODEL_REF,
      promptCitation: {
        sessionId: EXPECTED_SESSION_ID,
        entryId: "6f76e831-dd0f-406a-b174-15e18324e36c",
      },
      reasoningCitations: [
        {
          sessionId: EXPECTED_SESSION_ID,
          entryId: "0c0f3266-ea06-4eca-81f3-8101baac9ce5",
        },
      ],
    });
  });
});
