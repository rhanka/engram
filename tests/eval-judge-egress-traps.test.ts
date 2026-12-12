// L08c (NOTE-D-L08 s4): the positive control on the real path. A fixture adapter
// that egresses — fetch, or a spawn — still ends the dispatch in the closed
// transport_error outcome, and the ledger keeps the attempt. The traps record
// before they throw, so a production path that swallows the failure is visible.
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { parseJudgeRunManifest } from "../src/eval/judge-manifest.js";
import { JUDGE_MESH_OWNER_SCOPE_ENV } from "../src/eval/judge-mesh-port.js";
import type { JudgeMeshRuntime } from "../src/eval/judge-mesh-runtime.js";
import { loadJudgeMeshRuntime } from "../src/eval/judge-mesh-runtime.js";
import type { ScrapMeshClient, ScrapMeshResolved } from "../src/scrap/mesh-host.js";
import { cliConfig, cliSetup, devBinding, readJson, registeredArgs, runRegisteredCommand } from "./eval-judge-cli-fixture.js";
import { fixtureMakerOf, fixtureTrio } from "./eval-judge-mesh-fixture.js";
import { egressAttempts, installEgressTraps, resetEgressAttempts } from "./helpers/egress-traps.js";

// Both specifier forms and both export forms of every process/network builtin the
// production path could reach: node: and bare, named and default (B2).
vi.mock("node:child_process", async (io) => (await import("./helpers/egress-traps.js")).childProcessTrap(await io<typeof import("node:child_process")>()));
vi.mock("child_process", async (io) => (await import("./helpers/egress-traps.js")).childProcessTrap(await io<typeof import("child_process")>()));
vi.mock("node:worker_threads", async (io) => (await import("./helpers/egress-traps.js")).workerThreadsTrap(await io<typeof import("node:worker_threads")>()));
vi.mock("worker_threads", async (io) => (await import("./helpers/egress-traps.js")).workerThreadsTrap(await io<typeof import("worker_threads")>()));
vi.mock("node:dns", async (io) => (await import("./helpers/egress-traps.js")).dnsTrap(await io<typeof import("node:dns")>()));
vi.mock("dns", async (io) => (await import("./helpers/egress-traps.js")).dnsTrap(await io<typeof import("dns")>()));
vi.mock("node:dns/promises", async (io) => (await import("./helpers/egress-traps.js")).dnsPromisesTrap(await io<typeof import("node:dns/promises")>()));
vi.mock("dns/promises", async (io) => (await import("./helpers/egress-traps.js")).dnsPromisesTrap(await io<typeof import("dns/promises")>()));
vi.mock("../src/scrap/mesh-host.js", async () => (await import("./helpers/egress-traps.js")).meshDoorTrap());

const FIXTURE_BINDING = { ...devBinding(), seatMakers: { primaryA: "fixture-a", primaryB: "fixture-b", tieBreaker: "fixture-c" } };
const fixtureConfig = () => cliConfig({ trio: fixtureTrio(), binding: FIXTURE_BINDING });
const providers: Record<string, string> = { "model-a": "gemini", "model-b": "openai", "model-c": "muse" };

const runtimeOf = (generate: () => Promise<{ text: string }>): JudgeMeshRuntime => ({
  preflightMeshAlias: async (alias: string) =>
    ({ provider: providers[alias], model: alias }) as unknown as ScrapMeshResolved,
  createScrapMeshClient: async (alias: string) => ({
    client: { generateJson: generate },
    provider: providers[alias],
    model: alias,
    ownerScope: "owner:trap",
  }) as unknown as ScrapMeshClient,
});

describe("eval judge offline zero-egress boundary (L08c, NOTE-D-L08 s4)", () => {
  it("traps_fire_on_the_production_path", async () => {
    const runOver = async (generate: () => Promise<{ text: string }>, runRef: string) => {
      const setup = cliSetup({ config: fixtureConfig(), payloadFormUsed: true, runRef });
      const traps = installEgressTraps();
      resetEgressAttempts();
      try {
        const run = await runRegisteredCommand({
          env: { [JUDGE_MESH_OWNER_SCOPE_ENV]: "owner:trap" },
          loadJudgeMeshRuntime: async () => runtimeOf(generate),
          makerOfSeat: fixtureMakerOf,
        }, registeredArgs(setup));
        return { run, attempts: traps.attempts(), outDir: setup.options.outDir };
      } finally {
        traps.restore();
      }
    };
    const manifestIn = (outDir: string) => parseJudgeRunManifest(readJson(join(outDir, "judge-run-manifest.json")));
    // A fixture adapter that calls fetch on the real `judge run` path: recorded once per
    // primary dispatch, turned into the closed transport_error outcome, no verdict invented.
    const egressing = await runOver(async () => {
      await fetch("https://judge.invalid/verdict");
      return { text: '{"acceptable":true}' };
    }, "run-egress-fetch");
    expect(egressing.run.errors).toEqual([]);
    expect(egressing.run.exitCode).toBe(0);
    expect(new Set(egressing.attempts)).toEqual(new Set(["fetch"]));
    expect(egressing.attempts).toHaveLength(4);
    expect(manifestIn(egressing.outDir).primaryCompletedUnits).toBe(0);
    expect(Object.values(manifestIn(egressing.outDir).unresolvedLedger)).toEqual([
      { stage: "primary", status: "primary_failed", subCause: "transport_error" },
      { stage: "primary", status: "primary_failed", subCause: "transport_error" },
    ]);
    expect(readJson(join(egressing.outDir, "judge-verdicts.json")).records).toEqual([]);
    // A spawn from the same adapter: the process trap fires instead of running `claude`.
    const spawning = await runOver(async () => {
      execFileSync("claude", ["--version"]);
      return { text: '{"acceptable":true}' };
    }, "run-egress-spawn");
    expect(spawning.run.exitCode).toBe(0);
    expect(new Set(spawning.attempts)).toEqual(new Set(["node:child_process.execFileSync"]));
    expect(spawning.attempts).toHaveLength(4);
    expect(manifestIn(spawning.outDir).primaryCompletedUnits).toBe(0);
    // The production loader is the door the trap replaces; there is no second one.
    resetEgressAttempts();
    const door = await loadJudgeMeshRuntime();
    expect(() => door.preflightMeshAlias("model-a")).toThrow("egress trap: scrap/mesh-host.preflightMeshAlias");
    expect(() => door.createScrapMeshClient("model-a")).toThrow("egress trap: scrap/mesh-host.createScrapMeshClient");
    expect(egressAttempts()).toEqual([
      "scrap/mesh-host.preflightMeshAlias",
      "scrap/mesh-host.createScrapMeshClient",
    ]);
    // Negative control: the same production path with an in-process adapter records nothing.
    const calm = await runOver(async () => ({ text: '{"acceptable":true}' }), "run-egress-calm");
    expect(calm.run.errors).toEqual([]);
    expect(calm.run.exitCode).toBe(0);
    expect(calm.attempts).toEqual([]);
    expect(manifestIn(calm.outDir).primaryCompletedUnits).toBe(2);
  }, 120_000);
});
