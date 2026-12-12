// L08b fixr1: the fake `@sentropic/llm-mesh` peer runtime modules behind the
// judge mesh tests. The real `src/scrap/mesh-host.ts` assembly runs over them —
// alias preflight, the owner-scope probe loop, the qualified anthropic pin,
// adapter assembly and the mesh text-JSON client — with no peer install, no
// network, no keyring and no credential. `modules` is only ever reached through
// `deps.loadMeshRuntime`, never through the default loader.
import type { ScrapMeshRuntimeModules } from "../src/scrap/mesh-host.js";

export interface MeshSeen {
  readonly prompts: string[];
  readonly systems: string[];
  readonly providers: string[];
  readonly planInputs: Record<string, unknown>[];
  readonly subjects: Record<string, unknown>[];
  /** Requests the claude-code transport client actually received (post seat projection). */
  readonly claudeRequests: Record<string, unknown>[];
}
export interface PeerFixture {
  readonly modules: ScrapMeshRuntimeModules;
  readonly adapterClients: Record<string, unknown>;
  readonly facade: { readonly createRoutePlanner: (runtime: unknown) => unknown };
}
export interface PeerOptions {
  /** Prompt substring a stub seat rejects; default the fixture's contradicted quote. */
  readonly rejectOn?: string;
  /** Rejecting providers only (gemini/openai/muse); default every stub seat. */
  readonly rejectIn?: readonly string[];
}

const PROFILES = [
  { providerId: "gemini", modelId: "model-a" },
  { providerId: "openai", modelId: "model-b" },
  { providerId: "muse", modelId: "model-c" },
  { providerId: "anthropic", modelId: "claude-opus-5-5" },
];
const providerOfModel = (model: string): string => PROFILES.find((p) => p.modelId === model)?.providerId ?? "gemini";
const deadStream = async (): Promise<never> => {
  throw new Error("stream not used");
};

/** One fixture peer runtime: every call recorded, nothing reaches a provider. */
export function peerFixture(seen: MeshSeen, over: PeerOptions = {}): PeerFixture {
  const rejectOn = over.rejectOn ?? "100 Rue B";
  const stubClient = (providerId: string) => ({
    generate: async (request: Record<string, unknown>) => {
      const messages = request.messages as { content?: unknown }[];
      const userText = String(messages[1]?.content ?? "");
      seen.prompts.push(userText);
      seen.systems.push(String(messages[0]?.content ?? ""));
      seen.providers.push(providerId);
      const rejects = over.rejectIn === undefined || over.rejectIn.includes(providerId);
      const text = rejects && userText.includes(rejectOn)
        ? JSON.stringify({ acceptable: false, reasonCode: "contradicted" })
        : JSON.stringify({ acceptable: true, reasonCode: "paraphrase-support" });
      return {
        id: "stub-resp", providerId, modelId: String(request.modelId ?? ""),
        message: { role: "assistant", content: [{ type: "text", text }] }, text,
        toolCalls: [], usage: { inputTokens: 10, outputTokens: 5 }, finishReason: "stop",
      };
    },
    stream: deadStream,
  });
  const adapterClients = { gemini: stubClient("gemini"), openai: stubClient("openai"), muse: stubClient("muse") };
  class RoutePlanError extends Error {
    override name = "RoutePlanError";
  }
  class StaticProviderRegistry {
    readonly adapters: unknown[];
    constructor(adapters: unknown[]) {
      this.adapters = adapters;
    }
  }
  const mesh = {
    modelProfiles: PROFILES,
    normalizeExactModelId: (id: string) => id,
    isRetiredRoutingModelId: () => false,
    isGatewayAliasOnlyClaudeModelId: () => false,
    CANONICAL_TARGET_ROUTE_MAPPINGS: {} as Record<string, unknown>,
    RoutePlanError,
    StaticProviderRegistry,
    createDefaultProviderAdapters: (clients?: Record<string, unknown>) =>
      clients === undefined ? [] : Object.entries(clients).map(([providerId, client]) => ({ provider: { providerId }, client })),
    createLlmMesh: (options: { registry: StaticProviderRegistry }) => ({
      generate: async (request: Record<string, unknown>) => {
        type Adapter = { provider: { providerId: string }; client: { generate: (r: Record<string, unknown>) => Promise<unknown> } };
        const adapter = (options.registry.adapters as Adapter[]).find((entry) => entry.provider.providerId === request.providerId);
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
    ClaudeCodeRuntimeClient: class {
      constructor(readonly options?: unknown) {}
      generate = async (request: Record<string, unknown>) => {
        seen.providers.push("claude-code");
        seen.claudeRequests.push(request);
        return stubClient("anthropic").generate(request);
      };
      stream = deadStream;
    },
  };
  const facade = {
    createRoutePlanner: (runtime: { generate: (req: Record<string, unknown>) => Promise<unknown> }) => ({
      plan: async (subject: Record<string, unknown>, input: Record<string, unknown>) => {
        seen.subjects.push(subject);
        seen.planInputs.push(input);
        const model = String(input.requestedModel ?? "");
        const overridden = input.targetCandidatesOverride as readonly { providerId: string }[] | undefined;
        return {
          planRef: "plan-stub", expiresAt: "2030-01-01T00:00:00.000Z", candidateRefs: ["c1"], policy: {},
          diagnostics: [{
            candidateRef: "c1", diagnosticAccountRef: "acct_stub", requestedModel: model,
            actualProviderId: overridden?.[0]?.providerId ?? providerOfModel(model), actualModelId: model,
            actualTransportProviderId: "fixture", reason: "alias", cacheContinuityRisk: false,
          }],
        };
      },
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
  const node = {
    EncryptedFileKeyring: class { async getSecret(): Promise<string | null> { return null; } },
    probeClaudeCodeCliCapabilities: async (): Promise<never> => {
      throw new Error("no claude cli in fixture");
    },
    createClaudeSeatAnthropicClient: (): never => {
      throw new Error("unused");
    },
  };
  const modules = { mesh, facade: { createLlmMeshFacade: () => facade }, node } as unknown as ScrapMeshRuntimeModules;
  return { modules, adapterClients, facade: facade as unknown as PeerFixture["facade"] };
}
