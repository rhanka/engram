// L08b (NOTE-D-L08 s6): the REGISTERED `engram judge run` commander command.
// Exit-code and option-forwarding tests run with an injected fixture port; the
// production default (llm-mesh) port over the real mesh-host assembly lives in
// eval-judge-mesh-registered.test.ts.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { Command } from "commander";
import { describe, expect, it } from "vitest";
import type { JudgeCiteCliDeps } from "../src/eval/judge-cite-cli.js";
import { registerJudgeCommands } from "../src/eval/judge-cite-cli-register.js";
import { parseJudgeRunManifest } from "../src/eval/judge-manifest.js";
import {
  CliRunSetup, cliConfig, cliSetup, devBinding, discoveryBinding, makePort, readJson, rejectB,
} from "./eval-judge-cli-fixture.js";

interface RegisteredExit {
  readonly code: number;
  readonly evidencePresent: boolean | null;
}
interface RegisteredRun {
  readonly exitCode: number;
  readonly exits: readonly RegisteredExit[];
  readonly errors: readonly string[];
  readonly logs: readonly string[];
}
async function runRegistered(
  deps: JudgeCiteCliDeps,
  args: readonly string[],
  evidencePath: string | null,
): Promise<RegisteredRun> {
  const program = new Command();
  program.exitOverride();
  registerJudgeCommands(program, deps);
  const previousExit = process.exit;
  const originalLog = console.log;
  const originalError = console.error;
  const exits: RegisteredExit[] = [];
  const errors: string[] = [];
  const logs: string[] = [];
  console.log = (...items: unknown[]) => {
    logs.push(items.join(" "));
  };
  console.error = (...items: unknown[]) => {
    errors.push(items.join(" "));
  };
  process.exit = ((code?: string | number | null) => {
    exits.push({ code: Number(code ?? 0), evidencePresent: evidencePath === null ? null : existsSync(evidencePath) });
    throw new Error(`process.exit ${code ?? 0}`);
  }) as typeof process.exit;
  try {
    await program.parseAsync([...args], { from: "user" });
    return { exitCode: exits[0]?.code ?? 0, exits, errors, logs };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const match = message.match(/^process\.exit (\d+)/);
    if (match) {
      return { exitCode: Number(match[1]), exits, errors, logs };
    }
    return { exitCode: 1, exits, errors: [...errors, message], logs };
  } finally {
    process.exit = previousExit;
    console.log = originalLog;
    console.error = originalError;
  }
}
const registeredArgs = (setup: CliRunSetup, partition: string, withPayload: boolean): string[] => [
  "judge", "run",
  "--partition", partition,
  "--bundle", setup.options.bundlePath,
  ...(withPayload && setup.options.payloadPath !== undefined ? ["--payload", setup.options.payloadPath] : []),
  "--config", setup.options.configPath,
  "--out", setup.options.outDir,
  "--run-ref", setup.options.runRef,
];

describe("eval judge registered command (EM-J3b fixr1 M1, L08b async)", () => {
  it("registered_dev_cap_stop_exits_1_after_evidence_exists", async () => {
    const setup = cliSetup({ config: cliConfig({ tieBreakBudget: { maxTieBreakRate: 0 }, binding: devBinding() }) });
    const manifestPath = join(setup.options.outDir, "judge-run-manifest.json");
    const port = makePort(rejectB("100 Rue B"));
    const run = await runRegistered({ port }, registeredArgs(setup, "dev", false), manifestPath);
    expect(run.exits).toEqual([{ code: 1, evidencePresent: true }]);
    expect(run.exitCode).toBe(1);
    const manifest = parseJudgeRunManifest(readJson(manifestPath));
    expect(manifest.tieBreakCapStopped).toBe(true);
    expect(manifest.claimLevel).toBe("selection");
    expect(port.calls.length).toBeGreaterThan(0);
  }, 120_000);

  it("registered_discovery_cap_stop_exits_0", async () => {
    const setup = cliSetup({
      config: cliConfig({ tieBreakBudget: { maxTieBreakRate: 0 }, binding: discoveryBinding() }),
    });
    const manifestPath = join(setup.options.outDir, "judge-run-manifest.json");
    const port = makePort(rejectB("100 Rue B"));
    const run = await runRegistered({ port }, registeredArgs(setup, "discovery", false), manifestPath);
    expect(run.exits).toEqual([]);
    expect(run.exitCode).toBe(0);
    const manifest = parseJudgeRunManifest(readJson(manifestPath));
    expect(manifest.tieBreakCapStopped).toBe(true);
    expect(manifest.claimLevel).toBe("discovery");
  }, 120_000);

  it("registered_command_forwards_bundle_payload_config_out_and_run_ref", async () => {
    const setup = cliSetup({ payloadFormUsed: true, runRef: "run-registered-1" });
    const port = makePort(rejectB("100 Rue B"));
    const run = await runRegistered({ port }, registeredArgs(setup, "dev", true), null);
    expect(run.exitCode).toBe(0);
    expect(run.exits).toEqual([]);
    const primary = readJson(join(setup.options.outDir, "judge-verdicts.json"));
    const records = primary.records as { runRef: string }[];
    expect(records.length).toBeGreaterThan(0);
    expect(new Set(records.map((record) => record.runRef))).toEqual(new Set(["run-registered-1"]));
    expect(port.calls.some((call) => call.payload.quote === "100 Rue B")).toBe(true);
    const deniedSetup = cliSetup({ payloadFormUsed: true, runRef: "run-registered-2" });
    const deniedPort = makePort();
    const denied = await runRegistered({ port: deniedPort }, registeredArgs(deniedSetup, "dev", false), null);
    expect(denied.exitCode).not.toBe(0);
    expect(deniedPort.calls).toEqual([]);
    expect(existsSync(join(deniedSetup.options.outDir, "judge-run-manifest.json"))).toBe(false);
  }, 120_000);
});
