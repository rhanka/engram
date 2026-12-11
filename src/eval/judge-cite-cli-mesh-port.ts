// EM-J3b fixr1 (B1): the production judge port of `engram judge run`, wired
// over the llm-mesh bridge (src/llm-mesh-bridge.ts). Seats arrive as the
// trio {provider, seatId, identity} from the run config (card/maker-map
// seats); a mesh seat routes by identity.model through the bridge, a direct
// seat still requires its env credential at probe time (env names only,
// values never logged). The bridge is resolved lazily: no static runtime
// import of @sentropic/llm-mesh reaches the CLI module graph, and the port
// fails closed with JUDGE_PORT_UNCONFIGURED only when the mesh is not
// configured (no owner scope in env, or no bridge entry resolvable). Tests
// inject a fake JudgeMeshClient; the default text transport is the
// child-process bridge in judge-cite-cli-mesh-child.ts. Model verdict text
// is parsed closed: anything malformed becomes a failed outcome, never a
// fabricated verdict.
import { directProviderCredentialEnv, isDirectLlmProvider } from "../llm-execution.js";
import {
  resolveDefaultBridgeUrl,
  spawnBridgeText,
  type JudgeBridgeTextRequest,
  type JudgeBridgeTextTransport,
} from "./judge-cite-cli-mesh-child.js";
import { JUDGE_VERDICT_SCHEMA, judgePromptText, verdictOutcomeOfText } from "./judge-cite-cli-mesh-verdict.js";
import { failCli } from "./judge-cite-cli-port.js";
import {
  dispatchOfOutcome,
  type ExecutionPort,
  type JudgePromptPayload,
  type SeatCallOutcome,
} from "./judge-run-closed.js";
import type { JudgeSeat } from "./judge-types.js";

export { verdictOutcomeOfText };
export type { JudgeBridgeTextRequest, JudgeBridgeTextTransport };

/** One verdict request at the mesh seam: seat plus verdict-blind payload, no credential. */
export interface JudgeMeshRequest {
  readonly seat: JudgeSeat;
  readonly payload: JudgePromptPayload;
}
/** The injectable mesh-client seam (fake in tests, bridge-backed in production). */
export interface JudgeMeshClient {
  readonly availability: (seat: JudgeSeat) => "available" | "unavailable";
  readonly judge: (request: JudgeMeshRequest) => SeatCallOutcome;
}
export interface JudgeProductionPortDeps {
  readonly env?: Readonly<Record<string, string | undefined>> | undefined;
  readonly meshClient?: JudgeMeshClient | undefined;
  readonly loadBridgeText?: JudgeBridgeTextTransport | undefined;
  readonly resolveBridgeUrl?: (() => string | null) | undefined;
}

/** Non-secret routing identity env names (values are routing refs, never credentials). */
export const JUDGE_MESH_OWNER_SCOPE_ENV = "ENGRAM_MESH_OWNER_SCOPE";
export const JUDGE_MESH_PRINCIPAL_ENV = "ENGRAM_JUDGE_MESH_PRINCIPAL_REF";
const DEFAULT_PRINCIPAL_REF = "engram-judge-cli";
const UNCONFIGURED_MESSAGE = "llm-mesh bridge is not configured for judge seats (set ENGRAM_MESH_OWNER_SCOPE)";

/** Adapt a mesh client to the synchronous ExecutionPort, validating outcomes closed. */
export function createMeshJudgePort(client: JudgeMeshClient): ExecutionPort {
  return {
    availability: (request) => client.availability(request.seat),
    call: (request) => {
      const outcome = client.judge({ seat: request.seat, payload: request.payload });
      dispatchOfOutcome(outcome);
      return outcome;
    },
  };
}

type JudgeEnv = Readonly<Record<string, string | undefined>>;

function directSeatAvailable(env: JudgeEnv, seat: JudgeSeat): "available" | "unavailable" {
  const provider = seat.provider;
  if (!isDirectLlmProvider(provider)) {
    return "available";
  }
  const names = directProviderCredentialEnv(provider);
  const present = names.some((name) => (env[name] ?? "").trim().length > 0);
  return present ? "available" : "unavailable";
}

function transportSubCauseOf(error: unknown): "timeout" | "transport_error" {
  const tagged = (error as { judgeSubCause?: unknown } | null)?.judgeSubCause;
  if (tagged === "timeout") {
    return "timeout";
  }
  return "transport_error";
}

/**
 * The production port: an injected mesh client wins; otherwise the bridge
 * resolves lazily on first probe or call and fails closed with
 * JUDGE_PORT_UNCONFIGURED only while the mesh stays unconfigured.
 */
export function createProductionJudgePort(deps: JudgeProductionPortDeps = {}): ExecutionPort {
  if (deps.meshClient !== undefined) {
    return createMeshJudgePort(deps.meshClient);
  }
  const env: JudgeEnv = deps.env ?? process.env;
  const resolveUrl = deps.resolveBridgeUrl ?? resolveDefaultBridgeUrl;
  const loadText: JudgeBridgeTextTransport = deps.loadBridgeText ?? spawnBridgeText;
  let bridgeUrl: string | null | undefined;
  const configuredBridgeUrl = (): string => {
    const ownerScope = (env[JUDGE_MESH_OWNER_SCOPE_ENV] ?? "").trim();
    if (ownerScope.length === 0) {
      failCli("JUDGE_PORT_UNCONFIGURED", UNCONFIGURED_MESSAGE);
    }
    if (bridgeUrl === undefined) {
      bridgeUrl = resolveUrl();
    }
    if (bridgeUrl === null) {
      failCli("JUDGE_PORT_UNCONFIGURED", UNCONFIGURED_MESSAGE);
    }
    return bridgeUrl;
  };
  const principalRefOf = (): string => {
    const principal = (env[JUDGE_MESH_PRINCIPAL_ENV] ?? "").trim();
    if (principal.length > 0) {
      return principal;
    }
    return DEFAULT_PRINCIPAL_REF;
  };
  return {
    availability: (request) => {
      const provider = request.seat.provider;
      if (isDirectLlmProvider(provider)) {
        return directSeatAvailable(env, request.seat);
      }
      configuredBridgeUrl();
      return "available";
    },
    call: (request) => {
      const seat = request.seat;
      const textRequest: JudgeBridgeTextRequest = {
        seat,
        provider: seat.provider,
        model: seat.identity.model,
        bridgeUrl: configuredBridgeUrl(),
        ownerScopeRef: (env[JUDGE_MESH_OWNER_SCOPE_ENV] ?? "").trim(),
        principalRef: principalRefOf(),
        schema: JUDGE_VERDICT_SCHEMA,
        prompt: judgePromptText(request.payload),
      };
      let text: string;
      try {
        text = loadText(textRequest);
      } catch (error) {
        return { kind: "failed", subCause: transportSubCauseOf(error) };
      }
      return verdictOutcomeOfText(text);
    },
  };
}
