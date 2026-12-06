// Lot E3b: deterministic human Entry sealer for DS verdict events (§4.2 sealEntry, §6.3 row E3b).
import { SchemaFailure } from "../../engram-memory/dist/validation.js";
import { parseEntry } from "../annotation-trust/parse.js";
import { reduceEntries } from "../annotation-trust/reduce.js";
import type { Entry } from "../annotation-trust/types.js";
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import { assertVerdictInvariants } from "./schemas.js";
import type { AnnotationOntologyContext, AnnotationVerdictEvent } from "./types.js";
/** Sealing context: the ledger's bundleDigest, the bundle ontology pins and the committed prefix of the event's stream. */
export type SealContext = Readonly<{ bundleDigest: string; ontology: AnnotationOntologyContext; entries: readonly Entry[] }>;
export const RECORDER_REF = "engram:citation-validator/1.0.0", POLICY_REF = "engram:citation-validator-policy/1.0.0";
/** §4.2 canonical lowercase UUIDv4-formatted requestId derived from a 64-hex digest. */
export const requestIdOf = (h: string): string => `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${((parseInt(h.slice(16, 18), 16) & 0x3f) | 0x80).toString(16).padStart(2, "0")}${h.slice(18, 20)}-${h.slice(20, 32)}`;
const kept = (s: string | undefined): string | undefined => s?.trim() || undefined, OPEN: readonly string[] = ["unreviewed", "uncertain", "awaiting-elicitation"];
export function sealEntry(event: AnnotationVerdictEvent, ctx: SealContext, seq: number): Entry {
  assertVerdictInvariants(event); const { stream, intent: i, subjectVersion, expectedRevision, replacesHuman, valueRef: vr } = event, o = ctx.ontology;
  if (vr !== null && vr.contentDigest !== undefined && ctx.entries[vr.revision - 1]?.contentDigest !== vr.contentDigest) throw new SchemaFailure(`citation-validator: valueRef.contentDigest must match committed revision ${vr.revision}`);
  if (i.kind === "uncertain" || i.kind === "needs-elicitation") { const rm = reduceEntries(ctx.entries, { stream, subjectVersion, vocabulary: null, fieldSchema: o.fieldSchemaPin, field: event.fieldPath });
    if (rm.human !== null || rm.ai?.revision !== i.judgedRevision || !OPEN.includes(rm.ai.validation)) throw new SchemaFailure(`citation-validator: ${i.kind} needs an open AI revision and no human head`); }
  const field = (value: string | null) => ({ kind: "field", schema: o.fieldSchemaPin, field: event.fieldPath, value });
  const action = i.kind === "assert" ? { kind: i.kind, value: field(i.value) } : i.kind === "correct" ? { kind: i.kind, judged: i.judgedRevision, value: field(i.value) }
    : i.kind === "reject" ? { kind: i.kind, judged: i.judgedRevision, reason: i.reason } : i.kind === "needs-elicitation" ? { kind: i.kind, judged: i.judgedRevision, question: i.question } : { kind: i.kind, judged: i.judgedRevision };
  const h = digestOfPreimage(event), receiptRef = `local-ui:${ctx.bundleDigest.slice(0, 16)}:${h.slice(0, 12)}:${seq}`, actor = { kind: "human", actorRef: event.actorRef, channel: event.channel, receiptRef };
  const classReasonCode = kept(i.kind === "assert" || i.kind === "correct" ? i.classReasonCode : undefined), rationale = kept(event.rationale);
  const rest = { stream, template: o.templateRef, profile: o.profilePin, pinsDigest: digestOfPreimage({ template: o.templateRef, profile: o.profilePin, ruleSheet: o.ruleSheetPin, fieldSchema: o.fieldSchemaPin }), resultDigest: digestOfPreimage(action),
    revision: expectedRevision + 1, expectedRevision, replacesHuman, requestId: requestIdOf(h), commandDigest: digestOfPreimage({ stream, subjectVersion, expectedRevision, replacesHuman, actor, action }), recorderRef: RECORDER_REF, policyRef: POLICY_REF,
    authorityReceiptRef: receiptRef, recordedAt: event.recordedAt, subjectVersion, actor, exposure: event.exposure, action, evidence: { citations: event.citations, evidenceRefs: [] }, ...(classReasonCode && { classReasonCode }), ...(rationale && { rationale }) };
  return parseEntry({ ...rest, contentDigest: digestOfPreimage(rest) }, { live: false });
}
