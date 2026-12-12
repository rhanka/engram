// L08b fixr1 (REVIEW-L08b M2/M4): the REGISTERED `engram judge run` command over
// the REAL `src/scrap/mesh-host.ts` assembly. No mesh runtime is injected: the
// lazy default loader imports the host, which is handed the fixture runtime
// modules and adapter clients only. The written evidence is then verified
// offline against a registration view computed here from the test's own config
// and bundle input, never from the run's output.
import { join } from "node:path";
import { Command } from "commander";
import { describe, expect, it } from "vitest";
import { enumerateCiteJudgeUnits, readVerifiedCiteBundle } from "../src/eval/judge-bundle.js";
import { validateCiteBinding, type JudgeCiteBinding } from "../src/eval/judge-cite-binding.js";
import type { JudgeCiteCliDeps } from "../src/eval/judge-cite-cli.js";
import { registerJudgeCommands } from "../src/eval/judge-cite-cli-register.js";
import { eligibleUnitsOf, registeredOf } from "../src/eval/judge-cite-eligible.js";
import { sortedJudgePair } from "../src/eval/judge-cite-records.js";
import { parseJudgeRunManifest, type JudgeRunManifest } from "../src/eval/judge-manifest.js";
import { JUDGE_MESH_OWNER_SCOPE_ENV } from "../src/eval/judge-mesh-port.js";
import type { JudgeMeshDeps, JudgeMeshRuntime } from "../src/eval/judge-mesh-runtime.js";
import type { JudgeSeat } from "../src/eval/judge-types.js";
import { verifyJudgeRunEvidence } from "../src/eval/judge-verify.js";
import { makerMapDigest, makerMapVersion } from "../src/eval/maker-map.js";
import type { ScrapMeshClient, ScrapMeshResolved } from "../src/scrap/mesh-host.js";
import { cliConfig, cliSetup, devBinding, readJson, type CliRunSetup } from "./eval-judge-cli-fixture.js";
import { fixtureMakerOf, fixtureMesh, fixtureTrio } from "./eval-judge-mesh-fixture.js";

interface RegisteredRun {
  readonly exitCode: number;
  readonly exits: number[];
  readonly errors: string[];
  readonly logs: string[];
}
const runRegistered = (deps: JudgeCiteCliDeps, args: readonly string[]): Promise<RegisteredRun> => {
  const program = new Command();
  program.exitOverride();
  registerJudgeCommands(program, deps);
  const restore = { exit: process.exit, log: console.log, error: console.error };
  const exits: number[] = [];
  const errors: string[] = [];
  const logs: string[] = [];
  console.log = (...items: unknown[]) => void logs.push(items.join(" "));
  console.error = (...items: unknown[]) => void errors.push(items.join(" "));
  process.exit = ((code?: string | number | null) => {
    exits.push(Number(code ?? 0));
    throw new Error(`process.exit ${code ?? 0}`);
  }) as typeof process.exit;
  return program.parseAsync([...args], { from: "user" })
    .then(() => ({ exitCode: exits[0] ?? 0, exits, errors, logs }))
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      const match = /^process\.exit (\d+)$/.exec(message);
      return match === null
        ? { exitCode: 1, exits, errors: [...errors, message], logs }
        : { exitCode: Number(match[1]), exits, errors, logs };
    })
    .finally(() => {
      process.exit = restore.exit;
      console.log = restore.log;
      console.error = restore.error;
    });
};
const argsOf = (setup: CliRunSetup): string[] => [
  "judge", "run", "--partition", "dev", "--bundle", setup.options.bundlePath,
  ...(setup.options.payloadPath === undefined ? [] : ["--payload", setup.options.payloadPath]),
  "--config", setup.options.configPath, "--out", setup.options.outDir, "--run-ref", setup.options.runRef,
];
const TRIO = fixtureTrio();
const BINDING = { ...devBinding(), seatMakers: { primaryA: "fixture-a", primaryB: "fixture-b", tieBreaker: "fixture-c" } };
const configOf = () => cliConfig({ trio: TRIO, binding: BINDING });
const seatBindingOf = (seat: JudgeSeat, maker: string) => ({ provider: seat.provider, seatId: seat.seatId, maker, identity: seat.identity });

/** The verifier registration recomputed from this test's config and bundle input only. */
const independentViewOf = (setup: CliRunSetup) => {
  const binding: JudgeCiteBinding = validateCiteBinding(BINDING);
  const manifest = readJson(setup.options.bundlePath);
  const input = setup.options.payloadPath === undefined
    ? { manifest }
    : { manifest, payload: readJson(setup.options.payloadPath) };
  const verified = readVerifiedCiteBundle(input);
  const eligible = eligibleUnitsOf(enumerateCiteJudgeUnits(verified), TRIO);
  const facts = {
    makerMapVersion,
    makerMapDigest: makerMapDigest(),
    primarySeats: [seatBindingOf(TRIO.primaryA, binding.seatMakers.primaryA), seatBindingOf(TRIO.primaryB, binding.seatMakers.primaryB)],
    tieBreakerSeat: seatBindingOf(TRIO.tieBreaker, binding.seatMakers.tieBreaker),
    primaryJudges: sortedJudgePair(TRIO),
    tieBreaker: TRIO.tieBreaker.identity,
    sealedMakerAllowlist: [],
    tieBreakBudget: { maxTieBreakRate: 1 },
  };
  return registeredOf({
    binding, manifest: facts as unknown as JudgeRunManifest, partition: "dev", claimLevel: "selection",
    sourceBundleDigest: verified.sourceBundleDigest, tieBreakPartitions: ["dev", "discovery"],
    provenance: [], eligible,
  });
};

describe("eval judge registered command over the real mesh assembly (L08b fixr1 M2/M4)", () => {
  it("registered_default_port_evidence_verifies_against_an_independent_registration", async () => {
    const mesh = fixtureMesh({ rejectIn: ["openai"] });
    const setup = cliSetup({ config: configOf(), payloadFormUsed: true, runRef: "run-mesh-1" });
    const run = await runRegistered({ meshDeps: mesh.deps(), makerOfSeat: fixtureMakerOf }, argsOf(setup));
    expect(run.errors).toEqual([]);
    expect(run.exitCode).toBe(0);
    const evidence = {
      primaryFile: readJson(join(setup.options.outDir, "judge-verdicts.json")),
      tieBreakFile: readJson(join(setup.options.outDir, "judge-tiebreak.json")),
      manifest: readJson(join(setup.options.outDir, "judge-run-manifest.json")),
    };
    const verified = verifyJudgeRunEvidence(evidence, independentViewOf(setup));
    expect(verified.claimLevel).toBe("selection");
    expect(verified.attemptedLiveTieBreakCalls).toBe(1);
    expect(parseJudgeRunManifest(evidence.manifest).makerMapDigest).toBe(makerMapDigest());
    expect(new Set(mesh.seen.providers)).toEqual(new Set(["gemini", "openai", "muse"]));
    expect(mesh.seen.prompts.every((prompt) => prompt.includes("Paragraphe amont sans rapport."))).toBe(true);
    expect(mesh.seen.prompts.join("\n")).not.toContain("owner:test");
  }, 120_000);

  it("registered_command_forwards_the_injected_env_owner_scope_reference", async () => {
    const createDeps: (JudgeMeshDeps | undefined)[] = [];
    const providers: Record<string, string> = { "model-a": "gemini", "model-b": "openai", "model-c": "muse" };
    const runtime: JudgeMeshRuntime = {
      preflightMeshAlias: async (alias: string) => ({ provider: providers[alias], model: alias }) as unknown as ScrapMeshResolved,
      createScrapMeshClient: async (alias: string, deps?: JudgeMeshDeps) => {
        createDeps.push(deps);
        const client = { generateJson: async () => ({ text: '{"acceptable":true}' }) };
        return { client, provider: providers[alias], model: alias, ownerScope: "owner:injected" } as unknown as ScrapMeshClient;
      },
    };
    const setup = cliSetup({ config: configOf(), payloadFormUsed: true, runRef: "run-mesh-scope-1" });
    const run = await runRegistered({
      env: { [JUDGE_MESH_OWNER_SCOPE_ENV]: "owner:injected" },
      loadJudgeMeshRuntime: async () => runtime,
      makerOfSeat: fixtureMakerOf,
    }, argsOf(setup));
    expect(run.errors).toEqual([]);
    expect(run.exitCode).toBe(0);
    expect(createDeps.map((deps) => deps?.ownerScopes)).toEqual([
      ["owner:injected"], ["owner:injected"], ["owner:injected"],
    ]);
    expect(createDeps.every((deps) => deps?.keyring === undefined && deps?.facade === undefined)).toBe(true);
  }, 120_000);
});
