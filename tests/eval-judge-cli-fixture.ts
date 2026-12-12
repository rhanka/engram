// Shared fixture helpers for the L08b judge CLI tests (extracted from the
// reviewed L08 eval-judge-cli.test.ts helpers; behaviour unchanged).
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Command } from "commander";
import { PROFILE_PIN, TEMPLATE_REF, UNVERIFIED_RULE_SHEET_PIN } from "../src/annotation-trust/profile.js";
import { bundleDigestOf } from "../src/citation-validator/schemas.js";
import type {
  AnnotationOntologyContext, CitationValidatorBundleManifest, EntityFieldSlot, ValidationEntityItem,
} from "../src/citation-validator/types.js";
import type { JudgeCiteCliDeps, JudgeCiteCliOptions } from "../src/eval/judge-cite-cli.js";
import { registerJudgeCommands } from "../src/eval/judge-cite-cli-register.js";
import type { ExecutionPort, SeatCallOutcome, SeatRequest } from "../src/eval/judge-run.js";
import type { JudgeCiteUnit, JudgeIdentity, JudgeSeat } from "../src/eval/judge-types.js";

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
    const cited = specs.flatMap((spec) => spec.citations).find((c) => c.sha === sha);
    const quote = cited?.quote ?? "";
    sources[sha] = {
      kind: "html",
      sourceId: sha,
      sha256: sha,
      sanitizedHtml: "<p>x</p>",
      plainText: `Paragraphe amont sans rapport. ${quote} Suite du paragraphe aval.`,
    };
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

interface RegisteredRun {
  readonly exitCode: number;
  readonly exits: number[];
  readonly errors: string[];
  readonly logs: string[];
}
/** `judge run` argv for one cliSetup, as the real registered command receives it. */
function registeredArgs(setup: CliRunSetup, partition = "dev"): string[] {
  return [
    "judge", "run", "--partition", partition, "--bundle", setup.options.bundlePath,
    ...(setup.options.payloadPath === undefined ? [] : ["--payload", setup.options.payloadPath]),
    "--config", setup.options.configPath, "--out", setup.options.outDir, "--run-ref", setup.options.runRef,
  ];
}
/** Parse argv through the REAL registered command, capturing exits and console output. */
function runRegisteredCommand(deps: JudgeCiteCliDeps, args: readonly string[]): Promise<RegisteredRun> {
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
}

export {
  CDIG, DIG, ONT, SRC1, SRC2, SV, TRIO, cliConfig, cliSetup, citeUnitOf, defaultSpecs, devBinding, discoveryBinding,
  fx, makePort, manifestOf, registeredArgs, rejectB, runRegisteredCommand, scratchDir, seatOf, writeJson,
};
export type {
  CiteSpec, CliConfigShape, CliRunSetup, FixturePort, RegisteredRun, ScriptEntry, ScriptVerdict,
};
export { IA, IB, IT, payloadForm, readJson };
export type { JudgeSeat };
