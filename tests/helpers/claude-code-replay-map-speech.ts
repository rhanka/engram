import { normalizeModelRef, summarizeText } from "./claude-code-replay-parse.js";
import type {
  PlannedReplayStep,
  RawClaudeEntry,
  ReplayPlanState,
} from "./claude-code-replay-types.js";

export function mapOwnerPromptEntry(
  lineNumber: number,
  entry: RawClaudeEntry,
  occurredAt: string,
  state: ReplayPlanState,
): PlannedReplayStep | undefined {
  if (
    entry.type !== "user" ||
    entry.isMeta ||
    entry.isCompactSummary ||
    entry.origin?.kind !== "human" ||
    typeof entry.message?.content !== "string"
  ) {
    return undefined;
  }

  const citation = state.makeCitation(entry, `line-${lineNumber}`);
  state.lastRecordedOrdinal = citation.ordinal;
  state.currentPromptCitation = citation;
  state.pendingReasoningCitations = [];
  state.ownerPromptCount += 1;
  const text = entry.message.content;
  const isFirstPrompt = state.ownerPromptCount === 1;

  return {
    sourceLine: lineNumber,
    sourceId: `claude:${state.sessionId}:line:${lineNumber}:${citation.entryId}`,
    occurredAt,
    kind: "speech_turn",
    role: "owner",
    ...(isFirstPrompt ? { hostSignal: "session_start" } : {}),
    notedSummary: `owner prompt #${state.ownerPromptCount}: ${summarizeText(text, 56)}`,
    payload: {
      kind: "speech_turn",
      speakerRole: "owner",
      hostId: "claude",
      deliveryPath: "push-hook",
      sessionCitation: citation,
      boundedTurnText: text,
      triggerTurnSweep: true,
    },
    ...(isFirstPrompt ? { pinRequestText: text } : {}),
    requestMode: isFirstPrompt ? "restart" : "held",
  };
}

export function mapAssistantEntry(
  lineNumber: number,
  entry: RawClaudeEntry,
  occurredAt: string,
  state: ReplayPlanState,
): { readonly handled: boolean; readonly step?: PlannedReplayStep } {
  if (entry.type !== "assistant" || !Array.isArray(entry.message?.content)) {
    return { handled: false };
  }

  const blocks = entry.message.content;
  const hasThinking = blocks.some((b) => b.type === "thinking");
  const textBlocks = blocks.filter((b) => b.type === "text" && typeof b.text === "string");
  const toolUseBlocks = blocks.filter((b) => b.type === "tool_use" && typeof b.id === "string");

  if (hasThinking && textBlocks.length === 0 && toolUseBlocks.length === 0) {
    state.pendingReasoningCitations.push(state.makeCitation(entry, `thinking-${lineNumber}`));
    return { handled: true };
  }

  if (toolUseBlocks.length > 0 && textBlocks.length === 0) {
    const citation = state.makeCitation(entry, `tool-use-${lineNumber}`);
    const timestampMs = Date.parse(occurredAt);
    for (const block of toolUseBlocks) {
      state.toolCallsById.set(block.id!, {
        name: block.name ?? "unknown",
        citation,
        timestampMs,
      });
    }
    return { handled: true };
  }

  if (textBlocks.length === 0) {
    return { handled: true };
  }

  const citation = state.makeCitation(entry, `assistant-${lineNumber}`);
  state.lastRecordedOrdinal = citation.ordinal;
  const text = textBlocks.map((b) => b.text!).join("\n");
  const authorModelRef = normalizeModelRef(entry.message.model);
  const reasoningCitations =
    state.pendingReasoningCitations.length > 0 ? [...state.pendingReasoningCitations] : undefined;
  state.pendingReasoningCitations = [];

  return {
    handled: true,
    step: {
      sourceLine: lineNumber,
      sourceId: `claude:${state.sessionId}:line:${lineNumber}:${citation.entryId}`,
      occurredAt,
      kind: "speech_turn",
      role: "assistant",
      notedSummary: `assistant turn (${authorModelRef ?? "unknown"}): ${summarizeText(text, 48)}`,
      payload: {
        kind: "speech_turn",
        speakerRole: "assistant",
        hostId: "claude",
        deliveryPath: "push-hook",
        sessionCitation: citation,
        boundedTurnText: text,
        triggerTurnSweep: false,
        ...(state.currentPromptCitation !== undefined ? { promptCitation: state.currentPromptCitation } : {}),
        ...(reasoningCitations !== undefined ? { reasoningCitations } : {}),
        ...(authorModelRef !== undefined ? { authorModelRef } : {}),
      },
    },
  };
}
