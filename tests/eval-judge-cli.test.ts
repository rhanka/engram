// EM-J3b RED->GREEN: CLI `engram judge run` for J-CITE (SPEC s1 rule 4/5,
// s11 EM-J3b + RED 1554-1555; PLAN L08). discovery|dev only; test refused
// (test requires EM-T2), eval-sealed refused (sealed requires EM-J3c);
// non-discovery cap-stop exits non-zero; offline commands stay egress-free.
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { join } from "node:path";
import { Command } from "commander";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PROFILE_PIN, TEMPLATE_REF, UNVERIFIED_RULE_SHEET_PIN } from "../src/annotation-trust/profile.js";
import { bundleDigestOf } from "../src/citation-validator/schemas.js";
import type {
  AnnotationOntologyContext, CitationValidatorBundleManifest, EntityFieldSlot, ValidationEntityItem,
} from "../src/citation-validator/types.js";
import { main } from "../src/cli.js";
import { parseEntry } from "../src/annotation-trust/parse.js";
import type { Entry } from "../src/annotation-trust/types.js";
import { exportLedger } from "../src/citation-validator/export.js";
import { computeSlotVerdictState } from "../src/citation-validator/iterator.js";
import { resumeBundle } from "../src/citation-validator/resume.js";
import { parseBundleManifest, parseJudgeVerdicts, parseVerdictLedger } from "../src/citation-validator/schemas.js";
import { parseJudgeRunManifest } from "../src/eval/judge-manifest.js";
import {
  JUDGE_MESH_OWNER_SCOPE_ENV,
  createMeshJudgePort,
  createProductionJudgePort,
  verdictOutcomeOfText,
  type JudgeMeshClient,
  type JudgeMeshRequest,
} from "../src/eval/judge-cite-cli-mesh-port.js";
import { registerJudgeCommands } from "../src/eval/judge-cite-cli-register.js";
import { runJudgeCiteCli, type JudgeCiteCliDeps, type JudgeCiteCliOptions } from "../src/eval/judge-cite-cli.js";
import { createEnvCredentialPort } from "../src/eval/judge-cite-cli-port.js";
import { digestOfPreimage } from "../src/ontology-guardian/canonical.js";
import { judgeKeyOf } from "../src/eval/judge-key.js";
import { parseJudgeTieBreak } from "../src/eval/judge-tiebreak.js";
import type { ExecutionPort, SeatCallOutcome, SeatRequest } from "../src/eval/judge-run.js";
import type { JudgeCiteUnit, JudgeIdentity, JudgeSeat } from "../src/eval/judge-types.js";
import { verifyJudgeRunEvidence } from "../src/eval/judge-verify.js";

const DIG = (c: string): string => c.repeat(64);
const SRC1 = DIG("a");
const SRC2 = DIG("b");
const SV = DIG("1");
const CDIG = DIG("f");
const fx = JSON.parse(readFileSync(new URL("./fixtures/citation-validator/replay-base.v1.json", import.meta.url), "utf8"));
const ONT: AnnotationOntologyContext = {
  profileId: "annotation-trust-feedback",
  profileVersion: "0.2.3",
  templateRef: TEMPLATE_REF as AnnotationOntologyContext["templateRef"],
  profilePin: PROFILE_PIN,
  ruleSheetPin: UNVERIFIED_RULE_SHEET_PIN,
  fieldSchemaPin: { id: "synth-schema", version: "1.0.0", contentDigest: CDIG },
  scopeRef: fx.scopeRef,
};
const IA: JudgeIdentity = { model: "model-a", modelVersion: null, promptDigest: DIG("c"), promptId: "rubric-1" };
const IB: JudgeIdentity = { model: "model-b", modelVersion: "v1", promptDigest: DIG("d"), promptId: "rubric-1" };
const IT: JudgeIdentity = { model: "model-c", modelVersion: "v2", promptDigest: DIG("e"), promptId: "rubric-1" };
const seatOf = (seatId: string, identity: JudgeIdentity): JudgeSeat => ({ provider: "mesh", seatId, identity });
const TRIO = {
  primaryA: seatOf("atlas-seat-1", IA),
  primaryB: seatOf("boreal-seat-1", IB),
  tieBreaker: seatOf("coral-seat-1", IT),
};

interface CiteSpecCitation {
  readonly citationId: string;
  readonly quote: string | null;
  readonly sha: string | null;
}
interface CiteSpec {
  readonly entityId: string;
  readonly slotKey: string;
  readonly fieldPath: string;
  readonly value: string | null;
  readonly citations: readonly CiteSpecCitation[];
}
function slotOf(spec: CiteSpec): EntityFieldSlot {
  const citations = spec.citations.map((c) => ({
    citationId: c.citationId,
    sourceId: c.sha,
    sourceSha256: c.sha,
    quote: c.quote,
    locators: {},
    groundingStatus: "exact" as const,
    ontologyCitation: c.sha === null ? null : {
      source_file: `snapshots/${c.sha}.html`,
      docSha: c.sha,
      modality: "html" as const,
      quote: c.quote ?? "",
      confidence: "EXTRACTED" as const,
    },
  }));
  return {
    slotKey: spec.slotKey,
    groupKey: null,
    fieldName: "office",
    subFieldName: null,
    fieldPath: spec.fieldPath,
    label: spec.slotKey,
    citations,
    currentState: {
      revision: 1,
      subjectVersion: SV,
      aiRevision: 1,
      aiValidation: null,
      displayedAiRevisions: [],
      humanHead: null,
      effectiveValue: spec.value,
      trust: "provisional",
      stale: false,
      allowedActions: [],
    },
    proposed: {
      aiRevision: 1,
      valueRef: { revision: 1, contentDigest: CDIG },
      value: spec.value,
      ambiguous: false,
    },
  };
}
function manifestOf(specs: readonly CiteSpec[]): CitationValidatorBundleManifest {
  const shas: string[] = [];
  for (const spec of specs) {
    for (const c of spec.citations) {
      if (c.sha !== null && !shas.includes(c.sha)) {
        shas.push(c.sha);
      }
    }
  }
  const entityIds: string[] = [];
  for (const spec of specs) {
    if (!entityIds.includes(spec.entityId)) {
      entityIds.push(spec.entityId);
    }
  }
  const entities: ValidationEntityItem[] = entityIds.map((entityId) => ({
    entityId,
    displayLabel: `Item ${entityId}`,
    subjectVersion: SV,
    sources: shas.map((sha) => ({
      sourceId: sha,
      sha256: sha,
      modality: "html" as const,
      displayLabel: `Document ${sha.slice(0, 8)}`,
    })),
    slots: specs.filter((s) => s.entityId === entityId).map(slotOf),
  }));
  const sources: Record<string, unknown> = {};
  for (const sha of shas) {
    sources[sha] = { kind: "html", sourceId: sha, sha256: sha, sanitizedHtml: "<p>x</p>" };
  }
  const streams = specs.map((spec) => ({
    stream: { scopeRef: fx.scopeRef, subjectRef: spec.entityId, slot: spec.slotKey },
    subjectVersion: SV,
    entries: [],
  }));
  const core = {
    ...fx.bundleBase,
    mode: "review-proposed",
    partitionScope: "eval",
    ontology: ONT,
    entities,
    sources,
    streams,
  };
  return { ...core, bundleDigest: bundleDigestOf(core) } as CitationValidatorBundleManifest;
}
function payloadForm(manifest: CitationValidatorBundleManifest): { manifest: unknown; payload: unknown } {
  const m = manifest as unknown as Record<string, unknown>;
  const payload = {
    schema: "engram.citation-validator.payload/v1",
    bundleDigest: manifest.bundleDigest,
    sources: m.sources,
    entities: m.entities,
    streams: m.streams,
  };
  const head: Record<string, unknown> = {
    schema: m.schema,
    bundleDigest: manifest.bundleDigest,
    createdAt: m.createdAt,
    profile: m.profile,
    mode: m.mode,
    partitionScope: m.partitionScope,
    ontology: m.ontology,
    fieldSchema: m.fieldSchema,
    rejectReasons: m.rejectReasons,
    payloadRef: {
      islandId: "engram-cv-payload",
      encoding: "gzip+base64",
      compressedBytes: 1,
      uncompressedSha256: DIG("9"),
    },
  };
  return { manifest: head, payload };
}

type ScriptVerdict = { readonly acceptable: boolean; readonly reasonCode?: "paraphrase-support" | "contradicted" };
type ScriptEntry = ScriptVerdict | "abstained" | "failed" | "unavailable";
interface FixturePort extends ExecutionPort {
  readonly calls: SeatRequest[];
  readonly probes: SeatRequest[];
}
function makePort(script: Readonly<Record<string, ScriptEntry>> = {}): FixturePort {
  const calls: SeatRequest[] = [];
  const probes: SeatRequest[] = [];
  const keyOf = (request: SeatRequest): string => `${request.seat.identity.model}|${request.payload.quote}`;
  const planned = (request: SeatRequest): ScriptEntry | undefined => script[keyOf(request)];
  return {
    calls,
    probes,
    availability: (request) => {
      probes.push(request);
      if (planned(request) === "unavailable") {
        return "unavailable";
      }
      return "available";
    },
    call: (request) => {
      calls.push(request);
      const entry = planned(request);
      let outcome: SeatCallOutcome = { kind: "verdict", acceptable: true, reasonCode: "paraphrase-support" };
      if (entry === "abstained") {
        outcome = { kind: "abstained" };
      } else if (entry === "failed") {
        outcome = { kind: "failed", subCause: "timeout" };
      } else if (entry !== undefined && entry !== "unavailable") {
        outcome = entry.reasonCode === undefined
          ? { kind: "verdict", acceptable: entry.acceptable }
          : { kind: "verdict", acceptable: entry.acceptable, reasonCode: entry.reasonCode };
      }
      return outcome;
    },
  };
}
const rejectB = (quote: string): Record<string, ScriptEntry> => ({
  [`model-b|${quote}`]: { acceptable: false, reasonCode: "contradicted" },
});
function defaultSpecs(): CiteSpec[] {
  return [
    {
      entityId: "pkt-b",
      slotKey: "office[0].street",
      fieldPath: "office.street",
      value: "100 Rue B",
      citations: [{ citationId: "cit-b1", quote: "100 Rue B", sha: SRC1 }],
    },
    {
      entityId: "pkt-a",
      slotKey: "office[0].street",
      fieldPath: "office.street",
      value: "200 Rue A",
      citations: [{ citationId: "cit-a1", quote: "200 Rue A", sha: SRC2 }],
    },
  ];
}
function citeUnitOf(spec: CiteSpec, citationId: string): JudgeCiteUnit {
  const citation = spec.citations.find((c) => c.citationId === citationId)!;
  return {
    citationId: citation.citationId,
    quote: citation.quote!,
    sourceSha256: citation.sha!,
    value: spec.value!,
    fieldPath: spec.fieldPath,
  };
}
interface CliConfigShape {
  trio: unknown;
  tieBreakBudget: unknown;
  tieBreakPartitions: unknown;
  sealedMakerAllowlist: unknown;
  binding: Record<string, unknown>;
  budgetDigest: string;
  custodyDigest: string;
  auditUnitIds?: unknown;
  inputCacheProvenance?: unknown;
  cacheEntries?: unknown;
}
function discoveryBinding(): Record<string, unknown> {
  return {
    cardDigest: null,
    stubDigest: DIG("3"),
    datasetDigest: null,
    extractionRunDigest: DIG("5"),
    judgeConfigId: "cfg-stub",
    judgeConfigDigest: DIG("6"),
    tuningRecordDigest: null,
    testSelectionDigest: null,
    seatMakers: { primaryA: "atlas", primaryB: "boreal", tieBreaker: "coral" },
  };
}
function devBinding(): Record<string, unknown> {
  return {
    cardDigest: DIG("4"),
    stubDigest: null,
    datasetDigest: DIG("7"),
    extractionRunDigest: DIG("5"),
    judgeConfigId: "cfg-1",
    judgeConfigDigest: DIG("6"),
    tuningRecordDigest: null,
    testSelectionDigest: null,
    seatMakers: { primaryA: "atlas", primaryB: "boreal", tieBreaker: "coral" },
  };
}
function cliConfig(over: Partial<CliConfigShape> = {}): CliConfigShape {
  const base: CliConfigShape = {
    trio: TRIO,
    tieBreakBudget: { maxTieBreakRate: 1 },
    tieBreakPartitions: ["dev", "discovery"],
    sealedMakerAllowlist: [],
    binding: devBinding(),
    budgetDigest: DIG("1"),
    custodyDigest: DIG("2"),
  };
  return { ...base, ...over };
}
const scratchDir = (): string => mkdtempSync(join(process.cwd(), ".tmp", "judge-cli-"));
function writeJson(path: string, value: unknown): string {
  writeFileSync(path, `${JSON.stringify(value)}\n`, "utf8");
  return path;
}
const readJson = (path: string): Record<string, unknown> => JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
interface CliRunSetup {
  readonly options: JudgeCiteCliOptions;
  readonly dir: string;
}
function cliSetup(over: {
  readonly specList?: readonly CiteSpec[];
  readonly config?: CliConfigShape;
  readonly payloadFormUsed?: boolean;
  readonly runRef?: string;
} = {}): CliRunSetup {
  const dir = scratchDir();
  const specs = over.specList ?? defaultSpecs();
  const manifest = manifestOf(specs);
  const form = over.payloadFormUsed === true ? payloadForm(manifest) : null;
  const bundlePath = writeJson(join(dir, "bundle-manifest.json"), form === null ? manifest : form.manifest);
  const payloadPath = form === null ? undefined : writeJson(join(dir, "bundle-payload.json"), form.payload);
  const configPath = writeJson(join(dir, "judge-run-config.json"), over.config ?? cliConfig());
  const options: JudgeCiteCliOptions = {
    partition: "dev",
    bundlePath,
    ...(payloadPath === undefined ? {} : { payloadPath }),
    configPath,
    outDir: join(dir, "out"),
    runRef: over.runRef ?? "run-cli-1",
  };
  return { options, dir };
}
const cliCodeOf = (run: () => unknown): string => {
  try {
    run();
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

describe("eval judge CLI (EM-J3b, SPEC s11)", () => {
  it("cli_and_validators_zero_egress_boundary", () => {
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
    const port = makePort();
    const refused = cliCodeOf(() => runJudgeCiteCli({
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

  it("judge_run_refuses_test_until_em_t2_without_reading_sources", () => {
    const port = makePort();
    const seen = cliCodeOf(() => runJudgeCiteCli({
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

  it("judge_run_refuses_eval_sealed_until_em_j3c", () => {
    const port = makePort();
    const seen = cliCodeOf(() => runJudgeCiteCli({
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

  it("non_discovery_cap_stop_exits_nonzero", () => {
    const capped = cliConfig({ tieBreakBudget: { maxTieBreakRate: 0 }, binding: devBinding() });
    const devSetup = cliSetup({ config: capped });
    const devPort = makePort(rejectB("100 Rue B"));
    const devOutcome = runJudgeCiteCli(devSetup.options, { port: devPort });
    expect(devOutcome.tieBreakCapStopped).toBe(true);
    expect(devOutcome.exitCode).toBe(1);
    const devManifest = parseJudgeRunManifest(readJson(devOutcome.manifestFilePath));
    expect(devManifest.tieBreakCapStopped).toBe(true);
    expect(devManifest.claimLevel).toBe("selection");
    const discSetup = cliSetup({
      config: cliConfig({ tieBreakBudget: { maxTieBreakRate: 0 }, binding: discoveryBinding() }),
    });
    const discPort = makePort(rejectB("100 Rue B"));
    const discOutcome = runJudgeCiteCli({ ...discSetup.options, partition: "discovery" }, { port: discPort });
    expect(discOutcome.tieBreakCapStopped).toBe(true);
    expect(discOutcome.exitCode).toBe(0);
    const calmSetup = cliSetup({ config: cliConfig({ tieBreakBudget: { maxTieBreakRate: 0 } }) });
    const calmPort = makePort();
    const calmOutcome = runJudgeCiteCli(calmSetup.options, { port: calmPort });
    expect(calmOutcome.tieBreakCapStopped).toBe(false);
    expect(calmOutcome.exitCode).toBe(0);
  }, 120_000);

  it("discovery_run_stamps_claim_level_and_quarantines_cache", () => {
    const specs = defaultSpecs();
    const firstSetup = cliSetup({
      config: cliConfig({ binding: discoveryBinding() }),
      runRef: "run-discovery-source",
    });
    const firstPort = makePort(rejectB("100 Rue B"));
    const first = runJudgeCiteCli({ ...firstSetup.options, partition: "discovery" }, { port: firstPort });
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
    const second = runJudgeCiteCli({ ...secondSetup.options, partition: "discovery" }, { port: secondPort });
    expect(second.cachedTieBreakHits).toBe(1);
    expect(secondPort.calls.some((call) => call.seat.identity.model === "model-c")).toBe(false);
    const devSetup = cliSetup({
      config: cliConfig({ binding: devBinding(), cacheEntries: [entry] }),
      runRef: "run-dev-3",
    });
    const devPort = makePort(rejectB("100 Rue B"));
    const devOutcome = runJudgeCiteCli(devSetup.options, { port: devPort });
    expect(devOutcome.cachedTieBreakHits).toBe(0);
    expect(devPort.calls.some((call) => call.seat.identity.model === "model-c")).toBe(true);
  }, 120_000);

  it("binding_form_mismatch_refused_before_port_calls", () => {
    const discPort = makePort();
    const discSetup = cliSetup({ config: cliConfig({ binding: devBinding() }) });
    const discSeen = cliCodeOf(() => runJudgeCiteCli({ ...discSetup.options, partition: "discovery" }, { port: discPort }));
    expect(discSeen.startsWith("JUDGE_BINDING_CLAIM_MISMATCH|")).toBe(true);
    expect(discPort.calls).toEqual([]);
    expect(discPort.probes).toEqual([]);
    const devPort = makePort();
    const devSetup = cliSetup({ config: cliConfig({ binding: discoveryBinding() }) });
    const devSeen = cliCodeOf(() => runJudgeCiteCli(devSetup.options, { port: devPort }));
    expect(devSeen.startsWith("JUDGE_BINDING_CLAIM_MISMATCH|")).toBe(true);
    expect(devPort.calls).toEqual([]);
    expect(devPort.probes).toEqual([]);
    expect(existsSync(join(devSetup.options.outDir, "judge-verdicts.json"))).toBe(false);
  }, 120_000);

  it("eval_open_and_unknown_partitions_refused_before_reads", () => {
    const port = makePort();
    const openSeen = cliCodeOf(() => runJudgeCiteCli({
      partition: "eval-open",
      bundlePath: "absent-bundle.json",
      configPath: "absent-config.json",
      outDir: "absent-out",
      runRef: "run-open",
    }, { port }));
    expect(openSeen.startsWith("EVAL_OPEN_REFUSED|")).toBe(true);
    const bogusSeen = cliCodeOf(() => runJudgeCiteCli({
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

  it("env_port_fails_closed_and_reads_credentials_from_env_only", () => {
    const directSeat: JudgeSeat = { provider: "anthropic", seatId: "seat-x", identity: IA };
    const request = (seat: JudgeSeat): SeatRequest => ({
      seat,
      payload: {
        judgeType: "J-CITE",
        judge: seat.identity,
        value: "100 Rue B",
        fieldPath: "office.street",
        quote: "100 Rue B",
        sourceSha256: SRC1,
      },
      credential: null,
    });
    const absent = createEnvCredentialPort({});
    expect(absent.availability(request(directSeat))).toBe("unavailable");
    const present = createEnvCredentialPort({ ANTHROPIC_API_KEY: "fake-test-credential" });
    expect(present.availability(request(directSeat))).toBe("available");
    const blank = createEnvCredentialPort({ ANTHROPIC_API_KEY: "   " });
    expect(blank.availability(request(directSeat))).toBe("unavailable");
    expect(() => present.call(request(directSeat))).toThrow(/JUDGE_PORT_UNCONFIGURED/);
    const meshSeat: JudgeSeat = { provider: "mesh", seatId: "atlas-seat-1", identity: IA };
    expect(absent.availability(request(meshSeat))).toBe("available");
    const setup = cliSetup({});
    const seen = cliCodeOf(() => runJudgeCiteCli(setup.options, { env: {} }));
    expect(seen.startsWith("JUDGE_PORT_UNCONFIGURED|")).toBe(true);
    expect(existsSync(join(setup.options.outDir, "judge-verdicts.json"))).toBe(false);
    const names = existsSync(setup.options.outDir) ? readdirSync(setup.options.outDir) : [];
    expect(names.filter((name) => name.endsWith(".json"))).toEqual([]);
    expect(statSync(setup.dir).isDirectory()).toBe(true);
  }, 120_000);

  it("dev_run_writes_verifiable_evidence", () => {
    const setup = cliSetup({ payloadFormUsed: true });
    const port = makePort(rejectB("100 Rue B"));
    const outcome = runJudgeCiteCli(setup.options, { port });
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

describe("eval judge CLI registration (EM-J3b)", () => {
  afterEach(() => {
    process.exitCode = undefined;
  });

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

// fixr1 (B1): the production mesh port over the llm-mesh bridge seam. Tests
// inject a fake mesh client only; no network is reachable from this file.
interface FakeMeshClient extends JudgeMeshClient {
  readonly judgeRequests: JudgeMeshRequest[];
  readonly probedSeats: JudgeSeat[];
}
function makeMeshClient(script: Readonly<Record<string, ScriptEntry>> = {}): FakeMeshClient {
  const judgeRequests: JudgeMeshRequest[] = [];
  const probedSeats: JudgeSeat[] = [];
  const keyOf = (request: JudgeMeshRequest): string => `${request.seat.identity.model}|${request.payload.quote}`;
  return {
    judgeRequests,
    probedSeats,
    availability: (seat) => {
      probedSeats.push(seat);
      return "available";
    },
    judge: (request) => {
      judgeRequests.push(request);
      const entry = script[keyOf(request)];
      if (entry === "abstained") {
        return { kind: "abstained" };
      }
      if (entry === "failed") {
        return { kind: "failed", subCause: "timeout" };
      }
      if (entry !== undefined && entry !== "unavailable") {
        return entry.reasonCode === undefined
          ? { kind: "verdict", acceptable: entry.acceptable }
          : { kind: "verdict", acceptable: entry.acceptable, reasonCode: entry.reasonCode };
      }
      return { kind: "verdict", acceptable: true, reasonCode: "paraphrase-support" };
    },
  };
}
const seatRequestOf = (seat: JudgeSeat): SeatRequest => ({
  seat,
  payload: {
    judgeType: "J-CITE",
    judge: seat.identity,
    value: "100 Rue B",
    fieldPath: "office.street",
    quote: "100 Rue B",
    sourceSha256: SRC1,
  },
  credential: null,
});

describe("eval judge CLI mesh port (EM-J3b fixr1 B1)", () => {
  it("mesh_client_runs_the_handler_without_a_port_and_stays_credential_free", () => {
    const client = makeMeshClient(rejectB("100 Rue B"));
    const setup = cliSetup({ payloadFormUsed: true });
    const outcome = runJudgeCiteCli(setup.options, { meshClient: client });
    expect(outcome.exitCode).toBe(0);
    expect(outcome.attemptedLiveTieBreakCalls).toBe(1);
    expect(client.judgeRequests.length).toBeGreaterThan(0);
    expect(client.probedSeats.map((seat) => seat.seatId)).toContain("atlas-seat-1");
    for (const request of client.judgeRequests) {
      expect(Object.keys(request.payload).sort()).toEqual(
        ["fieldPath", "judge", "judgeType", "quote", "sourceSha256", "value"],
      );
      expect(Object.keys(request).sort()).toEqual(["payload", "seat"]);
    }
    expect(JSON.stringify(client.judgeRequests)).not.toContain("credential");
    const verified = verifyJudgeRunEvidence({
      primaryFile: readJson(outcome.primaryFilePath),
      tieBreakFile: readJson(outcome.tieBreakFilePath),
      manifest: readJson(outcome.manifestFilePath),
    }, outcome.citeResult.registered);
    expect(verified.claimLevel).toBe("selection");
  }, 120_000);

  it("mesh_port_adapter_validates_client_outcomes_closed", () => {
    const badClient: JudgeMeshClient = {
      availability: () => "available",
      judge: () => ({ kind: "verdict", acceptable: "yes" }) as unknown as SeatCallOutcome,
    };
    const port = createMeshJudgePort(badClient);
    const seat: JudgeSeat = { provider: "mesh", seatId: "atlas-seat-1", identity: IA };
    expect(port.availability(seatRequestOf(seat))).toBe("available");
    expect(() => port.call(seatRequestOf(seat))).toThrow(/verdict acceptable must be boolean/);
    const setup = cliSetup({});
    const seen = cliCodeOf(() => runJudgeCiteCli(setup.options, { meshClient: badClient }));
    expect(seen).toContain("verdict acceptable must be boolean");
    expect(existsSync(setup.options.outDir)).toBe(false);
  }, 120_000);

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

  it("production_port_fails_closed_only_when_the_mesh_is_not_configured", () => {
    const meshSeat: JudgeSeat = { provider: "mesh", seatId: "atlas-seat-1", identity: IA };
    const directSeat: JudgeSeat = { provider: "anthropic", seatId: "seat-x", identity: IA };
    const unconfigured = createProductionJudgePort({ env: {} });
    expect(() => unconfigured.availability(seatRequestOf(meshSeat))).toThrow(/JUDGE_PORT_UNCONFIGURED/);
    expect(() => unconfigured.call(seatRequestOf(meshSeat))).toThrow(/JUDGE_PORT_UNCONFIGURED/);
    expect(unconfigured.availability(seatRequestOf(directSeat))).toBe("unavailable");
    const withCredential = createProductionJudgePort({ env: { ANTHROPIC_API_KEY: "fake-test-credential" } });
    expect(withCredential.availability(seatRequestOf(directSeat))).toBe("available");
    const noBridge = createProductionJudgePort({
      env: { [JUDGE_MESH_OWNER_SCOPE_ENV]: "scope-fake" },
      resolveBridgeUrl: () => null,
    });
    expect(() => noBridge.availability(seatRequestOf(meshSeat))).toThrow(/JUDGE_PORT_UNCONFIGURED/);
    const noScope = createProductionJudgePort({
      env: {},
      resolveBridgeUrl: () => "file:///bridge-fixture.js",
    });
    expect(() => noScope.availability(seatRequestOf(meshSeat))).toThrow(/JUDGE_PORT_UNCONFIGURED/);
    expect(() => noScope.call(seatRequestOf(meshSeat))).toThrow(/JUDGE_PORT_UNCONFIGURED/);
    const seen: { seatId: string; model: string; ownerScopeRef: string; principalRef: string; prompt: string }[] = [];
    const configured = createProductionJudgePort({
      env: { [JUDGE_MESH_OWNER_SCOPE_ENV]: "scope-fake" },
      resolveBridgeUrl: () => "file:///bridge-fixture.js",
      loadBridgeText: (request) => {
        seen.push({
          seatId: request.seat.seatId,
          model: request.seat.identity.model,
          ownerScopeRef: request.ownerScopeRef,
          principalRef: request.principalRef,
          prompt: request.prompt,
        });
        return '{"acceptable":true,"reasonCode":"paraphrase-support"}';
      },
    });
    expect(configured.availability(seatRequestOf(meshSeat))).toBe("available");
    expect(configured.call(seatRequestOf(meshSeat))).toEqual(
      { kind: "verdict", acceptable: true, reasonCode: "paraphrase-support" },
    );
    expect(seen).toHaveLength(1);
    expect(seen[0]?.seatId).toBe("atlas-seat-1");
    expect(seen[0]?.model).toBe("model-a");
    expect(seen[0]?.ownerScopeRef).toBe("scope-fake");
    expect(seen[0]?.principalRef).toBe("engram-judge-cli");
    expect(seen[0]?.prompt).toContain("100 Rue B");
    expect(seen[0]?.prompt).toContain("office.street");
    const failing = createProductionJudgePort({
      env: { [JUDGE_MESH_OWNER_SCOPE_ENV]: "scope-fake" },
      resolveBridgeUrl: () => "file:///bridge-fixture.js",
      loadBridgeText: () => {
        throw new Error("child bridge exploded");
      },
    });
    expect(failing.call(seatRequestOf(meshSeat))).toEqual({ kind: "failed", subCause: "transport_error" });
    const timingOut = createProductionJudgePort({
      env: { [JUDGE_MESH_OWNER_SCOPE_ENV]: "scope-fake" },
      resolveBridgeUrl: () => "file:///bridge-fixture.js",
      loadBridgeText: () => {
        throw Object.assign(new Error("child bridge timed out"), { judgeSubCause: "timeout" });
      },
    });
    expect(timingOut.call(seatRequestOf(meshSeat))).toEqual({ kind: "failed", subCause: "timeout" });
  });

  it("handler_default_port_is_the_production_mesh_port", () => {
    const setup = cliSetup({});
    const seen = cliCodeOf(() => runJudgeCiteCli(setup.options, { env: {} }));
    expect(seen.startsWith("JUDGE_PORT_UNCONFIGURED|")).toBe(true);
    expect(existsSync(setup.options.outDir)).toBe(false);
  }, 120_000);
});

// fixr1 (M1): the REGISTERED commander command with an injected port.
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

describe("eval judge registered command (EM-J3b fixr1 M1)", () => {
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
    const client = makeMeshClient(rejectB("100 Rue B"));
    const run = await runRegistered({ meshClient: client }, registeredArgs(setup, "dev", true), null);
    expect(run.exitCode).toBe(0);
    expect(run.exits).toEqual([]);
    const primary = readJson(join(setup.options.outDir, "judge-verdicts.json"));
    const records = primary.records as { runRef: string }[];
    expect(records.length).toBeGreaterThan(0);
    expect(new Set(records.map((record) => record.runRef))).toEqual(new Set(["run-registered-1"]));
    expect(client.judgeRequests.some((request) => request.payload.quote === "100 Rue B")).toBe(true);
    const deniedSetup = cliSetup({ payloadFormUsed: true, runRef: "run-registered-2" });
    const deniedPort = makePort();
    const denied = await runRegistered({ port: deniedPort }, registeredArgs(deniedSetup, "dev", false), null);
    expect(denied.exitCode).not.toBe(0);
    expect(deniedPort.calls).toEqual([]);
    expect(existsSync(join(deniedSetup.options.outDir, "judge-run-manifest.json"))).toBe(false);
  }, 120_000);
});

// fixr1 (M2): every refusal leaves an isolated output path untouched.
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

  it("partition_refusals_create_no_output_directory", () => {
    const port = makePort();
    const cases: readonly { partition: string; code: string }[] = [
      { partition: "test", code: "TEST_REQUIRES_EM_T2|" },
      { partition: "eval-sealed", code: "EVAL_SEALED_REFUSED|" },
      { partition: "eval-open", code: "EVAL_OPEN_REFUSED|" },
      { partition: "production", code: "JUDGE_PARTITION_REFUSED|" },
    ];
    for (const entry of cases) {
      const { dir, outDir } = isolatedOut();
      const seen = cliCodeOf(() => runJudgeCiteCli({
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

  it("binding_and_config_and_port_refusals_create_no_output_directory", () => {
    const bindingSetup = cliSetup({ config: cliConfig({ binding: devBinding() }) });
    const bindingParent = isolatedOut();
    const bindingPort = makePort();
    const bindingSeen = cliCodeOf(() => runJudgeCiteCli({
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
    const configSeen = cliCodeOf(() => runJudgeCiteCli({
      ...configSetup.options,
      outDir: configParent.outDir,
    }, { port: configPort }));
    expect(configSeen).toContain("judge-cite cli config");
    expectUntouched(configParent.dir, configParent.outDir);
    expect(configPort.calls).toEqual([]);
    const portSetup = cliSetup({});
    const portParent = isolatedOut();
    const portSeen = cliCodeOf(() => runJudgeCiteCli({
      ...portSetup.options,
      outDir: portParent.outDir,
    }, { env: {} }));
    expect(portSeen.startsWith("JUDGE_PORT_UNCONFIGURED|")).toBe(true);
    expectUntouched(portParent.dir, portParent.outDir);
  }, 120_000);
});

// fixr1 (M4): closed configuration refused before dispatch or writes.
describe("eval judge CLI closed configuration (EM-J3b fixr1 M4)", () => {
  const expectConfigRefusal = (config: CliConfigShape, messagePart: string): void => {
    const setup = cliSetup({ config });
    const port = makePort();
    const seen = cliCodeOf(() => runJudgeCiteCli(setup.options, { port }));
    expect(seen).toContain(messagePart);
    expect(port.calls).toEqual([]);
    expect(port.probes).toEqual([]);
    expect(existsSync(setup.options.outDir)).toBe(false);
  };

  it("unknown_config_key_refused_before_dispatch_or_writes", () => {
    const config = { ...cliConfig(), surprise: true } as CliConfigShape;
    expectConfigRefusal(config, "judge-cite cli config must be closed");
  }, 120_000);

  it("missing_required_config_key_refused_before_dispatch_or_writes", () => {
    const config = { ...cliConfig() } as Record<string, unknown>;
    delete config.trio;
    expectConfigRefusal(config as unknown as CliConfigShape, "judge-cite cli config is missing required key trio");
  }, 120_000);

  it("malformed_config_shapes_refused_before_dispatch_or_writes", () => {
    for (const body of ["[1,2]\n", '"text"\n', "null\n"]) {
      const setup = cliSetup({});
      writeFileSync(setup.options.configPath, body, "utf8");
      const port = makePort();
      const seen = cliCodeOf(() => runJudgeCiteCli(setup.options, { port }));
      expect(seen).toContain("judge-cite cli config must be an object");
      expect(port.calls).toEqual([]);
      expect(port.probes).toEqual([]);
      expect(existsSync(setup.options.outDir)).toBe(false);
    }
    expectConfigRefusal(cliConfig({ budgetDigest: "not-a-digest" }), "issuance digests must be 64-hex");
    expectConfigRefusal(cliConfig({ trio: { primaryA: TRIO.primaryA } }), "trio is missing required key");
  }, 120_000);
});

// fixr1 (M3): the offline validate/export/verify/--resume library paths run
// to completion while every transport boundary is trapped to fail on use.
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
  it("offline_validate_export_verify_resume_make_zero_egress_attempts", () => {
    const setup = cliSetup({ payloadFormUsed: true });
    const port = makePort(rejectB("100 Rue B"));
    const outcome = runJudgeCiteCli(setup.options, { port });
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

