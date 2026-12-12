// L08b fixr2 (REVIEW-L08b r2 M4): the qualified `anthropic:` seat form through
// the REAL `src/scrap/mesh-host.ts` assembly, end to end inside one registered
// `judge run`. The tie-breaker seat carries `anthropic:claude-opus-5-5-high`, so
// the run must (a) pin the anthropic/claude-code target on every plan input for
// that seat — the owner-scope probe and the routed execution alike — (b) build
// the claude runner once with the alias effort suffix, and (c) hand the
// claude-code transport exactly one projected request: bare seat model, no
// reasoning, no responseFormat, the J-CITE prompt in a single user message
// carrying the source excerpt. No peer install, no network, no credential.
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { JUDGE_CITE_SYSTEM_PROMPT, JUDGE_VERDICT_SCHEMA, judgeCitePromptDigest } from "../src/eval/judge-cite-prompt.js";
import { SCRAP_EXTRACT_SYSTEM_PROMPT } from "../src/llm-mesh-core.js";
import { parseJudgeRunManifest } from "../src/eval/judge-manifest.js";
import type { JudgeTrio } from "../src/eval/judge-trio.js";
import type { JudgeSeat } from "../src/eval/judge-types.js";
import { cliConfig, cliSetup, devBinding, readJson, registeredArgs, runRegisteredCommand } from "./eval-judge-cli-fixture.js";
import { fixtureMakerOf, fixtureMesh, fixtureTrio } from "./eval-judge-mesh-fixture.js";

const ALIAS = "anthropic:claude-opus-5-5-high";
const SEAT_MODEL = "claude-opus-5-5";
const TIE_BREAK_MAKER = "fixture-d";
const CLAUDE_SEAT: JudgeSeat = {
  provider: "mesh",
  seatId: "fixture-seat-claude",
  identity: { model: ALIAS, modelVersion: "5-5", promptDigest: judgeCitePromptDigest() },
};
const trioOf = (): JudgeTrio => ({ ...fixtureTrio(), tieBreaker: CLAUDE_SEAT });
const bindingOf = () => ({
  ...devBinding(),
  seatMakers: { primaryA: "fixture-a", primaryB: "fixture-b", tieBreaker: TIE_BREAK_MAKER },
});
const seatTarget = [{ providerId: "anthropic", transportProviderId: "claude-code", model: SEAT_MODEL, effort: "high" }];

describe("eval judge qualified anthropic seat over the real mesh assembly (L08b fixr2 M4)", () => {
  it("qualified_seat_pins_the_claude_code_target_and_projects_one_request", async () => {
    const mesh = fixtureMesh({ rejectIn: ["openai"] });
    const runnerOptions: { effort?: string }[] = [];
    const meshDeps = mesh.deps({
      probeClaudeCli: async () => ({ ok: true }) as never,
      createClaudeRunner: (opts) => {
        runnerOptions.push(opts);
        return {} as never;
      },
    });
    const setup = cliSetup({
      config: cliConfig({ trio: trioOf(), binding: bindingOf() }),
      payloadFormUsed: true,
      runRef: "run-mesh-claude-1",
    });
    const run = await runRegisteredCommand({ meshDeps, makerOfSeat: fixtureMakerOf }, registeredArgs(setup));
    expect(run.errors).toEqual([]);
    expect(run.exitCode).toBe(0);

    // Every plan input for the qualified seat carries the explicit owner-scoped
    // target (the probe in the host and the routed execution plan), and no other
    // seat's input carries one.
    const claudePlans = mesh.seen.planInputs.filter((input) => input.requestedModel === SEAT_MODEL);
    expect(claudePlans).toHaveLength(2);
    expect(claudePlans.map((input) => input.targetCandidatesOverride)).toEqual([seatTarget, seatTarget]);
    const otherPlans = mesh.seen.planInputs.filter((input) => input.requestedModel !== SEAT_MODEL);
    expect(otherPlans.length).toBeGreaterThan(0);
    expect(otherPlans.every((input) => input.targetCandidatesOverride === undefined)).toBe(true);

    // The claude runner is built once, with the alias effort suffix.
    expect(runnerOptions).toEqual([{ effort: "high" }]);

    // The transport that ran is the claude-code seat: exactly one claude-code call,
    // and the single recorded "anthropic" generation is that transport's own stub.
    expect(mesh.seen.providers.filter((provider) => provider === "claude-code")).toHaveLength(1);
    expect(mesh.seen.providers.filter((provider) => provider === "anthropic")).toHaveLength(1);

    // One projected request: the bare seat model, text only, one user message.
    expect(mesh.seen.claudeRequests).toHaveLength(1);
    const request = mesh.seen.claudeRequests[0]!;
    expect(request.providerId).toBe("anthropic");
    expect(request.modelId).toBe(SEAT_MODEL);
    expect(request.reasoning).toBeUndefined();
    expect(request.responseFormat).toBeUndefined();
    expect(request.maxOutputTokens).toBeUndefined();
    const messages = request.messages as { role: string; content: string }[];
    expect(messages).toHaveLength(1);
    expect(messages[0]!.role).toBe("user");
    expect(messages[0]!.content).toContain(JUDGE_CITE_SYSTEM_PROMPT);
    // fixr3 B2: the collapsed Claude projection carries the effective request — the judge system
    // slot, the schema framing, then the rendered user template — never the extraction prompt.
    expect(messages[0]!.content.startsWith(`${JUDGE_CITE_SYSTEM_PROMPT}\n\nSchema: ${JUDGE_VERDICT_SCHEMA}\n\n`)).toBe(true);
    expect(messages[0]!.content).not.toContain(SCRAP_EXTRACT_SYSTEM_PROMPT);
    expect(messages[0]!.content).not.toContain("{{");
    expect(messages[0]!.content).toContain("quote: 100 Rue B");
    expect(messages[0]!.content).toContain("source excerpt: Paragraphe amont sans rapport. 100 Rue B");

    // The tie-break was live and the claude seat is what resolved it.
    const manifest = parseJudgeRunManifest(readJson(join(setup.options.outDir, "judge-run-manifest.json")));
    expect(manifest.attemptedLiveTieBreakCalls).toBe(1);
  }, 120_000);
});
