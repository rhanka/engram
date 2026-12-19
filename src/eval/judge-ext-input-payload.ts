import { canonicalBytes } from "../ontology-guardian/canonical.js";
import * as P from "./judge-ext-payload-types.js";
import { isTxLocusId, type ExtUnitKind, type FieldValue } from "./judge-ext-types.js";
import { isNonBlank, isTrimmed, isWellFormed } from "./judge-text.js";
export const EXT_INPUT_REFUSAL_CODES = ["INVALID_EXT_INPUT_BYTES", "INVALID_EXT_INPUT_SCHEMA", "INVALID_EXT_INPUT_DIGEST",
  "INVALID_EXT_INPUT_UNIT", "INVALID_EXT_INPUT_EVIDENCE", "INVALID_EXT_INPUT_ORDER", "INVALID_EXT_INPUT_TOKEN", "INVALID_EXT_INPUT_MANIFEST"] as const;
export type ExtInputRefusalCode = (typeof EXT_INPUT_REFUSAL_CODES)[number];
export interface CheckOpts {
  readonly absenceTokens: ReadonlySet<string>; readonly roundLabels?: ReadonlySet<string>; readonly currencies?: ReadonlySet<string>;
}
// Class fields a caller compares with frozen inputs itself (J-CLASS: registries and frozen source). For them the validator checks
// shape only and never slices them; the caller compares first, then rejects ill-formed text before any slice or digest.
export type FrozenField = "eventType" | "mentionRole" | "sourceExcerpt" | "evidence";
const NONE: ReadonlySet<FrozenField> = new Set();
const shape = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0 && v === v.trim();
export class RefusalError extends Error { constructor(readonly code: ExtInputRefusalCode, detail: string) { super(detail); } }
export function need(cond: unknown, code: ExtInputRefusalCode, detail: string): asserts cond { if (!cond) throw new RefusalError(code, detail); }
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/, FP = new Set(["buyer", "raised_amount", "valuation_amount", "round", "event_month", "investors[]"]);
const isNat = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && !Object.is(v, -0);
export function closedRecord(v: unknown, req: readonly string[], opt: readonly string[], what: string): Record<string, unknown> {
  const p = typeof v === "object" && v !== null && !Array.isArray(v) ? Object.getPrototypeOf(v) : undefined;
  need((p === Object.prototype || p === null) && !Reflect.ownKeys(v as object).some((k) => typeof k !== "string"), "INVALID_EXT_INPUT_SCHEMA", what);
  const desc = Object.getOwnPropertyDescriptors(v), allow = new Set([...req, ...opt]);
  need(Object.keys(desc).every((k) => desc[k]!.enumerable && Object.hasOwn(desc[k]!, "value") && allow.has(k))
    && req.every((k) => Object.hasOwn(desc, k)), "INVALID_EXT_INPUT_SCHEMA", what);
  return Object.freeze(Object.fromEntries(Object.keys(desc).map((k) => [k, desc[k]!.value])));
}
export function closedArray(v: unknown, what: string): readonly unknown[] {
  need(Array.isArray(v) && Object.getPrototypeOf(v) === Array.prototype && Reflect.ownKeys(v).length === v.length + 1, "INVALID_EXT_INPUT_SCHEMA", what);
  const desc = Object.getOwnPropertyDescriptors(v);
  for (let i = 0; i < v.length; i++) need(desc[String(i)]?.enumerable && Object.hasOwn(desc[String(i)]!, "value"), "INVALID_EXT_INPUT_SCHEMA", `${what}[${i}]`);
  return Object.freeze(Array.from({ length: v.length }, (_, i) => desc[String(i)]!.value));
}
function checkSpan<K extends "quote" | "text">(v: unknown, key: K, what: string,
  ex?: P.SourceExcerpt, own = false, exFrozen = false): { readonly start: number; readonly end: number } & Record<K, string> {
  const r = closedRecord(v, ["start", "end", key], [], what), s = r.start, e = r.end, t = r[key];
  need(isNat(s) && isNat(e) && s < e && typeof t === "string" && (own || isWellFormed(t)) && t.length === e - s, "INVALID_EXT_INPUT_EVIDENCE", `${what} span invalid`);
  if (ex) need(ex.start <= s && e <= ex.end && ((exFrozen && !isWellFormed(ex.text)) || ex.text.slice(s - ex.start, e - ex.start) === t), "INVALID_EXT_INPUT_EVIDENCE", `${what} outside excerpt`);
  return Object.freeze({ start: s, end: e, [key]: t } as { readonly start: number; readonly end: number } & Record<K, string>);
}
function checkEvent(v: unknown, ex: P.SourceExcerpt, what: string, opts: CheckOpts, f = NONE): P.MaskedEvent {
  const r = closedRecord(v, ["tx_locus_id", "eventType", "mentionRole", "entity", "anchors", "evidence"], [], what);
  need(isTxLocusId(r.tx_locus_id) && (f.has("eventType") ? shape : isTrimmed)(r.eventType) && (f.has("mentionRole") ? shape : isTrimmed)(r.mentionRole) && isTrimmed(r.entity), "INVALID_EXT_INPUT_UNIT", `${what} invalid`);
  const a = closedRecord(r.anchors, [], ["buyer_norm", "raised_amount_eur", "round_norm", "event_month_iso", "target_norm"], `${what}.anchors`);
  const amt = a.raised_amount_eur, mon = a.event_month_iso;
  need(!(["buyer_norm", "round_norm", "target_norm"] as const).some((k) => Object.hasOwn(a, k) && !isTrimmed(a[k])), "INVALID_EXT_INPUT_UNIT", "anchor text");
  need((!Object.hasOwn(a, "raised_amount_eur") || (typeof amt === "number" && Number.isFinite(amt) && amt >= 0 && !Object.is(amt, -0)))
    && (!Object.hasOwn(a, "event_month_iso") || (typeof mon === "string" && MONTH_RE.test(mon))), "INVALID_EXT_INPUT_UNIT", "anchor format");
  need(!Object.hasOwn(a, "round_norm") || !opts.roundLabels || opts.roundLabels.has(a.round_norm as string), "INVALID_EXT_INPUT_TOKEN", "anchor round");
  const ev = closedArray(r.evidence, `${what}.evidence`).map((item, i) => checkSpan(item, "quote", `${what}.evidence[${i}]`, ex, f.has("evidence"), f.has("sourceExcerpt")) as P.QuoteSpan);
  // Coincident spans fall back to a lexical quote tie-break: guard both operands first so their order cannot decide (#1023 r2).
  need(ev.every((c, i) => i === 0 || ev[i - 1]!.start !== c.start || ev[i - 1]!.end !== c.end || (isWellFormed(ev[i - 1]!.quote)
    && isWellFormed(c.quote))), "INVALID_EXT_INPUT_EVIDENCE", `${what}.evidence invalid Unicode`);
  need(ev.length > 0 && ev.every((c, i) => i === 0 || ev[i - 1]!.start < c.start || (ev[i - 1]!.start === c.start
    && (ev[i - 1]!.end < c.end || (ev[i - 1]!.end === c.end && ev[i - 1]!.quote < c.quote)))), "INVALID_EXT_INPUT_EVIDENCE", `${what}.evidence`);
  return Object.freeze({ tx_locus_id: r.tx_locus_id, eventType: r.eventType, mentionRole: r.mentionRole, entity: r.entity,
    anchors: a as P.MaskedAnchors, evidence: Object.freeze(ev) });
}
function checkFieldVal(fp: string, v: unknown, opts: CheckOpts, what: string): FieldValue {
  if (fp === "event_month") need(typeof v === "string" && MONTH_RE.test(v), "INVALID_EXT_INPUT_UNIT", `${what} invalid`);
  else if (fp === "buyer" || fp === "investors[]" || fp === "round") {
    need(isTrimmed(v), "INVALID_EXT_INPUT_UNIT", `${what} invalid`);
    need(fp !== "round" || !opts.roundLabels || opts.roundLabels.has(v), "INVALID_EXT_INPUT_TOKEN", `${what} round`);
  } else {
    const r = closedRecord(v, ["value", "currency"], [], what);
    need(isNat(r.value) && typeof r.currency === "string" && /^[A-Z]{3}$/.test(r.currency), "INVALID_EXT_INPUT_UNIT", `${what} amount invalid`);
    need(!opts.currencies || opts.currencies.has(r.currency), "INVALID_EXT_INPUT_TOKEN", `${what}.currency`);
    return Object.freeze({ value: r.value, currency: r.currency });
  }
  return v as string;
}
export function validatePayload(kind: ExtUnitKind, raw: unknown, opts: CheckOpts, frozen = NONE): P.ExtJudgePayload {
  need(P.EXT_PAYLOAD_KINDS.includes(kind), "INVALID_EXT_INPUT_UNIT", "unknown kind");
  if (kind === "absence") {
    const r = closedRecord(raw, ["kind", "token", "scope", "checkedRegion"], [], "payload");
    need(r.kind === kind && (r.scope === "whole-source" || r.scope === "verified-region"), "INVALID_EXT_INPUT_UNIT", "absence header");
    need(isTrimmed(r.token) && opts.absenceTokens.has(r.token), "INVALID_EXT_INPUT_TOKEN", "unknown absence token");
    return Object.freeze({ kind, token: r.token, scope: r.scope, checkedRegion: checkSpan(r.checkedRegion, "text", "checkedRegion") });
  }
  const extra = kind === "class" ? ["item"] : kind === "event-pair" ? ["itemX", "itemY"] : ["fieldPath", "valueX", "valueY", "tx_locus_ids", "quotes"];
  const r = closedRecord(raw, ["kind", "sourceExcerpt", "cardExcerpt", ...extra], [], "payload");
  need(r.kind === kind && isNonBlank(r.cardExcerpt), "INVALID_EXT_INPUT_UNIT", "payload header");
  const f = kind === "class" ? frozen : NONE, ex = checkSpan(r.sourceExcerpt, "text", "sourceExcerpt", undefined, f.has("sourceExcerpt"));
  if (kind === "class") return Object.freeze({ kind, item: checkEvent(r.item, ex, "item", opts, f), sourceExcerpt: ex, cardExcerpt: r.cardExcerpt });
  if (kind === "event-pair") {
    const itemX = checkEvent(r.itemX, ex, "itemX", opts), itemY = checkEvent(r.itemY, ex, "itemY", opts);
    need(canonicalBytes(itemX) <= canonicalBytes(itemY), "INVALID_EXT_INPUT_ORDER", "itemX > itemY");
    return Object.freeze({ kind, itemX, itemY, sourceExcerpt: ex, cardExcerpt: r.cardExcerpt });
  }
  need(typeof r.fieldPath === "string" && FP.has(r.fieldPath), "INVALID_EXT_INPUT_UNIT", "unknown fieldPath");
  const vx = checkFieldVal(r.fieldPath, r.valueX, opts, "valueX"), vy = checkFieldVal(r.fieldPath, r.valueY, opts, "valueY");
  const loci = closedArray(r.tx_locus_ids, "tx_locus_ids"), qs = closedArray(r.quotes, "quotes");
  need(loci.length === 2 && isTxLocusId(loci[0]) && isTxLocusId(loci[1]) && qs.length === 2, "INVALID_EXT_INPUT_UNIT", "invalid pair");
  const q0 = checkSpan(qs[0], "quote", "quotes[0]", ex), q1 = checkSpan(qs[1], "quote", "quotes[1]", ex), jx = canonicalBytes(vx), jy = canonicalBytes(vy);
  const ox = canonicalBytes({ value: vx, tx_locus_id: loci[0], quote: q0 }), oy = canonicalBytes({ value: vy, tx_locus_id: loci[1], quote: q1 });
  need(jx < jy || (jx === jy && ox <= oy), "INVALID_EXT_INPUT_ORDER", "field operands unsorted");
  return Object.freeze({ kind, fieldPath: r.fieldPath, valueX: vx, valueY: vy, tx_locus_ids: Object.freeze([loci[0], loci[1]] as const),
    quotes: Object.freeze([q0, q1] as const), sourceExcerpt: ex, cardExcerpt: r.cardExcerpt });
}
