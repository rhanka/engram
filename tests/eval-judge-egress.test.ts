// L08c (NOTE-D-L08 s4): the zero-egress boundary of the offline eval surface.
// The offline entries E9 will register (parsers, exportLedger, resumeBundle,
// verifyJudgeRunEvidence) and every registered `judge run` refusal must make no
// network attempt, resolve no host, spawn no process and open no mesh door. The
// traps record an attempt before throwing, so a swallowed failure is still
// visible; the positive control proves they sit on the production path.
import { execFileSync } from "node:child_process";
import dns from "node:dns";
import { readFileSync, readdirSync } from "node:fs";
import net from "node:net";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { afterEach, describe, expect, it, vi } from "vitest";
import { exportLedger } from "../src/citation-validator/export.js";
import { computeSlotVerdictState } from "../src/citation-validator/iterator.js";
import { resumeBundle } from "../src/citation-validator/resume.js";
import { bundleDigestOf, parseBundleManifest, parseJudgeVerdicts, parseVerdictLedger } from "../src/citation-validator/schemas.js";
import type { EntityFieldSlot } from "../src/citation-validator/types.js";
import type { JudgeCiteCliDeps } from "../src/eval/judge-cite-cli.js";
import { runJudgeCiteCli } from "../src/eval/judge-cite-cli.js";
import { parseJudgeRunManifest } from "../src/eval/judge-manifest.js";
import { JUDGE_MESH_OWNER_SCOPE_ENV } from "../src/eval/judge-mesh-port.js";
import type { JudgeMeshRuntime } from "../src/eval/judge-mesh-runtime.js";
import { loadJudgeMeshRuntime } from "../src/eval/judge-mesh-runtime.js";
import { verifyJudgeRunEvidence } from "../src/eval/judge-verify.js";
import { digestOfPreimage } from "../src/ontology-guardian/canonical.js";
import type { ScrapMeshClient, ScrapMeshResolved } from "../src/scrap/mesh-host.js";
import {
  ONT, SV, cliConfig, cliSetup, devBinding, discoveryBinding, fx, makePort, readJson, registeredArgs,
  rejectB, runRegisteredCommand, type CliConfigShape, type CliRunSetup,
} from "./eval-judge-cli-fixture.js";
import { fixtureMakerOf, fixtureTrio } from "./eval-judge-mesh-fixture.js";
import { egressAttempts, installEgressTraps, resetEgressAttempts } from "./helpers/egress-traps.js";

// The Anthropic seat legitimately spawns the `claude` CLI and the judge needs the
// mesh host: both are doors, never egress, so they are mocked rather than patched.
vi.mock("node:child_process", async (importOriginal) => {
  const { childProcessTrap } = await import("./helpers/egress-traps.js");
  return childProcessTrap(await importOriginal<typeof import("node:child_process")>());
});
vi.mock("node:worker_threads", async (importOriginal) => {
  const { workerThreadsTrap } = await import("./helpers/egress-traps.js");
  return workerThreadsTrap(await importOriginal<typeof import("node:worker_threads")>());
});
vi.mock("../src/scrap/mesh-host.js", async () => {
  const { meshDoorTrap } = await import("./helpers/egress-traps.js");
  return meshDoorTrap();
});

const FIXTURE_BINDING = { ...devBinding(), seatMakers: { primaryA: "fixture-a", primaryB: "fixture-b", tieBreaker: "fixture-c" } };
const fixtureConfig = (): CliConfigShape => cliConfig({ trio: fixtureTrio(), binding: FIXTURE_BINDING });
const readSrc = (rel: string): string => readFileSync(join(process.cwd(), rel), "utf8");

/** `engram judge run` argv for a setup whose inputs are all absent from disk. */
const absentArgs = (partition: string): string[] => [
  "judge", "run", "--partition", partition, "--bundle", "absent-bundle.json",
  "--config", "absent-config.json", "--out", "absent-out", "--run-ref", "run-egress",
];

afterEach(() => {
  resetEgressAttempts();
});

describe("eval judge offline zero-egress boundary (L08c, NOTE-D-L08 s4)", () => {
  it("offline_entries_zero_egress_or_spawn", async () => {
    const setup = cliSetup({ runRef: "run-offline-1" });
    const outcome = await runJudgeCiteCli(setup.options, { port: makePort(rejectB("100 Rue B")) });
    expect(outcome.exitCode).toBe(0);
    const primaryFile = readJson(outcome.primaryFilePath);
    const tieBreakFile = readJson(outcome.tieBreakFilePath);
    const runManifest = readJson(outcome.manifestFilePath);
    // A one-slot bundle whose committed base is empty: the replayable shape the
    // export/resume entries read, independent of the run's own bundle.
    const entityId = fx.entityId as string;
    const stream = { scopeRef: ONT.scopeRef, subjectRef: entityId, slot: "office[0].street" };
    const slot: EntityFieldSlot = {
      slotKey: "office[0].street",
      groupKey: "office[0]",
      groupRole: "member",
      fieldName: "office",
      subFieldName: "street",
      fieldPath: "office.street",
      label: "office[0].street",
      citations: [],
      proposed: null,
      currentState: computeSlotVerdictState([], { fieldPath: "office.street" }, {
        stream,
        subjectVersion: SV,
        fieldSchema: ONT.fieldSchemaPin,
        mode: "review-proposed",
      }),
    };
    const core = {
      ...fx.bundleBase,
      mode: "review-proposed" as const,
      partitionScope: "eval",
      ontology: ONT,
      entities: [{
        entityId,
        displayLabel: "Item 001",
        partition: "eval",
        subjectVersion: SV,
        sources: [],
        slots: [slot],
      }],
      streams: [{ stream, subjectVersion: SV, partition: "eval", entries: [] as Record<string, unknown>[] }],
    };
    const bundle = { ...core, bundleDigest: bundleDigestOf(core) };
    const ledger = {
      schema: "engram.citation-validator.verdicts/v1",
      bundleDigest: bundle.bundleDigest,
      authorRef: "reviewer:offline",
      partitionScope: "eval",
      profile: { id: bundle.profile.id, version: bundle.profile.version },
      ontology: {
        profileId: ONT.profileId,
        profileVersion: ONT.profileVersion,
        templateDigestSha256: ONT.templateRef.templateDigestSha256,
      },
      streams: core.streams,
      verdictsDigest: digestOfPreimage(core.streams),
    };
    const halfOpts = { half: "eval" as const, halfMap: { [entityId]: "eval" } };
    const traps = installEgressTraps();
    try {
      expect(parseBundleManifest(bundle).bundleDigest).toBe(bundle.bundleDigest);
      expect(parseJudgeVerdicts(primaryFile).records.length).toBeGreaterThan(0);
      const exported = exportLedger(bundle, ledger, "verdicts", { ...halfOpts, judgeVerdicts: primaryFile });
      const data = exported.data as Record<string, unknown>;
      expect(String(data.judgeEvidenceDigest)).toMatch(/^[0-9a-f]{64}$/);
      expect(Array.isArray(parseVerdictLedger(data).effective)).toBe(true);
      const verified = verifyJudgeRunEvidence(
        { primaryFile, tieBreakFile, manifest: runManifest },
        outcome.citeResult.registered,
      );
      expect(verified.claimLevel).toBe("selection");
      const resumed = resumeBundle(bundle, data, { ...halfOpts, judgeVerdicts: primaryFile });
      expect(resumed.bundle.bundleDigest).toHaveLength(64);
    } finally {
      traps.restore();
    }
    expect(traps.attempts()).toEqual([]);
  }, 120_000);

  it("registered_refusals_zero_egress", async () => {
    const refusal = async (deps: JudgeCiteCliDeps, args: readonly string[], messagePart: string): Promise<void> => {
      const run = await runRegisteredCommand(deps, args);
      expect(run.exitCode).not.toBe(0);
      expect(run.errors.join("\n")).toContain(messagePart);
      expect(egressAttempts()).toEqual([]);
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
    const unmapped = cliSetup({ config: fixtureConfig() });
    await refusal({}, registeredArgs(unmapped), "JUDGE_SEAT_MAKER_UNMAPPED");
  }, 120_000);

  it("traps_fire_on_the_production_path", async () => {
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
    expect(egressAttempts()).toEqual(["scrap/mesh-host.preflightMeshAlias"]);
    resetEgressAttempts();
    expect(() => new Worker("throw new Error('trap')", { eval: true })).toThrow("egress trap: node:worker_threads.Worker");
    expect(egressAttempts()).toEqual(["node:worker_threads.Worker"]);
    // The socket and resolver traps sit under http, https and tls alike, and resolve nothing.
    resetEgressAttempts();
    const socketTraps = installEgressTraps();
    try {
      const socket = new net.Socket();
      expect(() => socket.connect({ host: "judge.invalid", port: 443 })).toThrow("egress trap: net.Socket.connect");
      socket.destroy();
      expect(() => dns.lookup("judge.invalid", () => undefined)).toThrow("egress trap: dns.lookup");
      expect(() => dns.promises.lookup("judge.invalid")).toThrow("egress trap: dns.promises.lookup");
    } finally {
      socketTraps.restore();
    }
    expect(egressAttempts()).toEqual(["net.Socket.connect", "dns.lookup", "dns.promises.lookup"]);
    // Negative control: the same production path with an in-process adapter records nothing.
    resetEgressAttempts();
    const calm = await runOver(async () => ({ text: '{"acceptable":true}' }), "run-egress-calm");
    expect(calm.run.errors).toEqual([]);
    expect(calm.run.exitCode).toBe(0);
    expect(calm.attempts).toEqual([]);
    expect(manifestIn(calm.outDir).primaryCompletedUnits).toBe(2);
  }, 120_000);

  it("eval_sources_import_no_process_or_mesh_door", () => {
    const evalSources: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(path);
        } else if (entry.name.endsWith(".ts")) {
          evalSources.push(path.slice(process.cwd().length + 1));
        }
      }
    };
    walk(join(process.cwd(), "src/eval"));
    evalSources.sort();
    expect(evalSources.length).toBeGreaterThan(50);
    const offlineEntries = [
      "src/citation-validator/export.ts",
      "src/citation-validator/resume.ts",
      "src/citation-validator/schemas.ts",
    ];
    const doors = ["child_process", "worker_threads", "node:net", "node:dns", "node:http", "node:https", "node:tls"];
    for (const rel of [...evalSources, ...offlineEntries]) {
      const text = readSrc(rel);
      for (const door of doors) {
        expect({ rel, door, hit: text.includes(door) }).toEqual({ rel, door, hit: false });
      }
      expect({ rel, hit: /\bfetch\s*\(/.test(text) }).toEqual({ rel, hit: false });
      expect({ rel, hit: /(?:from|import\s*\()\s*["']@sentropic\/llm-mesh/.test(text) }).toEqual({ rel, hit: false });
    }
    // One door to the mesh host, dynamic and lazy, in the one module that owns it.
    const meshDoorFiles = evalSources.filter((rel) => readSrc(rel).includes("scrap/mesh-host"));
    expect(meshDoorFiles).toEqual(["src/eval/judge-mesh-runtime.ts"]);
    const runtimeText = readSrc("src/eval/judge-mesh-runtime.ts");
    expect(runtimeText.match(/import\s*\(/g)).toHaveLength(1);
    expect(runtimeText).toContain('import("../scrap/mesh-host.js")');
    // The one type-only reference is erased at runtime; no eval source imports the host as a value.
    expect(evalSources.filter((rel) => /^import\s+(?!type)[^;]*scrap\/mesh-host/m.test(readSrc(rel)))).toEqual([]);
  }, 120_000);
});
