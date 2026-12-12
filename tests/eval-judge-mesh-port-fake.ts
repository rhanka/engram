// L08b fixr1: the fake judge mesh runtime harness of the port tests — a
// recording `JudgeMeshRuntime` (alias preflight, client creation, generate
// inputs, load count) behind `createJudgeMeshPort`, plus the coded-refusal
// reader. No peer install, no network, no credential.
import { judgeCitePromptDigest } from "../src/eval/judge-cite-prompt.js";
import { createJudgeMeshPort, preflightJudgeMeshSeats, type JudgeMeshPortDeps } from "../src/eval/judge-mesh-port.js";
import type { JudgeMeshRuntime } from "../src/eval/judge-mesh-runtime.js";
import type { SeatRequest } from "../src/eval/judge-run.js";
import type { JudgeIdentity, JudgeSeat } from "../src/eval/judge-types.js";
import { fixtureMakerOf } from "./eval-judge-mesh-fixture.js";

export const DIG = (c: string): string => c.repeat(64);
export const SRC = DIG("a");
export const PROMPT_DIGEST = judgeCitePromptDigest();
export const PEER_MISSING = "Cannot find package '@sentropic/llm-mesh'";
export const NO_SCOPE = 'scrap extract: no usable mesh seat for "mesh:model-a" (no owner scopes found; enroll a seat or set ENGRAM_MESH_OWNER_SCOPE)';
export const identityOf = (model: string, promptDigest: string = PROMPT_DIGEST): JudgeIdentity => ({ model, modelVersion: null, promptDigest });
export const seatOf = (seatId: string, model: string, promptDigest?: string): JudgeSeat => ({ provider: "mesh", seatId, identity: identityOf(model, promptDigest) });
export const requestOf = (seat: JudgeSeat): SeatRequest => ({
  seat,
  payload: {
    judgeType: "J-CITE",
    judge: seat.identity,
    value: "Brighton",
    fieldPath: "office.city",
    quote: "100 Rue B",
    sourceSha256: SRC,
    excerpt: "Le 100 Rue B se trouve a Brighton.",
  },
  credential: null,
});

export type ClientBehavior = { readonly kind: "text"; readonly text: string } | { readonly kind: "throw" } | { readonly kind: "hang" };
export interface FakeOptions {
  readonly providers?: Readonly<Record<string, string>>;
  readonly behavior?: ClientBehavior;
  readonly loadError?: Error;
  readonly preflightError?: Error;
  readonly createError?: Error;
}
export interface FakeRuntime {
  readonly runtime: JudgeMeshRuntime;
  readonly preflightAliases: string[];
  readonly createAliases: string[];
  readonly generateInputs: Record<string, unknown>[];
  readonly loads: () => number;
}
export function fakeRuntime(options: FakeOptions = {}): FakeRuntime {
  const providers = options.providers ?? { "model-a": "gemini", "model-b": "openai", "model-c": "muse" };
  const behavior: ClientBehavior = options.behavior ?? { kind: "text", text: '{"acceptable":true,"reasonCode":"paraphrase-support"}' };
  const preflightAliases: string[] = [];
  const createAliases: string[] = [];
  const generateInputs: Record<string, unknown>[] = [];
  const runtime: JudgeMeshRuntime = {
    preflightMeshAlias: async (alias: string) => {
      preflightAliases.push(alias);
      if (options.preflightError !== undefined) {
        throw options.preflightError;
      }
      const provider = providers[alias];
      if (provider === undefined) {
        throw new Error(`scrap extract: unknown mesh alias "mesh:${alias}" (no mesh catalog profile)`);
      }
      return { provider: provider as never, model: alias };
    },
    createScrapMeshClient: async (alias: string) => {
      createAliases.push(alias);
      if (options.createError !== undefined) {
        throw options.createError;
      }
      return {
        client: {
          generateJson: async (input: Record<string, unknown>) => {
            generateInputs.push(input);
            if (behavior.kind === "throw") {
              throw new Error("seat transport exploded");
            }
            if (behavior.kind === "hang") {
              return new Promise<never>(() => {});
            }
            const validate = input.validateResponse as ((text: string) => void) | undefined;
            validate?.(behavior.text);
            return { text: behavior.text };
          },
        } as never,
        provider: (providers[alias] ?? "gemini") as never,
        model: alias,
        ownerScope: "owner:test",
      };
    },
  };
  return { runtime, preflightAliases, createAliases, generateInputs, loads: () => preflightAliases.length };
}
export const depsOf = (fake: FakeRuntime, extra: Partial<JudgeMeshPortDeps> = {}): JudgeMeshPortDeps => ({
  loadJudgeMeshRuntime: async () => fake.runtime,
  meshDeps: { ownerScopes: ["owner:test"] },
  makerOfSeat: fixtureMakerOf,
  env: {},
  ...extra,
});
export const codeOf = async (run: () => Promise<unknown>): Promise<string> => {
  try {
    await run();
  } catch (error) {
    const coded = error as { code?: unknown; message?: string };
    return `${String(coded.code ?? "")}|${coded.message ?? String(error)}`;
  }
  return "no-throw|";
};
export const preflightOf = (seats: readonly JudgeSeat[], deps: JudgeMeshPortDeps): Promise<string> =>
  codeOf(() => preflightJudgeMeshSeats(seats, createJudgeMeshPort(deps)));
