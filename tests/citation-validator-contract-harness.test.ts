// Lot E5c1: R3-07 negative self-checks of the test-only 3-phase conformance harness on synthetic in-memory vectors (§2.5.3–2.5.4, §6.3 row E5c1).
import { expect, it } from "vitest"; import { parseEntry } from "../src/annotation-trust/parse.js";
import { PROFILE_PIN, TEMPLATE_REF, UNVERIFIED_RULE_SHEET_PIN } from "../src/annotation-trust/profile.js"; import type { Entry } from "../src/annotation-trust/types.js";
import { computeSlotVerdictState } from "../src/citation-validator/iterator.js"; import { sealEntry } from "../src/citation-validator/seal-entry.js";
import type { AnnotationOntologyContext, AnnotationVerdictEvent, ValidationEntityItem } from "../src/citation-validator/types.js";
import { digestOfPreimage } from "../src/ontology-guardian/canonical.js";
import { assertStateUnderR301, verifyValidatorContractCorpus as verify, type ValidatorContract } from "./citation-validator-contract-harness.js";

const [a, b, c] = ["a", "b", "c"].map((x) => x.repeat(64)) as [string, string, string], fieldSchemaPin = { id: "synthetic-field-schema", version: "1.0.0", contentDigest: c };
const ontology: AnnotationOntologyContext = { profileId: "annotation-trust-feedback", profileVersion: "0.2.3", templateRef: TEMPLATE_REF as AnnotationOntologyContext["templateRef"], profilePin: PROFILE_PIN, ruleSheetPin: UNVERIFIED_RULE_SHEET_PIN, fieldSchemaPin, scopeRef: "local:citation-validator:generic-register" };
const slot = { slotKey: "record[0].line1", fieldPath: "record.line1", groupRole: "member" as const }, entity = { entityId: "item-synth-001", subjectVersion: a }, stream = { scopeRef: ontology.scopeRef, subjectRef: entity.entityId, slot: slot.slotKey };
const aiRest = { stream, template: TEMPLATE_REF, profile: PROFILE_PIN, pinsDigest: c, resultDigest: c, revision: 1, expectedRevision: 0, replacesHuman: null, requestId: "77777777-7777-4777-8777-000000000001", commandDigest: c, recorderRef: "engram:citation-validator/1.0.0", policyRef: "engram:citation-validator-policy/1.0.0",
  authorityReceiptRef: `local-ai:${c}`, recordedAt: "2026-11-28T10:00:00.000Z", subjectVersion: a, actor: { kind: "ai", actorRef: "pipeline:synth", model: "synthetic-model", channel: "pipeline", modelVersion: null, promptDigest: c, runRef: "run-synth-001" },
  action: { kind: "assert", value: { kind: "field", schema: fieldSchemaPin, field: slot.fieldPath, value: "100 Rue Synthétique" } }, evidence: { citations: [], evidenceRefs: [] } };
const ai = parseEntry({ ...aiRest, contentDigest: digestOfPreimage(aiRest) }, { live: false });
const ev = (over: object = {}) => ({ stream, fieldKey: slot.slotKey, valueRef: { revision: 1 }, subjectVersion: a, expectedRevision: 1, replacesHuman: null, fieldPath: slot.fieldPath, intent: { kind: "confirm", judgedRevision: 1 },
  channel: "ui-thumbs", exposure: { proposal: "shown", shown: [1] }, citations: [], actorRef: "reviewer:synth", recordedAt: "2026-11-29T14:05:12.000Z", ...over }) as AnnotationVerdictEvent;
const seal = (entries: Entry[], e: AnnotationVerdictEvent, seq: number) => [...entries, sealEntry(e, { bundleDigest: b, ontology, entries }, seq)], st =(entries: Entry[]) => computeSlotVerdictState(entries, slot, { stream, subjectVersion: a, fieldSchema: fieldSchemaPin, mode: "review-proposed" });
const base = { mode: "review-proposed", entity, slot, proposed: { aiRevision: 1, valueRef: { revision: 1, contentDigest: ai.contentDigest }, value: "100 Rue Synthétique", ambiguous: false } }, confirmed = seal([ai], ev(), 1);
const fix = ev({ intent: { kind: "correct", judgedRevision: 1, value: "101 Rue Synthétique" }, channel: "ui-select" }), fixed = seal([ai], fix, 1), open = { ...base, entries: [ai], prevState: st([ai]), seq: 1 };
const veto2 = ev({ valueRef: { revision: 2 }, intent: { kind: "reject", judgedRevision: 2, reason: "wrong-subject" }, expectedRevision: 2, replacesHuman: 2, exposure: { proposal: "shown", shown: [1, 2] } }), sealed2 = { ...veto2, valueRef: { revision: 2, contentDigest: fixed[1]!.contentDigest } };
const offline = { ...base, baseEntryCount: 1, initialState: st([ai]), priorEvents: [{ seq: 1, event: fix, expectedState: st(fixed) }], entries: fixed, prevState: st(fixed), seq: 2 };
const ent = { entityId: entity.entityId, displayLabel: "Item 001", subjectVersion: a, sources: [], slots: [{ ...slot, groupKey: null, currentState: st(confirmed) }] } as unknown as ValidationEntityItem, cursor = { index: 0, total: 1, reviewedCount: 1, hasPrev: false, hasNext: false, nextUnreviewedIndex: null };
const corpus = (): ValidatorContract => structuredClone({ context: { bundleDigest: b, ontology },
  slotStates: [{ id: "s-confirm", scope: "shared", input: { ...base, baseEntryCount: 1, initialState: st([ai]), entries: confirmed, events: [{ seq: 1, event: ev(), expectedState: st(confirmed) }] }, expected: { state: st(confirmed), replacesHuman: 2 } }],
  intents: [{ id: "i-confirm", scope: "shared", input: { ...open, event: ev() }, expected: { accepted: true, state: st(confirmed), replacesHuman: 2 } }, { id: "i-unsealed-reject", scope: "shared", input: { ...offline, event: veto2 }, expected: { accepted: true, state: st(seal(fixed, veto2, 2)), replacesHuman: 3 } },
    { id: "i-sealed-digest-on-unsealed", scope: "shared", input: { ...offline, event: sealed2 }, expected: { accepted: false } }, { id: "i-blank-rationale", scope: "shared", input: { ...open, event: ev({ rationale: " " }) }, expected: { accepted: false } },
    { id: "i-wrong-judged", scope: "shared", input: { ...open, event: ev({ valueRef: { revision: 2 }, intent: { kind: "confirm", judgedRevision: 2 } }) }, expected: { accepted: false } }, { id: "i-lone-surrogate", scope: "engram-only", input: { ...open, event: ev({ rationale: "\uD800" }) }, expected: { accepted: false } }],
  iteration: [{ id: "q-nav", scope: "shared", sort: "input", entities: [ent], orderedEntities: [ent], expected: { ok: true, orderedEntityIds: [ent.entityId], initialCursor: cursor, summaries: [{ index: 0, entityId: ent.entityId, displayLabel: "Item 001", decidedSlots: 1, totalSlots: 1 }], pulls: [{ index: 0, entityId: ent.entityId, cursor }] } },
    { id: "q-priority-tag", scope: "engram-only", sort: "priority", entities: [ent], expected: { ok: false, error: "SchemaFailure" } }] } as ValidatorContract);
const REQ = ["accept:confirm", "accept:reject", "iter:navigation", "iter:priority", "refuse:B1", "refuse:B2.3", "refuse:B3", "slot:transition"], fails =(mutate: (v: any) => void, re: RegExp) => { const v = corpus(); mutate(v); expect(() => verify(v, REQ)).toThrow(re); };

it("passesValidVectorsAndRequiresNonEmptyFamiliesAndEveryMandatoryCategory", () => {
  expect(verify(corpus(), REQ)).toEqual(REQ); expect(() => verify(corpus())).toThrow(/missing mandatory category/); expect(() => verify({ ...corpus(), iteration: [] }, REQ)).toThrow(/iteration\[\] must be non-empty/);
});

it("detectsCorruptedStatesAndSealedEntryBytes", () => {
  fails((v) => { v.slotStates[0].input.events[0].expectedState.trust = "provisional"; }, /step 0 expectedState differs/); fails((v) => { v.slotStates[0].expected.state.effectiveValue = null; }, /expected\.state differs/);
  fails((v) => { v.slotStates[0].expected.replacesHuman = null; }, /replacesHuman/); fails((v) => { v.intents[0].expected.state.allowedActions = ["reject"]; }, /expected\.state differs/);
  fails((v) => { const { contentDigest: _, ...r } = v.slotStates[0].input.entries[1]; r.rationale = "Edited"; v.slotStates[0].input.entries[1] = { ...r, contentDigest: digestOfPreimage(r) }; }, /canonical bytes differ/);
  fails((v) => { delete v.intents[0].expected.state.humanHead.selectedValueRef.contentDigest; }, /R3-01/);
  const ds = { ...offline.prevState, humanHead: { ...offline.prevState.humanHead!, selectedValueRef: { revision: 2 } } }; expect(() => assertStateUnderR301(ds, offline.prevState, 1, "ds", true)).not.toThrow();
  expect(() => assertStateUnderR301(offline.prevState, offline.prevState, 1, "ds", true)).toThrow(/R3-01/); expect(() => assertStateUnderR301(ds, offline.prevState, 1, "engram")).toThrow(/R3-01/);
});

it("detectsInvalidAndRelabelledScopes", () => {
  fails((v) => { v.intents[0].scope = "both"; }, /scope must be/); fails((v) => { v.intents[3].scope = "engram-only"; }, /relabelled: refuse:B1/); fails((v) => { v.intents[2].scope = "engram-only"; }, /relabelled: refuse:B2\.3/);
  fails((v) => { v.slotStates[0].scope = "engram-only"; }, /relabelled: slot:transition/); fails((v) => { v.iteration[0].scope = "engram-only"; }, /relabelled: iter:navigation/); fails((v) => { v.intents[5].scope = "shared"; }, /relabelled: refuse:B3/);
});

it("detectsInvalidAcceptanceOutcomesPhaseAFaultsAndUnexpectedPhaseBErrors", () => {
  fails((v) => { v.intents[0].expected = { accepted: false }; }, /accepted/); fails((v) => { v.intents[3].expected = v.intents[0].expected; }, /accepted/);
  fails((v) => { v.intents[2].input.prevState.allowedActions = ["assert"]; }, /prevState differs/); fails((v) => { v.intents[2].input.priorEvents[0].expectedState.effectiveValue = "x"; }, /step 0 expectedState differs/);
  fails((v) => { v.intents[2].input.seq = 1; }, /seq/); fails((v) => { v.intents[2].input.baseEntryCount = 1.5; }, /baseEntryCount/);
  fails((v) => { v.intents[2].input.priorEvents.length = 0; }, /baseEntryCount, entries or events malformed/);
  const v = corpus(); Object.defineProperty(v.intents[0]!.input.event, "actorRef", { get() { throw new TypeError("boom"); }, enumerable: true }); expect(() => verify(v, REQ)).toThrow(TypeError);
});

it("refusesTheExactEventualSealedDigestOnAnOriginallyUnsealedTarget", () => {
  expect(sealEntry(sealed2, { bundleDigest: b, ontology, entries: fixed }, 2).revision).toBe(3); // sealing alone accepts it: only the R3-01 original-base guard refuses
  fails((v) => { v.intents[2].expected = { accepted: true, state: v.intents[1].expected.state, replacesHuman: 3 }; }, /accepted/);
});
