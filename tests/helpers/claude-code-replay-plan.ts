import { canonicalizeJcs } from "../../engram-memory/canonical-json.js";
import type { SessionDbCitationTuple } from "../../src/session-front-contracts.js";
import {
  mapCompactBoundaryEntry,
  mapToolResultEntries,
} from "./claude-code-replay-map-events.js";
import { mapAssistantEntry, mapOwnerPromptEntry } from "./claude-code-replay-map-speech.js";
import {
  parseClaudeCodeRecording,
  sha256Digest,
  sha256Hex,
} from "./claude-code-replay-parse.js";
import type {
  ClaudeCodeReplayPlan,
  PlannedReplayStep,
  RawClaudeEntry,
  ReplayPlanState,
  TrackedToolCall,
} from "./claude-code-replay-types.js";

export function buildClaudeCodeReplayPlan(rawBytes: Uint8Array | string): ClaudeCodeReplayPlan {
  const recording = parseClaudeCodeRecording(rawBytes);
  const { sessionId, claudeCodeVersion, cwd, parsedLines } = recording;

  const sessionPseudoId = `sess_pseudo:${sha256Hex(`session-pseudo:${sessionId}`).slice(0, 32)}`;
  const actorPseudoId = `actor_pseudo:${sha256Hex(`actor-pseudo:${sessionId}`).slice(0, 32)}`;
  const derivedWorktreeId = `wt:${sha256Hex(`worktree:${cwd}`)}`;

  let nextOrdinal = 1;
  const state: ReplayPlanState = {
    sessionId,
    lastRecordedOrdinal: 0,
    ownerPromptCount: 0,
    currentPromptCitation: undefined,
    pendingReasoningCitations: [],
    toolCallsById: new Map<string, TrackedToolCall>(),
    makeCitation(entry: RawClaudeEntry, fallbackId: string): SessionDbCitationTuple {
      const ordinal = nextOrdinal;
      nextOrdinal += 1;
      return {
        sessionId: entry.sessionId ?? sessionId,
        entryId: entry.uuid ?? fallbackId,
        ordinal,
        contentDigest: sha256Digest(canonicalizeJcs(entry as unknown as Record<string, unknown>)),
      };
    },
  };

  const steps: PlannedReplayStep[] = [];
  for (const { lineNumber, entry } of parsedLines) {
    const occurredAt = entry.timestamp ?? "2026-12-19T00:00:00.000Z";

    const ownerStep = mapOwnerPromptEntry(lineNumber, entry, occurredAt, state);
    if (ownerStep) {
      steps.push(ownerStep);
      continue;
    }

    const assistant = mapAssistantEntry(lineNumber, entry, occurredAt, state);
    if (assistant.handled) {
      if (assistant.step) steps.push(assistant.step);
      continue;
    }

    const toolSteps = mapToolResultEntries(lineNumber, entry, occurredAt, state);
    if (toolSteps) {
      steps.push(...toolSteps);
      continue;
    }

    const compactStep = mapCompactBoundaryEntry(lineNumber, entry, occurredAt, state);
    if (compactStep) {
      steps.push(compactStep);
    }
  }

  return {
    fixtureSha256: recording.fixtureSha256,
    fixtureBytes: recording.fixtureBytes,
    fixtureLines: recording.fixtureLines,
    sessionId,
    claudeCodeVersion,
    sessionPseudoId,
    actorPseudoId,
    derivedWorktreeId,
    steps,
  };
}
