// L08b fixr2 (REVIEW-L08b M3): the judge CLI refuses before it judges. The trio
// preflight runs the real `src/scrap/mesh-host.ts` assembly over fixture runtime
// modules: a seat that cannot resolve stops the run with a coded refusal, after
// the earlier seats are assembled and before any generation, and no output file
// or directory is created. Refusals that precede the port never load the mesh
// runtime at all — asserted through the direct handler AND through the
// registered command, with a loader instrumented itself.
import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { runJudgeCiteCli } from "../src/eval/judge-cite-cli.js";
import type { LoadJudgeMeshRuntime } from "../src/eval/judge-mesh-runtime.js";
import {
  cliConfig, cliSetup, devBinding, registeredArgs, runRegisteredCommand,
} from "./eval-judge-cli-fixture.js";
import { fixtureMakerOf, fixtureMesh, fixtureTrio } from "./eval-judge-mesh-fixture.js";

const BINDING = { ...devBinding(), seatMakers: { primaryA: "fixture-a", primaryB: "fixture-b", tieBreaker: "fixture-c" } };

/** A loader that counts its own invocations and refuses to serve the port. */
const countedLoader = (): { readonly loader: LoadJudgeMeshRuntime; readonly loads: () => number } => {
  let loads = 0;
  const loader: LoadJudgeMeshRuntime = async () => {
    loads += 1;
    throw new Error("the mesh runtime must not be loaded");
  };
  return { loader, loads: () => loads };
};

describe("eval judge CLI refusals (L08b fixr1 M3)", () => {
  it("third_seat_preflight_refusal_emits_no_generation_and_writes_nothing", async () => {
    const mesh = fixtureMesh();
    const setup = cliSetup({ config: cliConfig({ trio: fixtureTrio({ tieBreakerModel: "model-z" }), binding: BINDING }) });
    await expect(runJudgeCiteCli(setup.options, { meshDeps: mesh.deps(), makerOfSeat: fixtureMakerOf }))
      .rejects.toThrow(/eval-judge-cli: JUDGE_(MESH_ALIAS_INVALID|SEAT_FAMILY_MISMATCH): seat mesh\/fixture-seat-c/);
    expect(mesh.seen.prompts).toEqual([]);
    expect(mesh.seen.planInputs.map((input) => input.requestedModel)).toEqual(["model-a", "model-b"]);
    expect(existsSync(setup.options.outDir)).toBe(false);
  }, 120_000);

  it("refusals_that_precede_the_port_never_load_the_mesh_runtime", async () => {
    const counted = countedLoader();
    const deps = { loadJudgeMeshRuntime: counted.loader, makerOfSeat: fixtureMakerOf };
    const refused = cliSetup({ config: cliConfig({ trio: fixtureTrio(), binding: BINDING }) });
    await expect(runJudgeCiteCli({ ...refused.options, partition: "test" }, deps)).rejects.toThrow(/TEST_REQUIRES_EM_T2/);
    const unbindable = cliSetup({ config: cliConfig({ trio: fixtureTrio(), binding: { ...BINDING, cardDigest: null } }) });
    await expect(runJudgeCiteCli(unbindable.options, deps)).rejects.toThrow(/JUDGE_BINDING_CLAIM_MISMATCH/);
    expect(counted.loads()).toBe(0);
    expect(existsSync(refused.options.outDir)).toBe(false);
    expect(existsSync(unbindable.options.outDir)).toBe(false);
  }, 120_000);

  it("registered_command_refuses_lazily_with_a_counted_loader", async () => {
    const counted = countedLoader();
    const deps = { loadJudgeMeshRuntime: counted.loader, makerOfSeat: fixtureMakerOf };
    const asTest = cliSetup({ config: cliConfig({ trio: fixtureTrio(), binding: BINDING }) });
    const testRun = await runRegisteredCommand(deps, registeredArgs(asTest, "test"));
    expect(testRun.exitCode).toBe(1);
    expect(testRun.errors.join("\n")).toMatch(/TEST_REQUIRES_EM_T2/);
    const asSealed = cliSetup({ config: cliConfig({ trio: fixtureTrio(), binding: BINDING }) });
    const sealedRun = await runRegisteredCommand(deps, registeredArgs(asSealed, "eval-sealed"));
    expect(sealedRun.exitCode).toBe(1);
    expect(sealedRun.errors.join("\n")).toMatch(/EVAL_SEALED_REFUSED/);
    const unbindable = cliSetup({ config: cliConfig({ trio: fixtureTrio(), binding: { ...BINDING, cardDigest: null } }) });
    const bindingRun = await runRegisteredCommand(deps, registeredArgs(unbindable));
    expect(bindingRun.exitCode).toBe(1);
    expect(bindingRun.errors.join("\n")).toMatch(/JUDGE_BINDING_CLAIM_MISMATCH/);
    // The loader is instrumented itself: no partition, custody or binding refusal reaches the mesh runtime.
    expect(counted.loads()).toBe(0);
    expect(existsSync(asTest.options.outDir)).toBe(false);
    expect(existsSync(asSealed.options.outDir)).toBe(false);
    expect(existsSync(unbindable.options.outDir)).toBe(false);
  }, 120_000);
});
