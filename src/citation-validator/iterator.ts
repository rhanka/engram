// Lot E5a: generic ValidationIterator, input/priority ordering and the SlotVerdictState projector (§2.3, §2.4, §3.2, §4.2, §6.3 row E5a).
import { SchemaFailure } from "../../engram-memory/dist/validation.js";
import { reduceEntries } from "../annotation-trust/reduce.js";
import type { Entry, StreamRef, ValueAt } from "../annotation-trust/types.js";
import { sha256Hex } from "../ontology-guardian/canonical.js";
import type { Pin } from "../ontology-guardian/types.js";
import type { AllowedVerdictAction, EntityFieldSlot, HumanDecisionSummary, SlotVerdictState, ValidationEntityItem, ValidationItemSummary, ValidationIterator, ValidationMode } from "./types.js";
export type SlotProjectionContext = Readonly<{ stream: StreamRef; subjectVersion: string; fieldSchema: Pin; mode: ValidationMode }>;
const OPEN: readonly string[] = ["unreviewed", "uncertain", "awaiting-elicitation"], ROLE = { assert: null, confirm: "anchored", correct: "known-error", reject: "known-error" } as const;
const fieldValue = (v: ValueAt | null | undefined): string | null => (v?.value.kind === "field" ? v.value.value : null);
/** §2.2/§4.2 SlotVerdictState of one slot from its committed stream; allowedActions follow Tables A/B and the slot's readOnly/groupRole. */
export function computeSlotVerdictState(entries: readonly Entry[], slot: Pick<EntityFieldSlot, "fieldPath" | "readOnly" | "groupRole">, ctx: SlotProjectionContext): SlotVerdictState {
  const rm = reduceEntries(entries, { stream: ctx.stream, subjectVersion: ctx.subjectVersion, vocabulary: null, fieldSchema: ctx.fieldSchema, field: slot.fieldPath });
  const h = rm.human, d = h === null ? undefined : entries[h.decision - 1], sel = h?.kind === "value" ? h.selected : null, canCorrect = slot.readOnly !== true && slot.groupRole !== "presence";
  const edit: AllowedVerdictAction[] = canCorrect ? ["correct", "reject"] : ["reject"]; // Table B: any human head drops both inquiries even while the AI revision stays open
  const openFreshAi = rm.ai !== null && rm.ai.subjectVersion === ctx.subjectVersion && OPEN.includes(rm.ai.validation), stale = d !== undefined && d.subjectVersion !== ctx.subjectVersion;
  const allowedActions: AllowedVerdictAction[] = stale ? (openFreshAi ? ["confirm", ...edit] : ["assert"]) : h !== null ? (h.kind === "veto" || (h.action === "assert" && ctx.mode === "blind-author") ? ["assert"] : edit)
    : openFreshAi ? ["confirm", ...(canCorrect ? (["correct"] as const) : []), "reject", "uncertain", "needs-elicitation"] : ["assert"];
  const humanHead: HumanDecisionSummary | null = h === null ? null : { decisionRevision: h.decision, kind: h.kind, action: h.action, selectedRevision: sel?.revision ?? null, selectedValueRef: sel && { revision: sel.revision, contentDigest: sel.contentDigest }, judgedRevision: h.judged?.revision ?? null,
    value: fieldValue(sel), ...(h.kind === "veto" && { rejectReason: h.reason }), ...(d?.rationale !== undefined && { rationale: d.rationale }), actorRef: h.by.actorRef, decidedAt: h.decidedAt, evaluationRole: ROLE[h.action] };
  return { revision: rm.revision, subjectVersion: ctx.subjectVersion, aiRevision: rm.ai?.revision ?? null, aiValidation: rm.ai?.validation ?? null, displayedAiRevisions: entries.filter((e) => e.actor.kind === "ai" && e.action.kind === "assert").map((e) => e.revision),
    humanHead, effectiveValue: fieldValue(rm.effective), trust: rm.trust, stale, allowedActions };
}
export type QueueSort = "input" | "priority";
/** §3.2 `--sort priority` rank; ties break on sha256Hex(entityId). */
export const PRIORITY_ORDER = ["unresolved", "disputed", "unverified-quote", "majority", "consensus", "empty", "terminal-audit"] as const;
export function orderEntities(entities: readonly ValidationEntityItem[], sort: QueueSort): ValidationEntityItem[] {
  if (sort === "input") return [...entities];
  const keyed = entities.map((e) => { const rank = PRIORITY_ORDER.indexOf(e.priorityTag as (typeof PRIORITY_ORDER)[number]); if (rank < 0) throw new SchemaFailure(`citation-validator: priority sort needs a known priorityTag on every entity`); return { e, rank, h: sha256Hex(e.entityId) }; });
  return keyed.sort((x, y) => x.rank - y.rank || (x.h < y.h ? -1 : x.h > y.h ? 1 : 0)).map((k) => k.e);
}
/** Pull-based queue over pre-reduced entities; the cursor follows the last item pulled and an active required slot is decided once it has a non-stale human head (§2.5 Table 2.5-B). */
export function createValidationIterator(entities: readonly ValidationEntityItem[], sort: QueueSort = "input"): ValidationIterator {
  const items = orderEntities(entities, sort), total = items.length; let index = 0;
  const active = (e: ValidationEntityItem) => e.slots.filter((s) => s.groupRole !== "member" || s.groupKey === null || !e.slots.some((p) => p.groupRole === "presence" && p.groupKey === s.groupKey && !p.currentState.stale && p.currentState.humanHead?.kind === "veto"));
  const decided = (e: ValidationEntityItem) => active(e).filter((s) => s.currentState.humanHead !== null && !s.currentState.stale).length;
  return { total,
    getCursor: () => { const open = items.flatMap((e, i) => (decided(e) === active(e).length ? [] : [i]));
      return { index, total, reviewedCount: total - open.length, hasPrev: index > 0, hasNext: index < total - 1, nextUnreviewedIndex: [...open.filter((i) => i > index), ...open.filter((i) => i < index)][0] ?? null }; },
    getItem: (i, signal) => { signal?.throwIfAborted(); const e = Number.isInteger(i) ? items[i] : undefined; if (e === undefined) throw new RangeError(`citation-validator: item ${i} outside 0..${total - 1}`); index = i; return e; },
    listSummaries: (): ValidationItemSummary[] => items.map((e, i) => ({ index: i, entityId: e.entityId, displayLabel: e.displayLabel, ...(e.partition !== undefined && { partition: e.partition }), ...(e.priorityTag !== undefined && { priorityTag: e.priorityTag }), decidedSlots: decided(e), totalSlots: active(e).length })) };
}
