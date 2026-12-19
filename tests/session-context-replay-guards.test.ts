import { describe, expect, it } from "vitest";
import {
  validateRawSessionEventEnvelope,
  type RawSessionEventPayload,
  type SessionDbCitationTuple,
} from "../src/session-front-contracts.js";
import {
  assertInvalidSchema,
  makeBaseCitation,
  makeEnvelope,
} from "./helpers/claude-code-replay-test-fixtures.js";

describe("tests/session-context-replay.test.ts", () => {
  it("validates every S1-b and S1-c optional journal field guard strictly", () => {
    const baseTurn: Extract<RawSessionEventPayload, { readonly kind: "speech_turn" }> = {
      kind: "speech_turn",
      speakerRole: "assistant",
      hostId: "claude",
      deliveryPath: "push-hook",
      sessionCitation: makeBaseCitation("turn-1", 1),
      triggerTurnSweep: false,
    };
    const baseTool: Extract<RawSessionEventPayload, { readonly kind: "tool_result" }> = {
      kind: "tool_result",
      hostId: "claude",
      toolName: "Bash",
      invocationId: "toolu_1",
      succeeded: true,
      significance: "routine",
      sessionCitation: makeBaseCitation("tool-res-1", 2),
      touchedFiles: [],
    };
    const validTuple = makeBaseCitation("ref-1", 0);
    const badTuple = { ...validTuple, ordinal: -1 } as unknown as SessionDbCitationTuple;

    // Valid controls (including durationMs: 0 and empty reasoningCitations).
    expect(
      validateRawSessionEventEnvelope(
        makeEnvelope({
          ...baseTurn,
          promptCitation: validTuple,
          reasoningCitations: [],
          planCitation: validTuple,
          authorModelRef: "anthropic:claude-opus-5-5",
        }),
      ).ok,
    ).toBe(true);
    expect(
      validateRawSessionEventEnvelope(
        makeEnvelope({
          ...baseTool,
          callCitation: validTuple,
          durationMs: 0,
        }),
      ).ok,
    ).toBe(true);

    // Every guard on SpeechTurnJournalFieldsV1 and ToolResultJournalFieldsV1.
    const invalidCases: readonly [RawSessionEventPayload, string][] = [
      [{ ...baseTurn, promptCitation: badTuple }, "invalid promptCitation"],
      [
        { ...baseTurn, reasoningCitations: "not-an-array" as unknown as SessionDbCitationTuple[] },
        "non-array reasoningCitations",
      ],
      [
        {
          ...baseTurn,
          reasoningCitations: Array.from({ length: 257 }, (_, i) => makeBaseCitation(`r-${i}`, i)),
        },
        "reasoningCitations over 256 limit",
      ],
      [{ ...baseTurn, reasoningCitations: [badTuple] }, "invalid reasoningCitations item"],
      [{ ...baseTurn, planCitation: badTuple }, "invalid planCitation"],
      [{ ...baseTurn, authorModelRef: 42 as unknown as string }, "non-string authorModelRef"],
      [
        { ...baseTurn, authorModelRef: `anthropic:${"m".repeat(250)}` },
        "authorModelRef over 256 bytes",
      ],
      [{ ...baseTurn, authorModelRef: "anthropic:claude-opus-5-5 " }, "authorModelRef trailing whitespace"],
      [{ ...baseTurn, authorModelRef: "claude-opus-5-5" }, "authorModelRef missing provider colon"],
      [{ ...baseTurn, authorModelRef: "anthropic::claude" }, "authorModelRef empty model after colon"],
      [{ ...baseTool, callCitation: badTuple }, "invalid callCitation"],
      [{ ...baseTool, durationMs: 12.5 }, "non-integer durationMs"],
      [{ ...baseTool, durationMs: -1 }, "negative durationMs"],
    ];

    for (const [payload, label] of invalidCases) {
      assertInvalidSchema(validateRawSessionEventEnvelope(makeEnvelope(payload)), label);
    }
  });
});
