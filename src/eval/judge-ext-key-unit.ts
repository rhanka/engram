// L13ah (SPEC §2.2-§2.8, §3.2-§3.3, §13.1): closed payload-to-key-unit projection and §3.3
// component digests, delegating symmetric ordering to L13af and final key hashing to L13ag.
import { digestOfPreimage as D } from "../ontology-guardian/canonical.js";
import { isDigest } from "../ontology-guardian/types.js";
import { extJudgeKey } from "./judge-ext-key.js";
import { compareCodeUnitStrings, orderEventPair, projectOrderedFieldOperands } from "./judge-ext-order.js";
import type { ExtJudgePayload, MaskedAnchors, MaskedEvent, QuoteSpan, SourceExcerpt } from "./judge-ext-payload-types.js";
import { isTxLocusId, type Digest, type ExtJudgeIdentity, type ExtKeyBase, type ExtKeyUnit, type FieldValue, type TxLocusId } from "./judge-ext-types.js";
export type KeyUnitOf<P extends ExtJudgePayload> = Extract<ExtKeyUnit, { readonly kind: P["kind"] }>;
const ANCHORS = new Set(["buyer_norm", "round_norm", "event_month_iso", "target_norm"]);
const fail = (reason: string): never => { throw new Error(`eval-judge-ext-key-unit: ${reason}`); };
const isPlain = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v) &&
  (Object.getPrototypeOf(v) ?? Object.prototype) === Object.prototype;
const exact = (v: unknown, ks: readonly string[]): v is Record<string, unknown> =>
  isPlain(v) && Object.keys(v).length === ks.length && ks.every((k) => Object.hasOwn(v, k));
const trimmed = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0 && v === v.trim();
const locus = (v: unknown): TxLocusId => (isTxLocusId(v) ? v : fail("invalid tx_locus_id"));
type SpanOf<K extends "text" | "quote"> = { readonly start: number; readonly end: number } & Readonly<Record<K, string>>;
const span = <K extends "text" | "quote">(v: unknown, k: K, min = 0, max = Number.MAX_SAFE_INTEGER): SpanOf<K> => (exact(v, ["start", "end", k]) &&
  Number.isSafeInteger(v.start) && Number.isSafeInteger(v.end) && (v.start as number) >= min && (v.start as number) < (v.end as number) &&
  (v.end as number) <= max && typeof v[k] === "string" && v[k] !== "" ? { start: v.start as number, end: v.end as number, [k]: v[k] } : fail(k)) as SpanOf<K>;
const anchors = (v: unknown): MaskedAnchors => (isPlain(v) ? Object.fromEntries(Object.keys(v).map((k) => ((k === "raised_amount_eur" ? Number.isFinite(v[k])
  : ANCHORS.has(k) && trimmed(v[k])) ? [k, v[k]] : fail(`invalid anchor ${k}`)))) : fail("invalid anchors")) as MaskedAnchors;
const spanCmp = (a: QuoteSpan, b: QuoteSpan): number => a.start - b.start || a.end - b.end || compareCodeUnitStrings(a.quote, b.quote);
const cleanEvidence = (v: unknown, ex: SourceExcerpt): readonly QuoteSpan[] => {
  const spans = Array.isArray(v) && v.length > 0 ? v.map((item) => span(item, "quote", ex.start, ex.end)) : fail("evidence must be non-empty");
  return spans.every((c, i) => i === 0 || spanCmp(spans[i - 1]!, c) < 0) ? spans : fail("evidence must be strictly sorted");
};
const cleanEvent = (v: unknown, ex: SourceExcerpt): MaskedEvent => (exact(v, ["tx_locus_id", "eventType", "mentionRole", "entity", "anchors", "evidence"]) &&
  trimmed(v.eventType) && trimmed(v.mentionRole) && trimmed(v.entity) ? { tx_locus_id: locus(v.tx_locus_id), eventType: v.eventType,
    mentionRole: v.mentionRole, entity: v.entity, anchors: anchors(v.anchors), evidence: cleanEvidence(v.evidence, ex) } : fail("invalid masked event"));
const cleanVal = (v: unknown): FieldValue => (trimmed(v) || typeof v === "boolean" || Number.isFinite(v) ? (v as FieldValue) : exact(v, ["value", "currency"])
  && Number.isSafeInteger(v.value) && (v.value as number) >= 0 && typeof v.currency === "string" && /^[A-Z]{3}$/.test(v.currency)
  ? { value: v.value as number, currency: v.currency } : fail("invalid field value"));
const done = <P extends ExtJudgePayload>(unit: ExtKeyUnit): KeyUnitOf<P> => unit as KeyUnitOf<P>;
export function projectPayloadToKeyUnit<P extends ExtJudgePayload>(p: P, base: ExtKeyBase): KeyUnitOf<P> {
  const kb = exact(base, ["sourceSha256", "cardDigest"]) && isDigest(base.sourceSha256) && isDigest(base.cardDigest)
    ? { sourceSha256: base.sourceSha256, cardDigest: base.cardDigest } : fail("base must be closed {sourceSha256, cardDigest}");
  if (exact(p, ["kind", "token", "scope", "checkedRegion"]) && p.kind === "absence") {
    const reg = span(p.checkedRegion, "text");
    const sc = p.scope === "verified-region" || (p.scope === "whole-source" && reg.start === 0) ? p.scope : fail("invalid scope");
    return done<P>({ ...kb, kind: "absence", token: trimmed(p.token) ? p.token : fail("token"), scope: sc, regionDigest: D(reg) });
  }
  if (isPlain(p) && (p.kind === "class" || p.kind === "event-pair" || p.kind === "field-value")) {
    const ex = span(p.sourceExcerpt, "text");
    const tail = { excerptDigest: D(ex), cardExcerptDigest: typeof p.cardExcerpt === "string" && p.cardExcerpt.trim() ? D(p.cardExcerpt) : fail("card") };
    if (p.kind === "class" && exact(p, ["kind", "item", "sourceExcerpt", "cardExcerpt"])) {
      const it = cleanEvent(p.item, ex);
      return done<P>({ ...kb, kind: "class", tx_locus_id: it.tx_locus_id, eventType: it.eventType, itemDigest: D(it), ...tail });
    }
    if (p.kind === "event-pair" && exact(p, ["kind", "itemX", "itemY", "sourceExcerpt", "cardExcerpt"])) {
      const [x, y] = orderEventPair(cleanEvent(p.itemX, ex), cleanEvent(p.itemY, ex));
      return done<P>({ ...kb, kind: "event-pair", tx_locus_ids: [x.tx_locus_id, y.tx_locus_id], itemsDigest: D([x, y]), ...tail });
    }
    if (p.kind === "field-value" && exact(p, ["kind", "fieldPath", "valueX", "valueY", "tx_locus_ids", "quotes", "sourceExcerpt", "cardExcerpt"])) {
      const [l0, l1] = Array.isArray(p.tx_locus_ids) && p.tx_locus_ids.length === 2 ? p.tx_locus_ids : fail("invalid tx_locus_ids");
      const [q0, q1] = Array.isArray(p.quotes) && p.quotes.length === 2 ? p.quotes : fail("invalid quotes");
      const ord = projectOrderedFieldOperands({ value: cleanVal(p.valueX), tx_locus_id: locus(l0), quote: span(q0, "quote", ex.start, ex.end) },
        { value: cleanVal(p.valueY), tx_locus_id: locus(l1), quote: span(q1, "quote", ex.start, ex.end) });
      return done<P>({ ...kb, kind: "field-value", fieldPath: trimmed(p.fieldPath) ? p.fieldPath : fail("fieldPath"), valueX: ord.values[0],
        valueY: ord.values[1], tx_locus_ids: ord.tx_locus_ids, quotesDigest: D(ord.quotes), ...tail });
    }
  }
  return fail("payload must be a closed class, event-pair, field-value or absence payload");
}
export const extJudgeKeyFromPayload = (p: ExtJudgePayload, b: ExtKeyBase, j: ExtJudgeIdentity): Digest => extJudgeKey(projectPayloadToKeyUnit(p, b), j);
