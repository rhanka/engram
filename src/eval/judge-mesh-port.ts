// L08b (NOTE-D-L08 s2/s3): the production judge port over llm-mesh. One
// memoised resolveSeat(seat) backs availability, call and the CLI preflight:
// provider must be mesh (direct seats refused), the peer must load,
// preflightMeshAlias must accept identity.model verbatim, the resolved
// provider must equal the maker-map family where the seat is mapped, and
// identity.promptDigest must match the built J-CITE template digest. The
// alias is seat.identity.model verbatim (qualified anthropic: form and
// effort suffix included). Credentials stay with the model gateway: engram
// reads none and passes only an owner-scope reference via meshDeps.
import { failCli, JUDGE_TIMEOUT_MARK, withJudgeTimeout } from "./judge-cite-cli-port.js";
import {
  buildJudgeCitePrompt, JUDGE_VERDICT_SCHEMA, judgeCitePromptDigest, verdictOutcomeOfText,
} from "./judge-cite-prompt.js";
import type { JudgeMeshDeps, JudgeMeshRuntime, LoadJudgeMeshRuntime } from "./judge-mesh-runtime.js";
import { isMeshPeerMissing, loadJudgeMeshRuntime } from "./judge-mesh-runtime.js";
import { makerOfSeat } from "./maker-map.js";
import type { ExecutionPort, SeatRequest } from "./judge-run-closed.js";
import type { JudgeSeat } from "./judge-types.js";

export { verdictOutcomeOfText };

/** Routing env name for the owner-scope reference (a routing ref, never a credential). */
export const JUDGE_MESH_OWNER_SCOPE_ENV = "ENGRAM_MESH_OWNER_SCOPE";
const DEFAULT_TIMEOUT_MS = 600_000;

export interface JudgeMeshPortDeps {
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly meshDeps?: JudgeMeshDeps;
  readonly loadJudgeMeshRuntime?: LoadJudgeMeshRuntime;
  readonly timeoutMs?: number;
}
export interface JudgeMeshPort extends ExecutionPort {
  readonly preflight: (seats: readonly JudgeSeat[]) => Promise<void>;
}
type ResolvedSeat = Awaited<ReturnType<JudgeMeshRuntime["createScrapMeshClient"]>>;
const causeOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Create the production llm-mesh ExecutionPort (memoised per-seat resolution). */
export function createJudgeMeshPort(deps: JudgeMeshPortDeps = {}): JudgeMeshPort {
  const loadRuntime: LoadJudgeMeshRuntime = deps.loadJudgeMeshRuntime ?? loadJudgeMeshRuntime;
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const resolved = new Map<string, Promise<ResolvedSeat>>();
  const effectiveMeshDeps = (): JudgeMeshDeps | undefined => {
    if (deps.meshDeps?.ownerScopes !== undefined || deps.env === undefined) {
      return deps.meshDeps;
    }
    const scope = (deps.env[JUDGE_MESH_OWNER_SCOPE_ENV] ?? "").trim();
    if (scope.length === 0) {
      return deps.meshDeps;
    }
    return { ...deps.meshDeps, ownerScopes: [scope] };
  };
  const failCreate = (error: unknown): never => {
    if (isMeshPeerMissing(error)) {
      failCli("JUDGE_PORT_UNCONFIGURED", `llm-mesh peer is not installed (${causeOf(error)})`);
    }
    const message = causeOf(error);
    if (/no owner scopes|no usable mesh seat/.test(message)) {
      failCli("JUDGE_PORT_UNCONFIGURED", `no usable mesh seat (set ${JUDGE_MESH_OWNER_SCOPE_ENV} or enroll a seat; ${message})`);
    }
    if (/provider family|cross-family|resolves to another/.test(message)) {
      failCli("JUDGE_SEAT_FAMILY_MISMATCH", message);
    }
    return failCli("JUDGE_MESH_ALIAS_INVALID", message);
  };
  const resolveSeat = async (seat: JudgeSeat): Promise<ResolvedSeat> => {
    if (seat.provider !== "mesh") {
      failCli("JUDGE_SEAT_TRANSPORT_UNSUPPORTED", `direct seat provider "${seat.provider}" is refused; judge seats route through the llm-mesh gateway`);
    }
    const alias = seat.identity.model;
    let runtime: JudgeMeshRuntime;
    try {
      runtime = await loadRuntime();
    } catch (error) {
      failCli("JUDGE_PORT_UNCONFIGURED", `llm-mesh judge runtime is not configured (${causeOf(error)})`);
    }
    let preflighted: Awaited<ReturnType<JudgeMeshRuntime["preflightMeshAlias"]>>;
    try {
      preflighted = await runtime.preflightMeshAlias(alias, deps.meshDeps);
    } catch (error) {
      if (isMeshPeerMissing(error)) {
        failCli("JUDGE_PORT_UNCONFIGURED", `llm-mesh peer is not installed (${causeOf(error)})`);
      }
      failCli("JUDGE_MESH_ALIAS_INVALID", causeOf(error));
    }
    const mapped = makerOfSeat(seat);
    if (mapped !== null && String(preflighted.provider) !== mapped.family) {
      failCli(
        "JUDGE_SEAT_FAMILY_MISMATCH",
        `seat ${seat.provider}/${seat.seatId} resolves to provider "${String(preflighted.provider)}"`
          + `, maker-map family is "${mapped.family}"`,
      );
    }
    if (judgeCitePromptDigest() !== seat.identity.promptDigest) {
      failCli("JUDGE_PROMPT_DIGEST_MISMATCH", `seat ${seat.provider}/${seat.seatId} promptDigest does not match the built J-CITE prompt template`);
    }
    try {
      return await runtime.createScrapMeshClient(alias, effectiveMeshDeps());
    } catch (error) {
      return failCreate(error);
    }
  };
  const resolvedSeatOf = (seat: JudgeSeat): Promise<ResolvedSeat> => {
    const key = [seat.provider, seat.seatId, seat.identity.model, seat.identity.modelVersion ?? "", seat.identity.promptDigest].join("\0");
    const existing = resolved.get(key);
    if (existing !== undefined) {
      return existing;
    }
    const pending = resolveSeat(seat);
    resolved.set(key, pending);
    return pending;
  };
  const preflight = async (seats: readonly JudgeSeat[]): Promise<void> => {
    for (const seat of seats) {
      await resolvedSeatOf(seat);
    }
  };
  return {
    preflight,
    availability: async (request: SeatRequest) => {
      try {
        await resolvedSeatOf(request.seat);
        return "available";
      } catch {
        return "unavailable";
      }
    },
    call: async (request: SeatRequest) => {
      const resolvedSeat = await resolvedSeatOf(request.seat);
      let captured: string | undefined;
      let resultText: unknown;
      try {
        const result = await withJudgeTimeout(resolvedSeat.client.generateJson({
          schema: JUDGE_VERDICT_SCHEMA,
          prompt: buildJudgeCitePrompt(request.payload),
          maxOutputTokens: 1024,
          validateResponse: (text: string) => {
            captured = text;
          },
        }), timeoutMs);
        resultText = result.text;
      } catch (error) {
        if (error === JUDGE_TIMEOUT_MARK) {
          return { kind: "failed", subCause: "timeout" };
        }
        return { kind: "failed", subCause: "transport_error" };
      }
      const text = captured ?? (typeof resultText === "string" ? resultText : undefined);
      if (text === undefined) {
        return { kind: "failed", subCause: "malformed_output" };
      }
      return verdictOutcomeOfText(text);
    },
  };
}

/** Preflight every trio seat before any write: coded refusal, zero judge calls. */
export async function preflightJudgeMeshSeats(seats: readonly JudgeSeat[], port: JudgeMeshPort): Promise<void> {
  await port.preflight(seats);
}
