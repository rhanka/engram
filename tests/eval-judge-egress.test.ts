// L08c (NOTE-D-L08 s4): every registered `judge run` refusal must make no network
// attempt, resolve no host, spawn no process and open no mesh door. The traps are
// installed around each refusal (L08c fix r1, B1) and record an attempt before
// throwing, so a refusal that swallows the transport failure is still visible to
// the empty-ledger assertion.
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { JudgeCiteCliDeps } from "../src/eval/judge-cite-cli.js";
import { installEgressTraps, resetEgressAttempts } from "./helpers/egress-traps.js";
import {
  cliConfig, cliSetup, devBinding, discoveryBinding, registeredArgs, runRegisteredCommand,
  type CliConfigShape, type CliRunSetup,
} from "./eval-judge-cli-fixture.js";
import { fixtureTrio } from "./eval-judge-mesh-fixture.js";

// Both specifier forms and both export forms of every process/network builtin the
// refusal path could reach: node: and bare, named and default (B2).
vi.mock("node:child_process", async (io) => (await import("./helpers/egress-traps.js")).childProcessTrap(await io<typeof import("node:child_process")>()));
vi.mock("child_process", async (io) => (await import("./helpers/egress-traps.js")).childProcessTrap(await io<typeof import("child_process")>()));
vi.mock("node:worker_threads", async (io) => (await import("./helpers/egress-traps.js")).workerThreadsTrap(await io<typeof import("node:worker_threads")>()));
vi.mock("worker_threads", async (io) => (await import("./helpers/egress-traps.js")).workerThreadsTrap(await io<typeof import("worker_threads")>()));
vi.mock("node:dns", async (io) => (await import("./helpers/egress-traps.js")).dnsTrap(await io<typeof import("node:dns")>()));
vi.mock("dns", async (io) => (await import("./helpers/egress-traps.js")).dnsTrap(await io<typeof import("dns")>()));
vi.mock("node:dns/promises", async (io) => (await import("./helpers/egress-traps.js")).dnsPromisesTrap(await io<typeof import("node:dns/promises")>()));
vi.mock("dns/promises", async (io) => (await import("./helpers/egress-traps.js")).dnsPromisesTrap(await io<typeof import("dns/promises")>()));
vi.mock("../src/scrap/mesh-host.js", async () => (await import("./helpers/egress-traps.js")).meshDoorTrap());

const fixtureBinding = { ...devBinding(), seatMakers: { primaryA: "fixture-a", primaryB: "fixture-b", tieBreaker: "fixture-c" } };

/** `engram judge run` argv for a setup whose inputs are all absent from disk. */
const absentArgs = (partition: string): string[] => [
  "judge", "run", "--partition", partition, "--bundle", "absent-bundle.json",
  "--config", "absent-config.json", "--out", "absent-out", "--run-ref", "run-egress",
];

afterEach(() => {
  resetEgressAttempts();
});

describe("eval judge offline zero-egress boundary (L08c, NOTE-D-L08 s4)", () => {
  it("registered_refusals_zero_egress", async () => {
    // Every refusal runs inside its own trap window: an attempt that the refusal path
    // swallowed would still be recorded, so the ledger is the boundary, not the exit code.
    const refusal = async (deps: JudgeCiteCliDeps, args: readonly string[], messagePart: string): Promise<void> => {
      const traps = installEgressTraps();
      resetEgressAttempts();
      try {
        const run = await runRegisteredCommand(deps, args);
        expect(run.exitCode).not.toBe(0);
        expect(run.errors.join("\n")).toContain(messagePart);
        expect(traps.attempts()).toEqual([]);
      } finally {
        traps.restore();
      }
    };
    // Custody and option refusals, on the default (production) port: zero attempts.
    await refusal({}, absentArgs("test"), "test requires EM-T2");
    await refusal({}, absentArgs("eval-sealed"), "sealed requires EM-J3c");
    await refusal({}, absentArgs("eval-open"), "eval-open requires EM-M1c2");
    await refusal({}, absentArgs("production"), "partition must be one of discovery|dev");
    // Input refusals: a form-mismatched binding, a config that is not closed, an absent bundle.
    const mismatch = cliSetup({ config: cliConfig({ binding: discoveryBinding() }) });
    await refusal({}, registeredArgs(mismatch), "JUDGE_BINDING_CLAIM_MISMATCH");
    const unknownKey = cliSetup({ config: { ...cliConfig(), surprise: true } as CliConfigShape });
    await refusal({}, registeredArgs(unknownKey), "judge-cite cli config must be closed");
    const absent = cliSetup({});
    const absentBundle: CliRunSetup = { ...absent, options: { ...absent.options, bundlePath: join(absent.dir, "gone.json") } };
    await refusal({}, registeredArgs(absentBundle), "ENOENT");
    // The production port refuses an unmapped seat before it opens the mesh door.
    const unmapped = cliSetup({ config: cliConfig({ trio: fixtureTrio(), binding: fixtureBinding }) });
    await refusal({}, registeredArgs(unmapped), "JUDGE_SEAT_MAKER_UNMAPPED");
  }, 120_000);

  it("swallowed_refusal_attempt_stays_in_the_ledger", async () => {
    // The empty-ledger pin is only a boundary if a swallowed failure cannot hide: the
    // attempt is recorded before the trap throws, so the catch site changes nothing.
    const traps = installEgressTraps();
    resetEgressAttempts();
    try {
      const swallow = async (): Promise<string> => {
        try {
          await fetch("https://judge.invalid/verdict");
        } catch {
          return "swallowed";
        }
        return "unreached";
      };
      expect(await swallow()).toBe("swallowed");
      expect(traps.attempts()).toEqual(["fetch"]);
    } finally {
      traps.restore();
    }
  });
});
