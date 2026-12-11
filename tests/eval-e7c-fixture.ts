// E7c-INT shared fixture (SPEC s5.2 audit-free primary projection, s5.3 diagnostic audit, s10 item 4).
// One citation-validator bundle (one entity, one slot, four citations, one frozen snapshot carrying
// `plainText`), the real L07 adapter run over it with a scripted verdict port, the four written files
// read back through the closed parsers, and the replayed streams E7c projects over.
// Split by responsibility for the review's per-file ceiling: the integration test, the refusal tests
// and the mutant contrasts share this module and nothing else.
// The fixture partition is `dev` everywhere (entity, bundle `partitionScope`, stream, adapter run) so
// the scenario is one realistic single-partition run rather than a cross-partition one.
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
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
import { digestOfPreimage } from "../src/ontology-guardian/canonical.js";

export const DIG = (c: string): string => c.repeat(64);
export const SRC = DIG("a");
export const SV = DIG("1");
export const CDIG = DIG("f");
export const ENTITY_ID = "pkt-l09";
export const SLOT_KEY = "office[0].street";
export const FIELD_PATH = "office.street";
export const VALUE = "100 Rue B";
export const PLAIN = "Facture 12. 100 Rue B, Bâtiment C. Livraison au 100 de la rue B.";
// One deterministically valid citation, one deterministically invalid citation (both sampled into
// N_audit), one residual citation accepted 2-of-2, one residual split resolved 2-of-3 outside v1 bytes.
export const DET_OK = "cit-det-ok";
export const DET_BAD = "cit-det-bad";
export const RES_OK = "cit-res-ok";
export const RES_SPLIT = "cit-res-split";
export const AUDIT_UNITS: readonly string[] = [DET_OK, DET_BAD];
export const RESIDUAL_UNITS: readonly string[] = [RES_OK, RES_SPLIT];
export type PrimaFile = ReturnType<typeof parseJudgeVerdicts>;
export type TieFile = ReturnType<typeof parseJudgeTieBreak>;
export type ManifestFile = ReturnType<typeof parseJudgeRunManifest>;
export type Projection = ReturnType<typeof projectEffective>;
export type Streams = ReturnType<typeof replayLedger>["streams"];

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

export interface CiteSpec {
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
export const SPECS: readonly CiteSpec[] = [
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
export function bundleOf(specs: readonly CiteSpec[]): CitationValidatorBundleManifest {
  const entities: ValidationEntityItem[] = [{
    entityId: ENTITY_ID,
    displayLabel: "Item pkt-l09",
    partition: "dev",
    subjectVersion: SV,
    sources: [{ sourceId: SRC, sha256: SRC, modality: "html" as const, displayLabel: "Document synth" }],
    slots: [slotOf(specs)],
  }];
  const sources = { [SRC]: { kind: "html" as const, sourceId: SRC, sha256: SRC, sanitizedHtml: `<p>${PLAIN}</p>`, plainText: PLAIN } };
  const streams: SerializedOntologyStreamWire[] = [{
    stream: streamRefOf(),
    subjectVersion: SV,
    partition: "dev",
    entries: [aiEntryOf(VALUE)] as unknown as Record<string, unknown>[],
  }];
  const core = { ...fx.bundleBase, mode: "review-proposed" as const, partitionScope: "dev", ontology: ONT, entities, sources, streams };
  return { ...core, bundleDigest: bundleDigestOf(core) } as CitationValidatorBundleManifest;
}
export const ledgerOf = (bundle: CitationValidatorBundleManifest): unknown => ({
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
export type DeterministicLabel = "accepted" | "rejected" | "residual";
const sameSpan = (a: readonly [number, number] | undefined, b: readonly [number, number] | undefined): boolean =>
  a !== undefined && b !== undefined && a[0] === b[0] && a[1] === b[1];
const groundedSpanOf = (quote: string): readonly [number, number] | null => {
  const at = PLAIN.indexOf(quote);
  return at < 0 ? null : [at, at + quote.length];
};
export function deterministicLabelOf(citation: CitationRecord): DeterministicLabel {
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
export type PairDecision = "accepted" | "rejected" | null;
export function pairDecisionOf(file: JudgeVerdictsFile, slot: EntityFieldSlot, citation: CitationRecord): PairDecision {
  const hits = [IA, IB].map((judge) => file.records.find((r) => r.judgeKey === judgeKeyOf(slot, citation, judge)));
  if (hits.some((hit) => hit === undefined)) {
    return null;
  }
  return hits.every((hit) => hit!.acceptable) ? "accepted" : "rejected";
}

export type ScriptVerdict = { readonly acceptable: boolean; readonly reasonCode?: "paraphrase-support" | "contradicted" };
export interface FixturePort extends ExecutionPort {
  readonly calls: SeatRequest[];
  readonly probes: SeatRequest[];
}
// The scripted port: every dispatch is probed once and called once, so `calls` and `probes` are the
// pre-dispatch activity witness the refusal tests read.
export function makePort(script: Readonly<Record<string, ScriptVerdict>> = {}): FixturePort {
  const calls: SeatRequest[] = [];
  const probes: SeatRequest[] = [];
  const keyOf = (request: SeatRequest): string => `${request.seat.identity.model}|${request.payload.quote}`;
  const outcomeOf = (entry: ScriptVerdict | undefined): SeatCallOutcome => {
    if (entry === undefined) {
      return { kind: "verdict", acceptable: true, reasonCode: "paraphrase-support" };
    }
    if (entry.reasonCode === undefined) {
      return { kind: "verdict", acceptable: entry.acceptable };
    }
    return { kind: "verdict", acceptable: entry.acceptable, reasonCode: entry.reasonCode };
  };
  const port: FixturePort = {
    calls,
    probes,
    availability: (request) => {
      probes.push(request);
      return "available";
    },
    call: (request) => {
      calls.push(request);
      return outcomeOf(script[keyOf(request)]);
    },
  };
  return port;
}
// Both primary seats contradict the two audit decisions; the residual split is contradicted by the
// second seat and resolved by the third.
export const SCRIPT: Readonly<Record<string, ScriptVerdict>> = {
  ["model-a|100 Rue B"]: { acceptable: false, reasonCode: "contradicted" },
  ["model-b|100 Rue B"]: { acceptable: false, reasonCode: "contradicted" },
  ["model-a|999 Rue Fantome"]: { acceptable: true, reasonCode: "paraphrase-support" },
  ["model-b|999 Rue Fantome"]: { acceptable: true, reasonCode: "paraphrase-support" },
  ["model-a|au 100 de la rue B"]: { acceptable: true, reasonCode: "paraphrase-support" },
  ["model-b|au 100 de la rue B"]: { acceptable: false, reasonCode: "contradicted" },
  ["model-c|au 100 de la rue B"]: { acceptable: true, reasonCode: "paraphrase-support" },
};
export const capability = () => issueBudgetCustodyCapability({
  issuer: "engram.eval.budget-custody-issuer/v1",
  budgetDigest: DIG("1"),
  custodyDigest: DIG("2"),
});
export const BINDING: JudgeCiteBinding = {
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
// `.tmp` is created on demand (the gate command only exports TMPDIR) and every directory it holds is
// removed by the `afterEach(cleanupFixtureDirs)` each test file registers.
const fixtureDirs: string[] = [];
export function tempDir(): string {
  const root = join(process.cwd(), ".tmp");
  mkdirSync(root, { recursive: true });
  const dir = mkdtempSync(join(root, "e7c-int-"));
  fixtureDirs.push(dir);
  return dir;
}
export function cleanupFixtureDirs(): void {
  for (const dir of fixtureDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
}
export const readJson = (path: string): Record<string, unknown> => JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
export function citeInput(over: Partial<JudgeCiteInput> = {}): JudgeCiteInput {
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
    outDir: tempDir(),
    binding: { ...BINDING, seatMakers: { ...BINDING.seatMakers } },
  };
  return { ...base, ...over };
}
export function unitIdOf(specs: readonly CiteSpec[], citationId: string): string {
  const units = enumerateCiteJudgeUnits(readVerifiedCiteBundle({ manifest: bundleOf(specs) }));
  const found = units.find((unit) => unit.citation.citationId === citationId);
  if (found === undefined) {
    throw new Error(`enumerated judge unit missing for ${citationId}`);
  }
  return found.unitId;
}
export function auditUnitIds(): readonly string[] {
  return AUDIT_UNITS.map((citationId) => unitIdOf(SPECS, citationId));
}

export interface AdapterRun {
  readonly bundle: CitationValidatorBundleManifest;
  readonly result: Awaited<ReturnType<typeof runJudgeCite>>;
  readonly primary: PrimaFile;
  readonly audit: PrimaFile;
  readonly tie: TieFile;
  readonly manifest: ManifestFile;
  readonly slot: EntityFieldSlot;
  readonly citationById: ReadonlyMap<string, CitationRecord>;
  readonly streams: Streams;
  readonly port: FixturePort;
}
/** One real adapter pass over the fixture bundle, with the four written files read back closed. */
export async function runAdapter(): Promise<AdapterRun> {
  const bundle = bundleOf(SPECS);
  const port = makePort(SCRIPT);
  const input = citeInput({ bundle: { manifest: bundle }, auditUnitIds: auditUnitIds(), port });
  const result = await runJudgeCite(input);
  const primary = parseJudgeVerdicts(readJson(result.primaryFilePath));
  const audit = parseJudgeVerdicts(readJson(result.auditPrimaryFilePath!));
  const tie = parseJudgeTieBreak(readJson(result.tieBreakFilePath));
  const manifest = parseJudgeRunManifest(readJson(result.manifestFilePath));
  const slot = bundle.entities![0]!.slots[0]!;
  const citationById = new Map(slot.citations.map((citation) => [citation.citationId, citation]));
  const streams = replayLedger(ledgerOf(bundle), { bundle }).streams;
  return { bundle, result, primary, audit, tie, manifest, slot, citationById, streams, port };
}
export function projectWith(run: AdapterRun, file: JudgeVerdictsFile): Projection {
  return projectEffective(run.streams, run.bundle, file);
}
export function admittedIds(projection: Projection): readonly string[] {
  return projection.effective.flatMap((entry) => entry.citations.map((citation) => citation.citationId));
}
/** A v1 file whose `judgeDigest` matches its own `judges`/`records`: schema-valid by construction. */
export function redigested(file: JudgeVerdictsFile): JudgeVerdictsFile {
  return { ...file, judgeDigest: digestOfPreimage({ judges: file.judges, records: file.records }) };
}
export function verdictsRawOf(file: JudgeVerdictsFile): Record<string, unknown> {
  return JSON.parse(JSON.stringify(file)) as Record<string, unknown>;
}
