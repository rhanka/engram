// L08b (NOTE-D-L08 s2/s3/s6): the production llm-mesh judge port over a
// fake judge mesh runtime only. No network, no credential, no child process:
// availability equals dispatch prerequisites, the alias is identity.model
// verbatim, promptDigest mismatches refuse, and call outcomes stay closed.
import { describe, expect, it } from "vitest";
import { buildJudgeCitePrompt, judgeCitePromptDigest } from "../src/eval/judge-cite-prompt.js";
import {
  createJudgeMeshPort, preflightJudgeMeshSeats, verdictOutcomeOfText, type JudgeMeshPortDeps,
} from "../src/eval/judge-mesh-port.js";
import type { JudgeMeshRuntime } from "../src/eval/judge-mesh-runtime.js";
import type { SeatRequest } from "../src/eval/judge-run.js";
import type { JudgeIdentity, JudgeSeat } from "../src/eval/judge-types.js";

const DIG = (c: string): string => c.repeat(64);
const SRC = DIG("a");
const PROMPT_DIGEST = judgeCitePromptDigest();
const identityOf = (model: string, promptDigest: string = PROMPT_DIGEST): JudgeIdentity => ({
  model, modelVersion: null, promptDigest,
});
const seatOf = (seatId: string, model: string, promptDigest?: string): JudgeSeat => ({
  provider: "mesh", seatId, identity: identityOf(model, promptDigest),
});
const requestOf = (seat: JudgeSeat, quote = "100 Rue B"): SeatRequest => ({
  seat,
  payload: {
    judgeType: "J-CITE",
    judge: seat.identity,
    value: quote,
    fieldPath: "office.street",
    quote,
    sourceSha256: SRC,
  },
  credential: null,
});

type ClientBehavior =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "throw" }
  | { readonly kind: "hang" };

interface FakeRuntime {
  readonly runtime: JudgeMeshRuntime;
  readonly preflightAliases: string[];
  readonly createAliases: string[];
  readonly generateInputs: Record<string, unknown>[];
  readonly createCount: () => number;
}

function fakeRuntime(options: {
  readonly providers?: Readonly<Record<string, string>>;
  readonly behavior?: ClientBehavior;
} = {}): FakeRuntime {
  const providers = options.providers ?? { "model-a": "gemini", "model-b": "openai", "model-c": "muse" };
  const behavior: ClientBehavior = options.behavior ?? {
    kind: "text", text: '{"acceptable":true,"reasonCode":"paraphrase-support"}',
  };
  const preflightAliases: string[] = [];
  const createAliases: string[] = [];
  const generateInputs: Record<string, unknown>[] = [];
  let creates = 0;
  const runtime: JudgeMeshRuntime = {
    preflightMeshAlias: async (alias: string) => {
      preflightAliases.push(alias);
      const provider = providers[alias];
      if (provider === undefined) {
        throw new Error(`scrap extract: unknown mesh alias "mesh:${alias}" (no mesh catalog profile)`);
      }
      return { provider: provider as never, model: alias };
    },
    createScrapMeshClient: async (alias: string) => {
      createAliases.push(alias);
      creates++;
      const provider = providers[alias] ?? "gemini";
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
        provider: provider as never,
        model: alias,
        ownerScope: "owner:test",
      };
    },
  };
  return {
    runtime, preflightAliases, createAliases, generateInputs, createCount: () => creates,
  };
}

const depsOf = (fake: FakeRuntime, extra: Partial<JudgeMeshPortDeps> = {}): JudgeMeshPortDeps => ({
  loadJudgeMeshRuntime: async () => fake.runtime,
  meshDeps: { ownerScopes: ["owner:test"] },
  ...extra,
});
const codeOf = async (run: () => Promise<unknown>): Promise<string> => {
  try {
    await run();
  } catch (error) {
    const coded = error as { code?: unknown; message?: string };
    return `${String(coded.code ?? "")}|${coded.message ?? String(error)}`;
  }
  return "no-throw|";
};

describe("eval judge mesh port (L08b, NOTE-D-L08 s3)", () => {
  it("preflight_refuses_bad_seat_alias_peer_or_family", async () => {
    const badAlias = fakeRuntime();
    const badPort = createJudgeMeshPort(depsOf(badAlias));
    const badSeen = await codeOf(() => preflightJudgeMeshSeats([seatOf("fixture-seat-a", "model-unknown")], badPort));
    expect(badSeen.startsWith("JUDGE_MESH_ALIAS_INVALID|")).toBe(true);
    expect(badAlias.createCount()).toBe(0);
    expect(badAlias.generateInputs).toEqual([]);
    const peerPort = createJudgeMeshPort({
      loadJudgeMeshRuntime: async () => {
        throw new Error('scrap extract: "mesh:model-a" requires the optional peer package "@sentropic/llm-mesh" (not installed)');
      },
    });
    const peerSeen = await codeOf(() => preflightJudgeMeshSeats([seatOf("fixture-seat-a", "model-a")], peerPort));
    expect(peerSeen.startsWith("JUDGE_PORT_UNCONFIGURED|")).toBe(true);
    const familyFake = fakeRuntime();
    const familyPort = createJudgeMeshPort(depsOf(familyFake));
    const familySeen = await codeOf(() => preflightJudgeMeshSeats([seatOf("atlas-seat-1", "model-a")], familyPort));
    expect(familySeen.startsWith("JUDGE_SEAT_FAMILY_MISMATCH|")).toBe(true);
    expect(familyFake.createCount()).toBe(0);
    const directSeat: JudgeSeat = {
      provider: "anthropic", seatId: "seat-x", identity: identityOf("model-a"),
    };
    const directSeen = await codeOf(() => preflightJudgeMeshSeats([directSeat], familyPort));
    expect(directSeen.startsWith("JUDGE_SEAT_TRANSPORT_UNSUPPORTED|")).toBe(true);
    const digestPort = createJudgeMeshPort(depsOf(fakeRuntime()));
    const digestSeen = await codeOf(() => preflightJudgeMeshSeats(
      [seatOf("fixture-seat-a", "model-a", DIG("9"))], digestPort,
    ));
    expect(digestSeen.startsWith("JUDGE_PROMPT_DIGEST_MISMATCH|")).toBe(true);
  });

  it("availability_equals_dispatch_prerequisites", async () => {
    const fake = fakeRuntime();
    const port = createJudgeMeshPort(depsOf(fake));
    const good = seatOf("fixture-seat-a", "model-a");
    expect(await port.availability(requestOf(good))).toBe("available");
    expect(await port.availability(requestOf(seatOf("fixture-seat-b", "model-unknown")))).toBe("unavailable");
    const directSeat: JudgeSeat = {
      provider: "anthropic", seatId: "seat-x", identity: identityOf("model-a"),
    };
    expect(await port.availability(requestOf(directSeat))).toBe("unavailable");
    expect(await port.availability(requestOf(seatOf("fixture-seat-c", "model-b", DIG("9"))))).toBe("unavailable");
    expect(await port.availability(requestOf(seatOf("atlas-seat-1", "model-a")))).toBe("unavailable");
    const outcome = await port.call(requestOf(good));
    expect(outcome).toEqual({ kind: "verdict", acceptable: true, reasonCode: "paraphrase-support" });
    expect(await port.availability(requestOf(good))).toBe("available");
    expect(fake.createAliases).toEqual(["model-a"]);
    expect(fake.createCount()).toBe(1);
  });

  it("call_maps_closed_failures", async () => {
    const seat = seatOf("fixture-seat-a", "model-a");
    const abstaining = createJudgeMeshPort(depsOf(fakeRuntime({
      behavior: { kind: "text", text: '{"abstained":true}' },
    })));
    expect(await abstaining.call(requestOf(seat))).toEqual({ kind: "abstained" });
    const malformed = createJudgeMeshPort(depsOf(fakeRuntime({
      behavior: { kind: "text", text: "not json" },
    })));
    expect(await malformed.call(requestOf(seat))).toEqual({ kind: "failed", subCause: "malformed_output" });
    const throwing = createJudgeMeshPort(depsOf(fakeRuntime({ behavior: { kind: "throw" } })));
    expect(await throwing.call(requestOf(seat))).toEqual({ kind: "failed", subCause: "transport_error" });
    const hanging = createJudgeMeshPort(depsOf(
      fakeRuntime({ behavior: { kind: "hang" } }), { timeoutMs: 20 },
    ));
    expect(await hanging.call(requestOf(seat))).toEqual({ kind: "failed", subCause: "timeout" });
  });

  it("alias_is_identity_model_verbatim", async () => {
    const alias = "anthropic:claude-opus-5-5-high";
    const fake = fakeRuntime({ providers: { [alias]: "anthropic" } });
    const port = createJudgeMeshPort(depsOf(fake));
    const seat = seatOf("fixture-seat-a", alias);
    await preflightJudgeMeshSeats([seat], port);
    const outcome = await port.call(requestOf(seat));
    expect(outcome.kind).toBe("verdict");
    expect(fake.preflightAliases).toEqual([alias]);
    expect(fake.createAliases).toEqual([alias]);
    expect(fake.generateInputs).toHaveLength(1);
    const input = fake.generateInputs[0]!;
    expect(Object.keys(input).sort()).toEqual(["maxOutputTokens", "prompt", "schema", "validateResponse"]);
    const prompt = String(input.prompt);
    expect(prompt).toContain("100 Rue B");
    expect(prompt).toContain("office.street");
    expect(prompt).toContain(SRC);
    expect(prompt).toContain("source excerpt");
    expect(JSON.stringify(input)).not.toContain("credential");
    expect(JSON.stringify(input)).not.toContain("owner:test");
  });

  it("prompt_digest_binds_template_bytes", () => {
    const payload = requestOf(seatOf("fixture-seat-a", "model-a")).payload;
    expect(buildJudgeCitePrompt(payload)).toBe(buildJudgeCitePrompt({ ...payload }));
    expect(buildJudgeCitePrompt(payload)).toContain("value: 100 Rue B");
    expect(buildJudgeCitePrompt(payload)).toContain("quote: 100 Rue B");
    expect(judgeCitePromptDigest()).toMatch(/^[0-9a-f]{64}$/);
    expect(judgeCitePromptDigest()).not.toBe(DIG("9"));
  });

  it("verdict_text_parsing_is_closed", () => {
    expect(verdictOutcomeOfText('{"acceptable":true,"reasonCode":"verbatim-support"}')).toEqual(
      { kind: "verdict", acceptable: true, reasonCode: "verbatim-support" },
    );
    expect(verdictOutcomeOfText('```json\n{"acceptable":false,"reasonCode":"no-support"}\n```')).toEqual(
      { kind: "verdict", acceptable: false, reasonCode: "no-support" },
    );
    expect(verdictOutcomeOfText('{"acceptable":false}')).toEqual({ kind: "verdict", acceptable: false });
    expect(verdictOutcomeOfText('{"abstained":true}')).toEqual({ kind: "abstained" });
    const malformed = { kind: "failed", subCause: "malformed_output" };
    expect(verdictOutcomeOfText("not json")).toEqual(malformed);
    expect(verdictOutcomeOfText("")).toEqual(malformed);
    expect(verdictOutcomeOfText('{"acceptable":"yes"}')).toEqual(malformed);
    expect(verdictOutcomeOfText('{"acceptable":true,"reasonCode":"contradicted"}')).toEqual(malformed);
    expect(verdictOutcomeOfText('{"acceptable":true,"extra":1}')).toEqual(malformed);
    expect(verdictOutcomeOfText('{"abstained":true,"acceptable":true}')).toEqual(malformed);
    expect(verdictOutcomeOfText('["acceptable"]')).toEqual(malformed);
  });
});
