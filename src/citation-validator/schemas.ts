// Lot E3a: closed bundle manifest, bulk payload and entity validators (§2.2, §2.4, §6.3 row E3a).
import { assertExactKeys, SchemaFailure } from "../../engram-memory/dist/validation.js";
import { role, trust, validation } from "../annotation-trust/profile.js";
import { REJECT_REASONS } from "../annotation-trust/types.js";
import { isRecord, isTrimmedStr as txt } from "../model-schemas.js";
import { pinProblem } from "../ontology-guardian/admission.js";
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import { isDigest, type Pin } from "../ontology-guardian/types.js";
import { isInstant } from "../time-reference/format.js";
import { admitLocatorKeys, checkDocumentCitation, PLACE_ARMS, RENDER_ARMS } from "./source-kind.js";
import type { AnnotationVerdictEvent, BundleDigestPreimage, CitationRecord, CitationValidatorBulkPayload, CitationValidatorBundleManifest, JudgeVerdictsFile, OverridesFile, Sha256Hex, ValidationEntityItem, VerdictLedgerWire } from "./types.js";
type R = Record<string, unknown>; type Ok = (v: unknown) => boolean; const words = (s: string): string[] => (s ? s.split(" ") : []);
const need: (cond: unknown, msg: string) => asserts cond = (cond, msg) => { if (!cond) throw new SchemaFailure(`citation-validator: ${msg}`); };
/** Closed object: exact required/optional keys, then each present key must satisfy its rule (nested rules throw their own path). */
const check = (v: unknown, what: string, req: string, opt: string, rules: Record<string, Ok>): R => { assertExactKeys(v, `citation-validator: ${what}`, [...words(req), ...words(opt)], words(req)); for (const [k, ok] of Object.entries(rules)) need(!Object.hasOwn(v, k) || ok(v[k]), `${what}.${k} malformed`); return v; };
const str: Ok = (v) => typeof v === "string", bool: Ok = (v) => typeof v === "boolean", nat = (min: number): Ok => (v) => Number.isInteger(v) && (v as number) >= min;
const one = (...xs: readonly unknown[]): Ok => (v) => xs.includes(v), orNull = (ok: Ok): Ok => (v) => v === null || ok(v), list = (ok: Ok): Ok => (v) => Array.isArray(v) && v.every(ok);
const span: Ok = (v) => Array.isArray(v) && v.length === 2 && v.every(nat(0)) && v[0] <= v[1], bbox: Ok = (v) => Array.isArray(v) && v.length === 4 && v.every((n) => typeof n === "number" && n >= 0 && n <= 1);
const pin: Ok = (v) => pinProblem(v as Pin, "pin") === null, MODALITY = one("html", "pdf", "markdown", "ocr-markdown", "plain-text"), CONFIDENCE = one("EXTRACTED", "INFERRED");
const valueRef: Ok = (v) => !!check(v, "valueRef", "revision", "contentDigest", { revision: nat(1), contentDigest: isDigest });
const ontologyCitation: Ok = (v) => !!check(v, "ontologyCitation", "source_file", "docSha rawRef modality page section paragraph_id bbox quote quoteSpan source_location confidence", { source_file: txt, docSha: isDigest, rawRef: txt, modality: MODALITY, page: (p) => nat(1)(p) || txt(p), section: str, paragraph_id: str, bbox, quote: str, quoteSpan: span, source_location: str, confidence: CONFIDENCE });
const locators = (record: unknown): Ok => (v) => !!check(v, "locators", "", admitLocatorKeys(record), { ...PLACE_ARMS, ...RENDER_ARMS, prefix: str, suffix: str, textSpan: span, page: nat(1), bbox, section: str, paragraphId: str, sourceLocation: str, jsonLd: (j) => !!check(j, "jsonLd", "blockIndex start end", "", { blockIndex: nat(0), start: nat(0), end: nat(0) }) });
const citation = (ids: readonly unknown[]): Ok => (v) => { const c = check(v, "citation", "citationId sourceId quote locators groundingStatus ontologyCitation", "sourceSha256 confidence badgeLabel sourceKind", { citationId: txt, quote: orNull(str), locators: locators(v), confidence: CONFIDENCE, badgeLabel: str, groundingStatus: one("exact", "normalized", "jsonld", "elided", "partial", "unverified", "missing-snapshot"), ontologyCitation: orNull(ontologyCitation) });
  need(c.sourceId === null ? c.ontologyCitation === null && (c.sourceSha256 ?? null) === null : ids.includes(c.sourceId) && (c.sourceSha256 ?? c.sourceId) === c.sourceId && c.ontologyCitation !== null, "citation source malformed"); checkDocumentCitation(c); return true; };
const humanHead: Ok = (v) => !!check(v, "humanHead", "decisionRevision kind action selectedRevision selectedValueRef judgedRevision value actorRef decidedAt evaluationRole", "rejectReason rationale", { decisionRevision: nat(1), kind: one("value", "veto"), action: one("assert", "confirm", "correct", "reject"), selectedRevision: orNull(nat(1)), selectedValueRef: orNull(valueRef), judgedRevision: orNull(nat(1)), value: orNull(str), rejectReason: one(...REJECT_REASONS), rationale: txt, actorRef: txt, decidedAt: isInstant, evaluationRole: orNull(one(...role.values)) });
const currentState: Ok = (v) => !!check(v, "currentState", "revision subjectVersion aiRevision aiValidation displayedAiRevisions humanHead effectiveValue trust stale allowedActions", "", { revision: nat(0), subjectVersion: isDigest, aiRevision: orNull(nat(1)), aiValidation: orNull(one(...validation.states)), displayedAiRevisions: list(nat(1)), humanHead: orNull(humanHead), effectiveValue: orNull(str), trust: one(...trust.values), stale: bool, allowedActions: list(one("confirm", "correct", "reject", "assert", "uncertain", "needs-elicitation")) });
const agreement: Ok = (v) => !!check(v, "agreement", "label nExtracting totalRuns crossFamily", "conflictingValues", { label: str, nExtracting: nat(0), totalRuns: nat(0), crossFamily: bool, conflictingValues: list(str) });
const proposed: Ok = (v) => !!check(v, "proposed", "aiRevision valueRef value ambiguous", "agreement", { aiRevision: nat(1), valueRef, value: orNull(str), ambiguous: bool, agreement });
const slot = (ids: readonly unknown[]): Ok => (v) => !!check(v, "slot", "slotKey groupKey fieldName subFieldName fieldPath label proposed citations currentState", "groupRole readOnly", { slotKey: txt, groupKey: orNull(txt), groupRole: one("presence", "member"), fieldName: txt, subFieldName: orNull(txt), fieldPath: txt, label: str, readOnly: bool, citations: list(citation(ids)), currentState, proposed: orNull(proposed) });
const provenance: Ok = (v) => !!check(v, "provenance", "sourceFile", "docSha originalRef convertedVia", { sourceFile: txt, docSha: isDigest, originalRef: txt, convertedVia: txt });
/** `engram validate` captures: sourceId === sha256, both 64 lowercase hex. */
const capture: Ok = (v) => { const s = check(v, "source", "sourceId sha256 modality displayLabel", "rawBytes httpStatus capturedAt truncated provenance", { modality: MODALITY, displayLabel: txt, rawBytes: nat(0), httpStatus: nat(100), capturedAt: isInstant, truncated: bool, provenance }); need(isDigest(s.sourceId) && s.sha256 === s.sourceId, "capture sourceId must equal its 64-hex sha256"); return true; };
export function parseValidationEntity(value: unknown): ValidationEntityItem {
  const e = check(value, "entity", "entityId displayLabel subjectVersion sources slots", "subtitle partition sourceStatus priorityTag", { entityId: txt, displayLabel: txt, subtitle: str, partition: txt, subjectVersion: isDigest, sourceStatus: txt, priorityTag: txt, sources: list(capture) });
  const ids = (e.sources as R[]).map((s) => s.sourceId); need(new Set(ids).size === ids.length && list(slot(ids))(e.slots), "entity sources or slots malformed"); return value as ValidationEntityItem;
}
/** The rule's own text with the module prefix unwrapped, so it can be re-placed under an index or left standing alone. */
const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error)).replace(/^citation-validator: ?/, "");
/** The set's diagnostic: the record rule's own message, under the index of the record that raised it. */
const atRecord = (error: unknown, index: number): unknown => error instanceof SchemaFailure
  ? new SchemaFailure(`citation-validator: citations[${index}]: ${reasonOf(error)}`) : error;
/** One refused record of a collected set: where it sits in the set, and the diagnostic the stopping door would have thrown. */
export type CitationSetRefusal = Readonly<{ index: number; message: string }>;
/** A set walked to its end: the admitted records, untouched and in set order, and every refusal, in set order. */
export type CitationSetCollection = Readonly<{ admitted: readonly CitationRecord[]; refusals: readonly CitationSetRefusal[] }>;
/** §A0.2 "Capture unchanged": a citation set on its own — the one record rule, keyed by the set's admitted source
 *  digests, with no entity wrapping the record and no plain-text capture standing in for its source. A record carrying
 *  `sourceKind` is part of no bundle and reaches the graph as its own `OntologyCitation`, so this is the door it uses.
 *  It returns the admitted records and stops at the first refusal; `{ collect: true }` walks the whole set instead and
 *  returns a {@link CitationSetCollection}, so a caller counting refusals by reason asks once rather than once per record. */
export function parseCitationSet(value: unknown, sourceIds: readonly Sha256Hex[], options?: Readonly<{ collect?: false }>): readonly CitationRecord[];
export function parseCitationSet(value: unknown, sourceIds: readonly Sha256Hex[], options: Readonly<{ collect: true }>): CitationSetCollection;
export function parseCitationSet(value: unknown, sourceIds: readonly Sha256Hex[], options?: Readonly<{ collect?: boolean }>): readonly CitationRecord[] | CitationSetCollection {
  need(Array.isArray(value), "citation set must be an array of records");
  const record = citation(sourceIds), admitted: CitationRecord[] = [], refusals: CitationSetRefusal[] = [];
  value.forEach((item, index) => { try { record(item); admitted.push(item as CitationRecord); }
  catch (error) { if (options?.collect !== true) throw atRecord(error, index); refusals.push({ index, message: `citation-validator: ${reasonOf(error)}` }); } });
  return options?.collect === true ? { admitted, refusals } : admitted;
}
const sourcePayload = ([key, v]: [string, unknown]): boolean => { const s = check(v, "sourcePayload", "kind sourceId sha256", "sanitizedHtml html plainText jsonLdBlocks resolvedDisplayLabel", { kind: one("html", "markdown", "ocr-markdown", "plain-text"), sanitizedHtml: str, html: str, plainText: str, jsonLdBlocks: list(str), resolvedDisplayLabel: txt });
  need(isDigest(key) && s.sourceId === key && s.sha256 === key, "source payload must be keyed by its 64-hex sourceId === sha256"); need(s.kind === "html" ? "sanitizedHtml" in s || "html" in s : str(s.plainText) && !("sanitizedHtml" in s || "html" in s || "jsonLdBlocks" in s), "source payload body malformed"); return true; };
const streamRef: Ok = (s) => !!check(s, "stream.ref", "scopeRef subjectRef slot", "", { scopeRef: txt, subjectRef: txt, slot: txt });
const stream: Ok = (v) => !!check(v, "stream", "stream subjectVersion entries", "partition", { subjectVersion: isDigest, partition: txt, entries: list(isRecord), stream: streamRef });
const body = (b: R): void => { need(isRecord(b.sources) && Object.entries(b.sources).every(sourcePayload) && list(stream)(b.streams) && Array.isArray(b.entities), "payload body malformed");
  for (const e of b.entities.map(parseValidationEntity)) need(e.sources.every((s) => Object.hasOwn(b.sources as R, s.sourceId)), "entity source missing from bundle sources"); };
export const bundleDigestOf = ({ profile, mode, partitionScope, ontology, fieldSchema, sources, entities }: BundleDigestPreimage): string => digestOfPreimage({ profile, mode, partitionScope, ontology, fieldSchema, sources, entities });
const sub: Record<string, Ok> = { name: txt, label: txt, instruction: str, enumValues: list(str) }, templateRef: Ok = (t) => !!check(t, "templateRef", "lineage templateId templateVersion templateDigestSha256", "", { lineage: one("engram"), templateId: one("annotation-trust-feedback"), templateVersion: one("0.2.3"), templateDigestSha256: (d) => str(d) && /^sha256:[0-9a-f]{64}$/.test(d as string) });
const manifestRules: Record<string, Ok> = { schema: one("engram.citation-validator.bundle/v1"), bundleDigest: isDigest, createdAt: isInstant, mode: one("review-proposed", "blind-author"), partitionScope: txt, defaultAuthorRef: txt, theme: one("auto", "light", "dark"), profile: (p) => !!check(p, "profile", "id version label", "", { id: txt, version: txt, label: txt }),
  ontology: (o) => !!check(o, "ontology", "profileId profileVersion templateRef profilePin ruleSheetPin fieldSchemaPin scopeRef", "", { profileId: one("annotation-trust-feedback"), profileVersion: one("0.2.3"), templateRef, profilePin: pin, ruleSheetPin: pin, fieldSchemaPin: pin, scopeRef: txt }),
  fieldSchema: list((f) => !!check(f, "fieldSchema", "name kind maxValues label", "instruction enumValues readOnly subFields", { ...sub, kind: one("scalar", "record"), maxValues: nat(1), readOnly: bool, subFields: list((s) => !!check(s, "subField", "name label", "instruction enumValues", sub)) })),
  rejectReasons: (r) => list((o) => !!check(o, "rejectReason", "code label description", "", { code: one(...REJECT_REASONS), label: txt, description: str }))(r) && new Set((r as R[]).map((o) => o.code)).size === (r as R[]).length,
  payloadRef: (p) => !!check(p, "payloadRef", "islandId encoding compressedBytes uncompressedSha256", "", { islandId: one("engram-cv-payload"), encoding: one("gzip+base64"), compressedBytes: nat(1), uncompressedSha256: isDigest }) };
export function parseBundleManifest(value: unknown): CitationValidatorBundleManifest {
  const m = check(value, "manifest", "schema bundleDigest createdAt profile mode partitionScope ontology fieldSchema rejectReasons", "defaultAuthorRef theme payloadRef sources entities streams", manifestRules), inline = ["sources", "entities", "streams"].filter((k) => Object.hasOwn(m, k)).length;
  need(inline === (m.payloadRef === undefined ? 3 : 0), "payloadRef excludes inline sources, entities and streams; without it all three are required");
  if (inline === 3) { body(m); need(m.bundleDigest === bundleDigestOf(m as BundleDigestPreimage), "bundleDigest mismatch"); } return value as CitationValidatorBundleManifest;
}
export function parseBulkPayload(value: unknown, manifest: CitationValidatorBundleManifest): CitationValidatorBulkPayload {
  const p = check(value, "payload", "schema bundleDigest sources entities streams", "", { schema: one("engram.citation-validator.payload/v1"), bundleDigest: isDigest }); need(manifest.payloadRef !== undefined, "manifest carries no payloadRef"); body(p);
  need(p.bundleDigest === manifest.bundleDigest && p.bundleDigest === bundleDigestOf({ ...manifest, ...p } as BundleDigestPreimage), "bundleDigest mismatch"); return value as CitationValidatorBulkPayload;
}
// Lot E3b: closed verdict event, verdict ledger and overrides validators (§2.3, §2.4, §4.3, §6.3 row E3b).
const INTENTS: Record<string, readonly [string, string]> = { confirm: ["judgedRevision", ""], uncertain: ["judgedRevision", ""], reject: ["judgedRevision reason", ""], correct: ["judgedRevision value", "classReasonCode"], assert: ["value", "classReasonCode"], "needs-elicitation": ["judgedRevision question", ""] };
const REASON = one(...REJECT_REASONS), intent: Ok = (v) => { const arm = isRecord(v) && typeof v.kind === "string" && Object.hasOwn(INTENTS, v.kind) ? INTENTS[v.kind] : undefined; need(arm, "intent.kind malformed");
  return !!check(v, `intent.${String((v as R).kind)}`, `kind ${arm[0]}`, arm[1], { judgedRevision: nat(1), value: orNull(txt), reason: REASON, classReasonCode: REASON, question: txt }); };
const exposure: Ok = (x) => isRecord(x) && x.proposal === "shown" ? !!check(x, "exposure", "proposal shown", "", { shown: list(nat(1)) }) : !!check(x, "exposure", "proposal", "", { proposal: one("not-shown") });
/** §2.3 invariants 2–3 and the §4.2 pre-sealing invariants shared with sealEntry. */
export function assertVerdictInvariants(e: AnnotationVerdictEvent): void {
  need(txt(e.fieldKey) && e.fieldKey === e.stream.slot, "fieldKey must equal stream.slot");
  need(e.intent.kind === "assert" ? e.valueRef === null : e.valueRef?.revision === e.intent.judgedRevision, "valueRef must target the judged revision and be null only on assert");
  need(e.intent.kind !== "needs-elicitation" || txt(e.intent.question), "needs-elicitation question must be trimmed and non-empty");
}
const eventRules: Record<string, Ok> = { stream: streamRef, fieldKey: txt, valueRef: orNull(valueRef), subjectVersion: isDigest, expectedRevision: nat(0), replacesHuman: orNull(nat(1)), fieldPath: txt, intent, channel: one("ui-thumbs", "ui-select"), exposure, rationale: txt, citations: list(ontologyCitation), actorRef: txt, recordedAt: isInstant };
export function parseVerdictEvent(value: unknown): AnnotationVerdictEvent {
  check(value, "event", "stream fieldKey valueRef subjectVersion expectedRevision replacesHuman fieldPath intent channel exposure citations actorRef recordedAt", "rationale", eventRules); assertVerdictInvariants(value as AnnotationVerdictEvent); return value as AnnotationVerdictEvent;
}
const ref: Ok = (p) => !!check(p, "profile", "id version", "", { id: txt, version: txt }), tagged: Ok = (d) => str(d) && /^sha256:[0-9a-f]{64}$/.test(d as string);
const hexPair: Ok = (v) => Array.isArray(v) && v.length === 2 && v.every(isDigest) && (v as string[])[0]! < (v as string[])[1]!;
const effCitation: Ok = (v) => !!check(v, "effectiveCitation", "citationId judgeKeys", "", { citationId: txt, judgeKeys: hexPair });
const effValueRef: Ok = (v) => !!check(v, "effectiveValueRef", "revision contentDigest", "", { revision: nat(1), contentDigest: isDigest });
const effRules: Record<string, Ok> = { entityId: txt, slotKey: txt, partition: txt, value: txt, valueRef: effValueRef, citations: list(effCitation) };
const effEntry: Ok = (v) => { const e = check(v, "effectiveEntry", "entityId slotKey value valueRef citations", "partition", effRules);
  const ids = (e.citations as R[]).map((c) => c.citationId);
  need(ids.length > 0 && new Set(ids).size === ids.length && ids.every((id, i) => i === 0 || (ids[i - 1] as string) < (id as string)),
    "effective citations sorted unique"); return true; };
const ledgerRules: Record<string, Ok> = { schema: one("engram.citation-validator.verdicts/v1"), bundleDigest: isDigest, authorRef: txt, partitionScope: txt, profile: ref, events: list((e) => !!parseVerdictEvent(e)), streams: list(stream), verdictsDigest: isDigest, effective: Array.isArray, judgeEvidenceDigest: isDigest,
  ontology: (o) => !!check(o, "ontology", "profileId profileVersion templateDigestSha256", "", { profileId: one("annotation-trust-feedback"), profileVersion: one("0.2.3"), templateDigestSha256: tagged }) };
// Lot E7c: closed judge-verdicts file parser — exactly two sorted judges, judgeKey-unique sorted records, side-consistent reasonCodes (§4.3 Artifact 1, §6.3 row E7c).
const ACCEPT_SIDE = ["verbatim-support", "paraphrase-support", "normalized-support"], REJECT_SIDE = ["no-support", "contradicted", "wrong-source", "insufficient-context"];
const judgeId: Ok = (v) => { const j = check(v, "judge", "model modelVersion promptDigest", "promptId", { model: txt, modelVersion: orNull(txt), promptDigest: isDigest, promptId: txt }); need(Object.hasOwn(j, "modelVersion"), "judge.modelVersion must be an own property"); return true; };
const judgeKey = (j: R): readonly [string, string, string, string] => [String(j.model), String(j.promptDigest), String(j.modelVersion ?? ""), String(j.promptId ?? "")], tupleLt = (a: readonly [string, string, string, string], b: readonly [string, string, string, string]): boolean => a[0] !== b[0] ? a[0] < b[0] : a[1] !== b[1] ? a[1] < b[1] : a[2] !== b[2] ? a[2] < b[2] : a[3] < b[3];
const judgeRec: Ok = (v) => { const r = check(v, "judgeRecord", "judgeKey entityId slotKey citationId value sourceSha256 judge runRef acceptable", "reasonCode", { judgeKey: isDigest, entityId: txt, slotKey: txt, citationId: txt, value: txt, sourceSha256: isDigest, judge: judgeId, runRef: txt, acceptable: bool, reasonCode: one(...ACCEPT_SIDE, ...REJECT_SIDE) });
  need(r.acceptable === true ? r.reasonCode === undefined || (ACCEPT_SIDE as readonly string[]).includes(r.reasonCode as string) : r.reasonCode === undefined || (REJECT_SIDE as readonly string[]).includes(r.reasonCode as string), "judge reasonCode must match its accept side"); return true; };
export function parseJudgeVerdicts(value: unknown): JudgeVerdictsFile {
  const f = check(value, "judgeVerdicts", "schema judges records judgeDigest", "", { schema: one("engram.citation-validator.judge-verdicts/v1"), judges: list(judgeId), records: list(judgeRec), judgeDigest: isDigest });
  const pair = f.judges as R[]; need(pair.length === 2 && pair[0]!.model !== pair[1]!.model && tupleLt(judgeKey(pair[0]!), judgeKey(pair[1]!)), "judge pair must be two sorted judges with distinct models");
  const agree = (j: R): boolean => pair.some((m) => m.model === j.model && m.modelVersion === j.modelVersion && m.promptDigest === j.promptDigest);
  const rs = f.records as R[]; for (let i = 0; i < rs.length; i++) { const r = rs[i]!; need(agree(r.judge as R), "judge record must agree with a pair member"); need(i === 0 || (rs[i - 1]!.judgeKey as string) < (r.judgeKey as string), "judge records must be sorted by judgeKey with no duplicates"); }
  need(f.judgeDigest === digestOfPreimage({ judges: f.judges, records: f.records }), "judgeDigest mismatch"); return value as JudgeVerdictsFile; }
export function parseVerdictLedger(value: unknown): VerdictLedgerWire {
  const l = check(value, "ledger", "schema bundleDigest authorRef partitionScope profile ontology",
    "events streams verdictsDigest effective judgeEvidenceDigest", ledgerRules);
  need(Object.hasOwn(l, "events") || Object.hasOwn(l, "streams"), "ledger needs events[] or streams[]");
  need(!Object.hasOwn(l, "verdictsDigest") || (Object.hasOwn(l, "streams") && l.verdictsDigest === digestOfPreimage(l.streams)),
    "verdictsDigest must be the RFC 8785 digest of streams[]");
  const hasEff = Object.hasOwn(l, "effective"), hasEv = Object.hasOwn(l, "judgeEvidenceDigest");
  need(hasEff === hasEv, "effective and judgeEvidenceDigest arrive together or not at all");
  if (hasEff) { const es = l.effective as R[], pairs = es.map((e) => JSON.stringify([e.entityId, e.slotKey]));
    need(es.every(effEntry) && new Set(pairs).size === es.length && pairs.every((p, i) => i === 0 || pairs[i - 1]! < p),
      "effective entries sorted unique closed");
    need(isDigest(l.judgeEvidenceDigest) && Object.hasOwn(l, "streams") && Object.hasOwn(l, "verdictsDigest") && !Object.hasOwn(l, "events"),
      "canonical ledger sealed streams digest without events"); }
  return value as VerdictLedgerWire;
}
const DECIDED = "revision actorRef decidedAt contentDigest", decided: Record<string, Ok> = { revision: nat(1), actorRef: txt, decidedAt: isInstant, contentDigest: isDigest };
const removedGroup: Ok = (g) => !!check(g, "removedGroup", `groupKey reason ${DECIDED}`, "", { ...decided, groupKey: txt, reason: REASON });
const overrideSlot: Ok = (s) => !!check(s, "overrideSlot", "slotKey groupKey fieldName subFieldName label value verdict", "", { slotKey: txt, groupKey: orNull(txt), fieldName: txt, subFieldName: orNull(txt), value: orNull(txt), label: one("human_verified", "human_corrected", "human_asserted", "human_rejected", "unresolved"),
  verdict: (v) => !!check(v, "overrideSlot.verdict", `action evaluationRole ${DECIDED}`, "", { ...decided, action: one(...Object.keys(INTENTS)), evaluationRole: orNull(one(...role.values)) }) });
const overrideEntity: Ok = (e) => !!check(e, "overrideEntity", "entityId removedGroups slots", "half", { entityId: txt, half: one("eval", "sealed"), removedGroups: list(removedGroup), slots: list(overrideSlot) });
export function parseOverridesFile(value: unknown): OverridesFile {
  const o = check(value, "overrides", "schema profile half bundleDigest verdictsDigest entities overridesDigest", "", { schema: one("engram.citation-validator.overrides/v1"), profile: ref, half: one("eval", "sealed", "unsplit"), bundleDigest: isDigest, verdictsDigest: isDigest, overridesDigest: isDigest, entities: list(overrideEntity) });
  need(o.overridesDigest === digestOfPreimage(o.entities), "overridesDigest must be the RFC 8785 digest of entities"); return value as OverridesFile;
}
