import {
  extractTouchedFiles,
  parseExitCode,
  toolResultText,
} from "./claude-code-replay-parse.js";
import {
  CONTEXT_WINDOW_TOKENS,
  type PlannedReplayStep,
  type RawClaudeEntry,
  type ReplayPlanState,
} from "./claude-code-replay-types.js";

export function mapToolResultEntries(
  lineNumber: number,
  entry: RawClaudeEntry,
  occurredAt: string,
  state: ReplayPlanState,
): readonly PlannedReplayStep[] | undefined {
  if (entry.type !== "user" || !Array.isArray(entry.message?.content)) {
    return undefined;
  }

  const toolResults = entry.message.content.filter(
    (b) => b.type === "tool_result" && typeof b.tool_use_id === "string",
  );
  const mapped: PlannedReplayStep[] = [];
  for (const block of toolResults) {
    const citation = state.makeCitation(entry, `tool-result-${lineNumber}`);
    state.lastRecordedOrdinal = citation.ordinal;
    const call = state.toolCallsById.get(block.tool_use_id!);
    const output = toolResultText(block.content);
    const isError = block.is_error === true;
    const exitCode = parseExitCode(output, isError);
    const touchedFiles = extractTouchedFiles(output);
    const durationMs =
      call !== undefined ? Math.max(0, Date.parse(occurredAt) - call.timestampMs) : undefined;
    const toolName = call?.name ?? "unknown";
    mapped.push({
      sourceLine: lineNumber,
      sourceId: `claude:${state.sessionId}:line:${lineNumber}:${citation.entryId}:${block.tool_use_id!}`,
      occurredAt,
      kind: "tool_result",
      toolName,
      notedSummary: `tool_result ${toolName} (exit ${exitCode}, ${durationMs ?? 0}ms, ${touchedFiles.length} file)`,
      payload: {
        kind: "tool_result",
        hostId: "claude",
        toolName,
        invocationId: block.tool_use_id!,
        succeeded: !isError,
        exitCode,
        significance: isError ? "error" : "routine",
        sessionCitation: citation,
        touchedFiles,
        ...(call !== undefined ? { callCitation: call.citation } : {}),
        ...(durationMs !== undefined ? { durationMs } : {}),
      },
    });
  }
  return mapped;
}

export function mapCompactBoundaryEntry(
  lineNumber: number,
  entry: RawClaudeEntry,
  occurredAt: string,
  state: ReplayPlanState,
): PlannedReplayStep | undefined {
  if (entry.type !== "system" || entry.subtype !== "compact_boundary") {
    return undefined;
  }

  const preTokens = entry.compactMetadata?.preTokens ?? 0;
  const ratio = Math.min(1, Math.max(0, Number((preTokens / CONTEXT_WINDOW_TOKENS).toFixed(6))));
  const trigger = entry.compactMetadata?.trigger ?? "unknown";
  const hostSignal = `compact_boundary:${trigger}`;
  return {
    sourceLine: lineNumber,
    sourceId: `claude:${state.sessionId}:line:${lineNumber}:${entry.uuid ?? "compact"}`,
    occurredAt,
    kind: "context_saturation",
    hostSignal,
    notedSummary: `context_saturation (${hostSignal}, preTokens=${preTokens})`,
    payload: {
      kind: "context_saturation",
      hostId: "claude",
      observedTokenRatio: ratio,
      throughOrdinal: state.lastRecordedOrdinal,
    },
    requestMode: "compaction",
  };
}
