// EM-J3a RED->GREEN: J-CITE bundle adapter (SPEC s5.2, s5.3, s10; PLAN L07).
// Verified bundle reader -> N_judge tagged isAudit -> atomic 0600 immutable
// audit-free primaryFile + separate auditPrimaryFile + tie-break + manifest.
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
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
import { enumerateCiteJudgeUnits, readVerifiedCiteBundle, writeImmutable0600 } from "../src/eval/judge-bundle.js";
import type { ExecutionPort, SeatCallOutcome, SeatRequest } from "../src/eval/judge-run.js";
import { parseJudgeTieBreak } from "../src/eval/judge-tiebreak.js";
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

describe("eval judge cite bundle adapter (EM-J3a, SPEC s5.2)", () => {
  it("primary_file_is_audit_free_and_parses_with_v1_parser", () => {
    const specs = defaultSpecs();
    const auditId = unitIdFor(specs, "cit-a2");
    const input = citeInput({
      auditUnitIds: [auditId],
      port: makePort(rejectB("100 Rue B")),
    });
    const result = runJudgeCite(input);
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
  }, 120_000);

  it("audit_file_separate_and_same_v1_schema", () => {
    const specs = defaultSpecs();
    const auditId = unitIdFor(specs, "cit-a2");
    const input = citeInput({ auditUnitIds: [auditId] });
    const result = runJudgeCite(input);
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
    const quietResult = runJudgeCite(quiet);
    expect(quietResult.auditPrimaryFilePath).toBeNull();
    expect(existsSync(join(quiet.outDir, "judge-audit-verdicts.json"))).toBe(false);
    const quietManifest = parseJudgeRunManifest(readJson(join(quiet.outDir, "judge-run-manifest.json")));
    expect(quietManifest.auditJudgeUnitCount).toBe(0);
    expect(quietManifest.auditPrimaryJudgeFileDigest).toBeNull();
    expect(quietManifest.auditPrimaryJudgeFileSha256).toBeNull();
  }, 120_000);

  it("files_are_atomic_0600_and_immutable", () => {
    const input = citeInput({ auditUnitIds: [unitIdFor(defaultSpecs(), "cit-a2")] });
    runJudgeCite(input);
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
    expect(() => runJudgeCite(again)).toThrow(/immutable|EEXIST/);
    expect(readdirSync(input.outDir).sort()).toEqual(names);
  }, 120_000);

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

  it("verify_judge_run_evidence_passes_on_written_bundle", () => {
    const specs = defaultSpecs();
    const input = citeInput({
      auditUnitIds: [unitIdFor(specs, "cit-a2")],
      port: makePort(rejectB("100 Rue B")),
    });
    const result = runJudgeCite(input);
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
  }, 120_000);

  it("closed_inputs_refused_before_port_and_writes", () => {
    const port = makePort();
    const good = citeInput({ port });
    const extra = { ...good, surprise: 1 } as unknown as JudgeCiteInput;
    expect(() => runJudgeCite(extra)).toThrow(/closed/);
    const symbolKeyed: Record<string, unknown> = { ...(good as unknown as Record<string, unknown>) };
    Object.defineProperty(symbolKeyed, Symbol("surprise"), { value: 1, enumerable: true });
    expect(() => runJudgeCite(symbolKeyed as unknown as JudgeCiteInput)).toThrow(/closed|symbol/);
    const nullProto: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    Object.assign(nullProto, good as unknown as Record<string, unknown>);
    expect(() => runJudgeCite(nullProto as unknown as JudgeCiteInput)).toThrow(/prototype/);
    const inherited = Object.create({ surprise: 1 }) as Record<string, unknown>;
    Object.assign(inherited, good as unknown as Record<string, unknown>);
    expect(() => runJudgeCite(inherited as unknown as JudgeCiteInput)).toThrow(/prototype/);
    const hidden: Record<string, unknown> = { ...(good as unknown as Record<string, unknown>) };
    Object.defineProperty(hidden, "surprise", { value: 1, enumerable: false });
    expect(() => runJudgeCite(hidden as unknown as JudgeCiteInput)).toThrow(/closed|enumerable/);
    expect(port.calls).toEqual([]);
    expect(port.probes).toEqual([]);
    expect(readdirSync(good.outDir)).toEqual([]);
    const badAuditPort = makePort();
    const badAudit = citeInput({ port: badAuditPort, auditUnitIds: ["no-such-unit"] });
    expect(() => runJudgeCite(badAudit)).toThrow(/audit/);
    expect(badAuditPort.calls).toEqual([]);
    expect(readdirSync(badAudit.outDir)).toEqual([]);
    const badDigest = citeInput({ binding: bindingWith({ cardDigest: "zz" }) });
    expect(() => runJudgeCite(badDigest)).toThrow(/digest|cardDigest/);
    expect(readdirSync(badDigest.outDir)).toEqual([]);
    const badMaker = citeInput({
      binding: bindingWith({ seatMakers: { primaryA: "boreal", primaryB: "boreal", tieBreaker: "coral" } }),
    });
    expect(() => runJudgeCite(badMaker)).toThrow(/maker/);
    expect(readdirSync(badMaker.outDir)).toEqual([]);
    const bothDigests = citeInput({ binding: bindingWith({ stubDigest: DIG("7") }) });
    expect(() => runJudgeCite(bothDigests)).toThrow(/stubDigest/);
    expect(readdirSync(bothDigests.outDir)).toEqual([]);
    const fakeProvenance = citeInput({
      inputCacheProvenance: [{
        manifestDigest: DIG("8"),
        primaryJudgeFileSha256: DIG("8"),
        auditPrimaryJudgeFileSha256: null,
        tieBreakFileSha256: DIG("8"),
        partition: "dev",
        claimLevel: "selection",
      }],
    });
    expect(() => runJudgeCite(fakeProvenance)).toThrow(/cache_provenance_mismatch/);
    expect(readdirSync(fakeProvenance.outDir)).toEqual([]);
  });

  it("test_and_sealed_partitions_refused_before_bundle_read", () => {
    const port = makePort();
    const asTest = citeInput({ port, partition: "test", bundle: { manifest: {} } });
    expect(() => runJudgeCite(asTest)).toThrow(/TEST_REQUIRES_EM_T2/);
    const asSealed = citeInput({ port, partition: "eval-sealed", bundle: { manifest: {} } });
    expect(() => runJudgeCite(asSealed)).toThrow(/EVAL_SEALED_REFUSED/);
    expect(port.calls).toEqual([]);
    expect(port.probes).toEqual([]);
    expect(readdirSync(asTest.outDir)).toEqual([]);
    expect(readdirSync(asSealed.outDir)).toEqual([]);
  });

  it("tampered_bundle_digest_refused_before_port_and_writes", () => {
    const manifest = manifestOf(defaultSpecs()) as unknown as Record<string, unknown>;
    const entities = structuredClone(manifest.entities) as { slots: { proposed: { value: string } }[] }[];
    entities[0]!.slots[0]!.proposed.value = "999 Rue Tamper";
    manifest.entities = entities;
    const port = makePort();
    const input = citeInput({ port, bundle: { manifest } });
    expect(() => runJudgeCite(input)).toThrow(/bundleDigest/);
    expect(port.calls).toEqual([]);
    expect(readdirSync(input.outDir)).toEqual([]);
  });

  it("payload_form_bundle_enumerates_and_runs", () => {
    const inline = manifestOf(defaultSpecs());
    const form = payloadForm(inline);
    const verifiedInline = readVerifiedCiteBundle({ manifest: inline });
    const verifiedPayload = readVerifiedCiteBundle(form);
    expect(verifiedPayload.sourceBundleDigest).toBe(inline.bundleDigest);
    expect(enumerateCiteJudgeUnits(verifiedPayload)).toEqual(enumerateCiteJudgeUnits(verifiedInline));
    const input = citeInput({ bundle: form });
    const result = runJudgeCite(input);
    const manifest = parseJudgeRunManifest(readJson(result.manifestFilePath));
    expect(manifest.sourceBundleDigest).toBe(inline.bundleDigest);
    expect(() => readVerifiedCiteBundle({ manifest: form.manifest })).toThrow(/payload/);
    expect(() => readVerifiedCiteBundle({ manifest: inline, payload: form.payload })).toThrow(/payload/);
  }, 120_000);

  it("cache_hit_records_preserve_source_runref_and_pass_verify", () => {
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
    const firstResult = runJudgeCite(first);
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
    const secondResult = runJudgeCite(second);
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
  }, 120_000);
});


