/// <reference types="node" />

/**
 * Mesh-free core factory for graphify's routed LLM mesh bridge. Parameterised
 * on the four runtime primitives of `@sentropic/llm-mesh` and restricted to
 * type-only imports from that package so mesh-free bundles (such as the CLI)
 * can share the exact routing loop, adapter merge, fail-closed auth, error
 * classification, and text-JSON client without hoisting a static runtime import
 * of `@sentropic/llm-mesh`.
 */

import { randomUUID } from "node:crypto";

import type {
  AuthResolver,
  createDefaultProviderAdapters as CreateDefaultProviderAdaptersFn,
  createLlmMesh as CreateLlmMeshFn,
  GenerateRequest,
  ReasoningEffort,
  GenerateResponse,
  LlmMesh,
  LlmMeshHooks,
  NormalizedProviderError,
  normalizeProviderError as NormalizeProviderErrorFn,
  ProviderAdapter,
  ProviderId,
  RouteAttemptUsage,
  RouteFailureClassification,
  RoutePlan,
  RoutePlanInput,
  RoutePlanner,
  StaticProviderRegistry as StaticProviderRegistryCtor,
  VerifiedRoutingSubject,
} from "@sentropic/llm-mesh";

import type {
  TextJsonGenerationClient,
  TextJsonGenerationInput,
  TextJsonGenerationResult,
} from "./llm-json-port.js";
import {
  isSeatAcquisitionError,
  recordMeshErrorAttempts,
  type MeshAttemptCall,
} from "./llm-mesh-errors.js";

/** Runtime primitives of `@sentropic/llm-mesh` injected by the caller. */
export interface GraphifyMeshRuntimePrimitives {
  readonly createDefaultProviderAdapters: typeof CreateDefaultProviderAdaptersFn;
  readonly createLlmMesh: typeof CreateLlmMeshFn;
  readonly normalizeProviderError: typeof NormalizeProviderErrorFn;
  readonly StaticProviderRegistry: typeof StaticProviderRegistryCtor;
}

export interface CreateGraphifyMeshOptions {
  /** The non-secret authorization identity this mesh instance is bound to. */
  routingSubject: VerifiedRoutingSubject;
  /**
   * An opaque planner capability assembled by the host at its own account and
   * keyring boundary. Graphify never constructs that boundary itself.
   */
  createRoutePlanner: (
    runtime: Pick<LlmMesh, "generate" | "stream">,
  ) => RoutePlanner;
  hooks?: LlmMeshHooks;
  /**
   * Override or extend the default provider adapter set. Useful for tests
   * (inject a mock adapter) and for environments that already wrap the
   * provider SDKs themselves.
   */
  adapters?: Partial<Record<ProviderId, ProviderAdapter>>;
  /**
   * Resolve auth material for a given request. When omitted, the fail-closed
   * resolver below throws as soon as the runtime tries to resolve auth.
   */
  authResolver?: AuthResolver;
}

/** Consumer-owned validation that runs inside the route-attempt lifecycle. */
export type GraphifyMeshResponseValidator = (
  response: GenerateResponse,
) => void | Promise<void>;

/**
 * LlmMesh with an explicit deferred-completion path for schema-aware callers.
 * `generateValidated` does not credit an attempt until `validateResponse`
 * accepts its response. Graphify owns the attempt lifecycle; the consumer owns
 * the response schema and signals invalid content by throwing or rejecting.
 */
export interface GraphifyMesh extends LlmMesh {
  generateValidated(
    request: GenerateRequest,
    validateResponse: GraphifyMeshResponseValidator,
  ): Promise<GenerateResponse>;
}

/**
 * Default auth resolver that throws a clear error. The graphify host
 * MUST inject its own resolver (env-var lookup, secret manager,
 * Codex transport, etc.) when calling `createGraphifyMesh`. We do
 * not invent a "null" auth because llm-mesh requires AuthResolution
 * shape with material + descriptor — silently faking it would mask
 * misconfiguration.
 */
const requireAuthResolver: AuthResolver = (request) => {
  throw new Error(
    `Graphify mesh: no authResolver configured for provider '${request.providerId}'. ` +
    `Pass createGraphifyMesh({ authResolver }) before calling generate().`,
  );
};

const routeIntents = new Set<RoutePlanInput["intent"]>([
  "coding",
  "general",
  "reasoning",
  "fast",
]);

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}
const asPlainRecord = (v: unknown): Record<string, unknown> | undefined => { const r = asRecord(v), p = r ? Object.getPrototypeOf(r) : null; return r && (p === Object.prototype || p === null) ? r : undefined; };

function hasAbortShape(value: unknown, seen = new Set<unknown>()): boolean {
  if (!value || (typeof value !== "object" && typeof value !== "function")) return false;
  if (seen.has(value)) return false;
  seen.add(value);

  const record = value as Record<string, unknown>;
  if (record.name === "AbortError") return true;
  return hasAbortShape(record.cause, seen) || hasAbortShape(record.reason, seen);
}

/**
 * Map a normalized provider failure into the route planner's health taxonomy.
 *
 * Abort identity is checked first because llm-mesh normalization otherwise
 * gives an AbortError the same fields as an arbitrary unknown error. Unknown
 * and absent retry reasons both fail closed as a non-retryable invalid request:
 * without evidence of a provider/transport fault, graphify must not create a
 * fallback storm or penalize a broader provider health scope.
 */
function classifyRouteFailure(
  error: NormalizedProviderError,
  signal?: AbortSignal,
): RouteFailureClassification {
  const code = error.code?.toLowerCase();
  const statusCode = error.statusCode;

  // `cause` is the only thing that establishes the abort actually caused this
  // failure. An aborted signal merely says an abort happened around the same
  // time, so it decides nothing on its own: a provider 500 that lands just
  // before the caller gives up is still the provider's failure, and hiding it
  // as a cancellation would keep a genuinely unhealthy route looking healthy.
  // The signal therefore only breaks the tie for an error carrying no provider
  // evidence at all — the case normalization cannot distinguish from an abort.
  const carriesProviderEvidence = statusCode !== undefined || code !== undefined;
  if (hasAbortShape(error.cause) || (signal?.aborted && !carriesProviderEvidence)) {
    return {
      reason: "cancelled",
      retryable: false,
      healthScope: "route",
    };
  }

  if (
    error.retryReason === "network" ||
    code === "enotfound" ||
    code === "econnreset" ||
    code === "econnrefused" ||
    code === "fetch_error" ||
    code?.includes("network")
  ) {
    return {
      reason: "network-unavailable",
      retryable: true,
      healthScope: "transport",
    };
  }

  if (
    error.retryReason === "server_error" ||
    error.retryReason === "overloaded" ||
    (typeof statusCode === "number" && statusCode >= 500 && statusCode <= 599)
  ) {
    return {
      reason: "provider-5xx",
      retryable: true,
      healthScope: "provider-model",
    };
  }

  if (
    error.retryReason === "timeout" ||
    statusCode === 408 ||
    code?.includes("timeout") ||
    code === "etimedout"
  ) {
    return {
      reason: "provider-5xx",
      retryable: true,
      healthScope: "provider-model",
    };
  }

  if (
    error.retryReason === "rate_limit" ||
    statusCode === 429 ||
    code?.includes("rate_limit")
  ) {
    return {
      reason: "rate-limited",
      retryable: true,
      ...(error.retryAfterMs !== undefined ? { retryAfterMs: error.retryAfterMs } : {}),
      healthScope: "account",
    };
  }

  const requiresReauth = Boolean(
    code?.includes("reauth") ||
    code?.includes("reenroll") ||
    code?.includes("re-enroll"),
  );
  if (requiresReauth) {
    return {
      reason: "reauth-required",
      retryable: false,
      healthScope: "account",
    };
  }

  if (
    statusCode === 401 ||
    statusCode === 403 ||
    code === "unauthorized" ||
    code === "forbidden" ||
    code === "invalid_api_key"
  ) {
    return {
      reason: "auth-failed",
      retryable: false,
      healthScope: "account",
    };
  }

  if (statusCode === 400 || code === "invalid_request") {
    return {
      reason: "invalid-request",
      retryable: false,
      healthScope: "route",
    };
  }

  return {
    reason: "invalid-request",
    retryable: false,
    healthScope: "route",
  };
}

function requestedModel(request: GenerateRequest): string {
  if (request.modelId) return request.modelId;
  if (request.model && typeof request.model === "object") return request.model.modelId;
  if (typeof request.model === "string") {
    const separator = request.model.indexOf(":");
    return separator >= 0 ? request.model.slice(separator + 1) : request.model;
  }
  throw new Error(
    "Graphify mesh: a requested model is required. Pass request.modelId or request.model.",
  );
}

function routePlanInput(request: GenerateRequest): RoutePlanInput {
  const attributes = request.metadata?.attributes;
  const rawIntent = attributes?.intent;
  const rawAffinityKey = attributes?.affinityKey;
  const intent = typeof rawIntent === "string" && routeIntents.has(rawIntent as RoutePlanInput["intent"])
    ? rawIntent as RoutePlanInput["intent"]
    : undefined;
  const workspaceId = request.metadata?.workspaceId?.trim() || undefined;
  const affinityKey = typeof rawAffinityKey === "string" && rawAffinityKey.trim()
    ? rawAffinityKey.trim()
    : undefined;

  return {
    requestedModel: requestedModel(request),
    ...(intent ? { intent } : {}),
    ...(workspaceId ? { workspaceId } : {}),
    ...(affinityKey ? { affinityKey } : {}),
  };
}

function requestProviderId(
  request: GenerateRequest,
  plan: RoutePlan,
  candidateRef: string,
): ProviderId {
  const planned = plan.diagnostics.find((diagnostic) => (
    diagnostic.candidateRef === candidateRef
  ))?.actualProviderId;
  if (planned) return planned as ProviderId;
  if (request.providerId) return request.providerId;
  if (request.model && typeof request.model === "object") return request.model.providerId;
  if (typeof request.model === "string") {
    const [providerId] = request.model.split(":", 1);
    if (providerId) return providerId as ProviderId;
  }

  // A conforming route plan always carries a diagnostic for each candidate.
  // This fallback is used only to give normalizeProviderError a namespace for a
  // malformed injected planner; it never influences routing or auth selection.
  return "local";
}

const routedRunner = new WeakMap<LlmMesh, (req: GenerateRequest, v: GraphifyMeshResponseValidator | undefined, onAttempt: (c: MeshAttemptCall) => void) => Promise<GenerateResponse>>();

function isNormalizedProviderError(error: unknown): error is NormalizedProviderError {
  const record = asRecord(error);
  return Boolean(
    record &&
    typeof record.providerId === "string" &&
    typeof record.message === "string" &&
    typeof record.retryable === "boolean",
  );
}

function routeAttemptUsage(response: GenerateResponse): RouteAttemptUsage | undefined {
  const { inputTokens, outputTokens } = response.usage ?? {};
  if (inputTokens === undefined || outputTokens === undefined) return undefined;
  return {
    inputTokens,
    outputTokens,
    estimated: false,
  };
}

class MeshResponseValidationFailure extends Error {
  readonly validationError: unknown;
  readonly usage: RouteAttemptUsage | undefined;

  constructor(validationError: unknown, usage: RouteAttemptUsage | undefined) {
    super("Graphify mesh response validation failed", { cause: validationError });
    this.name = "MeshResponseValidationFailure";
    this.validationError = validationError;
    this.usage = usage;
  }
}

class MeshRequestCancellation extends Error {
  readonly reason: unknown;

  constructor(reason: unknown) {
    super("Graphify mesh request was cancelled", { cause: reason });
    this.name = "MeshRequestCancellation";
    this.reason = reason;
  }
}

const invalidResponseClassification: RouteFailureClassification = {
  // llm-mesh 0.19 has no invalid-response reason. `invalid-request` with a
  // route-only scope records terminal failure without poisoning account,
  // transport, or provider-model health; retryable permits only the remaining
  // candidates in this already-bounded plan.
  reason: "invalid-request",
  retryable: true,
  healthScope: "route",
};

function abortReason(signal: AbortSignal): unknown {
  if (signal.reason !== undefined) return signal.reason;
  return Object.assign(new Error("The operation was aborted"), { name: "AbortError" });
}

export interface MeshTextJsonClientOptions {
  /**
   * The graphify-side LlmExecutionMode marker. Stored on the
   * generation result so consumers can tell mesh-mode apart from
   * direct/assistant/batch in the same audit pipeline.
   */
  mode?: "mesh";
  /**
   * Provider id the mesh routes to. REQUIRED — graphify embeds no default
   * provider: a silent "anthropic" fallback would misroute the request (wrong
   * keyring entry, wrong audit trail) and hide a caller misconfiguration. The
   * radar-side assembler that owns the keyring picks the provider; graphify only
   * carries it through.
   */
  provider: ProviderId;
  /**
   * Model id the mesh routes to. REQUIRED for the same reason as `provider`: an
   * empty modelId is a silent lie about which model actually ran.
   */
  model: string;
  /** Reasoning effort from the alias suffix (e.g. gemini-4-hydrogen-high), forwarded as-is. */
  effort?: ReasoningEffort;
}

function hasValidatedGenerate(mesh: LlmMesh): mesh is GraphifyMesh {
  return typeof (mesh as Partial<GraphifyMesh>).generateValidated === "function";
}

/** System message the mesh JSON client sends; shared with the browser transport. */
export const SCRAP_EXTRACT_SYSTEM_PROMPT =
  "You are Engram's JSON extraction backend. Return only valid JSON matching the requested schema."
  + " Do not include Markdown prose outside the JSON object.";

/** User message of a scrap seat request: the schema framing extract itself sends. */
export function scrapExtractUserMessage(schema: string, prompt: string): string {
  return [`Schema: ${schema}`, "", prompt].join("\n");
}

/** Single-input rendering of a scrap seat request for transports with one chat box (browser). */
export function scrapExtractBrowserMessage(schema: string, prompt: string): string {
  return [SCRAP_EXTRACT_SYSTEM_PROMPT, scrapExtractUserMessage(schema, prompt)].join("\n\n");
}

/**
 * Wraps an LlmMesh as a TextJsonGenerationClient so existing wiki
 * description generation code can call it without depending on
 * @sentropic/llm-mesh directly.
 *
 * The body builds a minimal GenerateRequest from the
 * TextJsonGenerationInput (system prompt + user prompt = the schema
 * description and prompt graphify already crafts). The mesh routes to
 * the configured provider/model and returns the JSON text in the
 * `outputPath` file when one is provided, mirroring the
 * direct-backend client behaviour so callers do not need a separate
 * code path.
 *
 * Calls without `input.validateResponse` can wrap any `LlmMesh`. Calls with a
 * validator require the `GraphifyMesh` returned by `createGraphifyMesh()`,
 * because only its `generateValidated()` capability runs validation before the
 * route attempt is completed. A plain mesh is rejected before `mesh.generate`
 * is called rather than validating an already-credited response.
 */
function meshTextJsonClient(
  mesh: LlmMesh,
  options: MeshTextJsonClientOptions,
): TextJsonGenerationClient {
  // Fail loud, never default: graphify must not invent a provider or model. A
  // silent "anthropic"/"" fallback would misroute to the wrong keyring entry and
  // lie in the audit trail about what actually ran. The radar-side assembler
  // that owns the keyring is the one that picks these.
  if (!options?.provider) {
    throw new Error(
      "meshTextJsonClient: an explicit provider is required — engram does not default to a provider. Pass { provider, model }.",
    );
  }
  if (!options.model) {
    throw new Error(
      "meshTextJsonClient: an explicit model is required — an empty modelId would misreport which model ran. Pass { provider, model }.",
    );
  }
  const provider = options.provider;
  const model = options.model;
  return {
    mode: "mesh",
    provider,
    model,
    async generateJson(input: TextJsonGenerationInput): Promise<TextJsonGenerationResult> {
      const request: GenerateRequest = {
        providerId: provider,
        modelId: model,
        messages: [
          { role: "system", content: input.systemPrompt ?? SCRAP_EXTRACT_SYSTEM_PROMPT },
          { role: "user", content: scrapExtractUserMessage(input.schema, input.prompt) },
        ],
        responseFormat: { type: "json-object" },
        ...(options.effort ? { reasoning: { effort: options.effort } } : {}),
        ...(input.maxOutputTokens !== undefined
          ? { maxOutputTokens: input.maxOutputTokens }
          : {}),
      };
      let response: GenerateResponse;
      if (input.validateResponse) {
        if (!hasValidatedGenerate(mesh)) {
          throw new Error(
            "meshTextJsonClient: input.validateResponse requires the GraphifyMesh returned by " +
            "createGraphifyMesh(), because its generateValidated() capability validates before " +
            "route completion.",
          );
        }
      }
      const attempts: MeshAttemptCall[] = [], run = routedRunner.get(mesh);
      const validate = input.validateResponse ? (generated: GenerateResponse) => input.validateResponse!(generated.text ?? "") : undefined;
      try {
        response = run ? await run(request, validate, (c) => attempts.push(c))
          : validate ? await (mesh as GraphifyMesh).generateValidated(request, validate)
          : await mesh.generate(request);
      } catch (err) {
        if (run && err && typeof err === "object") {
          recordMeshErrorAttempts(err, attempts);
          if (Object.isExtensible(err)) try { Object.defineProperty(err, "audit", { value: { ...asRecord((err as { audit?: unknown }).audit), mesh: true, attempts }, configurable: true, writable: true }); } catch { /* ignore */ }
        }
        throw err;
      }
      const text = response.text ?? "";
      // Mirror direct-backend behaviour: when an outputPath is provided,
      // graphify-side helpers expect the raw JSON written to disk so the
      // surrounding sidecar wrapper logic can read it back.
      if (input.outputPath) {
        const { writeFileSync } = await import("node:fs");
        const { dirname } = await import("node:path");
        const { mkdirSync } = await import("node:fs");
        mkdirSync(dirname(input.outputPath), { recursive: true });
        writeFileSync(input.outputPath, text, "utf-8");
      }
      const quota = asPlainRecord((response as { quota?: unknown }).quota) ?? asPlainRecord(response.providerMetadata?.quota);
      return {
        status: "completed",
        provider,
        mode: "mesh",
        model,
        ...(input.outputPath ? { outputPath: input.outputPath } : {}),
        audit: {
          mesh: true,
          // Routed actuals: the plan may resolve an effort-suffixed request
          // to its base model, so the response (not the request) says what
          // ran. Usage rides along so per-id rows can record it as tokens.
          providerId: response.providerId ?? provider,
          modelId: response.modelId ?? model,
          ...(attempts.length > 0 ? { attempts } : {}),
          ...(response.usage ? { usage: response.usage } : {}),
          ...(quota ? { quota } : {}),
        },
      };
    },
  };
}

export interface GraphifyMeshCore {
  /**
   * Map a normalized provider failure into the route planner's health taxonomy.
   */
  classifyRouteFailure: (
    error: NormalizedProviderError,
    signal?: AbortSignal,
  ) => RouteFailureClassification;
  /**
   * Build one routed mesh bound to exactly one routing subject. A consumer with N
   * subjects constructs N instances; graphify performs no hidden multiplexing.
   *
   * A standalone host can create a façade with `createLlmMeshFacade({ mode: "cli",
   * configResolver })`, then pass `createRoutePlanner: (runtime) =>
   * facade.createRoutePlanner(runtime)` together with the enrolled account's
   * `ownerScopeRef`. The host likewise supplies its auth resolver; graphify never
   * opens or locates the host's vault.
   */
  createGraphifyMesh: (options: CreateGraphifyMeshOptions) => GraphifyMesh;
  /**
   * Wraps an LlmMesh as a TextJsonGenerationClient so existing wiki
   * description generation code can call it without depending on
   * @sentropic/llm-mesh directly.
   */
  meshTextJsonClient: (
    mesh: LlmMesh,
    options: MeshTextJsonClientOptions,
  ) => TextJsonGenerationClient;
}

/**
 * Assemble the routed mesh bridge against caller-supplied `@sentropic/llm-mesh`
 * runtime primitives. Both `src/llm-mesh-bridge.ts` (static public entry) and
 * `src/scrap/mesh-host.ts` (lazy CLI host) call this single factory.
 */
export function createGraphifyMeshCore(
  primitives: GraphifyMeshRuntimePrimitives,
): GraphifyMeshCore {
  const {
    createDefaultProviderAdapters,
    createLlmMesh,
    normalizeProviderError,
    StaticProviderRegistry,
  } = primitives;

  function createGraphifyMesh(options: CreateGraphifyMeshOptions): GraphifyMesh {
    const defaultAdapters = createDefaultProviderAdapters();
    const overrides = options.adapters ?? {};
    // Replace any default adapter by its override match on providerId.
    const merged: ProviderAdapter[] = defaultAdapters.map((adapter) => {
      const override = overrides[adapter.provider.providerId];
      return override ?? adapter;
    });
    // Append overrides for providers that were not in the defaults set.
    for (const [providerId, adapter] of Object.entries(overrides)) {
      if (!adapter) continue;
      if (!merged.some((existing) => existing.provider.providerId === providerId)) {
        merged.push(adapter);
      }
    }
    const registry = new StaticProviderRegistry(merged);
    const runtime = createLlmMesh({
      registry,
      authResolver: options.authResolver ?? requireAuthResolver,
      ...(options.hooks ? { hooks: options.hooks } : {}),
    });
    const planner = options.createRoutePlanner(runtime);

    const generateRouted = async (
      request: GenerateRequest,
      validateResponse?: GraphifyMeshResponseValidator,
      onAttempt?: (call: MeshAttemptCall) => void,
    ): Promise<GenerateResponse> => {
      if (request.signal?.aborted) throw abortReason(request.signal);

      const plan = await planner.plan(
        options.routingSubject,
        routePlanInput(request),
      );
      const requestId = request.metadata?.correlationId?.trim() || randomUUID();

      for (const [attemptIndex, candidateRef] of plan.candidateRefs.entries()) {
        let attempt: Awaited<ReturnType<RoutePlanner["prepareAttempt"]>>;
        try {
          attempt = await planner.prepareAttempt(options.routingSubject, plan.planRef, candidateRef, requestId, attemptIndex);
        } catch (error) {
          if (isSeatAcquisitionError(error) && attemptIndex + 1 < plan.candidateRefs.length) continue;
          throw error;
        }

        if (request.signal?.aborted) {
          await attempt.releaseCancelled();
          throw abortReason(request.signal);
        }

        let completionStarted = false;
        try {
          const diag = plan.diagnostics.find((d) => d.candidateRef === candidateRef);
          const call: MeshAttemptCall = { providerId: diag?.actualProviderId || requestProviderId(request, plan, candidateRef), modelId: diag?.actualModelId || requestedModel(request) };
          onAttempt?.(call);
          const response = await attempt.generate(request);
          if (response.providerId) call.providerId = response.providerId;
          if (response.modelId) call.modelId = response.modelId;
          if (request.signal?.aborted) {
            throw new MeshRequestCancellation(abortReason(request.signal));
          }
          const usage = routeAttemptUsage(response);
          if (validateResponse) {
            try {
              await validateResponse(response);
            } catch (error) {
              if (request.signal?.aborted) {
                throw new MeshRequestCancellation(abortReason(request.signal));
              }
              throw new MeshResponseValidationFailure(error, usage);
            }
          }
          if (request.signal?.aborted) {
            throw new MeshRequestCancellation(abortReason(request.signal));
          }
          completionStarted = true;
          const completed = await attempt.complete(usage) as { quota?: unknown } | void;
          const completeQuota = asPlainRecord(completed?.quota);
          return completeQuota ? { ...response, providerMetadata: { ...response.providerMetadata, quota: completeQuota } } : response;
        } catch (error) {
          if (completionStarted) throw error;
          if (error instanceof MeshRequestCancellation) {
            await attempt.releaseCancelled();
            throw error.reason;
          }
          const validationFailure = error instanceof MeshResponseValidationFailure
            ? error
            : undefined;
          const classification = validationFailure
            ? invalidResponseClassification
            : classifyRouteFailure(
              isNormalizedProviderError(error)
                ? error
                : normalizeProviderError(
                  requestProviderId(request, plan, candidateRef),
                  error,
                ),
              request.signal,
            );

          if (classification.reason === "cancelled") {
            await attempt.releaseCancelled();
            throw request.signal?.aborted ? abortReason(request.signal) : error;
          } else if (validationFailure) {
            await attempt.recordOutcome(classification, validationFailure.usage);
          } else {
            await attempt.recordOutcome(classification);
          }

          const hasMoreCandidates = attemptIndex + 1 < plan.candidateRefs.length;
          if (!classification.retryable || !hasMoreCandidates) {
            throw validationFailure?.validationError ?? error;
          }
        }
      }

      throw new Error("Graphify mesh: route planner returned no candidates");
    };

    const mesh: GraphifyMesh = {
      listProviders: runtime.listProviders,
      listModels: runtime.listModels,
      generate: (request: GenerateRequest) => generateRouted(request),
      generateValidated: (request, validateResponse) => (
        generateRouted(request, validateResponse)
      ),
      async stream(): Promise<never> {
        throw new Error("Graphify mesh: routed streaming is not supported yet");
      },
    };
    routedRunner.set(mesh, generateRouted);
    return mesh;
  }

  return {
    classifyRouteFailure,
    createGraphifyMesh,
    meshTextJsonClient,
  };
}
