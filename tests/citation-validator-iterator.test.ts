// Lot E5a: generic ValidationIterator, input/priority ordering and the SlotVerdictState projector (§2.3, §2.4, §3.2, §4.2, §6.3 row E5a).
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parseEntry } from "../src/annotation-trust/parse.js";
import { PROFILE_PIN, TEMPLATE_REF, UNVERIFIED_RULE_SHEET_PIN } from "../src/annotation-trust/profile.js";
import type { Entry } from "../src/annotation-trust/types.js";
import { computeSlotVerdictState, createValidationIterator } from "../src/citation-validator/iterator.js";
import { sealEntry } from "../src/citation-validator/seal-entry.js";
import type { AnnotationOntologyContext, AnnotationVerdictEvent, EntityFieldSlot, ValidationEntityItem, ValidationMode } from "../src/citation-validator/types.js";
import { digestOfPreimage } from "../src/ontology-guardian/canonical.js";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/citation-validator/iterator-ordering.v1.json", import.meta.url), "utf8")) as { entities: ValidationEntityItem[]; expected: Record<"input" | "priority", string[]> };
const ids = (it: ReturnType<typeof createValidationIterator>) => Array.from({ length: it.total }, (_, i) => (it.getItem(i) as ValidationEntityItem).entityId);

it("ordersTheQueueDeterministicallyByInputOrPriorityWithAShaTieBreak", () => {
  const ents = fixture.entities;
  expect(ids(createValidationIterator(ents))).toEqual(fixture.expected.input); expect(ids(createValidationIterator(ents, "input"))).toEqual(fixture.expected.input);
  expect(ids(createValidationIterator(ents, "priority"))).toEqual(fixture.expected.priority); expect(ids(createValidationIterator([...ents].reverse(), "priority"))).toEqual(fixture.expected.priority);
  const novel = [{ ...ents[0]!, priorityTag: "novel" }, { ...ents[1]!, priorityTag: undefined }]; expect(ids(createValidationIterator(novel))).toEqual(["item-a", "item-b"]);
  expect(() => createValidationIterator(novel, "priority")).toThrow(/priorityTag/); expect(ents.map((e) => e.entityId)).toEqual(fixture.expected.input);
});

it("pullsItemsAndProjectsTheCursorAndSummariesFromSlotHumanHeads", () => {
  const it = createValidationIterator(fixture.entities, "priority");
  expect(it.getCursor()).toEqual({ index: 0, total: 9, reviewedCount: 2, hasPrev: false, hasNext: true, nextUnreviewedIndex: 1 });
  expect((it.getItem(7) as ValidationEntityItem).entityId).toBe("item-f"); expect(it.getCursor()).toEqual({ index: 7, total: 9, reviewedCount: 2, hasPrev: true, hasNext: true, nextUnreviewedIndex: 0 });
  it.getItem(8); expect(it.getCursor()).toMatchObject({ index: 8, hasNext: false, nextUnreviewedIndex: 0 }); expect(() => it.getItem(9)).toThrow(RangeError); expect(() => it.getItem(-1)).toThrow(RangeError);
  expect(() => it.getItem(0, AbortSignal.abort())).toThrow(); expect(it.getCursor().index).toBe(8);
  expect((it.listSummaries?.() as readonly unknown[]).slice(1, 3)).toEqual([{ index: 1, entityId: "item-b", displayLabel: "Item 002", partition: "eval", priorityTag: "unresolved", decidedSlots: 1, totalSlots: 2 },
    { index: 2, entityId: "item-e", displayLabel: "Item 005", priorityTag: "disputed", decidedSlots: 0, totalSlots: 1 }]);
  expect(createValidationIterator([]).getCursor()).toEqual({ index: 0, total: 0, reviewedCount: 0, hasPrev: false, hasNext: false, nextUnreviewedIndex: null });
});

const [a, b, c] = ["a", "b", "c"].map((x) => x.repeat(64)) as [string, string, string], fieldSchemaPin = { id: "synthetic-field-schema", version: "1.0.0", contentDigest: c };
const ontology: AnnotationOntologyContext = { profileId: "annotation-trust-feedback", profileVersion: "0.2.3", templateRef: TEMPLATE_REF as AnnotationOntologyContext["templateRef"], profilePin: PROFILE_PIN, ruleSheetPin: UNVERIFIED_RULE_SHEET_PIN, fieldSchemaPin, scopeRef: "local:citation-validator:generic-register" };
const stream = { scopeRef: ontology.scopeRef, subjectRef: "item-a", slot: "record[0].line1" }, member: Pick<EntityFieldSlot, "fieldPath" | "groupRole" | "readOnly"> = { fieldPath: "record.line1", groupRole: "member" };
const aiRest = { stream, template: TEMPLATE_REF, profile: PROFILE_PIN, pinsDigest: c, resultDigest: c, revision: 1, expectedRevision: 0, replacesHuman: null, requestId: "77777777-7777-4777-8777-000000000001", commandDigest: c, recorderRef: "engram:citation-validator/1.0.0", policyRef: "engram:citation-validator-policy/1.0.0",
  authorityReceiptRef: `local-ai:${c}`, recordedAt: "2026-11-28T10:00:00.000Z", subjectVersion: a, actor: { kind: "ai", actorRef: "pipeline:synth", model: "synthetic-model", channel: "pipeline", modelVersion: null, promptDigest: c, runRef: "run-synth-001" },
  action: { kind: "assert", value: { kind: "field", schema: fieldSchemaPin, field: "record.line1", value: "100 Rue Synthétique" } }, evidence: { citations: [], evidenceRefs: [] } };
const ai = parseEntry({ ...aiRest, contentDigest: digestOfPreimage(aiRest) }, { live: false }), INQUIRY = ["uncertain", "needs-elicitation"];
const seal = (entries: Entry[], over: object): Entry[] => [...entries, sealEntry({ stream, fieldKey: stream.slot, valueRef: { revision: 1 }, subjectVersion: a, expectedRevision: entries.length, replacesHuman: null, fieldPath: "record.line1", intent: { kind: "confirm", judgedRevision: 1 },
  channel: "ui-thumbs", exposure: { proposal: "shown", shown: [1] }, citations: [], actorRef: "reviewer:synth", recordedAt: "2026-11-29T14:05:12.000Z", ...over } as AnnotationVerdictEvent, { bundleDigest: b, ontology, entries }, entries.length)];
const project = (entries: Entry[], slot = member, mode: ValidationMode = "review-proposed", subjectVersion = a) => computeSlotVerdictState(entries, slot, { stream, subjectVersion, fieldSchema: fieldSchemaPin, mode });

it("projectsAllowedActionsFromTheReducedStreamAndSlotMetadata", () => {
  expect(project([ai])).toEqual({ revision: 1, subjectVersion: a, aiRevision: 1, aiValidation: "unreviewed", displayedAiRevisions: [1], humanHead: null, effectiveValue: "100 Rue Synthétique", trust: "provisional", stale: false, allowedActions: ["confirm", "correct", "reject", ...INQUIRY] });
  for (const slot of [{ ...member, groupRole: "presence" as const }, { ...member, readOnly: true }]) expect(project([ai], slot).allowedActions).toEqual(["confirm", "reject", ...INQUIRY]);
  expect(project(seal([ai], { intent: { kind: "uncertain", judgedRevision: 1 }, channel: "ui-select" }))).toMatchObject({ revision: 2, aiValidation: "uncertain", humanHead: null, effectiveValue: null, trust: "withheld", allowedActions: ["confirm", "correct", "reject", ...INQUIRY] });
  expect(project([], member, "blind-author")).toEqual({ revision: 0, subjectVersion: a, aiRevision: null, aiValidation: null, displayedAiRevisions: [], humanHead: null, effectiveValue: null, trust: "withheld", stale: false, allowedActions: ["assert"] });
});

it("omitsInquiriesAfterAnyHumanDecisionEvenWithAnOpenAiRevision", () => {
  const asserted = seal([ai], { valueRef: null, intent: { kind: "assert", value: "101 Rue Synthétique" }, channel: "ui-select" });
  expect(project(asserted)).toMatchObject({ aiRevision: 1, aiValidation: "unreviewed", effectiveValue: "101 Rue Synthétique", trust: "trusted", humanHead: { decisionRevision: 2, kind: "value", action: "assert", selectedRevision: 2, judgedRevision: null, evaluationRole: null }, allowedActions: ["correct", "reject"] });
  expect(project(asserted, { ...member, groupRole: "presence" }).allowedActions).toEqual(["reject"]);
  const confirmed = seal([ai], { rationale: "Footer line" }); expect(project(confirmed).allowedActions).toEqual(["correct", "reject"]); expect(project(confirmed, { ...member, readOnly: true }).allowedActions).toEqual(["reject"]);
  expect(project(confirmed).humanHead).toEqual({ decisionRevision: 2, kind: "value", action: "confirm", selectedRevision: 1, selectedValueRef: { revision: 1, contentDigest: ai.contentDigest }, judgedRevision: 1, value: "100 Rue Synthétique", rationale: "Footer line", actorRef: "reviewer:synth", decidedAt: "2026-11-29T14:05:12.000Z", evaluationRole: "anchored" });
  expect(project(seal(confirmed, { intent: { kind: "reject", judgedRevision: 1, reason: "wrong-subject" }, replacesHuman: 2 }))).toMatchObject({ aiValidation: "rejected", effectiveValue: null, trust: "withheld", allowedActions: ["assert"],
    humanHead: { decisionRevision: 3, kind: "veto", selectedRevision: null, selectedValueRef: null, judgedRevision: 1, value: null, rejectReason: "wrong-subject", evaluationRole: "known-error" } });
  expect(project(seal([ai], { intent: { kind: "correct", judgedRevision: 1, value: null }, channel: "ui-select" }))).toMatchObject({ aiValidation: "corrected", effectiveValue: null, trust: "trusted", humanHead: { action: "correct", selectedRevision: 2, evaluationRole: "known-error" }, allowedActions: ["correct", "reject"] });
  const blind = seal([], { valueRef: null, intent: { kind: "assert", value: null }, channel: "ui-select", exposure: { proposal: "not-shown" } });
  expect(project(blind, member, "blind-author")).toMatchObject({ aiRevision: null, displayedAiRevisions: [], trust: "trusted", allowedActions: ["assert"] });
  expect(project(confirmed, member, "review-proposed", b)).toMatchObject({ stale: true, trust: "withheld" }); expect(project(confirmed).stale).toBe(false);
});

const fresh = (entries: Entry[]): Entry[] => { const r = { ...aiRest, revision: entries.length + 1, expectedRevision: entries.length, subjectVersion: b }; return [...entries, parseEntry({ ...r, contentDigest: digestOfPreimage(r) }, { live: false })]; };
it("projectsStaleAndOldAiOnlySlotsFromOpenFreshAi", () => {
  expect(project([ai], member, "review-proposed", b)).toEqual({ revision: 1, subjectVersion: b, aiRevision: 1, aiValidation: "unreviewed", displayedAiRevisions: [1], humanHead: null, effectiveValue: null, trust: "withheld", stale: false, allowedActions: ["assert"] });
  const confirmed = seal([ai], {}), vetoed = seal([ai], { intent: { kind: "reject", judgedRevision: 1, reason: "wrong-subject" } });
  for (const s of [confirmed, vetoed]) {
    expect(project(s, member, "review-proposed", b)).toMatchObject({ stale: true, effectiveValue: null, trust: "withheld", humanHead: { decisionRevision: 2 }, allowedActions: ["assert"] });
    expect(project(fresh(s), member, "review-proposed", b)).toMatchObject({ stale: true, aiRevision: 3, humanHead: { decisionRevision: 2 }, allowedActions: ["confirm", "correct", "reject"] });
    expect(project(fresh(s), { ...member, readOnly: true }, "review-proposed", b).allowedActions).toEqual(["confirm", "reject"]);
  }
  const reconfirmed = seal(fresh(confirmed), { valueRef: { revision: 3 }, intent: { kind: "confirm", judgedRevision: 3 }, subjectVersion: b, replacesHuman: 2, exposure: { proposal: "shown", shown: [1, 3] } });
  expect(project(reconfirmed, member, "review-proposed", b)).toMatchObject({ stale: false, effectiveValue: "100 Rue Synthétique", humanHead: { decisionRevision: 4, action: "confirm", selectedRevision: 3 }, allowedActions: ["correct", "reject"] });
});

it("completesTheQueueOverActiveRequiredSlotsOnly", () => {
  const sl = (slotKey: string, groupKey: string | null, kind: "value" | "veto" | null, over: object = {}, stale = false) => ({ slotKey, groupKey, ...over, currentState: { humanHead: kind && { decisionRevision: 2, kind }, stale } });
  const ent = (entityId: string, ...slots: object[]) => ({ entityId, displayLabel: entityId, subjectVersion: a, sources: [], slots }) as unknown as ValidationEntityItem, P = { groupRole: "presence" }, M = { groupRole: "member" };
  const q = createValidationIterator([ent("stale-veto", sl("r0", "r[0]", "veto", P, true), sl("r0.l1", "r[0]", null, M)), ent("vetoed", sl("r0", "r[0]", "veto", P), sl("r0.l1", "r[0]", null, M), sl("r1.l1", "r[1]", "value", M)),
    ent("stale-only", sl("f", null, "value", {}, true)), ent("read-only", sl("f", null, null, { readOnly: true }), sl("g", null, "value"))]);
  expect(q.getCursor()).toEqual({ index: 0, total: 4, reviewedCount: 1, hasPrev: false, hasNext: true, nextUnreviewedIndex: 2 });
  expect((q.listSummaries?.() as readonly { decidedSlots: number; totalSlots: number }[]).map((s) => [s.decidedSlots, s.totalSlots])).toEqual([[0, 2], [2, 2], [0, 1], [1, 2]]);
});
