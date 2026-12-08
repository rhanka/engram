// Lot E3b: verdict, ledger and overrides validators and the deterministic human entry sealer (§2.3, §2.4, §4.2, §4.3, §6.3 row E3b).
import { expect, it } from "vitest";
import { parseEntry } from "../src/annotation-trust/parse.js";
import { PROFILE_PIN, TEMPLATE_REF, UNVERIFIED_RULE_SHEET_PIN } from "../src/annotation-trust/profile.js";
import { reduceEntries } from "../src/annotation-trust/reduce.js";
import type { Entry } from "../src/annotation-trust/types.js";
import { bundleDigestOf, parseBundleManifest, parseOverridesFile, parseValidationEntity, parseVerdictEvent, parseVerdictLedger } from "../src/citation-validator/schemas.js";
import { sealEntry } from "../src/citation-validator/seal-entry.js";
import type { AnnotationOntologyContext, AnnotationVerdictEvent } from "../src/citation-validator/types.js";
import { digestOfPreimage } from "../src/ontology-guardian/canonical.js";

const [a, b, c] = ["a", "b", "c"].map((x) => x.repeat(64)) as [string, string, string];
const fieldSchemaPin = { id: "synthetic-field-schema", version: "1.0.0", contentDigest: c };
const ontology: AnnotationOntologyContext = { profileId: "annotation-trust-feedback", profileVersion: "0.2.3", templateRef: TEMPLATE_REF as AnnotationOntologyContext["templateRef"], profilePin: PROFILE_PIN, ruleSheetPin: UNVERIFIED_RULE_SHEET_PIN, fieldSchemaPin, scopeRef: "local:citation-validator:generic-register" };
const stream = { scopeRef: ontology.scopeRef, subjectRef: "item-synth-001", slot: "record[0].line1" }, cite = { source_file: `snapshots/${b}.html`, docSha: b, quote: "100 Rue Synthétique" };
const ev = (over: object = {}): AnnotationVerdictEvent => ({ stream, fieldKey: stream.slot, valueRef: { revision: 1 }, subjectVersion: a, expectedRevision: 1, replacesHuman: null, fieldPath: "record.line1", intent: { kind: "confirm", judgedRevision: 1 },
  channel: "ui-thumbs", exposure: { proposal: "shown", shown: [1] }, citations: [cite], actorRef: "reviewer:synth", recordedAt: "2026-11-29T14:05:12.000Z", ...over }) as AnnotationVerdictEvent;
const assert2 = { valueRef: null, intent: { kind: "assert", value: "101 Rue Synthétique" }, channel: "ui-select", exposure: { proposal: "not-shown" } }, json = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const ask = (question: string, over: object = {}) => ev({ intent: { kind: "needs-elicitation", judgedRevision: 1, question }, channel: "ui-select", ...over });

it("validatesVerdictEventsFieldKeyAndJudgedValueRef", () => {
  for (const e of [ev(), ev(assert2), ask("Which street?"), ev({ rationale: "Footer", intent: { kind: "correct", judgedRevision: 1, value: null, classReasonCode: "contradicted" } })]) expect(parseVerdictEvent(json(e))).toEqual(e);
  expect(() => parseVerdictEvent(ev({ fieldKey: "record[0].city" }))).toThrow(/fieldKey/); expect(() => parseVerdictEvent(ev({ valueRef: null }))).toThrow(/valueRef/);
  expect(() => parseVerdictEvent(ev({ valueRef: { revision: 2 } }))).toThrow(/valueRef/); expect(() => parseVerdictEvent(ev({ ...assert2, valueRef: { revision: 1 } }))).toThrow(/valueRef/);
  expect(() => parseVerdictEvent(ask("   "))).toThrow(/question/); expect(() => parseVerdictEvent(ev({ rationale: " " }))).toThrow(/rationale/);
  expect(() => parseVerdictEvent(ev({ intent: { kind: "confirm", judgedRevision: 1, reason: "duplicate" } }))).toThrow(/unexpected or missing/);
  expect(() => parseVerdictEvent(ev({ intent: { kind: "toString", judgedRevision: 1 } }))).toThrow(/intent/); expect(() => parseVerdictEvent(ev({ channel: "mcp" }))).toThrow(/channel/);
});

it("validatesTheVerdictLedgerEventsOrStreamsWrapper", () => {
  const head = { schema: "engram.citation-validator.verdicts/v1", bundleDigest: b, authorRef: "reviewer:synth", partitionScope: "eval", profile: { id: "generic-register", version: "1.0.0" }, ontology: { profileId: "annotation-trust-feedback", profileVersion: "0.2.3", templateDigestSha256: TEMPLATE_REF.templateDigestSha256 } };
  const streams = [{ stream, subjectVersion: a, partition: "eval", entries: [{ revision: 1 }] }], sealed = { ...head, streams, verdictsDigest: digestOfPreimage(streams) };
  for (const l of [{ ...head, events: [ev(), ev(assert2)] }, sealed, { ...sealed, events: [] }]) expect(parseVerdictLedger(json(l))).toEqual(l);
  expect(() => parseVerdictLedger(head)).toThrow(/events\[\] or streams\[\]/); expect(() => parseVerdictLedger({ ...head, events: [ev({ fieldKey: "x" })] })).toThrow(/fieldKey/);
  expect(() => parseVerdictLedger({ ...head, streams: [{ ...streams[0], subjectVersion: "sv1" }] })).toThrow(/stream\.subjectVersion malformed/);
  expect(() => parseVerdictLedger({ ...head, streams: [{ ...streams[0], stream: { ...stream, slot: " " } }] })).toThrow(/stream\.ref\.slot malformed/);
  expect(() => parseVerdictLedger({ ...sealed, verdictsDigest: a })).toThrow(/verdictsDigest/); expect(() => parseVerdictLedger({ ...head, events: [], verdictsDigest: a })).toThrow(/verdictsDigest/);
  expect(() => parseVerdictLedger({ ...head, events: [], ontology: { ...head.ontology, templateDigestSha256: b } })).toThrow(/templateDigestSha256/); expect(() => parseVerdictLedger({ ...sealed, effective: [] })).toThrow(/arrive together/);
});

it("validatesAClosedDigestBoundOverridesFile", () => {
  const dec = { revision: 2, actorRef: "reviewer:synth", decidedAt: "2026-11-29T14:05:12.000Z", contentDigest: c }, slot = { slotKey: stream.slot, groupKey: "record[0]", fieldName: "record", subFieldName: "line1", label: "human_corrected", value: null, verdict: { ...dec, action: "correct", evaluationRole: "known-error" } };
  const entities = [{ entityId: "item-synth-001", half: "eval", removedGroups: [{ groupKey: "record[1]", reason: "wrong-subject", ...dec }], slots: [slot, { ...slot, label: "unresolved", verdict: { ...dec, action: "needs-elicitation", evaluationRole: null } }] }];
  const o = { schema: "engram.citation-validator.overrides/v1", profile: { id: "generic-register", version: "1.0.0" }, half: "eval", bundleDigest: b, verdictsDigest: a, entities, overridesDigest: digestOfPreimage(entities) };
  const bad = (over: object) => ({ ...o, entities: [{ ...entities[0], slots: [{ ...slot, ...over }] }] });
  expect(parseOverridesFile(json(o))).toEqual(o); expect(() => parseOverridesFile({ ...o, overridesDigest: a })).toThrow(/overridesDigest/); expect(() => parseOverridesFile({ ...o, half: "all" })).toThrow(/half/);
  expect(() => parseOverridesFile(bad({ label: "ai_verified" }))).toThrow(/label/); expect(() => parseOverridesFile(bad({ verdict: { ...dec, action: "veto", evaluationRole: null } }))).toThrow(/action/);
  expect(() => parseOverridesFile({ ...o, entities: [{ ...entities[0], removedGroups: [{ groupKey: "record[1]", reason: "spam", ...dec }] }] })).toThrow(/reason/); expect(() => parseOverridesFile({ ...o, generatedAt: "x" })).toThrow(/unexpected or missing/);
});

it("refusesAnHtmlPayloadWithoutBodyAndRepeatedEntitySources", () => {
  const src = { sourceId: b, sha256: b, modality: "html", displayLabel: "Document 1" }, ent = { entityId: "item-synth-001", displayLabel: "Item 001", subjectVersion: a, slots: [] };
  expect(parseValidationEntity({ ...ent, sources: [src] }).sources).toHaveLength(1); expect(() => parseValidationEntity({ ...ent, sources: [src, src] })).toThrow(/entity sources or slots malformed/);
  const html = (body: object) => { const m = { schema: "engram.citation-validator.bundle/v1", createdAt: "2026-11-28T10:00:00.000Z", profile: { id: "generic-register", version: "1.0.0", label: "Register" }, mode: "review-proposed", partitionScope: "all", ontology, fieldSchema: [], rejectReasons: [],
    sources: { [b]: { kind: "html", sourceId: b, sha256: b, plainText: "100 Rue Synthétique", ...body } }, entities: [], streams: [] }; return { ...m, bundleDigest: bundleDigestOf(m as never) }; };
  expect(parseBundleManifest(html({ sanitizedHtml: "<p>100 Rue Synthétique</p>" })).bundleDigest).toMatch(/^[0-9a-f]{64}$/); expect(() => parseBundleManifest(html({}))).toThrow(/source payload body malformed/);
});

const aiRest = { stream, template: TEMPLATE_REF, profile: PROFILE_PIN, pinsDigest: c, resultDigest: c, revision: 1, expectedRevision: 0, replacesHuman: null, requestId: "77777777-7777-4777-8777-000000000001", commandDigest: c, recorderRef: "engram:citation-validator/1.0.0", policyRef: "engram:citation-validator-policy/1.0.0",
  authorityReceiptRef: `local-ai:${c}`, recordedAt: "2026-11-28T10:00:00.000Z", subjectVersion: a, actor: { kind: "ai", actorRef: "pipeline:synth", model: "synthetic-model", channel: "pipeline", modelVersion: null, promptDigest: c, runRef: "run-synth-001" },
  action: { kind: "assert", value: { kind: "field", schema: fieldSchemaPin, field: "record.line1", value: "100 Rue Synthétique" } }, evidence: { citations: [cite], evidenceRefs: [] } };
const aiEntry = parseEntry({ ...aiRest, contentDigest: digestOfPreimage(aiRest) }, { live: false }), ctx = (entries: Entry[] = [aiEntry]) => ({ bundleDigest: b, ontology, entries });
const at = { stream, subjectVersion: a, vocabulary: null, fieldSchema: fieldSchemaPin, field: "record.line1" };

it("sealsAHumanEventIntoADeterministicParseableEntry", () => {
  const e = ev({ rationale: "  ", intent: { kind: "correct", judgedRevision: 1, value: null, classReasonCode: " " }, channel: "ui-select" }), entry = sealEntry(e, ctx(), 3), h = digestOfPreimage(e), receiptRef = `local-ui:${b.slice(0, 16)}:${h.slice(0, 12)}:3`;
  expect(parseEntry(json(entry), { live: false })).toEqual(entry); expect(sealEntry(json(e), ctx(), 3)).toEqual(entry); expect(entry).not.toHaveProperty("rationale"); expect(entry).not.toHaveProperty("classReasonCode");
  expect(entry).toMatchObject({ revision: 2, expectedRevision: 1, replacesHuman: null, subjectVersion: a, recordedAt: e.recordedAt, recorderRef: "engram:citation-validator/1.0.0", policyRef: "engram:citation-validator-policy/1.0.0", authorityReceiptRef: receiptRef,
    actor: { kind: "human", actorRef: "reviewer:synth", channel: "ui-select", receiptRef }, exposure: e.exposure, evidence: { citations: [cite], evidenceRefs: [] }, action: { kind: "correct", judged: 1, value: { kind: "field", schema: fieldSchemaPin, field: "record.line1", value: null } } });
  expect(entry.requestId).toBe(`${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${((parseInt(h.slice(16, 18), 16) & 0x3f) | 0x80).toString(16)}${h.slice(18, 20)}-${h.slice(20, 32)}`);
  expect(entry.pinsDigest).toBe(digestOfPreimage({ template: TEMPLATE_REF, profile: PROFILE_PIN, ruleSheet: UNVERIFIED_RULE_SHEET_PIN, fieldSchema: fieldSchemaPin })); expect(entry.resultDigest).toBe(digestOfPreimage(entry.action));
  expect(entry.commandDigest).toBe(digestOfPreimage({ stream, subjectVersion: a, expectedRevision: 1, replacesHuman: null, actor: entry.actor, action: entry.action }));
  expect(reduceEntries([aiEntry, entry], at)).toMatchObject({ trust: "trusted", effective: { revision: 2, value: { value: null } } });
  const kept = sealEntry(ev({ rationale: " Footer line ", intent: { kind: "correct", judgedRevision: 1, value: "101 Rue Synthétique", classReasonCode: " contradicted " }, channel: "ui-select" }), ctx(), 1);
  expect([kept.rationale, kept.classReasonCode]).toEqual(["Footer line", "contradicted"]); expect(sealEntry(ev(assert2), ctx(), 1).action).toEqual({ kind: "assert", value: { kind: "field", schema: fieldSchemaPin, field: "record.line1", value: "101 Rue Synthétique" } });
  expect(() => sealEntry(ev({ valueRef: null }), ctx(), 1)).toThrow(/valueRef/); expect(() => sealEntry(ev({ fieldKey: "record[0].city" }), ctx(), 1)).toThrow(/fieldKey/);
});

it("refusesBlankQuestionsAndInquiriesOnceAHumanHeadExistsEvenWithAnOpenAiRevision", () => {
  expect(sealEntry(ask("Which street?"), ctx(), 1).action).toEqual({ kind: "needs-elicitation", judged: 1, question: "Which street?" }); expect(sealEntry(ev({ intent: { kind: "uncertain", judgedRevision: 1 }, channel: "ui-select" }), ctx(), 1).revision).toBe(2);
  expect(() => sealEntry(ask("   "), ctx(), 1)).toThrow(/question/); expect(() => sealEntry(ask("Which street?", { valueRef: { revision: 2 }, intent: { kind: "needs-elicitation", judgedRevision: 2, question: "Which street?" } }), ctx(), 1)).toThrow(/open AI revision/);
  const asserted = sealEntry(ev(assert2), ctx(), 1), after = [aiEntry, asserted]; expect(reduceEntries(after, at)).toMatchObject({ ai: { revision: 1, validation: "unreviewed" }, human: { action: "assert" } });
  expect(() => sealEntry(ask("Which street?", { expectedRevision: 2 }), ctx(after), 2)).toThrow(/human head/);
  expect(() => sealEntry(ev({ intent: { kind: "uncertain", judgedRevision: 1 }, channel: "ui-select", expectedRevision: 2 }), ctx(after), 2)).toThrow(/human head/);
});

it("refusesANonAssertValueRefWhoseContentDigestMismatchesTheCommittedTarget", () => {
  for (const valueRef of [{ revision: 1 }, { revision: 1, contentDigest: aiEntry.contentDigest }]) expect(sealEntry(ev({ valueRef }), ctx(), 1).revision).toBe(2);
  const bad = (over: object) => () => sealEntry(ev({ valueRef: { revision: 1, contentDigest: c }, ...over }), ctx(), 1);
  for (const over of [{}, { intent: { kind: "reject", judgedRevision: 1, reason: "wrong-subject" } }, { intent: { kind: "uncertain", judgedRevision: 1 }, channel: "ui-select" }]) expect(bad(over)).toThrow(expect.objectContaining({ name: "SchemaFailure", message: expect.stringMatching(/valueRef\.contentDigest must match committed revision 1/) }));
  expect(bad({ intent: { kind: "correct", judgedRevision: 1, value: null }, channel: "ui-select" })).toThrow(/contentDigest/);
  expect(() => sealEntry(ev({ valueRef: { revision: 2, contentDigest: aiEntry.contentDigest }, intent: { kind: "confirm", judgedRevision: 2 } }), ctx(), 1)).toThrow(/contentDigest/);
});
// Lot E7d RED: canonical-ledger shape ingest — effective + judgeEvidenceDigest together, sorted unique closed entries (§4.3 Artifact 1).
it("ingestsCanonicalEffectiveOnlyWithBothKeysSortedSealedAndNoEvents", () => {
  const head = { schema: "engram.citation-validator.verdicts/v1", bundleDigest: b, authorRef: "reviewer:synth", partitionScope: "eval", profile: { id: "generic-register", version: "1.0.0" }, ontology: { profileId: "annotation-trust-feedback", profileVersion: "0.2.3", templateDigestSha256: TEMPLATE_REF.templateDigestSha256 } };
  const streams = [{ stream, subjectVersion: a, partition: "eval", entries: [{ revision: 1 }] }], sealed = { ...head, streams, verdictsDigest: digestOfPreimage(streams) };
  const entry = (over: object = {}): Record<string, unknown> => ({ entityId: "item-synth-001", slotKey: stream.slot, value: "100 Rue Synthétique", valueRef: { revision: 1, contentDigest: c }, citations: [{ citationId: "cit-1", judgeKeys: [a, b] }], ...over });
  expect(parseVerdictLedger(json({ ...sealed, effective: [entry()], judgeEvidenceDigest: c }))).toEqual({ ...sealed, effective: [entry()], judgeEvidenceDigest: c });
  const bad = [{ ...sealed, effective: [entry()] }, { ...sealed, judgeEvidenceDigest: c }, { ...sealed, effective: "x", judgeEvidenceDigest: c }, { ...sealed, effective: [entry()], judgeEvidenceDigest: c, events: [ev()] }, { ...head, events: [ev()], effective: [entry()], judgeEvidenceDigest: c }, { ...sealed, effective: [{ ...entry(), value: null }], judgeEvidenceDigest: c }, { ...sealed, effective: [{ ...entry(), value: " " }], judgeEvidenceDigest: c }, { ...sealed, effective: [{ ...entry(), entityId: " " }], judgeEvidenceDigest: c }, { ...sealed, effective: [{ ...entry(), citations: [] }], judgeEvidenceDigest: c }, { ...sealed, effective: [{ ...entry(), citations: [{ citationId: " ", judgeKeys: [a, b] }] }], judgeEvidenceDigest: c }, { ...sealed, effective: [{ ...entry(), citations: [{ citationId: "cit-1", judgeKeys: [a] }] }], judgeEvidenceDigest: c }, { ...sealed, effective: [{ ...entry(), citations: [{ citationId: "cit-1", judgeKeys: [a, a] }] }], judgeEvidenceDigest: c }, { ...sealed, effective: [{ ...entry(), citations: [{ citationId: "cit-1", judgeKeys: [b, a] }] }], judgeEvidenceDigest: c }, { ...sealed, effective: [{ ...entry(), citations: [{ citationId: "cit-2", judgeKeys: [a, b] }, { citationId: "cit-1", judgeKeys: [a, b] }] }], judgeEvidenceDigest: c }, { ...sealed, effective: [entry(), { ...entry(), slotKey: "a" }], judgeEvidenceDigest: c }, { ...sealed, effective: [entry(), entry()], judgeEvidenceDigest: c }, { ...sealed, effective: [{ ...entry(), valueRef: { revision: 1 } }], judgeEvidenceDigest: c }, { ...sealed, effective: [{ ...entry(), extra: 1 }], judgeEvidenceDigest: c }, { ...sealed, effective: [entry()], judgeEvidenceDigest: "zz" }, { ...sealed, effective: [{ entityId: "item-synth-001", slotKey: stream.slot }], judgeEvidenceDigest: c }];
  for (const l of bad) { let err: unknown; try { parseVerdictLedger(json(l)); } catch (e) { err = e; } expect(err).toMatchObject({ name: "SchemaFailure" }); }
});
