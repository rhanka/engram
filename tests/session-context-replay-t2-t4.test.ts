import http from "node:http";
import https from "node:https";
import net from "node:net";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_BYTES_PER_TOKEN, DEFAULT_VIEW_MAX_TOKENS } from "../src/session-context/view.js";
import { replayClaudeCodeSession } from "./helpers/claude-code-replay.js";
import {
  EXPECTED_PROMPT_1_TEXT,
  fixtureBytes,
  independentSha256,
} from "./helpers/claude-code-replay-test-fixtures.js";

describe("tests/session-context-replay.test.ts", () => {
  it("t2: at a prompt where nothing changed outside, 0 bytes would be injected", async () => {
    const run = await replayClaudeCodeSession(fixtureBytes());
    const prompt2Step = run.steps.find((s) => s.sourceLine === 89);
    expect(prompt2Step).toBeDefined();
    expect(prompt2Step!.envelope.contextRequest?.held).toBeDefined();
    expect(prompt2Step!.receipt.contextDelivery).toBeDefined();
    expect(prompt2Step!.receipt.contextDelivery?.mode).toBe("diff");
    expect(prompt2Step!.receipt.contextDelivery?.byteLength).toBe(0);
    expect(prompt2Step!.receipt.contextDelivery?.items).toEqual([]);
    expect(prompt2Step!.receipt.readySlices).toEqual([]);
    expect(Object.hasOwn(prompt2Step!.receipt, "readySlicePayloads")).toBe(false);
    expect(prompt2Step!.injectedBytes).toBe(0);
  });

  it("t2-control: when an outside decision arrives between prompts, diff delivery injects > 0 bytes", async () => {
    const outsideDecision = "Outside review landed: enforce bounded retry backoff before merging.";
    const run = await replayClaudeCodeSession(fixtureBytes(), {
      decisionsBeforeSourceLine: { 89: [outsideDecision] },
    });
    const prompt2Step = run.steps.find((s) => s.sourceLine === 89);
    expect(prompt2Step).toBeDefined();
    expect(prompt2Step!.envelope.contextRequest?.held).toBeDefined();
    const delivery = prompt2Step!.receipt.contextDelivery;
    expect(delivery).toBeDefined();
    expect(delivery!.mode).toBe("diff");
    expect(delivery!.items.length).toBeGreaterThan(0);
    expect(prompt2Step!.receipt.readySlices).toContain("memory");
    const memoryPayload = prompt2Step!.receipt.readySlicePayloads?.memory ?? "";
    expect(memoryPayload).toContain(independentSha256(outsideDecision));
    expect(delivery!.byteLength).toBeGreaterThan(0);
    expect(delivery!.byteLength).toBe(Buffer.byteLength(memoryPayload, "utf8"));
    expect(prompt2Step!.injectedBytes).toBe(delivery!.byteLength);
  });

  it("t3: at the compaction boundary reset compaction gives the full view, with the same sessionPseudoId", async () => {
    const run = await replayClaudeCodeSession(fixtureBytes());
    const compactStep = run.steps.find((s) => s.sourceLine === 68);
    expect(compactStep).toBeDefined();

    // Exact same sessionPseudoId across every recorded step before, at, and after compaction.
    const uniqueSessionPseudoIds = new Set(run.steps.map((s) => s.envelope.sessionPseudoId));
    expect(uniqueSessionPseudoIds.size).toBe(1);
    expect(compactStep!.envelope.sessionPseudoId).toMatch(/^sess_pseudo:[0-9a-f]{32}$/);
    expect(compactStep!.envelope.sessionPseudoId).toBe(run.sessionPseudoId);

    // Compaction boundary sends reset: "compaction" and receives mode: "full".
    expect(compactStep!.envelope.payload.kind).toBe("context_saturation");
    expect(compactStep!.envelope.contextRequest).toEqual({
      reset: "compaction",
      hostSignal: "compact_boundary:manual",
    });
    const delivery = compactStep!.receipt.contextDelivery;
    expect(delivery).toBeDefined();
    expect(delivery!.mode).toBe("full");
    expect(delivery!.watermark.queryVersion).toBe(2);
    expect(compactStep!.receipt.readySlices).toEqual(["track"]);
    const trackPayload = compactStep!.receipt.readySlicePayloads?.track ?? "";
    expect(trackPayload).toContain(EXPECTED_PROMPT_1_TEXT);
    expect(delivery!.byteLength).toBe(Buffer.byteLength(trackPayload, "utf8"));
    expect(compactStep!.injectedBytes).toBe(delivery!.byteLength);
    expect(delivery!.byteLength).toBeGreaterThan(Buffer.byteLength(EXPECTED_PROMPT_1_TEXT, "utf8"));
    expect(Math.ceil(delivery!.byteLength / DEFAULT_BYTES_PER_TOKEN)).toBeLessThanOrEqual(
      DEFAULT_VIEW_MAX_TOKENS,
    );

    // Check 1 with an additional noted decision in scope: both pinned request and decision survive compaction.
    const decisionText = "Keep retry.test.js failing until MAX_ATTEMPTS=5 review finishes.";
    const withDecision = await replayClaudeCodeSession(fixtureBytes(), {
      decisions: [decisionText],
    });
    const compactWithDec = withDecision.steps.find((s) => s.sourceLine === 68)!;
    expect(compactWithDec.receipt.contextDelivery?.mode).toBe("full");
    expect(compactWithDec.receipt.readySlicePayloads?.track).toContain(EXPECTED_PROMPT_1_TEXT);
    expect(compactWithDec.receipt.readySlicePayloads?.memory).toContain(decisionText);
  });

  it("t4: the run makes no model call", async () => {
    const origFetch = globalThis.fetch;
    const origHttpRequest = http.request;
    const origHttpGet = http.get;
    const origHttpsRequest = https.request;
    const origHttpsGet = https.get;
    const origNetConnect = net.connect;
    const origNetCreateConnection = net.createConnection;

    const run = await replayClaudeCodeSession(fixtureBytes(), {
      spyOn: (target, method) => vi.spyOn(target, method),
    });

    expect(run.modelCalls).toBe(0);
    for (const step of run.steps) {
      expect(Object.hasOwn(step.receipt.contextDelivery ?? {}, "annotatedThroughOrdinal")).toBe(false);
    }
    expect(globalThis.fetch).toBe(origFetch);
    expect(http.request).toBe(origHttpRequest);
    expect(http.get).toBe(origHttpGet);
    expect(https.request).toBe(origHttpsRequest);
    expect(https.get).toBe(origHttpsGet);
    expect(net.connect).toBe(origNetConnect);
    expect(net.createConnection).toBe(origNetCreateConnection);
  });
});
