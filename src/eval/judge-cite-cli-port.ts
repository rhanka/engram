// EM-J3b (SPEC s10): the env-credential probe port retained from the first
// slice. Credentials are env-only: availability for a direct provider seat
// reads that provider's credential env names at probe time and never logs a
// value. `call` fails closed with JUDGE_PORT_UNCONFIGURED instead of
// fabricating a verdict. The production default of `engram judge run` is
// the llm-mesh bridge port in judge-cite-cli-mesh-port.ts (fixr1 B1); this
// probe stays for direct-seat availability checks and host injection.
import { directProviderCredentialEnv, isDirectLlmProvider } from "../llm-execution.js";
import type { ExecutionPort } from "./judge-run-closed.js";

/** Coded refusal shared by the CLI ports: the error's message and `code` both name the refusal. */
export function failCli(code: string, message: string): never {
  const error = new Error(`eval-judge-cli: ${code}: ${message}`) as Error & { code: string };
  error.code = code;
  throw error;
}

/** Env-only availability probe; `call` stays fail-closed until a transport lands. */
export function createEnvCredentialPort(env: Readonly<Record<string, string | undefined>> = process.env): ExecutionPort {
  return {
    availability: (request) => {
      if (!isDirectLlmProvider(request.seat.provider)) {
        return "available";
      }
      const names = directProviderCredentialEnv(request.seat.provider);
      const present = names.some((name) => (env[name] ?? "").trim().length > 0);
      return present ? "available" : "unavailable";
    },
    call: () => failCli(
      "JUDGE_PORT_UNCONFIGURED",
      "no production judge transport is wired (source-gap); inject an ExecutionPort through JudgeCiteCliDeps",
    ),
  };
}
