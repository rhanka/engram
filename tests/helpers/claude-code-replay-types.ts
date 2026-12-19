import type { SessionFrontCommitV1 } from "../../engram-memory/session-front-engine.js";
import type {
  RawSessionEventEnvelope,
  RawSessionEventPayload,
  RawSessionEventReceipt,
  SessionDbCitationTuple,
  Sha256Digest,
} from "../../src/session-front-contracts.js";

export const TENANT_ID = "tenant-replay";
export const WORKSPACE_ID = "workspace-replay";
export const CLONE_ID = "clone:claude-code-replay";
export const CREDENTIAL = "verified-replay-credential";
export const CONTEXT_WINDOW_TOKENS = 128_000;

export interface RawClaudeBlock {
  readonly type?: string;
  readonly text?: string;
  readonly thinking?: string;
  readonly id?: string;
  readonly name?: string;
  readonly input?: Record<string, unknown>;
  readonly tool_use_id?: string;
  readonly content?: string | readonly { readonly text?: string }[];
  readonly is_error?: boolean;
}

export interface RawClaudeEntry {
  readonly type?: string;
  readonly subtype?: string;
  readonly uuid?: string;
  readonly timestamp?: string;
  readonly sessionId?: string;
  readonly version?: string;
  readonly cwd?: string;
  readonly isMeta?: boolean;
  readonly isCompactSummary?: boolean;
  readonly origin?: { readonly kind?: string };
  readonly message?: {
    readonly role?: string;
    readonly model?: string;
    readonly content?: string | readonly RawClaudeBlock[];
  };
  readonly compactMetadata?: {
    readonly trigger?: string;
    readonly preTokens?: number;
    readonly postTokens?: number;
  };
}

export interface ParsedClaudeLine {
  readonly lineNumber: number;
  readonly entry: RawClaudeEntry;
}

export interface TrackedToolCall {
  readonly name: string;
  readonly citation: SessionDbCitationTuple;
  readonly timestampMs: number;
}

export interface ReplayPlanState {
  readonly sessionId: string;
  lastRecordedOrdinal: number;
  ownerPromptCount: number;
  currentPromptCitation: SessionDbCitationTuple | undefined;
  pendingReasoningCitations: SessionDbCitationTuple[];
  readonly toolCallsById: Map<string, TrackedToolCall>;
  readonly makeCitation: (entry: RawClaudeEntry, fallbackId: string) => SessionDbCitationTuple;
}

export interface PlannedReplayStep {
  readonly sourceLine: number;
  readonly sourceId: string;
  readonly occurredAt: string;
  readonly kind: RawSessionEventPayload["kind"];
  readonly role?: "owner" | "assistant";
  readonly toolName?: string;
  readonly hostSignal?: string;
  readonly notedSummary: string;
  readonly payload: RawSessionEventPayload;
  readonly pinRequestText?: string;
  readonly requestMode?: "restart" | "compaction" | "held";
}

export interface ClaudeCodeReplayPlan {
  readonly fixtureSha256: Sha256Digest;
  readonly fixtureBytes: number;
  readonly fixtureLines: number;
  readonly sessionId: string;
  readonly claudeCodeVersion: string;
  readonly sessionPseudoId: string;
  readonly actorPseudoId: string;
  readonly derivedWorktreeId: string;
  readonly steps: readonly PlannedReplayStep[];
}

export interface ExecutedReplayStep {
  readonly stepIndex: number;
  readonly sourceLine: number;
  readonly kind: RawSessionEventPayload["kind"];
  readonly role?: "owner" | "assistant";
  readonly toolName?: string;
  readonly hostSignal?: string;
  readonly notedSummary: string;
  readonly envelope: RawSessionEventEnvelope;
  readonly receipt: RawSessionEventReceipt;
  readonly injectedMode: "full" | "diff" | "none";
  readonly injectedSlices: RawSessionEventReceipt["readySlices"];
  readonly injectedBytes: number;
  readonly injectedTokens: number;
}

export interface ReplaySpyInstance {
  mockImplementation(fn: (...args: any[]) => any): unknown;
  mockRestore(): void;
}

export type ReplaySpyOn = (target: any, method: any) => ReplaySpyInstance;

export interface ReplayRunOptions {
  readonly decisions?: readonly string[];
  readonly decisionsBeforeSourceLine?: Readonly<Record<number, readonly string[]>>;
  readonly spyOn?: ReplaySpyOn;
}

export interface ClaudeCodeReplayResult {
  readonly fixtureSha256: Sha256Digest;
  readonly fixtureBytes: number;
  readonly fixtureLines: number;
  readonly sessionId: string;
  readonly sessionPseudoId: string;
  readonly claudeCodeVersion: string;
  readonly modelCalls: number;
  readonly viewMaxTokens: number;
  readonly steps: readonly ExecutedReplayStep[];
  readonly commits: readonly SessionFrontCommitV1[];
  readonly compactionCheck: {
    readonly stepIndex: number;
    readonly pinnedRequestPresent: boolean;
    readonly decisionsPresent: boolean;
    readonly viewBytes: number;
    readonly viewTokens: number;
    readonly withinDefaultCeiling: boolean;
    readonly sameSessionPseudoId: boolean;
  } | null;
}
