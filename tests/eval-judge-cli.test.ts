// EM-J3b/L08b: CLI `engram judge run` for J-CITE (SPEC s1 rule 4/5, s11 EM-J3b;
// NOTE-D-L08 s2/s3/s6). discovery|dev only; test refused (test requires EM-T2),
// eval-sealed refused (sealed requires EM-J3c); non-discovery cap-stop exits
// non-zero; refusal/config/port failures write nothing. The default port is
// the llm-mesh port (judge-mesh-port.ts); this file injects a fixture port
// or a peer-missing mesh runtime only. No network is reachable here.
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { main } from "../src/cli.js";
import { parseEntry } from "../src/annotation-trust/parse.js";
import type { Entry } from "../src/annotation-trust/types.js";
import { exportLedger } from "../src/citation-validator/export.js";
import { computeSlotVerdictState } from "../src/citation-validator/iterator.js";
import { resumeBundle } from "../src/citation-validator/resume.js";
import { bundleDigestOf, parseBundleManifest, parseJudgeVerdicts, parseVerdictLedger } from "../src/citation-validator/schemas.js";
import type { EntityFieldSlot } from "../src/citation-validator/types.js";
import { runJudgeCiteCli } from "../src/eval/judge-cite-cli.js";
import { judgeCitePromptDigest } from "../src/eval/judge-cite-prompt.js";
import { parseJudgeRunManifest } from "../src/eval/judge-manifest.js";
import { judgeKeyOf } from "../src/eval/judge-key.js";
import { parseJudgeTieBreak } from "../src/eval/judge-tiebreak.js";
import { verifyJudgeRunEvidence } from "../src/eval/judge-verify.js";
import { digestOfPreimage } from "../src/ontology-guardian/canonical.js";
import {
  CDIG, DIG, IT, ONT, SV, citeUnitOf, cliConfig, cliSetup, defaultSpecs, devBinding, discoveryBinding,
  fx, makePort, readJson, rejectB, scratchDir, seatOf, type CliConfigShape,
} from "./eval-judge-cli-fixture.js";

const peerMissingMeshDeps = {
  loadMeshRuntime: async (): Promise<never> => {
    throw new Error("Cannot find package '@sentropic/llm-mesh'");
  },
};
// The production port resolves a seat only when its identity carries the effective
// J-CITE prompt digest and the maker map places it: production seat ids, real digest.
const effectiveIdentity = (model: string, modelVersion: string | null) => ({ model, modelVersion, promptDigest: judgeCitePromptDigest() });
const effectiveTrio = {
  primaryA: seatOf("atlas-seat-1", effectiveIdentity("model-a", null)),
  primaryB: seatOf("boreal-seat-1", effectiveIdentity("model-b", "v1")),
  tieBreaker: seatOf("coral-seat-1", effectiveIdentity("model-c", "v2")),
};
const cliCodeOf = async (run: () => Promise<unknown>): Promise<string> => {
  try {
    await run();
  } catch (error) {
    const coded = error as { code?: unknown; message?: string };
    return `${String(coded.code ?? "")}|${coded.message ?? String(error)}`;
  }
  return "no-throw|";
};
function srcFiles(): string[] {
  const found: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        walk(join(dir, entry.name));
      } else if (entry.name.endsWith(".ts")) {
        found.push(join(dir, entry.name).slice(process.cwd().length + 1));
      }
    }
  };
  walk(join(process.cwd(), "src"));
  return found.sort();
}
const readSrc = (rel: string): string => readFileSync(join(process.cwd(), rel), "utf8");
const evalJudgeFiles = (): string[] => srcFiles().filter((rel) => {
  return rel.startsWith("src/eval/judge-cite-cli") || rel.startsWith("src/eval/judge-mesh-")
    || rel === "src/eval/judge-cite-prompt.ts";
});

describe("eval judge CLI (EM-J3b/L08b, SPEC s11)", () => {
  it("cli_and_validators_zero_egress_boundary", async () => {
    const files = srcFiles();
    const importersOfCli = files.filter((rel) => readSrc(rel).includes(`judge-cite-cli.js"`));
    expect(importersOfCli).toEqual(["src/eval/judge-cite-cli-register.ts"]);
    const registerImporters = files.filter((rel) => rel !== "src/eval/judge-cite-cli-register.ts" && readSrc(rel).includes("judge-cite-cli-register.js"));
    expect(registerImporters).toEqual(["src/cli.ts"]);
    const citeRunnerCallers = files.filter((rel) => rel !== "src/eval/judge-cite.ts" && /runJudgeCite\s*\(/.test(readSrc(rel)));
    expect(citeRunnerCallers).toEqual(["src/eval/judge-cite-cli.ts"]);
    const cliText = readSrc("src/cli.ts");
    expect(cliText.split("registerJudgeCommands(program)").length - 1).toBe(1);
    expect(cliText.includes("runJudgeCiteCli")).toBe(false);
    expect(readSrc("src/eval/judge-cite-cli-register.ts").includes("--partition")).toBe(true);
    const meshHostImporters = evalJudgeFiles().filter((rel) => readSrc(rel).includes("scrap/mesh-host"));
    expect(meshHostImporters).toEqual(["src/eval/judge-mesh-runtime.ts"]);
    for (const rel of evalJudgeFiles()) {
      expect(readSrc(rel).includes("node:child_process")).toBe(false);
      expect(readSrc(rel).includes("llm-mesh-bridge")).toBe(false);
      expect(readSrc(rel).includes("judge-cite-cli-mesh-child")).toBe(false);
      expect(readSrc(rel).includes("judge-cite-cli-mesh-port")).toBe(false);
      expect(readSrc(rel).includes("file://")).toBe(false);
      expect(readSrc(rel).includes("pathToFileURL")).toBe(false);
      expect(readSrc(rel).includes("import.meta.resolve")).toBe(false);
    }
    // One dynamic import, lazily, resolved by Node alone: never rewritten to a URL.
    expect(readSrc("src/eval/judge-mesh-runtime.ts").split("import(").length - 1).toBe(1);
    const port = makePort();
    const refused = await cliCodeOf(() => runJudgeCiteCli({
      partition: "test",
      bundlePath: "absent-bundle.json",
      configPath: "absent-config.json",
      outDir: "absent-out",
      runRef: "run-refused",
    }, { port }));
    expect(refused.startsWith("TEST_REQUIRES_EM_T2|")).toBe(true);
    expect(port.calls).toEqual([]);
    expect(port.probes).toEqual([]);
  }, 120_000);

  it("judge_run_refuses_test_until_em_t2_without_reading_sources", async () => {
    const port = makePort();
    const seen = await cliCodeOf(() => runJudgeCiteCli({
      partition: "test",
      bundlePath: "absent-bundle.json",
      configPath: "absent-config.json",
      outDir: "absent-out",
      runRef: "run-test",
    }, { port }));
    expect(seen.startsWith("TEST_REQUIRES_EM_T2|")).toBe(true);
    expect(seen).toContain("test requires EM-T2");
    expect(port.calls).toEqual([]);
    expect(port.probes).toEqual([]);
  });

  it("judge_run_refuses_eval_sealed_until_em_j3c", async () => {
    const port = makePort();
    const seen = await cliCodeOf(() => runJudgeCiteCli({
      partition: "eval-sealed",
      bundlePath: "absent-bundle.json",
      configPath: "absent-config.json",
      outDir: "absent-out",
      runRef: "run-sealed",
    }, { port }));
    expect(seen.startsWith("EVAL_SEALED_REFUSED|")).toBe(true);
    expect(seen).toContain("sealed requires EM-J3c");
    expect(port.calls).toEqual([]);
    expect(port.probes).toEqual([]);
  });

  it("non_discovery_cap_stop_exits_nonzero", async () => {
    const capped = cliConfig({ tieBreakBudget: { maxTieBreakRate: 0 }, binding: devBinding() });
    const devSetup = cliSetup({ config: capped });
    const devPort = makePort(rejectB("100 Rue B"));
    const devOutcome = await runJudgeCiteCli(devSetup.options, { port: devPort });
    expect(devOutcome.tieBreakCapStopped).toBe(true);
    expect(devOutcome.exitCode).toBe(1);
    const devManifest = parseJudgeRunManifest(readJson(devOutcome.manifestFilePath));
    expect(devManifest.tieBreakCapStopped).toBe(true);
    expect(devManifest.claimLevel).toBe("selection");
    const discSetup = cliSetup({
      config: cliConfig({ tieBreakBudget: { maxTieBreakRate: 0 }, binding: discoveryBinding() }),
    });
    const discPort = makePort(rejectB("100 Rue B"));
    const discOutcome = await runJudgeCiteCli({ ...discSetup.options, partition: "discovery" }, { port: discPort });
    expect(discOutcome.tieBreakCapStopped).toBe(true);
    expect(discOutcome.exitCode).toBe(0);
    const calmSetup = cliSetup({ config: cliConfig({ tieBreakBudget: { maxTieBreakRate: 0 } }) });
    const calmPort = makePort();
    const calmOutcome = await runJudgeCiteCli(calmSetup.options, { port: calmPort });
    expect(calmOutcome.tieBreakCapStopped).toBe(false);
    expect(calmOutcome.exitCode).toBe(0);
  }, 120_000);

  it("discovery_run_stamps_claim_level_and_quarantines_cache", async () => {
    const specs = defaultSpecs();
    const firstSetup = cliSetup({
      config: cliConfig({ binding: discoveryBinding() }),
      runRef: "run-discovery-source",
    });
    const firstPort = makePort(rejectB("100 Rue B"));
    const first = await runJudgeCiteCli({ ...firstSetup.options, partition: "discovery" }, { port: firstPort });
    expect(first.claimLevel).toBe("discovery");
    expect(first.exitCode).toBe(0);
    const firstManifest = parseJudgeRunManifest(readJson(first.manifestFilePath));
    expect(firstManifest.claimLevel).toBe("discovery");
    expect(firstManifest.stubDigest).toBe(DIG("3"));
    expect(firstManifest.cardDigest).toBeNull();
    const tieKey = judgeKeyOf(citeUnitOf(specs[0]!, "cit-b1"), IT);
    const tieFile = parseJudgeTieBreak(readJson(first.tieBreakFilePath));
    expect(tieFile.records.map((record) => record.judgeKey)).toEqual([tieKey]);
    const entry = {
      judgeKey: tieKey,
      acceptable: true,
      reasonCode: "paraphrase-support",
      runRef: "run-discovery-source",
      sourceManifestDigest: firstManifest.manifestDigest,
      partition: "discovery",
      claimLevel: "discovery",
    };
    const provenance = [{
      manifestDigest: firstManifest.manifestDigest,
      primaryJudgeFileSha256: firstManifest.primaryJudgeFileSha256,
      auditPrimaryJudgeFileSha256: null,
      tieBreakFileSha256: firstManifest.tieBreakFileSha256,
      partition: "discovery",
      claimLevel: "discovery",
    }];
    const secondSetup = cliSetup({
      config: cliConfig({ binding: discoveryBinding(), cacheEntries: [entry], inputCacheProvenance: provenance }),
      runRef: "run-discovery-2",
    });
    const secondPort = makePort(rejectB("100 Rue B"));
    const second = await runJudgeCiteCli({ ...secondSetup.options, partition: "discovery" }, { port: secondPort });
    expect(second.cachedTieBreakHits).toBe(1);
    expect(secondPort.calls.some((call) => call.seat.identity.model === "model-c")).toBe(false);
    const devSetup = cliSetup({
      config: cliConfig({ binding: devBinding(), cacheEntries: [entry] }),
      runRef: "run-dev-3",
    });
    const devPort = makePort(rejectB("100 Rue B"));
    const devOutcome = await runJudgeCiteCli(devSetup.options, { port: devPort });
    expect(devOutcome.cachedTieBreakHits).toBe(0);
    expect(devPort.calls.some((call) => call.seat.identity.model === "model-c")).toBe(true);
  }, 120_000);

  it("binding_form_mismatch_refused_before_port_calls", async () => {
    const discPort = makePort();
    const discSetup = cliSetup({ config: cliConfig({ binding: devBinding() }) });
    const discSeen = await cliCodeOf(() => runJudgeCiteCli({ ...discSetup.options, partition: "discovery" }, { port: discPort }));
    expect(discSeen.startsWith("JUDGE_BINDING_CLAIM_MISMATCH|")).toBe(true);
    expect(discPort.calls).toEqual([]);
    expect(discPort.probes).toEqual([]);
    const devPort = makePort();
    const devSetup = cliSetup({ config: cliConfig({ binding: discoveryBinding() }) });
    const devSeen = await cliCodeOf(() => runJudgeCiteCli(devSetup.options, { port: devPort }));
    expect(devSeen.startsWith("JUDGE_BINDING_CLAIM_MISMATCH|")).toBe(true);
    expect(devPort.calls).toEqual([]);
    expect(devPort.probes).toEqual([]);
    expect(existsSync(join(devSetup.options.outDir, "judge-verdicts.json"))).toBe(false);
  }, 120_000);

  it("eval_open_and_unknown_partitions_refused_before_reads", async () => {
    const port = makePort();
    const openSeen = await cliCodeOf(() => runJudgeCiteCli({
      partition: "eval-open",
      bundlePath: "absent-bundle.json",
      configPath: "absent-config.json",
      outDir: "absent-out",
      runRef: "run-open",
    }, { port }));
    expect(openSeen.startsWith("EVAL_OPEN_REFUSED|")).toBe(true);
    const bogusSeen = await cliCodeOf(() => runJudgeCiteCli({
      partition: "production",
      bundlePath: "absent-bundle.json",
      configPath: "absent-config.json",
      outDir: "absent-out",
      runRef: "run-bogus",
    }, { port }));
    expect(bogusSeen.startsWith("JUDGE_PARTITION_REFUSED|")).toBe(true);
    expect(port.calls).toEqual([]);
    expect(port.probes).toEqual([]);
  });

  it("dev_run_writes_verifiable_evidence", async () => {
    const setup = cliSetup({ payloadFormUsed: true });
    const port = makePort(rejectB("100 Rue B"));
    const outcome = await runJudgeCiteCli(setup.options, { port });
    expect(outcome.exitCode).toBe(0);
    expect(outcome.partition).toBe("dev");
    expect(outcome.claimLevel).toBe("selection");
    expect(outcome.attemptedLiveTieBreakCalls).toBe(1);
    for (const path of [outcome.primaryFilePath, outcome.tieBreakFilePath, outcome.manifestFilePath]) {
      expect(statSync(path).mode & 0o777).toBe(0o600);
    }
    const callsBefore = port.calls.length;
    const probesBefore = port.probes.length;
    const bundle = {
      primaryFile: readJson(outcome.primaryFilePath),
      tieBreakFile: readJson(outcome.tieBreakFilePath),
      manifest: readJson(outcome.manifestFilePath),
    };
    const verified = verifyJudgeRunEvidence(bundle, outcome.citeResult.registered);
    expect(verified.partition).toBe("dev");
    expect(verified.claimLevel).toBe("selection");
    expect(port.calls.length).toBe(callsBefore);
    expect(port.probes.length).toBe(probesBefore);
  }, 120_000);

  it("default_port_peer_missing_refused_before_writes", async () => {
    const setup = cliSetup({ config: cliConfig({ trio: effectiveTrio }) });
    const seen = await cliCodeOf(() => runJudgeCiteCli(setup.options, { meshDeps: peerMissingMeshDeps }));
    expect(seen.startsWith("JUDGE_PORT_UNCONFIGURED|")).toBe(true);
    expect(existsSync(setup.options.outDir)).toBe(false);
  }, 120_000);
});

async function runMain(args: string[]): Promise<{ readonly exitCode: number; readonly errors: string[] }> {
  const previousArgv = process.argv;
  const previousExitCode = process.exitCode;
  const originalError = console.error;
  const originalExit = process.exit;
  const errors: string[] = [];
  console.error = (...items: unknown[]) => { errors.push(items.join(" ")); };
  process.exit = ((code?: string | number | null) => {
    throw new Error(`process.exit ${code ?? 0}`);
  }) as typeof process.exit;
  process.argv = ["node", "engram", ...args];
  try {
    await main();
    return { exitCode: typeof process.exitCode === "number" ? process.exitCode : 0, errors };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const match = message.match(/^process\.exit (\d+)/);
    if (match) {
      return { exitCode: Number(match[1]), errors };
    }
    return { exitCode: 1, errors: [...errors, message] };
  } finally {
    process.argv = previousArgv;
    process.exitCode = previousExitCode;
    console.error = originalError;
    process.exit = originalExit;
  }
}

describe("eval judge CLI registration (EM-J3b/L08b)", () => {
  it("cli_main_registers_judge_run", async () => {
    const { exitCode, errors } = await runMain([
      "judge", "run",
      "--partition", "test",
      "--bundle", "absent-bundle.json",
      "--config", "absent-config.json",
      "--out", "absent-out",
      "--run-ref", "run-main-test",
    ]);
    expect(exitCode).not.toBe(0);
    expect(errors.join("\n")).toContain("test requires EM-T2");
  });
});

// L08b (M2 carried): every refusal leaves an isolated output path untouched.
describe("eval judge refusal zero-write invariant (EM-J3b fixr1 M2)", () => {
  const isolatedOut = (): { dir: string; outDir: string } => {
    const dir = scratchDir();
    writeFileSync(join(dir, "keep.txt"), "keep\n", "utf8");
    return { dir, outDir: join(dir, "out") };
  };
  const expectUntouched = (dir: string, outDir: string): void => {
    expect(existsSync(outDir)).toBe(false);
    expect(readdirSync(dir)).toEqual(["keep.txt"]);
    expect(readFileSync(join(dir, "keep.txt"), "utf8")).toBe("keep\n");
  };

  it("partition_refusals_create_no_output_directory", async () => {
    const port = makePort();
    const cases: readonly { partition: string; code: string }[] = [
      { partition: "test", code: "TEST_REQUIRES_EM_T2|" },
      { partition: "eval-sealed", code: "EVAL_SEALED_REFUSED|" },
      { partition: "eval-open", code: "EVAL_OPEN_REFUSED|" },
      { partition: "production", code: "JUDGE_PARTITION_REFUSED|" },
    ];
    for (const entry of cases) {
      const { dir, outDir } = isolatedOut();
      const seen = await cliCodeOf(() => runJudgeCiteCli({
        partition: entry.partition,
        bundlePath: "absent-bundle.json",
        configPath: "absent-config.json",
        outDir,
        runRef: "run-zero-write",
      }, { port }));
      expect(seen.startsWith(entry.code)).toBe(true);
      expectUntouched(dir, outDir);
    }
    expect(port.calls).toEqual([]);
    expect(port.probes).toEqual([]);
  });

  it("binding_and_config_and_port_refusals_create_no_output_directory", async () => {
    const bindingSetup = cliSetup({ config: cliConfig({ binding: devBinding() }) });
    const bindingParent = isolatedOut();
    const bindingPort = makePort();
    const bindingSeen = await cliCodeOf(() => runJudgeCiteCli({
      ...bindingSetup.options,
      partition: "discovery",
      outDir: bindingParent.outDir,
    }, { port: bindingPort }));
    expect(bindingSeen.startsWith("JUDGE_BINDING_CLAIM_MISMATCH|")).toBe(true);
    expectUntouched(bindingParent.dir, bindingParent.outDir);
    expect(bindingPort.calls).toEqual([]);
    const configSetup = cliSetup({});
    const configParent = isolatedOut();
    writeFileSync(configSetup.options.configPath, '{"surprise":true}\n', "utf8");
    const configPort = makePort();
    const configSeen = await cliCodeOf(() => runJudgeCiteCli({
      ...configSetup.options,
      outDir: configParent.outDir,
    }, { port: configPort }));
    expect(configSeen).toContain("judge-cite cli config");
    expectUntouched(configParent.dir, configParent.outDir);
    expect(configPort.calls).toEqual([]);
    const portSetup = cliSetup({ config: cliConfig({ trio: effectiveTrio }) });
    const portParent = isolatedOut();
    const portSeen = await cliCodeOf(() => runJudgeCiteCli({
      ...portSetup.options,
      outDir: portParent.outDir,
    }, { meshDeps: peerMissingMeshDeps }));
    expect(portSeen.startsWith("JUDGE_PORT_UNCONFIGURED|")).toBe(true);
    expectUntouched(portParent.dir, portParent.outDir);
  }, 120_000);
});

// L08b (M4 carried): closed configuration refused before dispatch or writes.
describe("eval judge CLI closed configuration (EM-J3b fixr1 M4)", () => {
  const expectConfigRefusal = async (config: CliConfigShape, messagePart: string): Promise<void> => {
    const setup = cliSetup({ config });
    const port = makePort();
    const seen = await cliCodeOf(() => runJudgeCiteCli(setup.options, { port }));
    expect(seen).toContain(messagePart);
    expect(port.calls).toEqual([]);
    expect(port.probes).toEqual([]);
    expect(existsSync(setup.options.outDir)).toBe(false);
  };

  it("unknown_config_key_refused_before_dispatch_or_writes", async () => {
    const config = { ...cliConfig(), surprise: true } as CliConfigShape;
    await expectConfigRefusal(config, "judge-cite cli config must be closed");
  }, 120_000);

  it("missing_required_config_key_refused_before_dispatch_or_writes", async () => {
    const config = { ...cliConfig() } as Record<string, unknown>;
    delete config.trio;
    await expectConfigRefusal(config as unknown as CliConfigShape, "judge-cite cli config is missing required key trio");
  }, 120_000);

  it("malformed_config_shapes_refused_before_dispatch_or_writes", async () => {
    for (const body of ["[1,2]\n", '"text"\n', "null\n"]) {
      const setup = cliSetup({});
      writeFileSync(setup.options.configPath, body, "utf8");
      const port = makePort();
      const seen = await cliCodeOf(() => runJudgeCiteCli(setup.options, { port }));
      expect(seen).toContain("judge-cite cli config must be an object");
      expect(port.calls).toEqual([]);
      expect(port.probes).toEqual([]);
      expect(existsSync(setup.options.outDir)).toBe(false);
    }
    await expectConfigRefusal(cliConfig({ budgetDigest: "not-a-digest" }), "issuance digests must be 64-hex");
  }, 120_000);
});

// L08b (M3 carried): offline validate/export/verify/--resume library paths.
interface EgressTraps {
  readonly attempts: readonly string[];
  readonly restore: () => void;
}
function installEgressTraps(): EgressTraps {
  const attempts: string[] = [];
  const trap = (name: string) => (): never => {
    attempts.push(name);
    throw new Error(`egress trap: ${name}`);
  };
  const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((() => {
    attempts.push("fetch");
    throw new Error("egress trap: fetch");
  }) as typeof fetch);
  const patched: { target: Record<string, unknown>; key: string; original: unknown }[] = [];
  const patch = (target: object, key: string, name: string): void => {
    const record = target as Record<string, unknown>;
    patched.push({ target: record, key, original: record[key] });
    record[key] = trap(name);
  };
  patch(http, "request", "http.request");
  patch(http, "get", "http.get");
  patch(https, "request", "https.request");
  patch(https, "get", "https.get");
  patch(net, "connect", "net.connect");
  patch(net, "createConnection", "net.createConnection");
  return {
    attempts,
    restore: () => {
      fetchSpy.mockRestore();
      for (const entry of [...patched].reverse()) {
        entry.target[entry.key] = entry.original;
      }
    },
  };
}

describe("eval judge offline zero-egress execution (EM-J3b fixr1 M3)", () => {
  it("offline_validate_export_verify_resume_make_zero_egress_attempts", async () => {
    const setup = cliSetup({ payloadFormUsed: true });
    const port = makePort(rejectB("100 Rue B"));
    const outcome = await runJudgeCiteCli(setup.options, { port });
    const primaryFile = readJson(outcome.primaryFilePath);
    const streamRef = { scopeRef: ONT.scopeRef, subjectRef: fx.entityId as string, slot: "office[0].street" };
    const aiRest = {
      ...fx.aiRest,
      stream: streamRef,
      template: ONT.templateRef,
      profile: ONT.profilePin,
      pinsDigest: digestOfPreimage({
        template: ONT.templateRef,
        profile: ONT.profilePin,
        ruleSheet: ONT.ruleSheetPin,
        fieldSchema: ONT.fieldSchemaPin,
      }),
      resultDigest: CDIG,
      revision: 1,
      expectedRevision: 0,
      replacesHuman: null,
      commandDigest: CDIG,
      authorityReceiptRef: `local-ai:${CDIG}`,
      subjectVersion: SV,
      actor: { ...fx.aiRest.actor, promptDigest: CDIG },
      action: { kind: "assert", value: { kind: "field", schema: ONT.fieldSchemaPin, field: "office.street", value: "100 Rue B" } },
    };
    const aiEntry: Entry = parseEntry({ ...aiRest, contentDigest: digestOfPreimage(aiRest) }, { live: false });
    const slot: EntityFieldSlot = {
      slotKey: "office[0].street",
      groupKey: "office[0]",
      groupRole: "member",
      fieldName: "office",
      subFieldName: "street",
      fieldPath: "office.street",
      label: "office[0].street",
      citations: [],
      proposed: {
        aiRevision: 1,
        valueRef: { revision: 1, contentDigest: aiEntry.contentDigest },
        value: "100 Rue B",
        ambiguous: false,
      },
      currentState: computeSlotVerdictState([aiEntry], { fieldPath: "office.street" }, {
        stream: streamRef,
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
        entityId: fx.entityId as string,
        displayLabel: "Item 001",
        partition: "eval",
        subjectVersion: SV,
        sources: [],
        slots: [slot],
      }],
      streams: [{
        stream: streamRef,
        subjectVersion: SV,
        partition: "eval",
        entries: [aiEntry] as unknown as Record<string, unknown>[],
      }],
    };
    const bundle = { ...core, bundleDigest: bundleDigestOf(core) };
    const streams = core.streams as Record<string, unknown>[];
    const ledger = {
      schema: "engram.citation-validator.verdicts/v1",
      bundleDigest: bundle.bundleDigest,
      authorRef: "reviewer:synth",
      partitionScope: "eval",
      profile: { id: bundle.profile.id, version: bundle.profile.version },
      ontology: {
        profileId: ONT.profileId,
        profileVersion: ONT.profileVersion,
        templateDigestSha256: ONT.templateRef.templateDigestSha256,
      },
      streams,
      verdictsDigest: digestOfPreimage(streams),
    };
    const halfOpts = { half: "eval" as const, halfMap: { [fx.entityId as string]: "eval" } };
    const traps = installEgressTraps();
    try {
      const validated = parseBundleManifest(bundle);
      expect(validated.bundleDigest).toBe(bundle.bundleDigest);
      const judgeFile = parseJudgeVerdicts(primaryFile);
      expect(judgeFile.records.length).toBeGreaterThan(0);
      const exported = exportLedger(bundle, ledger, "verdicts", { ...halfOpts, judgeVerdicts: primaryFile });
      const data = exported.data as Record<string, unknown>;
      expect(Array.isArray(data.effective)).toBe(true);
      expect(typeof data.judgeEvidenceDigest).toBe("string");
      expect(String(data.judgeEvidenceDigest)).toMatch(/^[0-9a-f]{64}$/);
      const parsed = parseVerdictLedger(data);
      expect(parsed.effective).toEqual([]);
      const verified = verifyJudgeRunEvidence({
        primaryFile,
        tieBreakFile: readJson(outcome.tieBreakFilePath),
        manifest: readJson(outcome.manifestFilePath),
      }, outcome.citeResult.registered);
      expect(verified.claimLevel).toBe("selection");
      const resumed = resumeBundle(bundle, data, { ...halfOpts, judgeVerdicts: primaryFile });
      expect(typeof resumed.bundle.bundleDigest).toBe("string");
      expect(resumed.bundle.bundleDigest).toHaveLength(64);
    } finally {
      traps.restore();
    }
    expect(traps.attempts).toEqual([]);
    expect(port.calls.length).toBeGreaterThan(0);
  }, 120_000);
});
