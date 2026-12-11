// E7c-INT (SPEC s5.2 audit-free primary projection, s5.3 diagnostic audit, s10 RED item 4; PLAN L09).
// Test-only integration of the L07-written audit-free v1 `primaryFile` with the unchanged E7c
// `parseJudgeVerdicts` + `projectEffective`: every deterministic decision survives, 2-of-2 decides
// non-audit residual citations only, and a tie-broken 2-of-3 never reaches v1 bytes.
// The deterministic layer is modelled here because `score.ts` (EM-M2a) is a later lot: its label is
// recomputed from the frozen snapshot by span equality, never read from a judge verdict.
import { mkdtempSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseEntry } from "../src/annotation-trust/parse.js";
import { PROFILE_PIN, TEMPLATE_REF, UNVERIFIED_RULE_SHEET_PIN } from "../src/annotation-trust/profile.js";
import type { Entry, StreamRef } from "../src/annotation-trust/types.js";
import { judgeKeyOf, projectEffective } from "../src/citation-validator/effective.js";
import { computeSlotVerdictState } from "../src/citation-validator/iterator.js";
import { replayLedger } from "../src/citation-validator/replay.js";
import { bundleDigestOf, parseJudgeVerdicts } from "../src/citation-validator/schemas.js";
import type {
  AnnotationOntologyContext, CitationRecord, CitationValidatorBundleManifest, EntityFieldSlot,
  JudgeVerdictsFile, SerializedOntologyStreamWire, ValidationEntityItem,
} from "../src/citation-validator/types.js";
import { createOpenCacheStore, issueBudgetCustodyCapability } from "../src/eval/judge-custody.js";
import { runJudgeCite, type JudgeCiteBinding, type JudgeCiteInput } from "../src/eval/judge-cite.js";
import { enumerateCiteJudgeUnits, readVerifiedCiteBundle } from "../src/eval/judge-bundle.js";
import type { ExecutionPort, SeatCallOutcome, SeatRequest } from "../src/eval/judge-run.js";
import { parseJudgeRunManifest } from "../src/eval/judge-manifest.js";
import { parseJudgeTieBreak } from "../src/eval/judge-tiebreak.js";
import type { JudgeIdentity, JudgeSeat } from "../src/eval/judge-types.js";
import type { JudgeTrio } from "../src/eval/judge-trio.js";
import { verifyJudgeRunEvidence } from "../src/eval/judge-verify.js";
import { digestOfPreimage } from "../src/ontology-guardian/canonical.js";

const DIG = (c: string): string => c.repeat(64);
const SRC = DIG("a");
const SV = DIG("1");
const CDIG = DIG("f");
const ENTITY_ID = "pkt-l09";
const SLOT_KEY = "office[0].street";
const FIELD_PATH = "office.street";
const VALUE = "100 Rue B";
const PLAIN = "Facture 12. 100 Rue B, Bâtiment C. Livraison au 100 de la rue B.";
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

// Two primary seats and one disagreement-only third seat, as pinned in the L07 adapter suite.
const IA: JudgeIdentity = { model: "model-a", modelVersion: null, promptDigest: DIG("c"), promptId: "rubric-1" };
const IB: JudgeIdentity = { model: "model-b", modelVersion: "v1", promptDigest: DIG("d"), promptId: "rubric-1" };
const IT: JudgeIdentity = { model: "model-c", modelVersion: "v2", promptDigest: DIG("e"), promptId: "rubric-1" };
const seatOf = (seatId: string, identity: JudgeIdentity): JudgeSeat => ({ provider: "mesh", seatId, identity });
const TRIO: JudgeTrio = {
  primaryA: seatOf("atlas-seat-1", IA),
  primaryB: seatOf("boreal-seat-1", IB),
  tieBreaker: seatOf("coral-seat-1", IT),
};

// One deterministically valid citation, one deterministically invalid citation (both sampled into
// N_audit), one residual citation accepted 2-of-2, one residual split resolved 2-of-3 outside v1 bytes.
const DET_OK = "cit-det-ok";
const DET_BAD = "cit-det-bad";
const RES_OK = "cit-res-ok";
const RES_SPLIT = "cit-res-split";
const AUDIT_UNITS: readonly string[] = [DET_OK, DET_BAD];
const RESIDUAL_UNITS: readonly string[] = [RES_OK, RES_SPLIT];

interface CiteSpec {
  readonly citationId: string;
  readonly quote: string;
  readonly span: readonly [number, number];
}
const spanOf = (text: string): readonly [number, number] => {
  const at = PLAIN.indexOf(text);
  if (at < 0) {
    throw new Error(`fixture span anchor missing: ${text}`);
  }
  return [at, at + text.length];
};
const SPECS: readonly CiteSpec[] = [
  { citationId: DET_OK, quote: "100 Rue B", span: spanOf("100 Rue B") },
  { citationId: DET_BAD, quote: "999 Rue Fantome", span: spanOf("100 Rue B") },
  { citationId: RES_OK, quote: "100 Rue B, Bâtiment C", span: spanOf("100 Rue B, Bâtiment C") },
  { citationId: RES_SPLIT, quote: "au 100 de la rue B", span: spanOf("au 100 de la rue B") },
];

const streamRefOf = (): StreamRef => ({ scopeRef: ONT.scopeRef, subjectRef: ENTITY_ID, slot: SLOT_KEY });
function aiEntryOf(value: string): Entry {
  const base = {
    ...fx.aiRest,
    stream: streamRefOf(),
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
    action: { kind: "assert", value: { kind: "field", schema: ONT.fieldSchemaPin, field: FIELD_PATH, value } },
  };
  return parseEntry({ ...base, contentDigest: digestOfPreimage(base) }, { live: false });
}
// Every citation claims exact grounding; `cit-det-bad` carries a span that does not reproduce it.
function citationOf(spec: CiteSpec): CitationRecord {
  return {
    citationId: spec.citationId,
    sourceId: SRC,
    sourceSha256: SRC,
    quote: spec.quote,
    locators: { textSpan: spec.span },
    groundingStatus: "exact",
    ontologyCitation: {
      source_file: `snapshots/${SRC}.html`,
      docSha: SRC,
      modality: "html",
      quote: spec.quote,
      confidence: "EXTRACTED",
    },
  };
}
function slotOf(specs: readonly CiteSpec[]): EntityFieldSlot {
  const entries = [aiEntryOf(VALUE)];
  const shape = { fieldPath: FIELD_PATH, groupRole: "member" as const };
  const currentState = computeSlotVerdictState(entries, shape, {
    stream: streamRefOf(),
    subjectVersion: SV,
    fieldSchema: ONT.fieldSchemaPin,
    mode: "review-proposed",
  });
  const ai = entries[0]!;
  return {
    slotKey: SLOT_KEY,
    groupKey: "office[0]",
    groupRole: "member",
    fieldName: "office",
    subFieldName: "street",
    fieldPath: FIELD_PATH,
    label: SLOT_KEY,
    citations: specs.map(citationOf),
    currentState,
    proposed: { aiRevision: 1, valueRef: { revision: 1, contentDigest: ai.contentDigest }, value: VALUE, ambiguous: false },
  };
}
function bundleOf(specs: readonly CiteSpec[]): CitationValidatorBundleManifest {
  const entities: ValidationEntityItem[] = [{
    entityId: ENTITY_ID,
    displayLabel: "Item pkt-l09",
    partition: "eval",
    subjectVersion: SV,
    sources: [{ sourceId: SRC, sha256: SRC, modality: "html" as const, displayLabel: "Document synth" }],
    slots: [slotOf(specs)],
  }];
  const sources = { [SRC]: { kind: "html" as const, sourceId: SRC, sha256: SRC, sanitizedHtml: `<p>${PLAIN}</p>`, plainText: PLAIN } };
  const streams: SerializedOntologyStreamWire[] = [{
    stream: streamRefOf(),
    subjectVersion: SV,
    partition: "eval",
    entries: [aiEntryOf(VALUE)] as unknown as Record<string, unknown>[],
  }];
  const core = { ...fx.bundleBase, mode: "review-proposed" as const, partitionScope: "eval", ontology: ONT, entities, sources, streams };
  return { ...core, bundleDigest: bundleDigestOf(core) } as CitationValidatorBundleManifest;
}
const ledgerOf = (bundle: CitationValidatorBundleManifest): unknown => ({
  schema: "engram.citation-validator.verdicts/v1",
  bundleDigest: bundle.bundleDigest,
  authorRef: "reviewer:synth",
  partitionScope: bundle.partitionScope,
  profile: { id: bundle.profile.id, version: bundle.profile.version },
  ontology: {
    profileId: "annotation-trust-feedback",
    profileVersion: "0.2.3",
    templateDigestSha256: ONT.templateRef.templateDigestSha256,
  },
  events: [],
});

// The deterministic layer recomputes the claimed exact grounding from the frozen snapshot by span
// equality (`resolve.ts` is out of reach here: its `parse5` html projection is not installed in this
// worktree). An unreproducible span is a deterministic rejection, an exact span carrying exactly the
// drafted value is a deterministic acceptance, and everything else is residual (no judge-free rule
// decides it).
type DeterministicLabel = "accepted" | "rejected" | "residual";
const sameSpan = (a: readonly [number, number] | undefined, b: readonly [number, number] | undefined): boolean =>
  a !== undefined && b !== undefined && a[0] === b[0] && a[1] === b[1];
const groundedSpanOf = (quote: string): readonly [number, number] | null => {
  const at = PLAIN.indexOf(quote);
  return at < 0 ? null : [at, at + quote.length];
};
function deterministicLabelOf(citation: CitationRecord): DeterministicLabel {
  const quote = citation.quote ?? "";
  const grounded = groundedSpanOf(quote);
  if (citation.groundingStatus !== "exact" || grounded === null || !sameSpan(grounded, citation.locators.textSpan)) {
    return "rejected";
  }
  if (quote.trim() === VALUE.trim()) {
    return "accepted";
  }
  return "residual";
}
// What the judge channel offers for one citation: null when a primary seat is absent from the file.
type PairDecision = "accepted" | "rejected" | null;
function pairDecisionOf(file: JudgeVerdictsFile, slot: EntityFieldSlot, citation: CitationRecord): PairDecision {
  const hits = [IA, IB].map((judge) => file.records.find((r) => r.judgeKey === judgeKeyOf(slot, citation, judge)));
  if (hits.some((hit) => hit === undefined)) {
    return null;
  }
  return hits.every((hit) => hit!.acceptable) ? "accepted" : "rejected";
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
// Both primary seats contradict the two audit decisions; the residual split is contradicted by the
// second seat and resolved by the third.
const SCRIPT: Readonly<Record<string, ScriptEntry>> = {
  ["model-a|100 Rue B"]: { acceptable: false, reasonCode: "contradicted" },
  ["model-b|100 Rue B"]: { acceptable: false, reasonCode: "contradicted" },
  ["model-a|999 Rue Fantome"]: { acceptable: true, reasonCode: "paraphrase-support" },
  ["model-b|999 Rue Fantome"]: { acceptable: true, reasonCode: "paraphrase-support" },
  ["model-a|au 100 de la rue B"]: { acceptable: true, reasonCode: "paraphrase-support" },
  ["model-b|au 100 de la rue B"]: { acceptable: false, reasonCode: "contradicted" },
  ["model-c|au 100 de la rue B"]: { acceptable: true, reasonCode: "paraphrase-support" },
};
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
const readJson = (path: string): Record<string, unknown> => JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
function citeInput(over: Partial<JudgeCiteInput> = {}): JudgeCiteInput {
  const base: JudgeCiteInput = {
    bundle: { manifest: bundleOf(SPECS) },
    capability: capability(),
    partition: "dev",
    claimLevel: "selection",
    trio: TRIO,
    port: makePort(SCRIPT),
    tieBreakBudget: { maxTieBreakRate: 1 },
    tieBreakPartitions: ["dev"],
    sealedMakerAllowlist: [],
    cacheStore: createOpenCacheStore([]),
    runRef: "run-e7c-int",
    outDir: mkdtempSync(join(process.cwd(), ".tmp", "e7c-int-")),
    binding: { ...BINDING, seatMakers: { ...BINDING.seatMakers } },
  };
  return { ...base, ...over };
}
function unitIdOf(specs: readonly CiteSpec[], citationId: string): string {
  const units = enumerateCiteJudgeUnits(readVerifiedCiteBundle({ manifest: bundleOf(specs) }));
  const found = units.find((unit) => unit.citation.citationId === citationId);
  if (found === undefined) {
    throw new Error(`enumerated judge unit missing for ${citationId}`);
  }
  return found.unitId;
}

describe("eval E7c integration (E7c-INT, SPEC s5.2 audit-free primary projection)", () => {
  it("audit_free_primary_projection_and_e7c_contradictory_audit_integration", () => {
    const bundle = bundleOf(SPECS);
    const auditUnitIds = AUDIT_UNITS.map((citationId) => unitIdOf(SPECS, citationId));
    const input = citeInput({ bundle: { manifest: bundle }, auditUnitIds });
    const result = runJudgeCite(input);
    const primaryRaw = readJson(result.primaryFilePath);
    const primary = parseJudgeVerdicts(primaryRaw);
    const audit = parseJudgeVerdicts(readJson(result.auditPrimaryFilePath!));
    const tie = parseJudgeTieBreak(readJson(result.tieBreakFilePath));
    const manifest = parseJudgeRunManifest(readJson(result.manifestFilePath));
    const slot = bundle.entities![0]!.slots[0]!;
    const citationById = new Map(slot.citations.map((citation) => [citation.citationId, citation]));

    // (1) L07 evidence: one strict isAudit split of exactly N_judge = N_resid + N_audit units.
    expect([manifest.judgeableUnitCount, manifest.residualJudgeUnitCount, manifest.auditJudgeUnitCount]).toEqual([4, 2, 2]);
    const auditKeys = new Set(audit.records.map((record) => record.judgeKey));
    expect(primary.records.filter((record) => auditKeys.has(record.judgeKey)), "primaryFile must stay audit-free").toEqual([]);
    expect(primary.judgeDigest, "primaryFile must be digest-bound v1 evidence").toBe(
      digestOfPreimage({ judges: primary.judges, records: primary.records }),
    );
    expect([manifest.primaryJudgeFileDigest, manifest.auditPrimaryJudgeFileDigest]).toEqual([
      primary.judgeDigest,
      audit.judgeDigest,
    ]);
    expect(tie.records.map((record) => [record.citationId, record.acceptable])).toEqual([[RES_SPLIT, true]]);

    // (2) Deterministic labels recomputed from the frozen snapshot, never from a judge verdict.
    expect(SPECS.map((spec) => deterministicLabelOf(citationById.get(spec.citationId)!))).toEqual([
      "accepted",
      "rejected",
      "residual",
      "residual",
    ]);

    // (3) The audit sample really contradicts both deterministic decisions (the mutant premise).
    expect(AUDIT_UNITS.map((citationId) => pairDecisionOf(audit, slot, citationById.get(citationId)!))).toEqual([
      "rejected",
      "accepted",
    ]);

    // (4) Unchanged E7c ingests the audit-free primaryFile: parseJudgeVerdicts + projectEffective.
    const streams = replayLedger(ledgerOf(bundle), { bundle }).streams;
    const judgeFile: JudgeVerdictsFile = primary;
    const projection = projectEffective(streams, bundle, judgeFile);
    const admitted = projection.effective.flatMap((entry) => entry.citations.map((citation) => citation.citationId));

    // (5) No contradictory audit verdict may decide a deterministically decided citation.
    const deterministicRows = AUDIT_UNITS.map((citationId) => ({
      citationId,
      judgeDecision: pairDecisionOf(judgeFile, slot, citationById.get(citationId)!),
      admitted: admitted.includes(citationId),
    }));
    expect(deterministicRows, "audit verdicts must never decide a deterministically decided citation").toEqual([
      { citationId: DET_OK, judgeDecision: null, admitted: false },
      { citationId: DET_BAD, judgeDecision: null, admitted: false },
    ]);

    // (6) 2-of-2 decides the non-audit residual citations only.
    const residualRows = RESIDUAL_UNITS.map((citationId) => ({
      citationId,
      judgeDecision: pairDecisionOf(judgeFile, slot, citationById.get(citationId)!),
      admitted: admitted.includes(citationId),
    }));
    expect(residualRows, "2-of-2 must decide exactly the unanimous non-audit residual citations").toEqual([
      { citationId: RES_OK, judgeDecision: "accepted", admitted: true },
      { citationId: RES_SPLIT, judgeDecision: "rejected", admitted: false },
    ]);

    // (7) effective[] admits the unanimous residual citation under both primary keys, and no 2-of-3.
    expect(projection.effective.map((entry) => [entry.entityId, entry.slotKey, entry.value])).toEqual([
      [ENTITY_ID, SLOT_KEY, VALUE],
    ]);
    expect(admitted).toEqual([RES_OK]);
    expect(admitted).not.toContain(RES_SPLIT);
    const admittedCitation = projection.effective[0]!.citations[0]!;
    expect(admittedCitation.citationId).toBe(RES_OK);
    const expectedKeys = [IA, IB].map((judge) => judgeKeyOf(slot, citationById.get(RES_OK)!, judge)).sort();
    expect(admittedCitation.judgeKeys).toEqual(expectedKeys);

    // (8) The same four units keep their method-level L04 resolutions beside the v1 projection.
    const verified = verifyJudgeRunEvidence(result.bundle, result.registered);
    const byUnit = new Map(verified.resolutions.map((resolution) => [resolution.unitId, resolution]));
    const resolutionOf = (spec: CiteSpec): unknown[] => {
      const found = byUnit.get(unitIdOf(SPECS, spec.citationId));
      if (found === undefined) {
        throw new Error(`verified resolution missing for ${spec.citationId}`);
      }
      return [found.isAudit, found.outcome, found.basis];
    };
    expect(SPECS.map(resolutionOf)).toEqual([
      [true, "rejected", "unanimous_2of2"],
      [true, "accepted", "unanimous_2of2"],
      [false, "accepted", "unanimous_2of2"],
      [false, "accepted", "majority_2of3"],
    ]);
    expect(byUnit.size).toBe(4);
  }, 120_000);
});
