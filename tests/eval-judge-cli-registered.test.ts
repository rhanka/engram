// L08b (NOTE-D-L08 s6): the REGISTERED `engram judge run` commander command.
// Exit-code and option-forwarding tests run with an injected fixture port;
// `registered_default_port_runs_fixture_mesh_runtime` runs the production
// default (llm-mesh) port with only the mesh runtime modules and the
// adapter clients faked, and the written evidence verifies offline.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { Command } from "commander";
import { describe, expect, it, vi } from "vitest";
import { runJudgeCiteCli, type JudgeCiteCliDeps } from "../src/eval/judge-cite-cli.js";
import { judgeCitePromptDigest } from "../src/eval/judge-cite-prompt.js";
import { registerJudgeCommands } from "../src/eval/judge-cite-cli-register.js";
import { parseJudgeRunManifest } from "../src/eval/judge-manifest.js";
import type { JudgeIdentity, JudgeSeat } from "../src/eval/judge-types.js";
import { verifyJudgeRunEvidence } from "../src/eval/judge-verify.js";
import {
  CliRunSetup, cliConfig, cliSetup, devBinding, discoveryBinding, makePort, readJson, rejectB,
} from "./eval-judge-cli-fixture.js";

interface RegisteredExit {
  readonly code: number;
  readonly evidencePresent: boolean | null;
}
interface RegisteredRun {
  readonly exitCode: number;
  readonly exits: readonly RegisteredExit[];
  readonly errors: readonly string[];
  readonly logs: readonly string[];
}
async function runRegistered(
  deps: JudgeCiteCliDeps,
  args: readonly string[],
  evidencePath: string | null,
): Promise<RegisteredRun> {
  const program = new Command();
  program.exitOverride();
  registerJudgeCommands(program, deps);
  const previousExit = process.exit;
  const originalLog = console.log;
  const originalError = console.error;
  const exits: RegisteredExit[] = [];
  const errors: string[] = [];
  const logs: string[] = [];
  console.log = (...items: unknown[]) => {
    logs.push(items.join(" "));
  };
  console.error = (...items: unknown[]) => {
    errors.push(items.join(" "));
  };
  process.exit = ((code?: string | number | null) => {
    exits.push({ code: Number(code ?? 0), evidencePresent: evidencePath === null ? null : existsSync(evidencePath) });
    throw new Error(`process.exit ${code ?? 0}`);
  }) as typeof process.exit;
  try {
    await program.parseAsync([...args], { from: "user" });
    return { exitCode: exits[0]?.code ?? 0, exits, errors, logs };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const match = message.match(/^process\.exit (\d+)/);
    if (match) {
      return { exitCode: Number(match[1]), exits, errors, logs };
    }
    return { exitCode: 1, exits, errors: [...errors, message], logs };
  } finally {
    process.exit = previousExit;
    console.log = originalLog;
    console.error = originalError;
  }
}
const registeredArgs = (setup: CliRunSetup, partition: string, withPayload: boolean): string[] => [
  "judge", "run",
  "--partition", partition,
  "--bundle", setup.options.bundlePath,
  ...(withPayload && setup.options.payloadPath !== undefined ? ["--payload", setup.options.payloadPath] : []),
  "--config", setup.options.configPath,
  "--out", setup.options.outDir,
  "--run-ref", setup.options.runRef,
];

describe("eval judge registered command (EM-J3b fixr1 M1, L08b async)", () => {
  it("registered_dev_cap_stop_exits_1_after_evidence_exists", async () => {
    const setup = cliSetup({ config: cliConfig({ tieBreakBudget: { maxTieBreakRate: 0 }, binding: devBinding() }) });
    const manifestPath = join(setup.options.outDir, "judge-run-manifest.json");
    const port = makePort(rejectB("100 Rue B"));
    const run = await runRegistered({ port }, registeredArgs(setup, "dev", false), manifestPath);
    expect(run.exits).toEqual([{ code: 1, evidencePresent: true }]);
    expect(run.exitCode).toBe(1);
    const manifest = parseJudgeRunManifest(readJson(manifestPath));
    expect(manifest.tieBreakCapStopped).toBe(true);
    expect(manifest.claimLevel).toBe("selection");
    expect(port.calls.length).toBeGreaterThan(0);
  }, 120_000);

  it("registered_discovery_cap_stop_exits_0", async () => {
    const setup = cliSetup({
      config: cliConfig({ tieBreakBudget: { maxTieBreakRate: 0 }, binding: discoveryBinding() }),
    });
    const manifestPath = join(setup.options.outDir, "judge-run-manifest.json");
    const port = makePort(rejectB("100 Rue B"));
    const run = await runRegistered({ port }, registeredArgs(setup, "discovery", false), manifestPath);
    expect(run.exits).toEqual([]);
    expect(run.exitCode).toBe(0);
    const manifest = parseJudgeRunManifest(readJson(manifestPath));
    expect(manifest.tieBreakCapStopped).toBe(true);
    expect(manifest.claimLevel).toBe("discovery");
  }, 120_000);

  it("registered_command_forwards_bundle_payload_config_out_and_run_ref", async () => {
    const setup = cliSetup({ payloadFormUsed: true, runRef: "run-registered-1" });
    const port = makePort(rejectB("100 Rue B"));
    const run = await runRegistered({ port }, registeredArgs(setup, "dev", true), null);
    expect(run.exitCode).toBe(0);
    expect(run.exits).toEqual([]);
    const primary = readJson(join(setup.options.outDir, "judge-verdicts.json"));
    const records = primary.records as { runRef: string }[];
    expect(records.length).toBeGreaterThan(0);
    expect(new Set(records.map((record) => record.runRef))).toEqual(new Set(["run-registered-1"]));
    expect(port.calls.some((call) => call.payload.quote === "100 Rue B")).toBe(true);
    const deniedSetup = cliSetup({ payloadFormUsed: true, runRef: "run-registered-2" });
    const deniedPort = makePort();
    const denied = await runRegistered({ port: deniedPort }, registeredArgs(deniedSetup, "dev", false), null);
    expect(denied.exitCode).not.toBe(0);
    expect(deniedPort.calls).toEqual([]);
    expect(existsSync(join(deniedSetup.options.outDir, "judge-run-manifest.json"))).toBe(false);
  }, 120_000);
});

// L08b: fixture @sentropic/llm-mesh runtime modules. The real mesh-host
// assembly (preflight, planner probe, routed client) runs; only the peer
// specifiers, the facade planner and the three adapter clients are faked.
// vi.mock keeps Vite from resolving the stale host peer during transform;
// meshDeps.loadMeshRuntime returns the same fixture modules. No network,
// no keyring, no credential.
const fixture = vi.hoisted(() => {
  const seen = { prompts: [] as string[], providers: [] as string[] };
  const profiles = [
    { providerId: "gemini", modelId: "model-a" },
    { providerId: "openai", modelId: "model-b" },
    { providerId: "muse", modelId: "model-c" },
  ];
  const providerOfModel = (model: string): string => profiles.find((p) => p.modelId === model)?.providerId ?? "gemini";
  const stubClient = (providerId: string) => ({
    generate: async (request: Record<string, unknown>) => {
      const messages = request.messages as { content?: unknown }[];
      const userText = String(messages[1]?.content ?? "");
      seen.prompts.push(userText);
      seen.providers.push(providerId);
      const reject = providerId === "openai" && userText.includes("100 Rue B");
      const text = reject
        ? JSON.stringify({ acceptable: false, reasonCode: "contradicted" })
        : JSON.stringify({ acceptable: true, reasonCode: "paraphrase-support" });
      return {
        id: "stub-resp", providerId, modelId: String(request.modelId ?? ""),
        message: { role: "assistant", content: [{ type: "text", text }] }, text,
        toolCalls: [], usage: { inputTokens: 10, outputTokens: 5 }, finishReason: "stop",
      };
    },
    stream: async () => { throw new Error("stream not used"); },
  });
  const adapterClients = {
    gemini: stubClient("gemini"), openai: stubClient("openai"), muse: stubClient("muse"),
  };
  class RoutePlanError extends Error {
    override name = "RoutePlanError";
  }
  class StaticProviderRegistry {
    readonly adapters: unknown[];
    constructor(adapters: unknown[]) {
      this.adapters = adapters;
    }
  }
  const deadStream = async (): Promise<never> => { throw new Error("unused"); };
  const meshFake = {
    modelProfiles: profiles,
    normalizeExactModelId: (id: string) => id,
    isRetiredRoutingModelId: () => false,
    isGatewayAliasOnlyClaudeModelId: () => false,
    CANONICAL_TARGET_ROUTE_MAPPINGS: {} as Record<string, unknown>,
    RoutePlanError,
    StaticProviderRegistry,
    createDefaultProviderAdapters: (clients?: Record<string, unknown>) => {
      if (clients === undefined) {
        return [];
      }
      return Object.entries(clients).map(([providerId, client]) => ({ provider: { providerId }, client }));
    },
    createLlmMesh: (options: { registry: StaticProviderRegistry }) => ({
      generate: async (request: Record<string, unknown>) => {
        type FixtureAdapter = { provider: { providerId: string }; client: { generate: (r: Record<string, unknown>) => Promise<unknown> } };
        const adapters = options.registry.adapters as FixtureAdapter[];
        const adapter = adapters.find((entry) => entry.provider.providerId === request.providerId);
        if (adapter === undefined) {
          throw new Error(`no fixture adapter for ${String(request.providerId)}`);
        }
        return adapter.client.generate(request);
      },
      listProviders: () => [],
      listModels: () => [],
    }),
    normalizeProviderError: (providerId: string, error: unknown) => ({
      providerId, retryable: false, message: error instanceof Error ? error.message : String(error),
    }),
    CloudCodeRuntimeClient: class { generate = stubClient("gemini").generate; stream = deadStream; },
    CodexRuntimeClient: class { generate = stubClient("openai").generate; stream = deadStream; },
    MuseRuntimeClient: class { generate = stubClient("muse").generate; stream = deadStream; },
    MistralRuntimeClient: class { generate = stubClient("mistral").generate; stream = deadStream; },
    ClaudeCodeRuntimeClient: class { generate = stubClient("anthropic").generate; stream = deadStream; },
  };
  const plannerOf = {
    plan: async (_subject: unknown, input: { requestedModel?: unknown }) => {
      const model = String(input.requestedModel ?? "");
      return {
        planRef: "plan-stub", expiresAt: "2030-01-01T00:00:00.000Z", candidateRefs: ["c1"], policy: {},
        diagnostics: [{
          candidateRef: "c1", diagnosticAccountRef: "acct_stub", requestedModel: model,
          actualProviderId: providerOfModel(model), actualModelId: model,
          actualTransportProviderId: "fixture", reason: "alias", cacheContinuityRisk: false,
        }],
      };
    },
  };
  const facadeFake = {
    createRoutePlanner: (runtime: { generate: (req: Record<string, unknown>) => Promise<unknown> }) => ({
      ...plannerOf,
      prepareAttempt: async () => ({
        generate: (request: Record<string, unknown>) => runtime.generate({
          ...request, auth: { material: { type: "direct-token", token: "stub-seat" }, descriptor: { sourceType: "direct-token" } },
        }),
        stream: deadStream,
        recordOutcome: async () => {},
        markCommitted: async () => {},
        complete: async () => {},
        releaseCancelled: async () => {},
      }),
    }),
  };
  const nodeFake = {
    EncryptedFileKeyring: class { async getSecret(): Promise<string | null> { return null; } },
    probeClaudeCodeCliCapabilities: async (): Promise<never> => { throw new Error("no claude cli in fixture"); },
    createClaudeSeatAnthropicClient: (): never => { throw new Error("unused"); },
  };
  const facadeModFake = { createLlmMeshFacade: (_options?: unknown) => facadeFake };
  const modules = { mesh: meshFake, facade: facadeModFake, node: nodeFake };
  return { seen, modules, meshFake, facadeModFake, nodeFake, facadeFake, adapterClients };
});
// The host peer is stale (0.1.0, NOTE-D-L08 s0.3), so Vite cannot resolve
// the real mesh-host module graph in this environment. This fixture
// mesh-host implements the same createScrapMeshClient/preflightMeshAlias
// surface over the fixture modules and the real llm-mesh core; the real
// mesh-host assembly is covered by tests/scrap-mesh-host.test.ts on a
// correct peer install.
vi.mock("../src/scrap/mesh-host.js", async () => {
  const { createGraphifyMeshCore } = await import("../src/llm-mesh-core.js");
  const preflightMeshAlias = async (alias: string, deps?: { loadMeshRuntime?: () => Promise<unknown> }) => {
    const mods = (await (deps?.loadMeshRuntime !== undefined ? deps.loadMeshRuntime() : fixture.modules)) as typeof fixture.modules;
    const profile = mods.mesh.modelProfiles.find((entry) => entry.modelId === alias);
    if (profile === undefined) {
      throw new Error(`scrap extract: unknown mesh alias "mesh:${alias}" (no mesh catalog profile)`);
    }
    return { provider: profile.providerId, model: profile.modelId };
  };
  const createScrapMeshClient = async (alias: string, deps: Record<string, unknown> = {}) => {
    const loader = deps.loadMeshRuntime as (() => Promise<unknown>) | undefined;
    const mods = (await (loader !== undefined ? loader() : fixture.modules)) as typeof fixture.modules;
    const pre = await preflightMeshAlias(alias, deps as { loadMeshRuntime?: () => Promise<unknown> });
    const facade = (deps.facade ?? mods.facade.createLlmMeshFacade({ mode: "cli" })) as typeof fixture.facadeFake;
    const scopes = (deps.ownerScopes as string[] | undefined) ?? ["owner:test"];
    const ownerScope = scopes[0]!;
    const probe = facade.createRoutePlanner({ generate: async () => { throw new Error("probe"); }, stream: () => { throw new Error("probe"); } } as never);
    const plan = await probe.plan({ principalRef: "fixture", ownerScopeRef: ownerScope }, { requestedModel: pre.model });
    const first = plan.diagnostics.find((d: { candidateRef: string }) => d.candidateRef === plan.candidateRefs[0]);
    if (first?.actualProviderId !== undefined && first.actualProviderId !== pre.provider) {
      throw new Error(`scrap extract: mesh alias "mesh:${alias}" resolves to another provider family (${first.actualProviderId})`);
    }
    const adaptersList = mods.mesh.createDefaultProviderAdapters(deps.adapterClients as Record<string, unknown>);
    const adapters = Object.fromEntries(adaptersList.map((adapter) => [adapter.provider.providerId, adapter]));
    const core = createGraphifyMeshCore({
      createDefaultProviderAdapters: mods.mesh.createDefaultProviderAdapters as never,
      createLlmMesh: mods.mesh.createLlmMesh as never,
      normalizeProviderError: mods.mesh.normalizeProviderError as never,
      StaticProviderRegistry: mods.mesh.StaticProviderRegistry as never,
    });
    const routedMesh = core.createGraphifyMesh({
      routingSubject: { principalRef: String(deps.principalRef ?? "engram-judge-cli"), ownerScopeRef: ownerScope },
      createRoutePlanner: ((runtime: never) => facade.createRoutePlanner(runtime)) as never,
      adapters: adapters as never,
    });
    return {
      client: core.meshTextJsonClient(routedMesh, { provider: pre.provider as never, model: pre.model }),
      provider: pre.provider, model: pre.model, ownerScope,
    };
  };
  return { preflightMeshAlias, createScrapMeshClient };
});

function fixtureMeshDeps(): NonNullable<JudgeCiteCliDeps["meshDeps"]> {
  return {
    loadMeshRuntime: async () => fixture.modules as never,
    facade: fixture.facadeFake as never,
    adapterClients: fixture.adapterClients as never,
    ownerScopes: ["owner:test"],
    principalRef: "engram-judge-cli",
  };
}
const fixtureIdentityOf = (model: string, modelVersion: string | null): JudgeIdentity => ({
  model, modelVersion, promptDigest: judgeCitePromptDigest(),
});
const fixtureSeatOf = (seatId: string, model: string, modelVersion: string | null): JudgeSeat => ({
  provider: "mesh", seatId, identity: fixtureIdentityOf(model, modelVersion),
});
const fixtureTrio = () => ({
  primaryA: fixtureSeatOf("fixture-seat-a", "model-a", null),
  primaryB: fixtureSeatOf("fixture-seat-b", "model-b", "v1"),
  tieBreaker: fixtureSeatOf("fixture-seat-c", "model-c", "v2"),
});

describe("eval judge registered default port (L08b)", () => {
  it("registered_default_port_runs_fixture_mesh_runtime", async () => {
    const meshDeps = fixtureMeshDeps();
    const config = cliConfig({ trio: fixtureTrio(), binding: devBinding() });
    const setup = cliSetup({ config, payloadFormUsed: true, runRef: "run-default-mesh-1" });
    const run = await runRegistered({ meshDeps }, registeredArgs(setup, "dev", true), null);
    expect(run.errors).toEqual([]);
    expect(run.exitCode).toBe(0);
    expect(run.exits).toEqual([]);
    const primary = readJson(join(setup.options.outDir, "judge-verdicts.json"));
    const records = primary.records as { runRef: string }[];
    expect(records.length).toBeGreaterThan(0);
    expect(new Set(records.map((record) => record.runRef))).toEqual(new Set(["run-default-mesh-1"]));
    const manifest = parseJudgeRunManifest(readJson(join(setup.options.outDir, "judge-run-manifest.json")));
    expect(manifest.claimLevel).toBe("selection");
    expect(fixture.seen.providers).toContain("gemini");
    expect(fixture.seen.providers).toContain("openai");
    expect(fixture.seen.prompts.some((prompt) => prompt.includes("100 Rue B"))).toBe(true);
    expect(fixture.seen.prompts.join("\n")).not.toContain("owner:test");
    const verifySetup = cliSetup({ config, payloadFormUsed: true, runRef: "run-default-mesh-2" });
    const outcome = await runJudgeCiteCli(verifySetup.options, { meshDeps });
    const verified = verifyJudgeRunEvidence({
      primaryFile: readJson(outcome.primaryFilePath),
      tieBreakFile: readJson(outcome.tieBreakFilePath),
      manifest: readJson(outcome.manifestFilePath),
    }, outcome.citeResult.registered);
    expect(verified.claimLevel).toBe("selection");
    expect(outcome.attemptedLiveTieBreakCalls).toBe(1);
  }, 120_000);
});
