// L08b fixr1 (NOTE-D-L08 s2/s3; REVIEW-L08b B3/M1/M2): the production judge
// port over llm-mesh. One memoised resolution per seat backs preflight,
// availability and call (judge-mesh-resolve.ts): a seat resolves only when the
// maker map places it, it routes through the mesh, its alias preflights, the
// resolved provider equals the mapped family and identity.promptDigest matches
// the effective J-CITE prompt bytes. The alias is seat.identity.model verbatim
// (qualified anthropic: form and effort suffix included). Credentials stay with
// the model gateway: engram reads none and passes only an owner-scope reference.
// Call-time failures stay inside the closed outcome set; only preflight throws.
import { JUDGE_TIMEOUT_MARK, withJudgeTimeout } from "./judge-cite-cli-port.js";
import type { TextJsonGenerationInput } from "../llm-json-port.js";
import {
  buildJudgeCitePrompt, judgeCitePromptDigest, JUDGE_CITE_SYSTEM_PROMPT, JUDGE_VERDICT_SCHEMA, verdictOutcomeOfText,
} from "./judge-cite-prompt.js";
import { makerOfSeat } from "./maker-map.js";
import {
  resolveJudgeSeat, type MakerOfSeat, type ResolvedSeat,
} from "./judge-mesh-resolve.js";
import type { JudgeMeshDeps, LoadJudgeMeshRuntime } from "./judge-mesh-runtime.js";
import { loadJudgeMeshRuntime } from "./judge-mesh-runtime.js";
import type { ExecutionPort, SeatCallOutcome, SeatRequest } from "./judge-run-closed.js";
import type { JudgeSeat } from "./judge-types.js";

export { verdictOutcomeOfText };
export { JUDGE_MESH_OWNER_SCOPE_ENV } from "./judge-mesh-resolve.js";

const DEFAULT_TIMEOUT_MS = 600_000;

export interface JudgeMeshPortDeps {
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly meshDeps?: JudgeMeshDeps;
  readonly loadJudgeMeshRuntime?: LoadJudgeMeshRuntime;
  /** Fixture maker registry seam; production always uses the closed maker map. */
  readonly makerOfSeat?: MakerOfSeat;
  readonly timeoutMs?: number;
}
export interface JudgeMeshPort extends ExecutionPort {
  readonly preflight: (seats: readonly JudgeSeat[]) => Promise<void>;
}

/** Create the production llm-mesh ExecutionPort (memoised per-seat resolution). */
export function createJudgeMeshPort(deps: JudgeMeshPortDeps = {}): JudgeMeshPort {
  return createJudgeMeshTransport(deps, {
    digest: judgeCitePromptDigest(), schema: JUDGE_VERDICT_SCHEMA, systemPrompt: JUDGE_CITE_SYSTEM_PROMPT,
    prompt: buildJudgeCitePrompt, answer: verdictOutcomeOfText,
  });
}

type MeshRequest<P> = Omit<SeatRequest, "payload"> & { readonly payload: P };
export function createJudgeMeshTransport<P, A>(deps: JudgeMeshPortDeps, contract: {
  digest: string; schema: string; systemPrompt: string; prompt: (payload: P) => string; answer: (text: string) => A;
}) {
  const loadRuntime: LoadJudgeMeshRuntime = deps.loadJudgeMeshRuntime ?? loadJudgeMeshRuntime;
  const makerOf: MakerOfSeat = deps.makerOfSeat ?? makerOfSeat;
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const resolved = new Map<string, Promise<ResolvedSeat>>();
  const resolvedSeatOf = (seat: JudgeSeat): Promise<ResolvedSeat> => {
    const key = [seat.provider, seat.seatId, seat.identity.model, seat.identity.modelVersion ?? "", seat.identity.promptDigest].join("\0");
    const existing = resolved.get(key);
    if (existing !== undefined) {
      return existing;
    }
    const pending = resolveJudgeSeat(seat, { env: deps.env, meshDeps: deps.meshDeps, loadRuntime, makerOf }, contract.digest);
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
    availability: async (request: MeshRequest<P>): Promise<"available" | "unavailable"> => {
      try {
        await resolvedSeatOf(request.seat);
        return "available";
      } catch {
        return "unavailable";
      }
    },
    call: async (request: MeshRequest<P>): Promise<A | Extract<SeatCallOutcome, { kind: "failed" }>> => {
      let resolvedSeat: ResolvedSeat;
      try {
        resolvedSeat = await resolvedSeatOf(request.seat);
      } catch {
        return { kind: "failed", subCause: "transport_error" };
      }
      let captured: string | undefined;
      let resultText: unknown;
      try {
        const input: TextJsonGenerationInput = {
          schema: contract.schema,
          systemPrompt: contract.systemPrompt,
          prompt: contract.prompt(request.payload),
          maxOutputTokens: 1024,
          validateResponse: (text: string) => {
            captured = text;
          },
        };
        const result = await withJudgeTimeout(resolvedSeat.client.generateJson(input), timeoutMs);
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
      return contract.answer(text);
    },
  };
}

/** Preflight every trio seat before any write: coded refusal, zero judge calls. */
export async function preflightJudgeMeshSeats(seats: readonly JudgeSeat[], port: JudgeMeshPort): Promise<void> {
  await port.preflight(seats);
}
