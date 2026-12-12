// EM-J3a RED->GREEN: J-CITE bundle adapter (SPEC s5.2, s5.3, s10; PLAN L07).
// Verified bundle reader -> N_judge tagged isAudit -> atomic 0600 immutable
// audit-free primaryFile + separate auditPrimaryFile + tie-break + manifest.
// Fix round 1 (review B1-B3, M1-M4): brand provenance, pre-dispatch refusals,
// strict closed arrays/provenance, no-clobber publication under race/failure.
// Fix round 2 (review r2): possible-permitted-hit preflight, descriptor-tracked
// fsync/publication ordering, cleanup diagnostics, accessor provenance fixture.
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { PROFILE_PIN, TEMPLATE_REF, UNVERIFIED_RULE_SHEET_PIN } from "../src/annotation-trust/profile.js";
import { bundleDigestOf, parseJudgeVerdicts } from "../src/citation-validator/schemas.js";
import type {
  AnnotationOntologyContext, CitationValidatorBundleManifest, EntityFieldSlot, ValidationEntityItem,
} from "../src/citation-validator/types.js";
import { canonicalBytes } from "../src/ontology-guardian/canonical.js";
import { createOpenCacheStore, issueBudgetCustodyCapability, type OpenCacheEntry } from "../src/eval/judge-custody.js";
import { judgeKeyOf } from "../src/eval/judge-key.js";
import { parseJudgeRunManifest } from "../src/eval/judge-manifest.js";
import { runJudgeCite, type JudgeCiteBinding, type JudgeCiteInput } from "../src/eval/judge-cite.js";
import { assertVerifiedBundle, enumerateCiteJudgeUnits, readVerifiedCiteBundle, writeImmutable0600 } from "../src/eval/judge-bundle.js";
import type { WriteCleanupDiagnostic } from "../src/eval/judge-bundle.js";
import type { ExecutionPort, SeatCallOutcome, SeatRequest } from "../src/eval/judge-run.js";
import { parseJudgeTieBreak } from "../src/eval/judge-tiebreak.js";
import type { JudgeCiteUnit, JudgeIdentity, JudgeSeat } from "../src/eval/judge-types.js";
import { verifyJudgeRunEvidence } from "../src/eval/judge-verify.js";

// M1 seams: instrumented passthrough wrappers over node:fs. Only the armed
// flag acts; every other call in this file delegates untouched.
const fsControl = vi.hoisted(() => ({
  opens: [] as { readonly path: string; readonly flags: string; readonly mode: number }[],
  fdPaths: new Map<number, string>(),
  events: [] as string[],
  fsyncCalls: 0,
  failFsync: false,
  failWrite: false,
  failUnlink: false,
  raceLink: false,
}));
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return {
    ...actual,
    openSync: ((path: unknown, flags?: unknown, mode?: unknown) => {
      fsControl.opens.push({
        path: String(path),
        flags: String(flags),
        mode: typeof mode === "number" ? mode : 0,
      });
      const fd = actual.openSync(path as never, flags as never, mode as never);
      fsControl.fdPaths.set(fd, String(path));
      fsControl.events.push(`open:${String(path)}`);
      return fd;
    }) as typeof actual.openSync,
    closeSync: ((fd: number) => {
      const result = actual.closeSync(fd);
      fsControl.fdPaths.delete(fd);
      return result;
    }) as typeof actual.closeSync,
    fsyncSync: ((fd: number) => {
      fsControl.fsyncCalls += 1;
      fsControl.events.push(`fsync:${fsControl.fdPaths.get(fd) ?? "unknown"}`);
      if (fsControl.failFsync) {
        throw new Error("injected fsync failure");
      }
      return actual.fsyncSync(fd);
    }) as typeof actual.fsyncSync,
    writeSync: ((...args: unknown[]) => {
      if (fsControl.failWrite) {
        throw new Error("injected write failure");
      }
      return actual.writeSync(args[0] as never, args[1] as never, args[2] as never, args[3] as never);
    }) as typeof actual.writeSync,
    linkSync: ((source: unknown, destination: unknown) => {
      if (fsControl.raceLink) {
        actual.writeFileSync(destination as never, "race\n");
      }
      fsControl.events.push(`link:${String(source)}->${String(destination)}`);
      return actual.linkSync(source as never, destination as never);
    }) as typeof actual.linkSync,
    unlinkSync: ((path: unknown) => {
      if (fsControl.failUnlink) {
        throw Object.assign(new Error("injected unlink failure"), { code: "EPERM" });
      }
      return actual.unlinkSync(path as never);
    }) as typeof actual.unlinkSync,
  };
});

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
  readonly proposedNull?: boolean;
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
    proposed: spec.proposedNull === true ? null : {
      aiRevision: 1,
      valueRef: { revision: 1, contentDigest: CDIG },
      value: spec.value,
      ambiguous: false,
    },
  };
}
/** Default frozen snapshot body: a plainText window around the quote (fixr1 B1). */
const plainSourceBody = (quote: string): Record<string, unknown> => ({
  sanitizedHtml: "<p>x</p>",
  plainText: `Paragraphe amont sans rapport. ${quote} Suite du paragraphe aval.`,
});
function manifestOf(
  specs: readonly CiteSpec[],
  sourceBody: (quote: string) => Record<string, unknown> = plainSourceBody,
): CitationValidatorBundleManifest {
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
    sources[sha] = {
      kind: "html",
      sourceId: sha,
      sha256: sha,
      ...sourceBody(cited?.quote ?? ""),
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
const capability = () => issueBudgetCustodyCapability({
  issuer: "engram.eval.budget-custody-issuer/v1",
  budgetDigest: DIG("1"),
  custodyDigest: DIG("2"),
});
const BINDING: JudgeCiteBinding = {
  cardDigest: DIG("3"),
  stubDigest: null,
  datasetDigest: DIG("4"),
  extractionRunDigest: DIG("5"),
  judgeConfigId: "cfg-1",
  judgeConfigDigest: DIG("6"),
  tuningRecordDigest: null,
  testSelectionDigest: null,
  seatMakers: { primaryA: "atlas", primaryB: "boreal", tieBreaker: "coral" },
};
const tmpDir = (): string => mkdtempSync(join(process.cwd(), ".tmp", "judge-cite-"));
function citeInput(over: Partial<JudgeCiteInput> = {}): JudgeCiteInput {
  const base: JudgeCiteInput = {
    bundle: { manifest: manifestOf(defaultSpecs()) },
    capability: capability(),
    partition: "dev",
    claimLevel: "selection",
    trio: TRIO,
    port: makePort(),
    tieBreakBudget: { maxTieBreakRate: 1 },
    tieBreakPartitions: ["dev"],
    sealedMakerAllowlist: [],
    cacheStore: createOpenCacheStore([]),
    runRef: "run-cite-1",
    outDir: tmpDir(),
    binding: { ...BINDING, seatMakers: { ...BINDING.seatMakers } },
  };
  return { ...base, ...over };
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
      citations: [
        { citationId: "cit-a1", quote: "200 Rue A", sha: SRC2 },
        { citationId: "cit-a2", quote: "201 Rue A", sha: SRC2 },
      ],
    },
  ];
}
function unitIdFor(specs: readonly CiteSpec[], citationId: string): string {
  const verified = readVerifiedCiteBundle({ manifest: manifestOf(specs) });
  const units = enumerateCiteJudgeUnits(verified);
  const found = units.find((unit) => unit.citation.citationId === citationId);
  expect(found).toBeDefined();
  return found!.unitId;
}
const readJson = (path: string): Record<string, unknown> => JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
function fileRecordKeys(path: string): string[] {
  const file = readJson(path);
  const records = file.records as { judgeKey: string }[];
  return records.map((record) => record.judgeKey);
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
function bindingWith(over: Partial<JudgeCiteBinding>): JudgeCiteBinding {
  return { ...BINDING, seatMakers: { ...BINDING.seatMakers }, ...over };
}
function expectZeroActivity(port: FixturePort, outDir: string): void {
  expect(port.calls).toEqual([]);
  expect(port.probes).toEqual([]);
  expect(readdirSync(outDir)).toEqual([]);
}
function goodProvenanceEntry(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    manifestDigest: DIG("8"),
    primaryJudgeFileSha256: DIG("8"),
    auditPrimaryJudgeFileSha256: null,
    tieBreakFileSha256: DIG("8"),
    partition: "dev",
    claimLevel: "selection",
    ...over,
  };
}
function withCountingGetter(
  base: Record<string, unknown>,
  key: string,
  value: unknown,
): { readonly input: Record<string, unknown>; readonly count: () => number } {
  let hits = 0;
  const input = { ...base };
  Object.defineProperty(input, key, {
    enumerable: true,
    configurable: true,
    get: () => {
      hits += 1;
      return value;
    },
  });
  return { input, count: () => hits };
}

describe("eval judge cite bundle adapter (EM-J3a, SPEC s5.2)", () => {
  it("primary_file_is_audit_free_and_parses_with_v1_parser", async () => {
    const specs = defaultSpecs();
    const auditId = unitIdFor(specs, "cit-a2");
    const input = citeInput({
      auditUnitIds: [auditId],
      port: makePort(rejectB("100 Rue B")),
    });
    const result = await runJudgeCite(input);
    const primaryPath = join(input.outDir, "judge-verdicts.json");
    expect(result.primaryFilePath).toBe(primaryPath);
    const primary = parseJudgeVerdicts(readJson(primaryPath));
    const keyB1A = judgeKeyOf(citeUnitOf(specs[0]!, "cit-b1"), IA);
    const keyB1B = judgeKeyOf(citeUnitOf(specs[0]!, "cit-b1"), IB);
    const keyA1A = judgeKeyOf(citeUnitOf(specs[1]!, "cit-a1"), IA);
    const keyA1B = judgeKeyOf(citeUnitOf(specs[1]!, "cit-a1"), IB);
    const keyA2A = judgeKeyOf(citeUnitOf(specs[1]!, "cit-a2"), IA);
    const keyA2B = judgeKeyOf(citeUnitOf(specs[1]!, "cit-a2"), IB);
    const expected = [keyB1A, keyB1B, keyA1A, keyA1B].sort();
    expect(primary.records.map((r) => r.judgeKey)).toEqual(expected);
    expect(primary.records.map((r) => r.judgeKey)).not.toContain(keyA2A);
    expect(primary.records.map((r) => r.judgeKey)).not.toContain(keyA2B);
    expect(primary.records.every((r) => r.runRef === "run-cite-1")).toBe(true);
    const tie = parseJudgeTieBreak(readJson(join(input.outDir, "judge-tiebreak.json")));
    const keyB1T = judgeKeyOf(citeUnitOf(specs[0]!, "cit-b1"), IT);
    expect(tie.records.map((r) => r.judgeKey)).toEqual([keyB1T]);
    expect(tie.records[0]!.acceptable).toBe(true);
    const manifest = parseJudgeRunManifest(readJson(join(input.outDir, "judge-run-manifest.json")));
    expect(manifest.primaryJudgeFileDigest).toBe(primary.judgeDigest);
    expect(manifest.tieBreakFileDigest).toBe(tie.judgeDigest);
    expect(manifest.judgeableUnitCount).toBe(3);
    expect(manifest.residualJudgeUnitCount).toBe(2);
    expect(manifest.auditJudgeUnitCount).toBe(1);
    const bytes = readFileSync(primaryPath, "utf8");
    expect(bytes.endsWith("\n")).toBe(true);
    expect(canonicalBytes(JSON.parse(bytes) as unknown) + "\n").toBe(bytes);
    expect(result.bundle.primaryFile).toEqual(JSON.parse(bytes) as unknown);
  });

  it("audit_file_separate_and_same_v1_schema", async () => {
    const specs = defaultSpecs();
    const auditId = unitIdFor(specs, "cit-a2");
    const input = citeInput({ auditUnitIds: [auditId] });
    const result = await runJudgeCite(input);
    const auditPath = join(input.outDir, "judge-audit-verdicts.json");
    expect(result.auditPrimaryFilePath).toBe(auditPath);
    const audit = parseJudgeVerdicts(readJson(auditPath));
    expect(audit.schema).toBe("engram.citation-validator.judge-verdicts/v1");
    const keyA2A = judgeKeyOf(citeUnitOf(specs[1]!, "cit-a2"), IA);
    const keyA2B = judgeKeyOf(citeUnitOf(specs[1]!, "cit-a2"), IB);
    expect(audit.records.map((r) => r.judgeKey)).toEqual([keyA2A, keyA2B].sort());
    const primaryKeys = fileRecordKeys(join(input.outDir, "judge-verdicts.json"));
    expect(primaryKeys.filter((key) => audit.records.some((r) => r.judgeKey === key))).toEqual([]);
    const manifest = parseJudgeRunManifest(readJson(join(input.outDir, "judge-run-manifest.json")));
    expect(manifest.auditPrimaryJudgeFileDigest).toBe(audit.judgeDigest);
    const quiet = citeInput({});
    const quietResult = await runJudgeCite(quiet);
    expect(quietResult.auditPrimaryFilePath).toBeNull();
    expect(existsSync(join(quiet.outDir, "judge-audit-verdicts.json"))).toBe(false);
    const quietManifest = parseJudgeRunManifest(readJson(join(quiet.outDir, "judge-run-manifest.json")));
    expect(quietManifest.auditJudgeUnitCount).toBe(0);
    expect(quietManifest.auditPrimaryJudgeFileDigest).toBeNull();
    expect(quietManifest.auditPrimaryJudgeFileSha256).toBeNull();
  });

  it("files_are_atomic_0600_and_immutable", async () => {
    const input = citeInput({ auditUnitIds: [unitIdFor(defaultSpecs(), "cit-a2")] });
    await runJudgeCite(input);
    const names = readdirSync(input.outDir).sort();
    expect(names).toEqual([
      "judge-audit-verdicts.json",
      "judge-run-manifest.json",
      "judge-tiebreak.json",
      "judge-verdicts.json",
    ]);
    for (const name of names) {
      expect(statSync(join(input.outDir, name)).mode & 0o777).toBe(0o600);
    }
    const primaryPath = join(input.outDir, "judge-verdicts.json");
    const before = readFileSync(primaryPath, "utf8");
    expect(() => writeImmutable0600(primaryPath, "{}\n")).toThrow(/immutable|EEXIST/);
    expect(readFileSync(primaryPath, "utf8")).toBe(before);
    expect(readdirSync(input.outDir).sort()).toEqual(names);
    const again = citeInput({ outDir: input.outDir, auditUnitIds: [unitIdFor(defaultSpecs(), "cit-a2")] });
    await expect(runJudgeCite(again)).rejects.toThrow(/immutable|EEXIST/);
    expect(readdirSync(input.outDir).sort()).toEqual(names);
  });

  it("html_only_snapshot_yields_a_real_excerpt_in_both_bundle_formats", () => {
    // Legacy but valid html snapshots carry only `sanitizedHtml` (fixr2 B1): the excerpt is a real projection.
    const htmlOnly = (quote: string): Record<string, unknown> => ({
      sanitizedHtml: `<p>Le <b>${quote}</b>&nbsp;se trouve &#224; Brighton.</p><script>track("${quote}")</script>`,
    });
    const specs: CiteSpec[] = [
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
    const inline = manifestOf(specs, htmlOnly);
    const form = payloadForm(inline);
    const unitsInline = enumerateCiteJudgeUnits(readVerifiedCiteBundle({ manifest: inline }));
    const unitsPayload = enumerateCiteJudgeUnits(readVerifiedCiteBundle(form));
    expect(unitsInline).toEqual(unitsPayload);
    expect(unitsInline.length).toBe(2);
    const first = unitsInline.find((unit) => unit.citation.citationId === "cit-b1")!;
    expect(first.excerpt).toBe("Le 100 Rue B se trouve \u00e0 Brighton.");
    expect(first.excerpt).not.toBe(first.citation.quote);
    for (const unit of unitsInline) {
      expect(unit.excerpt).toContain(unit.citation.quote);
      expect(unit.excerpt).not.toContain("track(");
      expect(unit.excerpt).not.toContain("<");
    }
  });

  it("snapshot_without_any_text_is_refused_before_dispatch", async () => {
    // A body that projects to no text at all (empty markup, script only) is refused, never judged blind.
    const blankBody = (): Record<string, unknown> => ({ sanitizedHtml: "<script>render()</script><!-- empty snapshot -->" });
    const manifest = manifestOf(defaultSpecs(), blankBody);
    expect(() => enumerateCiteJudgeUnits(readVerifiedCiteBundle({ manifest }))).toThrow(/source_text_missing/);
    const port = makePort();
    const input = citeInput({ port, bundle: { manifest } });
    await expect(runJudgeCite(input)).rejects.toThrow(/source_text_missing/);
    expectZeroActivity(port, input.outDir);
  });

  it("html_projection_decodes_named_and_numeric_entities", () => {
    // fixr3 B1: the projection reads the character a reader sees, never the entity source.
    const htmlBody = (quote: string): Record<string, unknown> => ({
      sanitizedHtml: `<p title="a > b" data-note='c > d'>Le ${quote} &amp; la gare&nbsp;&eacute;tait l&#224;,`
        + " 5&nbsp;&deg;C &#x2014; fin.</p>",
    });
    const units = enumerateCiteJudgeUnits(readVerifiedCiteBundle({ manifest: manifestOf(defaultSpecs(), htmlBody) }));
    const unit = units.find((entry) => entry.citation.quote === "100 Rue B")!;
    expect(unit.excerpt).toBe("Le 100 Rue B & la gare \u00e9tait l\u00e0, 5 \u00b0C \u2014 fin.");
    expect(unit.excerpt).not.toContain("&amp;");
    expect(unit.excerpt).not.toContain("&nbsp;");
    expect(unit.excerpt).not.toContain("&eacute;");
    expect(unit.excerpt).not.toContain("title=");
  });

  it("attribute_only_markup_is_refused_before_dispatch", async () => {
    // fixr3 B1: a quoted `>` inside an attribute never ends the tag, so a body whose only
    // content is markup and attributes projects to no text and is refused, never judged blind.
    const attributeOnly = (): Record<string, unknown> => ({
      sanitizedHtml: "<p title=\"a > b\" data-note='c > d'></p><div class=\"e > f\"><!-- nothing --></div>",
    });
    const manifest = manifestOf(defaultSpecs(), attributeOnly);
    expect(() => enumerateCiteJudgeUnits(readVerifiedCiteBundle({ manifest }))).toThrow(/source_text_missing/);
    const port = makePort();
    const input = citeInput({ port, bundle: { manifest } });
    await expect(runJudgeCite(input)).rejects.toThrow(/source_text_missing/);
    expectZeroActivity(port, input.outDir);
  });

  it("n_judge_enumeration_tags_is_audit", () => {
    const specs: CiteSpec[] = [
      {
        entityId: "pkt-b",
        slotKey: "office[0].street",
        fieldPath: "office.street",
        value: "100 Rue B",
        citations: [
          { citationId: "cit-b1", quote: "100 Rue B", sha: SRC1 },
          { citationId: "cit-b1", quote: "100 Rue B", sha: SRC1 },
          { citationId: "cit-b2", quote: "102 Rue B", sha: SRC1 },
          { citationId: "cit-b2", quote: "103 Rue B", sha: SRC1 },
          { citationId: "cit-x1", quote: null, sha: SRC1 },
          { citationId: "cit-x2", quote: "   ", sha: SRC1 },
          { citationId: "cit-x3", quote: "104 Rue B", sha: null },
        ],
      },
      {
        entityId: "pkt-a",
        slotKey: "office[0].street",
        fieldPath: "office.street",
        value: null,
        citations: [{ citationId: "cit-a9", quote: "200 Rue A", sha: SRC2 }],
      },
      {
        entityId: "pkt-a",
        slotKey: "office[0].city",
        fieldPath: "office.city",
        value: "Lyon A",
        proposedNull: true,
        citations: [{ citationId: "cit-a8", quote: "Lyon A", sha: SRC2 }],
      },
      {
        entityId: "pkt-a",
        slotKey: "office[0].street",
        fieldPath: "office.street",
        value: "200 Rue A",
        citations: [{ citationId: "cit-a1", quote: "200 Rue A", sha: SRC2 }],
      },
    ];
    const verified = readVerifiedCiteBundle({ manifest: manifestOf(specs) });
    const plain = enumerateCiteJudgeUnits(verified);
    expect(plain.map((unit) => unit.citation.citationId)).toEqual(["cit-b1", "cit-b2", "cit-b2", "cit-a1"]);
    expect(plain.every((unit) => unit.isAudit === false)).toBe(true);
    expect(plain[0]!.excerpt).toContain("Paragraphe amont sans rapport. 100 Rue B");
    expect(plain[0]!.excerpt).not.toBe(plain[0]!.citation.quote);
    expect(new Set(plain.map((unit) => unit.unitId)).size).toBe(plain.length);
    expect(plain[1]!.unitId).not.toBe(plain[2]!.unitId);
    const auditTarget = plain[2]!;
    const tagged = enumerateCiteJudgeUnits(verified, [auditTarget.unitId]);
    expect(tagged.filter((unit) => unit.isAudit).map((unit) => unit.unitId)).toEqual([auditTarget.unitId]);
    expect(tagged.find((unit) => unit.unitId === auditTarget.unitId)!.entityId).toBe("pkt-b");
    expect(tagged.find((unit) => unit.unitId === auditTarget.unitId)!.slotKey).toBe("office[0].street");
    expect(() => enumerateCiteJudgeUnits(verified, ["no-such-unit"])).toThrow(/audit/);
    expect(() => enumerateCiteJudgeUnits(verified, [auditTarget.unitId, auditTarget.unitId])).toThrow(/audit/);
    expect(() => enumerateCiteJudgeUnits(verified, [" cit-b1 "])).toThrow(/audit/);
  });

  it("verify_judge_run_evidence_passes_on_written_bundle", async () => {
    const specs = defaultSpecs();
    const input = citeInput({
      auditUnitIds: [unitIdFor(specs, "cit-a2")],
      port: makePort(rejectB("100 Rue B")),
    });
    const result = await runJudgeCite(input);
    const bundle = {
      primaryFile: readJson(result.primaryFilePath),
      auditPrimaryFile: readJson(result.auditPrimaryFilePath!),
      tieBreakFile: readJson(result.tieBreakFilePath),
      manifest: readJson(result.manifestFilePath),
    };
    const verified = verifyJudgeRunEvidence(bundle, result.registered);
    expect(verified.partition).toBe("dev");
    expect(verified.primaryCompletedUnits).toBe(3);
    expect(verified.disagreementUnits).toBe(1);
    const byUnit = new Map(verified.resolutions.map((r) => [r.unitId, r]));
    const b1 = byUnit.get(unitIdFor(specs, "cit-b1"))!;
    expect([b1.outcome, b1.basis, b1.isAudit]).toEqual(["accepted", "majority_2of3", false]);
    const a1 = byUnit.get(unitIdFor(specs, "cit-a1"))!;
    expect([a1.outcome, a1.basis, a1.isAudit]).toEqual(["accepted", "unanimous_2of2", false]);
    const a2 = byUnit.get(unitIdFor(specs, "cit-a2"))!;
    expect([a2.outcome, a2.basis, a2.isAudit]).toEqual(["accepted", "unanimous_2of2", true]);
  });

  it("closed_inputs_refused_before_port_and_writes", async () => {
    const port = makePort();
    const good = citeInput({ port });
    const extra = { ...good, surprise: 1 } as unknown as JudgeCiteInput;
    await expect(runJudgeCite(extra)).rejects.toThrow(/closed/);
    const symbolKeyed: Record<string, unknown> = { ...(good as unknown as Record<string, unknown>) };
    Object.defineProperty(symbolKeyed, Symbol("surprise"), { value: 1, enumerable: true });
    await expect(runJudgeCite(symbolKeyed as unknown as JudgeCiteInput)).rejects.toThrow(/closed|symbol/);
    const nullProto: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    Object.assign(nullProto, good as unknown as Record<string, unknown>);
    await expect(runJudgeCite(nullProto as unknown as JudgeCiteInput)).rejects.toThrow(/prototype/);
    const inherited = Object.create({ surprise: 1 }) as Record<string, unknown>;
    Object.assign(inherited, good as unknown as Record<string, unknown>);
    await expect(runJudgeCite(inherited as unknown as JudgeCiteInput)).rejects.toThrow(/prototype/);
    const hidden: Record<string, unknown> = { ...(good as unknown as Record<string, unknown>) };
    Object.defineProperty(hidden, "surprise", { value: 1, enumerable: false });
    await expect(runJudgeCite(hidden as unknown as JudgeCiteInput)).rejects.toThrow(/closed|enumerable/);
    expect(port.calls).toEqual([]);
    expect(port.probes).toEqual([]);
    expect(readdirSync(good.outDir)).toEqual([]);
    const badAuditPort = makePort();
    const badAudit = citeInput({ port: badAuditPort, auditUnitIds: ["no-such-unit"] });
    await expect(runJudgeCite(badAudit)).rejects.toThrow(/audit/);
    expectZeroActivity(badAuditPort, badAudit.outDir);
    const badDigestPort = makePort();
    const badDigest = citeInput({ port: badDigestPort, binding: bindingWith({ cardDigest: "zz" }) });
    await expect(runJudgeCite(badDigest)).rejects.toThrow(/digest|cardDigest/);
    expectZeroActivity(badDigestPort, badDigest.outDir);
    const badMakerPort = makePort();
    const badMaker = citeInput({
      port: badMakerPort,
      binding: bindingWith({ seatMakers: { primaryA: "boreal", primaryB: "boreal", tieBreaker: "coral" } }),
    });
    await expect(runJudgeCite(badMaker)).rejects.toThrow(/maker/);
    expectZeroActivity(badMakerPort, badMaker.outDir);
    const bothDigestsPort = makePort();
    const bothDigests = citeInput({ port: bothDigestsPort, binding: bindingWith({ stubDigest: DIG("7") }) });
    await expect(runJudgeCite(bothDigests)).rejects.toThrow(/stubDigest/);
    expectZeroActivity(bothDigestsPort, bothDigests.outDir);
    const fakeProvenancePort = makePort();
    const fakeProvenance = citeInput({
      port: fakeProvenancePort,
      inputCacheProvenance: [goodProvenanceEntry()] as never,
    });
    await expect(runJudgeCite(fakeProvenance)).rejects.toThrow(/cache_provenance_mismatch/);
    expectZeroActivity(fakeProvenancePort, fakeProvenance.outDir);
  });

  it("test_and_sealed_partitions_refused_before_bundle_read", async () => {
    const port = makePort();
    const asTest = citeInput({ port, partition: "test", bundle: { manifest: {} } });
    await expect(runJudgeCite(asTest)).rejects.toThrow(/TEST_REQUIRES_EM_T2/);
    const asSealed = citeInput({ port, partition: "eval-sealed", bundle: { manifest: {} } });
    await expect(runJudgeCite(asSealed)).rejects.toThrow(/EVAL_SEALED_REFUSED/);
    expect(port.calls).toEqual([]);
    expect(port.probes).toEqual([]);
    expect(readdirSync(asTest.outDir)).toEqual([]);
    expect(readdirSync(asSealed.outDir)).toEqual([]);
  });

  it("tampered_bundle_digest_refused_before_port_and_writes", async () => {
    const manifest = manifestOf(defaultSpecs()) as unknown as Record<string, unknown>;
    const entities = structuredClone(manifest.entities) as { slots: { proposed: { value: string } }[] }[];
    entities[0]!.slots[0]!.proposed.value = "999 Rue Tamper";
    manifest.entities = entities;
    const port = makePort();
    const input = citeInput({ port, bundle: { manifest } });
    await expect(runJudgeCite(input)).rejects.toThrow(/bundleDigest/);
    expect(port.calls).toEqual([]);
    expect(readdirSync(input.outDir)).toEqual([]);
  });

  it("payload_form_bundle_enumerates_and_runs", async () => {
    const inline = manifestOf(defaultSpecs());
    const form = payloadForm(inline);
    const verifiedInline = readVerifiedCiteBundle({ manifest: inline });
    const verifiedPayload = readVerifiedCiteBundle(form);
    expect(verifiedPayload.sourceBundleDigest).toBe(inline.bundleDigest);
    expect(enumerateCiteJudgeUnits(verifiedPayload)).toEqual(enumerateCiteJudgeUnits(verifiedInline));
    const input = citeInput({ bundle: form });
    const result = await runJudgeCite(input);
    const manifest = parseJudgeRunManifest(readJson(result.manifestFilePath));
    expect(manifest.sourceBundleDigest).toBe(inline.bundleDigest);
    expect(() => readVerifiedCiteBundle({ manifest: form.manifest })).toThrow(/payload/);
    expect(() => readVerifiedCiteBundle({ manifest: inline, payload: form.payload })).toThrow(/payload/);
  });

  it("cache_hit_records_preserve_source_runref_and_pass_verify", async () => {
    const specC: CiteSpec = {
      entityId: "pkt-c",
      slotKey: "office[0].street",
      fieldPath: "office.street",
      value: "300 Rue C",
      citations: [{ citationId: "cit-c1", quote: "300 Rue C", sha: SRC1 }],
    };
    const first = citeInput({
      bundle: { manifest: manifestOf([specC]) },
      port: makePort(rejectB("300 Rue C")),
      runRef: "run-source",
    });
    const firstResult = await runJudgeCite(first);
    const firstManifest = parseJudgeRunManifest(readJson(firstResult.manifestFilePath));
    const entries: OpenCacheEntry[] = [];
    const collect = (path: string): void => {
      const records = (readJson(path).records as Record<string, unknown>[]).map((record) => record);
      for (const record of records) {
        const base: OpenCacheEntry = {
          judgeKey: record.judgeKey as string,
          acceptable: record.acceptable as boolean,
          runRef: record.runRef as string,
          sourceManifestDigest: firstManifest.manifestDigest,
          partition: "dev",
          claimLevel: "selection",
        };
        if (typeof record.reasonCode === "string") {
          const code = record.reasonCode as NonNullable<OpenCacheEntry["reasonCode"]>;
          entries.push({ ...base, reasonCode: code });
        } else {
          entries.push(base);
        }
      }
    };
    collect(firstResult.primaryFilePath);
    collect(firstResult.tieBreakFilePath);
    const specD: CiteSpec = {
      entityId: "pkt-d",
      slotKey: "office[0].street",
      fieldPath: "office.street",
      value: "301 Rue D",
      citations: [{ citationId: "cit-d1", quote: "301 Rue D", sha: SRC2 }],
    };
    const port = makePort(rejectB("301 Rue D"));
    const second = citeInput({
      bundle: { manifest: manifestOf([specC, specD]) },
      port,
      runRef: "run-active-2",
      cacheStore: createOpenCacheStore(entries),
      inputCacheProvenance: [{
        manifestDigest: firstManifest.manifestDigest,
        primaryJudgeFileSha256: firstManifest.primaryJudgeFileSha256,
        auditPrimaryJudgeFileSha256: firstManifest.auditPrimaryJudgeFileSha256,
        tieBreakFileSha256: firstManifest.tieBreakFileSha256,
        partition: firstManifest.partition,
        claimLevel: firstManifest.claimLevel,
      }],
    });
    const secondResult = await runJudgeCite(second);
    expect(port.calls.map((call) => call.payload.quote)).not.toContain("300 Rue C");
    const primary = parseJudgeVerdicts(readJson(secondResult.primaryFilePath));
    const byKey = new Map(primary.records.map((record) => [record.judgeKey, record]));
    const c1A = judgeKeyOf(citeUnitOf(specC, "cit-c1"), IA);
    const c1B = judgeKeyOf(citeUnitOf(specC, "cit-c1"), IB);
    const d1A = judgeKeyOf(citeUnitOf(specD, "cit-d1"), IA);
    expect(byKey.get(c1A)!.runRef).toBe("run-source");
    expect(byKey.get(c1B)!.runRef).toBe("run-source");
    expect(byKey.get(d1A)!.runRef).toBe("run-active-2");
    const tie = parseJudgeTieBreak(readJson(secondResult.tieBreakFilePath));
    expect(tie.records.map((record) => record.runRef).sort()).toEqual(["run-active-2", "run-source"]);
    const firstBundle = {
      primaryFile: readJson(firstResult.primaryFilePath),
      tieBreakFile: readJson(firstResult.tieBreakFilePath),
      manifest: readJson(firstResult.manifestFilePath),
    };
    const secondBundle = {
      primaryFile: readJson(secondResult.primaryFilePath),
      tieBreakFile: readJson(secondResult.tieBreakFilePath),
      manifest: readJson(secondResult.manifestFilePath),
    };
    const registered = {
      ...secondResult.registered,
      sourceCaches: [{ bundle: firstBundle, registered: firstResult.registered }],
    };
    const verified = verifyJudgeRunEvidence(secondBundle, registered);
    expect(verified.cachedTieBreakHits).toBe(1);
    expect(verified.primaryCompletedUnits).toBe(2);
  });

  it("unrelated_cache_source_refused_before_dispatch", async () => {
    const unrelated: OpenCacheEntry = {
      judgeKey: DIG("9"),
      acceptable: true,
      runRef: "run-unrelated",
      sourceManifestDigest: DIG("8"),
      partition: "dev",
      claimLevel: "selection",
    };
    const unrelatedPort = makePort();
    const unrelatedInput = citeInput({
      port: unrelatedPort,
      cacheStore: createOpenCacheStore([unrelated]),
      inputCacheProvenance: [goodProvenanceEntry()] as never,
    });
    await expect(runJudgeCite(unrelatedInput)).rejects.toThrow(/cache_provenance_mismatch.*possible permitted/);
    expectZeroActivity(unrelatedPort, unrelatedInput.outDir);
    const specs = defaultSpecs();
    const tieKey = judgeKeyOf(citeUnitOf(specs[0]!, "cit-b1"), IT);
    const tieOnly: OpenCacheEntry = {
      judgeKey: tieKey,
      acceptable: true,
      runRef: "run-tie-source",
      sourceManifestDigest: DIG("8"),
      partition: "dev",
      claimLevel: "selection",
    };
    const tiePort = makePort();
    const tieInput = citeInput({
      port: tiePort,
      cacheStore: createOpenCacheStore([tieOnly]),
      tieBreakPartitions: ["eval-open"],
      inputCacheProvenance: [goodProvenanceEntry()] as never,
    });
    await expect(runJudgeCite(tieInput)).rejects.toThrow(/cache_provenance_mismatch.*possible permitted/);
    expectZeroActivity(tiePort, tieInput.outDir);
  });

  it("fabricated_bundles_are_refused_by_the_enumerator", () => {
    const verified = readVerifiedCiteBundle({ manifest: manifestOf(defaultSpecs()) });
    const lookalike = { sourceBundleDigest: verified.sourceBundleDigest, entities: verified.entities };
    expect(() => enumerateCiteJudgeUnits(lookalike as never)).toThrow(/verified/);
    expect(() => assertVerifiedBundle(lookalike)).toThrow(/verified/);
    const cloned = structuredClone(verified) as never;
    expect(() => enumerateCiteJudgeUnits(cloned)).toThrow(/verified/);
    const spread = { ...verified };
    expect(() => enumerateCiteJudgeUnits(spread as never)).toThrow(/verified/);
    expect(enumerateCiteJudgeUnits(verified).length).toBe(3);
  });

  it("verified_bundle_is_deep_frozen_and_detached_from_input", () => {
    const manifest = manifestOf(defaultSpecs());
    const verified = readVerifiedCiteBundle({ manifest });
    expect(Object.isFrozen(verified)).toBe(true);
    expect(Object.isFrozen(verified.entities)).toBe(true);
    expect(Object.isFrozen(verified.entities[0]!.slots)).toBe(true);
    expect(Object.isFrozen(verified.entities[0]!.slots[0]!.citations)).toBe(true);
    const entity = verified.entities[0] as unknown as Record<string, unknown>;
    expect(() => {
      entity.entityId = "pkt-x";
    }).toThrow(TypeError);
    const slots = verified.entities[0]!.slots as unknown as { proposed: { value: string } }[];
    expect(() => {
      slots[0]!.proposed.value = "999 Rue Tamper";
    }).toThrow(TypeError);
    const entities = verified.entities as unknown as unknown[];
    expect(() => {
      entities.push({});
    }).toThrow(TypeError);
    const bundle = verified as unknown as Record<string, unknown>;
    expect(() => {
      bundle.sourceBundleDigest = DIG("9");
    }).toThrow(TypeError);
    const inputEntities = (manifest as unknown as Record<string, unknown>).entities as { slots: { proposed: { value: string } }[] }[];
    inputEntities[0]!.slots[0]!.proposed.value = "999 Rue Tamper";
    const units = enumerateCiteJudgeUnits(verified);
    expect(units.length).toBe(3);
    expect(units.map((unit) => unit.citation.value)).not.toContain("999 Rue Tamper");
  });

  it("binding_refusals_happen_before_any_port_activity", async () => {
    const makerPort = makePort();
    const badMaker = citeInput({
      port: makerPort,
      binding: bindingWith({ seatMakers: { primaryA: "boreal", primaryB: "boreal", tieBreaker: "coral" } }),
    });
    await expect(runJudgeCite(badMaker)).rejects.toThrow(/maker/);
    expectZeroActivity(makerPort, badMaker.outDir);
    const stubPort = makePort();
    const stubInput = citeInput({ port: stubPort, binding: bindingWith({ stubDigest: DIG("7") }) });
    await expect(runJudgeCite(stubInput)).rejects.toThrow(/stubDigest/);
    expectZeroActivity(stubPort, stubInput.outDir);
    const cardPort = makePort();
    const cardInput = citeInput({ port: cardPort, binding: bindingWith({ cardDigest: null }) });
    await expect(runJudgeCite(cardInput)).rejects.toThrow(/cardDigest/);
    expectZeroActivity(cardPort, cardInput.outDir);
    const datasetPort = makePort();
    const datasetInput = citeInput({
      port: datasetPort,
      partition: "discovery",
      claimLevel: "discovery",
      binding: bindingWith({ stubDigest: DIG("7"), cardDigest: null }),
    });
    await expect(runJudgeCite(datasetInput)).rejects.toThrow(/datasetDigest/);
    expectZeroActivity(datasetPort, datasetInput.outDir);
    const budgetPort = makePort();
    const budgetInput = citeInput({ port: budgetPort, tieBreakBudget: { maxTieBreakRate: 2 } });
    await expect(runJudgeCite(budgetInput)).rejects.toThrow(/maxTieBreakRate/);
    expectZeroActivity(budgetPort, budgetInput.outDir);
    const allowlistPort = makePort();
    const allowlistInput = citeInput({ port: allowlistPort, sealedMakerAllowlist: ["atlas", "coral"] });
    await expect(runJudgeCite(allowlistInput)).rejects.toThrow(/sealedMakerAllowlist/);
    expectZeroActivity(allowlistPort, allowlistInput.outDir);
    const unsortedPort = makePort();
    const unsortedInput = citeInput({ port: unsortedPort, sealedMakerAllowlist: ["boreal", "atlas"] });
    await expect(runJudgeCite(unsortedInput)).rejects.toThrow(/sealedMakerAllowlist/);
    expectZeroActivity(unsortedPort, unsortedInput.outDir);
  });

  it("eligible_key_collision_refused_before_port_activity", async () => {
    const specs: CiteSpec[] = [
      {
        entityId: "pkt-b",
        slotKey: "office[0].street",
        fieldPath: "office.street",
        value: "100 Rue B",
        citations: [{ citationId: "cit-b1", quote: "100 Rue B", sha: SRC1 }],
      },
      {
        entityId: "pkt-c",
        slotKey: "office[1].street",
        fieldPath: "office.street",
        value: "100 Rue B",
        citations: [{ citationId: "cit-b1", quote: "100 Rue B", sha: SRC1 }],
      },
    ];
    const port = makePort();
    const input = citeInput({ port, bundle: { manifest: manifestOf(specs) } });
    await expect(runJudgeCite(input)).rejects.toThrow(/eligible_keys_not_unique/);
    expectZeroActivity(port, input.outDir);
  });

  it("array_and_provenance_inputs_are_strictly_closed_before_dispatch", async () => {
    const nullAuditPort = makePort();
    const nullAudit = citeInput({ port: nullAuditPort, auditUnitIds: null as never });
    await expect(runJudgeCite(nullAudit)).rejects.toThrow(/auditUnitIds must be an array/);
    expectZeroActivity(nullAuditPort, nullAudit.outDir);
    const nullProvPort = makePort();
    const nullProv = citeInput({ port: nullProvPort, inputCacheProvenance: null as never });
    await expect(runJudgeCite(nullProv)).rejects.toThrow(/inputCacheProvenance must be an array/);
    expectZeroActivity(nullProvPort, nullProv.outDir);
    const dispatchPort = makePort();
    const badDispatch = citeInput({ port: dispatchPort, primaryDispatch: null as never });
    await expect(runJudgeCite(badDispatch)).rejects.toThrow(/primaryDispatch/);
    expectZeroActivity(dispatchPort, badDispatch.outDir);
    const nullTbpPort = makePort();
    const nullTbp = citeInput({ port: nullTbpPort, tieBreakPartitions: null as never });
    await expect(runJudgeCite(nullTbp)).rejects.toThrow(/tieBreakPartitions must be an array/);
    expectZeroActivity(nullTbpPort, nullTbp.outDir);
    const emptyTbpPort = makePort();
    const emptyTbp = citeInput({ port: emptyTbpPort, tieBreakPartitions: [] });
    await expect(runJudgeCite(emptyTbp)).rejects.toThrow(/non-empty/);
    expectZeroActivity(emptyTbpPort, emptyTbp.outDir);
    const unsortedTbpPort = makePort();
    const unsortedTbp = citeInput({ port: unsortedTbpPort, tieBreakPartitions: ["discovery", "dev"] });
    await expect(runJudgeCite(unsortedTbp)).rejects.toThrow(/sorted unique/);
    expectZeroActivity(unsortedTbpPort, unsortedTbp.outDir);
    let getterHits = 0;
    const accessorArray: unknown[] = [];
    Object.defineProperty(accessorArray, "0", {
      enumerable: true,
      configurable: true,
      get: () => {
        getterHits += 1;
        return "cit-b1";
      },
    });
    accessorArray.length = 1;
    const accessorPort = makePort();
    const accessorAudit = citeInput({ port: accessorPort, auditUnitIds: accessorArray as never });
    await expect(runJudgeCite(accessorAudit)).rejects.toThrow(/enumerable data/);
    expect(getterHits).toBe(0);
    expectZeroActivity(accessorPort, accessorAudit.outDir);
    const holePort = makePort();
    const holeArray: unknown[] = [];
    holeArray.length = 1;
    const holeAudit = citeInput({ port: holePort, auditUnitIds: holeArray as never });
    await expect(runJudgeCite(holeAudit)).rejects.toThrow(/holes/);
    expectZeroActivity(holePort, holeAudit.outDir);
    const extraPort = makePort();
    const extraArray = ["cit-b1"] as unknown as Record<string, unknown>;
    extraArray.surprise = 1;
    const extraAudit = citeInput({ port: extraPort, auditUnitIds: extraArray as never });
    await expect(runJudgeCite(extraAudit)).rejects.toThrow(/extra properties/);
    expectZeroActivity(extraPort, extraAudit.outDir);
    const unknownKeyPort = makePort();
    const unknownKey = citeInput({ port: unknownKeyPort, inputCacheProvenance: [goodProvenanceEntry({ surprise: 1 })] as never });
    await expect(runJudgeCite(unknownKey)).rejects.toThrow(/closed/);
    expectZeroActivity(unknownKeyPort, unknownKey.outDir);
    const missingPort = makePort();
    const missingEntry = goodProvenanceEntry();
    delete missingEntry.claimLevel;
    const missingProv = citeInput({ port: missingPort, inputCacheProvenance: [missingEntry] as never });
    await expect(runJudgeCite(missingProv)).rejects.toThrow(/missing required key claimLevel/);
    expectZeroActivity(missingPort, missingProv.outDir);
    const sealedPort = makePort();
    const sealedProv = citeInput({ port: sealedPort, inputCacheProvenance: [goodProvenanceEntry({ partition: "eval-sealed" })] as never });
    await expect(runJudgeCite(sealedProv)).rejects.toThrow(/eval-sealed/);
    expectZeroActivity(sealedPort, sealedProv.outDir);
    const badDigestPort = makePort();
    const badDigestProv = citeInput({ port: badDigestPort, inputCacheProvenance: [goodProvenanceEntry({ manifestDigest: "zz" })] as never });
    await expect(runJudgeCite(badDigestProv)).rejects.toThrow(/manifestDigest must be 64-hex/);
    expectZeroActivity(badDigestPort, badDigestProv.outDir);
    const dupePort = makePort();
    const dupeProv = citeInput({ port: dupePort, inputCacheProvenance: [goodProvenanceEntry(), goodProvenanceEntry()] as never });
    await expect(runJudgeCite(dupeProv)).rejects.toThrow(/duplicate cache provenance/);
    expectZeroActivity(dupePort, dupeProv.outDir);
    const inheritedEntry: Record<string, unknown> = Object.create({ surprise: 1 });
    Object.assign(inheritedEntry, goodProvenanceEntry());
    const inheritedPort = makePort();
    const inheritedProv = citeInput({ port: inheritedPort, inputCacheProvenance: [inheritedEntry] as never });
    await expect(runJudgeCite(inheritedProv)).rejects.toThrow(/prototype/);
    expectZeroActivity(inheritedPort, inheritedProv.outDir);
  });

  it("descriptor_defects_on_allowed_keys_refuse_without_invoking_getters", async () => {
    const runRefPort = makePort();
    const runRefBase = citeInput({ port: runRefPort });
    const runRefGetter = withCountingGetter(runRefBase as unknown as Record<string, unknown>, "runRef", "run-cite-1");
    await expect(runJudgeCite(runRefGetter.input as unknown as JudgeCiteInput)).rejects.toThrow(/enumerable data/);
    expect(runRefGetter.count()).toBe(0);
    expectZeroActivity(runRefPort, runRefBase.outDir);
    const hiddenPort = makePort();
    const hiddenBase = citeInput({ port: hiddenPort });
    const hidden: Record<string, unknown> = { ...(hiddenBase as unknown as Record<string, unknown>) };
    Object.defineProperty(hidden, "runRef", { value: "run-cite-1", enumerable: false });
    await expect(runJudgeCite(hidden as unknown as JudgeCiteInput)).rejects.toThrow(/enumerable/);
    expectZeroActivity(hiddenPort, hiddenBase.outDir);
    const missingPort = makePort();
    const missingBase = citeInput({ port: missingPort });
    const missingInput: Record<string, unknown> = { ...(missingBase as unknown as Record<string, unknown>) };
    delete missingInput.runRef;
    await expect(runJudgeCite(missingInput as unknown as JudgeCiteInput)).rejects.toThrow(/missing required key runRef/);
    expectZeroActivity(missingPort, missingBase.outDir);
    const bindingPort = makePort();
    const bindingBase = { ...BINDING, seatMakers: { ...BINDING.seatMakers } } as unknown as Record<string, unknown>;
    const bindingGetter = withCountingGetter(bindingBase, "cardDigest", DIG("3"));
    const bindingInput = citeInput({ port: bindingPort, binding: bindingGetter.input as never });
    await expect(runJudgeCite(bindingInput)).rejects.toThrow(/enumerable data/);
    expect(bindingGetter.count()).toBe(0);
    expectZeroActivity(bindingPort, bindingInput.outDir);
    const noIdBinding: Record<string, unknown> = { ...BINDING, seatMakers: { ...BINDING.seatMakers } };
    delete noIdBinding.judgeConfigId;
    const noIdPort = makePort();
    const noIdInput = citeInput({ port: noIdPort, binding: noIdBinding as never });
    await expect(runJudgeCite(noIdInput)).rejects.toThrow(/missing required key judgeConfigId/);
    expectZeroActivity(noIdPort, noIdInput.outDir);
    const makerPort = makePort();
    const makerGetter = withCountingGetter({ primaryA: "atlas", primaryB: "boreal", tieBreaker: "coral" }, "primaryA", "atlas");
    const makerInput = citeInput({ port: makerPort, binding: bindingWith({ seatMakers: makerGetter.input as never }) });
    await expect(runJudgeCite(makerInput)).rejects.toThrow(/enumerable data/);
    expect(makerGetter.count()).toBe(0);
    expectZeroActivity(makerPort, makerInput.outDir);
    const shortMakers: Record<string, unknown> = { primaryA: "atlas", primaryB: "boreal" };
    const shortPort = makePort();
    const shortInput = citeInput({ port: shortPort, binding: bindingWith({ seatMakers: shortMakers as never }) });
    await expect(runJudgeCite(shortInput)).rejects.toThrow(/missing required key tieBreaker/);
    expectZeroActivity(shortPort, shortInput.outDir);
    const extraMakers = { primaryA: "atlas", primaryB: "boreal", tieBreaker: "coral", surprise: "x" };
    const extraMakerPort = makePort();
    const extraMakerInput = citeInput({ port: extraMakerPort, binding: bindingWith({ seatMakers: extraMakers as never }) });
    await expect(runJudgeCite(extraMakerInput)).rejects.toThrow(/closed/);
    expectZeroActivity(extraMakerPort, extraMakerInput.outDir);
    const stringMakersPort = makePort();
    const stringMakers = citeInput({ port: stringMakersPort, binding: bindingWith({ seatMakers: "atlas" as never }) });
    await expect(runJudgeCite(stringMakers)).rejects.toThrow(/seatMakers must be an object/);
    expectZeroActivity(stringMakersPort, stringMakers.outDir);
    const seatGetter = withCountingGetter(seatOf("atlas-seat-1", IA) as unknown as Record<string, unknown>, "provider", "mesh");
    const seatTrio = { ...TRIO, primaryA: seatGetter.input };
    const seatPort = makePort();
    const seatInput = citeInput({ port: seatPort, trio: seatTrio as never });
    await expect(runJudgeCite(seatInput)).rejects.toThrow(/enumerable data/);
    expect(seatGetter.count()).toBe(0);
    expectZeroActivity(seatPort, seatInput.outDir);
    const identityGetter = withCountingGetter({ ...IA }, "model", "model-a");
    const badIdentitySeat = { provider: "mesh", seatId: "atlas-seat-1", identity: identityGetter.input };
    const identityTrio = { ...TRIO, primaryA: badIdentitySeat };
    const identityPort = makePort();
    const identityInput = citeInput({ port: identityPort, trio: identityTrio as never });
    await expect(runJudgeCite(identityInput)).rejects.toThrow(/enumerable data/);
    expect(identityGetter.count()).toBe(0);
    expectZeroActivity(identityPort, identityInput.outDir);
    const shortTrio: Record<string, unknown> = { primaryA: TRIO.primaryA, primaryB: TRIO.primaryB };
    const shortTrioPort = makePort();
    const shortTrioInput = citeInput({ port: shortTrioPort, trio: shortTrio as never });
    await expect(runJudgeCite(shortTrioInput)).rejects.toThrow(/missing required key tieBreaker/);
    expectZeroActivity(shortTrioPort, shortTrioInput.outDir);
    const stringSeatTrio = { ...TRIO, primaryA: "atlas-seat-1" };
    const stringSeatPort = makePort();
    const stringSeatInput = citeInput({ port: stringSeatPort, trio: stringSeatTrio as never });
    await expect(runJudgeCite(stringSeatInput)).rejects.toThrow(/trio primaryA must be an object/);
    expectZeroActivity(stringSeatPort, stringSeatInput.outDir);
    const bundleGetter = withCountingGetter({ manifest: manifestOf(defaultSpecs()) }, "manifest", manifestOf(defaultSpecs()));
    expect(() => readVerifiedCiteBundle(bundleGetter.input as never)).toThrow(/enumerable data/);
    expect(bundleGetter.count()).toBe(0);
    const noManifest: Record<string, unknown> = {};
    expect(() => readVerifiedCiteBundle(noManifest as never)).toThrow(/missing required key manifest/);
    const provGetter = withCountingGetter(goodProvenanceEntry(), "manifestDigest", DIG("8"));
    const provGetterPort = makePort();
    const provGetterInput = citeInput({ port: provGetterPort, inputCacheProvenance: [provGetter.input] as never });
    await expect(runJudgeCite(provGetterInput)).rejects.toThrow(/enumerable data/);
    expect(provGetter.count()).toBe(0);
    expectZeroActivity(provGetterPort, provGetterInput.outDir);
  });

  it("tampered_bulk_payload_refused_before_port_activity_and_writes", async () => {
    const inline = manifestOf(defaultSpecs());
    const form = payloadForm(inline);
    const tampered = structuredClone(form.payload) as { entities: { slots: { proposed: { value: string } }[] }[]; bundleDigest: string };
    tampered.entities[0]!.slots[0]!.proposed.value = "999 Rue Tamper";
    expect(tampered.bundleDigest).toBe(inline.bundleDigest);
    expect(() => readVerifiedCiteBundle({ manifest: form.manifest, payload: tampered })).toThrow(/bundleDigest/);
    const port = makePort();
    const input = citeInput({ port, bundle: { manifest: form.manifest, payload: tampered } });
    await expect(runJudgeCite(input)).rejects.toThrow(/bundleDigest/);
    expectZeroActivity(port, input.outDir);
    const mismatchedPort = makePort();
    const mismatched = structuredClone(form.payload) as { bundleDigest: string };
    mismatched.bundleDigest = DIG("9");
    const mismatchedInput = citeInput({ port: mismatchedPort, bundle: { manifest: form.manifest, payload: mismatched } });
    await expect(runJudgeCite(mismatchedInput)).rejects.toThrow(/bundleDigest/);
    expectZeroActivity(mismatchedPort, mismatchedInput.outDir);
  });

  it("stale_audit_file_refused_when_run_declares_no_audit_units", async () => {
    const port = makePort();
    const input = citeInput({ port });
    writeFileSync(join(input.outDir, "judge-audit-verdicts.json"), "stale\n");
    await expect(runJudgeCite(input)).rejects.toThrow(/immutable/);
    expect(port.calls).toEqual([]);
    expect(port.probes).toEqual([]);
    expect(readFileSync(join(input.outDir, "judge-audit-verdicts.json"), "utf8")).toBe("stale\n");
    expect(readdirSync(input.outDir)).toEqual(["judge-audit-verdicts.json"]);
  });

  it("publication_never_clobbers_a_racing_destination", () => {
    const dir = tmpDir();
    const dest = join(dir, "judge-verdicts.json");
    fsControl.raceLink = true;
    try {
      expect(() => writeImmutable0600(dest, "new\n")).toThrow(/immutable/);
    } finally {
      fsControl.raceLink = false;
    }
    expect(readFileSync(dest, "utf8")).toBe("race\n");
    expect(readdirSync(dir)).toEqual(["judge-verdicts.json"]);
  });

  it("write_and_fsync_failures_clean_temp_and_leave_no_destination", () => {
    const fsyncDirPath = tmpDir();
    const fsyncDest = join(fsyncDirPath, "judge-verdicts.json");
    fsControl.failFsync = true;
    try {
      expect(() => writeImmutable0600(fsyncDest, "x\n")).toThrow(/write_failed/);
    } finally {
      fsControl.failFsync = false;
    }
    expect(existsSync(fsyncDest)).toBe(false);
    expect(readdirSync(fsyncDirPath)).toEqual([]);
    const writeDirPath = tmpDir();
    const writeDest = join(writeDirPath, "judge-verdicts.json");
    fsControl.failWrite = true;
    try {
      expect(() => writeImmutable0600(writeDest, "x\n")).toThrow(/write_failed/);
    } finally {
      fsControl.failWrite = false;
    }
    expect(existsSync(writeDest)).toBe(false);
    expect(readdirSync(writeDirPath)).toEqual([]);
  });

  it("unlink_failure_after_publication_reports_cleanup_diagnostic", () => {
    const dir = tmpDir();
    const dest = join(dir, "judge-verdicts.json");
    const diagnostics: WriteCleanupDiagnostic[] = [];
    fsControl.failUnlink = true;
    try {
      writeImmutable0600(dest, "payload\n", {
        onCleanupFailure: (diagnostic) => {
          diagnostics.push(diagnostic);
        },
      });
    } finally {
      fsControl.failUnlink = false;
    }
    expect(readFileSync(dest, "utf8")).toBe("payload\n");
    expect(diagnostics.length).toBe(1);
    expect(diagnostics[0]!.phase).toBe("publish");
    expect(diagnostics[0]!.path).toBe(dest);
    expect(diagnostics[0]!.code).toBe("EPERM");
    expect(dirname(diagnostics[0]!.tmpPath)).toBe(dir);
    expect(existsSync(diagnostics[0]!.tmpPath)).toBe(true);
    unlinkSync(diagnostics[0]!.tmpPath);
    expect(readdirSync(dir)).toEqual(["judge-verdicts.json"]);
  });

  it("unlink_failures_after_publication_surface_in_result_diagnostics", async () => {
    const input = citeInput({});
    fsControl.failUnlink = true;
    let result: Awaited<ReturnType<typeof runJudgeCite>> | undefined;
    try {
      result = await runJudgeCite(input);
    } finally {
      fsControl.failUnlink = false;
    }
    expect(result).toBeDefined();
    const diagnostics = result!.cleanupDiagnostics ?? [];
    expect(diagnostics.map((diagnostic) => diagnostic.phase)).toEqual(["publish", "publish", "publish"]);
    expect(diagnostics.map((diagnostic) => diagnostic.path)).toEqual([
      join(input.outDir, "judge-verdicts.json"),
      join(input.outDir, "judge-tiebreak.json"),
      join(input.outDir, "judge-run-manifest.json"),
    ]);
    for (const diagnostic of diagnostics) {
      expect(existsSync(diagnostic.tmpPath)).toBe(true);
      unlinkSync(diagnostic.tmpPath);
    }
    expect(readdirSync(input.outDir).sort()).toEqual([
      "judge-run-manifest.json",
      "judge-tiebreak.json",
      "judge-verdicts.json",
    ]);
  });

  it("temp_file_lives_in_target_dir_and_directory_is_synced", () => {
    const dir = tmpDir();
    const dest = join(dir, "judge-verdicts.json");
    fsControl.opens = [];
    fsControl.events = [];
    fsControl.fdPaths.clear();
    fsControl.fsyncCalls = 0;
    writeImmutable0600(dest, "payload\n");
    const tempOpens = fsControl.opens.filter((entry) => entry.flags === "wx");
    expect(tempOpens.length).toBe(1);
    const tempPath = tempOpens[0]!.path;
    expect(dirname(tempPath)).toBe(dir);
    expect(tempPath).toContain(".judge-verdicts.json.tmp-");
    expect(tempOpens[0]!.mode).toBe(0o600);
    const fileFsync = fsControl.events.indexOf(`fsync:${tempPath}`);
    const publication = fsControl.events.indexOf(`link:${tempPath}->${dest}`);
    const dirFsync = fsControl.events.indexOf(`fsync:${dir}`);
    expect(fileFsync).toBeGreaterThanOrEqual(0);
    expect(publication).toBeGreaterThan(fileFsync);
    expect(dirFsync).toBeGreaterThan(publication);
    expect(fsControl.fsyncCalls).toBeGreaterThanOrEqual(2);
    expect(readFileSync(dest, "utf8")).toBe("payload\n");
    expect(statSync(dest).mode & 0o777).toBe(0o600);
    expect(readdirSync(dir)).toEqual(["judge-verdicts.json"]);
  });
});


