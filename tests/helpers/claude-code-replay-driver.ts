import {
  createSessionContextEngineV1,
  type SessionContextEngineKeyV1,
} from "../../src/session-context/engine.js";
import {
  DEFAULT_BYTES_PER_TOKEN,
  DEFAULT_VIEW_MAX_TOKENS,
} from "../../src/session-context/view.js";
import {
  createEngramSessionIngestFront,
  type SessionContextWatermarkV1,
} from "../../src/session-front-contracts.js";
import { installReplayOutboundGuard } from "./claude-code-replay-net-guard.js";
import { buildClaudeCodeReplayPlan } from "./claude-code-replay-plan.js";
import {
  buildReplayEnvelope,
  createReplayFrontStore,
  resolveContextRequest,
} from "./claude-code-replay-store.js";
import {
  CLONE_ID,
  CREDENTIAL,
  TENANT_ID,
  WORKSPACE_ID,
  type ClaudeCodeReplayResult,
  type ExecutedReplayStep,
  type ReplayRunOptions,
} from "./claude-code-replay-types.js";

function buildCompactionCheck(
  executed: readonly ExecutedReplayStep[],
  sessionPseudoId: string,
  pinnedText: string | undefined,
  notedDecisions: readonly string[],
): ClaudeCodeReplayResult["compactionCheck"] {
  const compactStep = executed.find((s) => s.kind === "context_saturation");
  if (!compactStep) return null;
  const allPayloadsAtCompact = Object.values(compactStep.receipt.readySlicePayloads ?? {}).join("\n");
  return {
    stepIndex: compactStep.stepIndex,
    pinnedRequestPresent: pinnedText !== undefined && allPayloadsAtCompact.includes(pinnedText),
    decisionsPresent: notedDecisions.every((d) => allPayloadsAtCompact.includes(d)),
    viewBytes: compactStep.injectedBytes,
    viewTokens: compactStep.injectedTokens,
    withinDefaultCeiling: compactStep.injectedTokens <= DEFAULT_VIEW_MAX_TOKENS,
    sameSessionPseudoId: executed.every((s) => s.envelope.sessionPseudoId === sessionPseudoId),
  };
}

export async function replayClaudeCodeSession(
  rawBytes: Uint8Array | string,
  options: ReplayRunOptions = {},
): Promise<ClaudeCodeReplayResult> {
  const outboundGuard = installReplayOutboundGuard(options.spyOn);
  try {
    const plan = buildClaudeCodeReplayPlan(rawBytes);
    const { store, commits } = createReplayFrontStore();

    let currentInstant = plan.steps[0]?.occurredAt ?? "2026-12-19T00:00:00.000Z";
    const contextEngine = createSessionContextEngineV1({
      store,
      actorRef: plan.actorPseudoId,
      cloneId: CLONE_ID,
      now: () => currentInstant,
      shadowMode: "off",
    });

    const front = createEngramSessionIngestFront({
      store,
      authorize: async ({ input }) => ({
        ok: true,
        value: { hasMemoryIdentity: input.authorization.credential === CREDENTIAL },
      }),
      getReadySlices: () => ({ readySlices: [] }),
      screenCandidate: () => ({ ok: true, value: "allow" }),
      journalPolicy: { journalEnabled: true, viewMaxTokens: DEFAULT_VIEW_MAX_TOKENS },
      contextEngine,
    });

    const engineKey: SessionContextEngineKeyV1 = {
      tenantId: TENANT_ID,
      workspaceId: WORKSPACE_ID,
      derivedWorktreeId: plan.derivedWorktreeId,
      sessionId: plan.sessionPseudoId,
    };

    const executed: ExecutedReplayStep[] = [];
    let heldWatermark: SessionContextWatermarkV1 | undefined;
    let pinnedText: string | undefined;
    const notedDecisions = options.decisions ?? [];
    const outsideDecisions = options.decisionsBeforeSourceLine ?? {};
    const outsideSessionRef = "sess_pseudo:00000000000000000000000000000001";

    for (let i = 0; i < plan.steps.length; i += 1) {
      const step = plan.steps[i]!;
      currentInstant = step.occurredAt;

      if (step.pinRequestText !== undefined) {
        pinnedText = step.pinRequestText;
        await contextEngine.notePinnedRequest(engineKey, step.pinRequestText);
        for (const decision of notedDecisions) {
          await contextEngine.noteDecision(engineKey, decision, plan.sessionPseudoId);
        }
      }
      for (const decision of outsideDecisions[step.sourceLine] ?? []) {
        await contextEngine.noteDecision(engineKey, decision, outsideSessionRef);
      }

      const contextRequest = resolveContextRequest(step, i + 1, heldWatermark);
      const envelope = buildReplayEnvelope(plan, step, contextRequest);
      const result = await front.recordSessionEvent(envelope);
      if (!result.ok) {
        throw new Error(
          `Replay step ${i + 1} (line ${step.sourceLine}) failed: ${result.error.code} ${result.error.message}`,
        );
      }

      const receipt = result.value;
      if (receipt.contextDelivery !== undefined) heldWatermark = receipt.contextDelivery.watermark;
      const injectedBytes = receipt.contextDelivery?.byteLength ?? 0;
      const injectedTokens = injectedBytes === 0 ? 0 : Math.ceil(injectedBytes / DEFAULT_BYTES_PER_TOKEN);

      executed.push({
        stepIndex: i + 1,
        sourceLine: step.sourceLine,
        kind: step.kind,
        ...(step.role !== undefined ? { role: step.role } : {}),
        ...(step.toolName !== undefined ? { toolName: step.toolName } : {}),
        ...(step.hostSignal !== undefined ? { hostSignal: step.hostSignal } : {}),
        notedSummary: step.notedSummary,
        envelope,
        receipt,
        injectedMode: receipt.contextDelivery?.mode ?? "none",
        injectedSlices: receipt.readySlices,
        injectedBytes,
        injectedTokens,
      });
    }

    return {
      fixtureSha256: plan.fixtureSha256,
      fixtureBytes: plan.fixtureBytes,
      fixtureLines: plan.fixtureLines,
      sessionId: plan.sessionId,
      sessionPseudoId: plan.sessionPseudoId,
      claudeCodeVersion: plan.claudeCodeVersion,
      modelCalls: outboundGuard.attempts(),
      viewMaxTokens: DEFAULT_VIEW_MAX_TOKENS,
      steps: executed,
      commits,
      compactionCheck: buildCompactionCheck(executed, plan.sessionPseudoId, pinnedText, notedDecisions),
    };
  } finally {
    outboundGuard.restore();
  }
}
