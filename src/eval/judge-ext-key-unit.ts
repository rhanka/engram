// L13ah r1 (SPEC §2.2-§2.8, §3.2-§3.3, §13.1): closed payload-to-key-unit projection and §3.3
// component digests. Both exports never throw: every refusal is { ok: false, code } with a
// constant code (no caller content). Inputs are snapshot once from own-data property
// descriptors, so accessors, repeated reads, symbols, non-enumerable members and sparse or
// extended arrays are refused before any value is read twice; a throwing proxy trap maps to
// the caller's refusal code, and an array index key outside 0..length-1 is refused rather than
// dropped. The cardDigest must belong to the caller-supplied registered-card set (the upstream
// registry snapshot); the discovery/stub base shape is refused as invalid-base.
import { digestOfPreimage as D } from "../ontology-guardian/canonical.js";
import { isDigest } from "../ontology-guardian/types.js";
import { extJudgeKey } from "./judge-ext-key.js";
import { compareCodeUnitStrings, orderEventPair, projectOrderedFieldOperands } from "./judge-ext-order.js";
import type { ExtJudgePayload, MaskedAnchors, MaskedEvent, QuoteSpan, SourceExcerpt } from "./judge-ext-payload-types.js";
import { isTxLocusId, type Digest, type ExtJudgeIdentity, type ExtKeyBase, type ExtKeyUnit, type FieldValue, type TxLocusId } from "./judge-ext-types.js";
export type KeyUnitOf<P extends ExtJudgePayload> = Extract<ExtKeyUnit, { readonly kind: P["kind"] }>;
export type KeyUnitRefusalCode = "invalid-payload" | "invalid-base" | "unregistered-card"; export type JudgeKeyRefusalCode = KeyUnitRefusalCode | "invalid-judge";
export type KeyUnitResult<P extends ExtJudgePayload> = { readonly ok: true; readonly unit: KeyUnitOf<P> } | { readonly ok: false; readonly code: KeyUnitRefusalCode };
export type JudgeKeyResult = { readonly ok: true; readonly key: Digest } | { readonly ok: false; readonly code: JudgeKeyRefusalCode };
class Refused { constructor(readonly code: JudgeKeyRefusalCode) {} } function refuse(code: JudgeKeyRefusalCode): never { throw new Refused(code); }
const trimmed = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0 && v === v.trim(); const ANCHOR_TEXT = new Set(["buyer_norm", "round_norm", "event_month_iso", "target_norm"]);
const safe = <T>(f: () => T, code: JudgeKeyRefusalCode): T => { try { return f(); } catch { return refuse(code); } };
const protoOk = (v: object, allowed: readonly unknown[], code: JudgeKeyRefusalCode): void => { const proto = safe((): unknown => Object.getPrototypeOf(v), code); if (!allowed.includes(proto)) { refuse(code); } };
const descsOf = (v: object, code: JudgeKeyRefusalCode): Record<string | symbol, PropertyDescriptor> => safe(() => Object.getOwnPropertyDescriptors(v), code) as unknown as Record<string | symbol, PropertyDescriptor>;
const plainSnap = (v: unknown, code: JudgeKeyRefusalCode = "invalid-payload"): Record<string, unknown> => {
  if (typeof v !== "object" || v === null || Array.isArray(v)) { refuse(code); } protoOk(v, [Object.prototype, null], code);
  const descs = descsOf(v, code); return Object.fromEntries(Reflect.ownKeys(descs).map((k) => { const d = descs[k]!;
    if (typeof k !== "string" || !("value" in d) || !d.enumerable) { refuse(code); } return [k, d.value] as [string, unknown]; })); };
const onlyKeys = (s: Record<string, unknown>, ks: readonly string[]): boolean => Object.keys(s).length === ks.length && ks.every((k) => Object.hasOwn(s, k));
const exactSnap = (v: unknown, ks: readonly string[], code: JudgeKeyRefusalCode = "invalid-payload"): Record<string, unknown> => { const s = plainSnap(v, code); if (!onlyKeys(s, ks)) { refuse(code); } return s; };
const arraySnap = (v: unknown): unknown[] => { if (!Array.isArray(v)) { refuse("invalid-payload"); } protoOk(v, [Array.prototype], "invalid-payload");
  const descs = descsOf(v, "invalid-payload"); const len = descs.length?.value; if (typeof len !== "number" || !Number.isSafeInteger(len) || len < 0) { refuse("invalid-payload"); }
  const out: unknown[] = []; for (const k of Reflect.ownKeys(descs)) { if (k === "length") { continue; } const d = descs[k]!; const i = typeof k === "string" ? Number(k) : NaN;
    if (!("value" in d) || !d.enumerable || typeof k !== "string" || !Number.isSafeInteger(i) || String(i) !== k || i < 0 || i >= len) { refuse("invalid-payload"); } out[i] = d.value; }
  if (out.length !== len) { refuse("invalid-payload"); } for (let j = 0; j < len; j += 1) { if (!Object.hasOwn(out, j)) { refuse("invalid-payload"); } } return out; };
type SpanOf<K extends "text" | "quote"> = { readonly start: number; readonly end: number } & Readonly<Record<K, string>>;
const spanOf = <K extends "text" | "quote">(v: unknown, k: K, min = 0, max = Number.MAX_SAFE_INTEGER): SpanOf<K> => { const s = exactSnap(v, ["start", "end", k]); if (!Number.isSafeInteger(s.start) || !Number.isSafeInteger(s.end)) { refuse("invalid-payload"); }
  const start = s.start as number, end = s.end as number, text = s[k]; if (start < min || start >= end || end > max || typeof text !== "string" || text === "") { refuse("invalid-payload"); } return { start, end, [k]: text } as SpanOf<K>; };
const anchorsOf = (v: unknown): MaskedAnchors => { const s = plainSnap(v), out: Record<string, unknown> = {}; for (const k of Object.keys(s)) { const val = s[k];
  if (k === "raised_amount_eur") { if (typeof val !== "number" || !Number.isFinite(val)) { refuse("invalid-payload"); } } else if (!ANCHOR_TEXT.has(k) || !trimmed(val)) { refuse("invalid-payload"); } out[k] = val; }
  return out as MaskedAnchors; };
const spanCmp = (a: QuoteSpan, b: QuoteSpan): number => a.start - b.start || a.end - b.end || compareCodeUnitStrings(a.quote, b.quote);
const evidenceOf = (v: unknown, ex: SourceExcerpt): readonly QuoteSpan[] => { const spans = arraySnap(v).map((item) => spanOf(item, "quote", ex.start, ex.end));
  if (spans.length === 0 || !spans.every((c, i) => i === 0 || spanCmp(spans[i - 1]!, c) < 0)) { refuse("invalid-payload"); } return spans; };
const eventOf = (v: unknown, ex: SourceExcerpt): MaskedEvent => { const s = exactSnap(v, ["tx_locus_id", "eventType", "mentionRole", "entity", "anchors", "evidence"]);
  const locusId = s.tx_locus_id, eventType = s.eventType, mentionRole = s.mentionRole, entity = s.entity; if (!isTxLocusId(locusId) || !trimmed(eventType) || !trimmed(mentionRole) || !trimmed(entity)) { refuse("invalid-payload"); }
  return { tx_locus_id: locusId, eventType, mentionRole, entity, anchors: anchorsOf(s.anchors), evidence: evidenceOf(s.evidence, ex) }; };
const locusOf = (v: unknown): TxLocusId => (isTxLocusId(v) ? v : refuse("invalid-payload")); const cardOf = (v: unknown): string => (typeof v === "string" && v.trim().length > 0 ? v : refuse("invalid-payload"));
const valueOf = (v: unknown): FieldValue => { if (trimmed(v) || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v))) { return v; }
  const s = exactSnap(v, ["value", "currency"]); const amt = s.value, cur = s.currency; if (!Number.isSafeInteger(amt) || (amt as number) < 0 || typeof cur !== "string" || !/^[A-Z]{3}$/.test(cur)) { refuse("invalid-payload"); }
  return { value: amt as number, currency: cur }; };
const baseOf = (v: unknown, registered: ReadonlySet<Digest>): ExtKeyBase => { const s = exactSnap(v, ["sourceSha256", "cardDigest"], "invalid-base");
  const sourceSha256 = s.sourceSha256, cardDigest = s.cardDigest; if (!isDigest(sourceSha256) || !isDigest(cardDigest)) { refuse("invalid-base"); }
  if (!(registered instanceof Set) || !registered.has(cardDigest)) { refuse("unregistered-card"); } return { sourceSha256, cardDigest }; };
const judgeOf = (v: unknown): ExtJudgeIdentity => { const s = plainSnap(v, "invalid-judge"); if (!Object.keys(s).every((k) => ["model", "modelVersion", "promptDigest", "rubricVersion"].includes(k))) { refuse("invalid-judge"); }
  const model = s.model, promptDigest = s.promptDigest, rubricVersion = s.rubricVersion; if (!trimmed(model) || !isDigest(promptDigest) || !trimmed(rubricVersion)) { refuse("invalid-judge"); }
  if (!Object.hasOwn(s, "modelVersion")) { return { model, promptDigest, rubricVersion }; } const modelVersion = s.modelVersion; if (!trimmed(modelVersion)) { refuse("invalid-judge"); } return { model, modelVersion, promptDigest, rubricVersion }; };
const done = <P extends ExtJudgePayload>(unit: ExtKeyUnit): KeyUnitOf<P> => unit as KeyUnitOf<P>;
const projectImpl = <P extends ExtJudgePayload>(p: unknown, base: unknown, registered: ReadonlySet<Digest>): KeyUnitOf<P> => { const kb = baseOf(base, registered); const top = plainSnap(p);
  if (top.kind === "absence" && onlyKeys(top, ["kind", "token", "scope", "checkedRegion"])) { const reg = spanOf(top.checkedRegion, "text"); const token = top.token, scope = top.scope; if (!trimmed(token)) { refuse("invalid-payload"); }
  if (scope === "whole-source" && reg.start !== 0) { refuse("invalid-payload"); } if (scope !== "verified-region" && scope !== "whole-source") { refuse("invalid-payload"); }
  return done<P>({ ...kb, kind: "absence", token, scope, regionDigest: D(reg) }); } const ex = spanOf(top.sourceExcerpt, "text"); const tail = { excerptDigest: D(ex), cardExcerptDigest: D(cardOf(top.cardExcerpt)) };
  if (top.kind === "class" && onlyKeys(top, ["kind", "item", "sourceExcerpt", "cardExcerpt"])) { const it = eventOf(top.item, ex); return done<P>({ ...kb, kind: "class", tx_locus_id: it.tx_locus_id, eventType: it.eventType, itemDigest: D(it), ...tail }); }
  if (top.kind === "event-pair" && onlyKeys(top, ["kind", "itemX", "itemY", "sourceExcerpt", "cardExcerpt"])) { const pair = orderEventPair(eventOf(top.itemX, ex), eventOf(top.itemY, ex));
  return done<P>({ ...kb, kind: "event-pair", tx_locus_ids: [pair[0].tx_locus_id, pair[1].tx_locus_id], itemsDigest: D(pair), ...tail }); }
  if (top.kind === "field-value" && onlyKeys(top, ["kind", "fieldPath", "valueX", "valueY", "tx_locus_ids", "quotes", "sourceExcerpt", "cardExcerpt"])) { const loci = arraySnap(top.tx_locus_ids), quotes = arraySnap(top.quotes), fp = top.fieldPath;
  if (loci.length !== 2 || quotes.length !== 2 || !trimmed(fp)) { refuse("invalid-payload"); } const ord = projectOrderedFieldOperands({ value: valueOf(top.valueX), tx_locus_id: locusOf(loci[0]), quote: spanOf(quotes[0], "quote", ex.start, ex.end) },
    { value: valueOf(top.valueY), tx_locus_id: locusOf(loci[1]), quote: spanOf(quotes[1], "quote", ex.start, ex.end) }); return done<P>({ ...kb, kind: "field-value", fieldPath: fp, valueX: ord.values[0], valueY: ord.values[1], tx_locus_ids: ord.tx_locus_ids, quotesDigest: D(ord.quotes), ...tail }); }
  return refuse("invalid-payload"); };
export function projectPayloadToKeyUnit<P extends ExtJudgePayload>(p: P, base: ExtKeyBase, registeredCardDigests: ReadonlySet<Digest>): KeyUnitResult<P> {
  try { return { ok: true, unit: projectImpl<P>(p, base, registeredCardDigests) }; } catch (e) { return { ok: false, code: e instanceof Refused && e.code !== "invalid-judge" ? e.code : "invalid-payload" }; } }
export function extJudgeKeyFromPayload(p: ExtJudgePayload, base: ExtKeyBase, registeredCardDigests: ReadonlySet<Digest>, judge: ExtJudgeIdentity): JudgeKeyResult {
  try { return { ok: true, key: extJudgeKey(projectImpl(p, base, registeredCardDigests), judgeOf(judge)) }; } catch (e) { return { ok: false, code: e instanceof Refused ? e.code : "invalid-judge" }; } }
