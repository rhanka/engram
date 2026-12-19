// L16a1 (EM-J5b, SPEC_EVAL_JUDGE_EXT_V1_1.r3 §§1-3, §7, §11): closed refusal type and
// accessor/proxy-free validation primitives for the J-EQUIV event-pair adapter.
import { isProxy, isSet } from "node:util/types";
import { LinkedRefusal, type RefusalCode } from "../retrieval/linked/refusal.js";
import type { MaskedAnchors, MaskedEvent, QuoteSpan, SourceExcerpt } from "./judge-ext-payload-types.js";
import { isCompatibleDeterministicUnresolvedRow, type DeterministicUnresolvedRow } from "./judge-ext-registry-types.js";
import { isTxLocusId, type Digest } from "./judge-ext-types.js";

export const JUDGE_EQUIV_REFUSAL_CODES = Object.freeze([
  "INVALID_JUDGE_EXT_SCHEMA", "INVALID_JUDGE_EXT_IDENTITY", "INVALID_JUDGE_EXT_UNIT", "INVALID_JUDGE_EXT_VERDICT",
  "INVALID_JUDGE_EXT_DIGEST", "INVALID_DETERMINISTIC_UNRESOLVED", "JUDGE_EXT_REGISTERED_INPUT_MISMATCH",
] as const);

export type JudgeEquivRefusalCode = (typeof JUDGE_EQUIV_REFUSAL_CODES)[number];

export interface JudgeEquivRefusalDetail {
  readonly conflicts?: readonly string[];
  readonly missing?: readonly string[];
  readonly subCause?: "malformed_output";
}

export class JudgeEquivRefusal extends LinkedRefusal {
  readonly ok = false as const;
  readonly reason: JudgeEquivRefusalCode;
  readonly conflicts: readonly string[];
  readonly missing: readonly string[];
  readonly subCause?: "malformed_output";

  constructor(reason: JudgeEquivRefusalCode, detail: JudgeEquivRefusalDetail = {}, code: RefusalCode = "invalid_input") {
    super(code);
    this.reason = reason;
    this.conflicts = Object.freeze([...(detail.conflicts ?? [])]);
    this.missing = Object.freeze([...(detail.missing ?? [])]);
    if (detail.subCause !== undefined) {
      this.subCause = detail.subCause;
    }
  }
}

export const ANCHOR_KEYS = ["buyer_norm", "raised_amount_eur", "round_norm", "event_month_iso", "target_norm"] as const;
const EVENT_KEYS = ["tx_locus_id", "eventType", "mentionRole", "entity", "anchors", "evidence"] as const;
const TEXT_ANCHORS = ["buyer_norm", "round_norm", "target_norm"] as const;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

const strIsWellFormed = (String.prototype as unknown as { isWellFormed(this: string): boolean }).isWellFormed;
export const isWellFormed = (v: unknown): v is string => typeof v === "string" && strIsWellFormed.call(v);
export const isNonBlank = (v: unknown): v is string => isWellFormed(v) && v.trim().length > 0;
export const isTrimmed = (v: unknown): v is string => isNonBlank(v) && v === v.trim();
const isNat = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

export function fail(reason: JudgeEquivRefusalCode, detail: JudgeEquivRefusalDetail = {}, code: RefusalCode = "invalid_input"): never {
  throw new JudgeEquivRefusal(reason, detail, code);
}

export function snapRecord(
  value: unknown, req: readonly string[], opt: readonly string[], reason: JudgeEquivRefusalCode, extra: JudgeEquivRefusalDetail = {},
): Record<string, unknown> {
  if (typeof value !== "object" || value === null || isProxy(value)) { fail(reason, extra); }
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) { fail(reason, extra); }
  const allow = new Set([...req, ...opt]);
  const out: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  const conflicts: string[] = [];
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string") { fail(reason, extra); }
    const desc = Object.getOwnPropertyDescriptor(value, key)!;
    if (!desc.enumerable || !("value" in desc)) { fail(reason, extra); }
    if (!allow.has(key)) { conflicts.push(key); } else { out[key] = desc.value; }
  }
  if (conflicts.length > 0) { fail(reason, { ...extra, conflicts }); }
  const missing = req.filter((k) => !Object.hasOwn(out, k));
  if (missing.length > 0) { fail(reason, { ...extra, missing }); }
  return out;
}

export function snapArray(value: unknown, reason: JudgeEquivRefusalCode): readonly unknown[] {
  if (!Array.isArray(value) || isProxy(value) || Object.getPrototypeOf(value) !== Array.prototype) { fail(reason); }
  if (Reflect.ownKeys(value).length !== value.length + 1) { fail(reason); }
  const out: unknown[] = [];
  for (let i = 0; i < value.length; i += 1) {
    const desc = Object.getOwnPropertyDescriptor(value, String(i));
    if (!desc || !desc.enumerable || !("value" in desc)) { fail(reason); }
    out.push(desc.value);
  }
  return out;
}

export function snapSet(value: unknown, validItem: (v: unknown) => v is string, reason: JudgeEquivRefusalCode): ReadonlySet<string> {
  if (!isSet(value) || Object.getPrototypeOf(value) !== Set.prototype || Reflect.ownKeys(value).length !== 0) { fail(reason); }
  const out = new Set<string>();
  for (const item of Set.prototype.values.call(value) as Iterable<unknown>) {
    if (!validItem(item)) { fail(reason); }
    out.add(item);
  }
  return out;
}

type SpanOf<K extends "text" | "quote"> = { readonly start: number; readonly end: number } & Record<K, string>;

export function checkSpan<K extends "text" | "quote">(raw: unknown, key: K, parentText: string, parentStart: number): SpanOf<K> {
  const rec = snapRecord(raw, ["start", "end", key], [], "INVALID_JUDGE_EXT_UNIT");
  const start = rec.start;
  const end = rec.end;
  const text = rec[key];
  if (!isNat(start) || !isNat(end) || start >= end) { fail("INVALID_JUDGE_EXT_UNIT"); }
  if (start < parentStart || end > parentStart + parentText.length) { fail("INVALID_JUDGE_EXT_UNIT"); }
  const slice = parentText.slice(start - parentStart, end - parentStart);
  if (text !== slice || !isWellFormed(slice)) { fail("INVALID_JUDGE_EXT_UNIT"); }
  return Object.freeze({ start, end, [key]: slice } as SpanOf<K>);
}

function checkAnchors(raw: unknown, roundLabels: ReadonlySet<string> | undefined): MaskedAnchors {
  const rec = snapRecord(raw, [], ANCHOR_KEYS, "INVALID_JUDGE_EXT_UNIT");
  const out: Record<string, string | number> = {};
  for (const k of TEXT_ANCHORS) {
    if (!Object.hasOwn(rec, k)) { continue; }
    const v = rec[k];
    if (!isTrimmed(v)) { fail("INVALID_JUDGE_EXT_UNIT"); }
    if (k === "round_norm" && roundLabels !== undefined && !roundLabels.has(v)) { fail("INVALID_JUDGE_EXT_UNIT"); }
    out[k] = v;
  }
  if (Object.hasOwn(rec, "raised_amount_eur")) {
    const v = rec.raised_amount_eur;
    if (!Number.isFinite(v) || (v as number) < 0 || Object.is(v, -0)) { fail("INVALID_JUDGE_EXT_UNIT"); }
    out.raised_amount_eur = v as number;
  }
  if (Object.hasOwn(rec, "event_month_iso")) {
    const v = rec.event_month_iso;
    if (typeof v !== "string" || !MONTH_RE.test(v)) { fail("INVALID_JUDGE_EXT_UNIT"); }
    out.event_month_iso = v;
  }
  return Object.freeze(out) as MaskedAnchors;
}

export function checkEvent(raw: unknown, ex: SourceExcerpt, roundLabels: ReadonlySet<string> | undefined): MaskedEvent {
  const rec = snapRecord(raw, EVENT_KEYS, [], "INVALID_JUDGE_EXT_UNIT");
  if (!isTxLocusId(rec.tx_locus_id)) { fail("INVALID_JUDGE_EXT_UNIT"); }
  if (!isTrimmed(rec.eventType) || !isTrimmed(rec.mentionRole) || !isTrimmed(rec.entity)) { fail("INVALID_JUDGE_EXT_UNIT"); }
  const anchors = checkAnchors(rec.anchors, roundLabels);
  const rawEv = snapArray(rec.evidence, "INVALID_JUDGE_EXT_UNIT");
  if (rawEv.length === 0) { fail("INVALID_JUDGE_EXT_UNIT"); }
  const ev = rawEv.map((item) => checkSpan(item, "quote", ex.text, ex.start) as QuoteSpan);
  // Exact-slice binding makes equal (start, end) imply equal quote, matching §2.2 (start, end, quote) order.
  for (let i = 1; i < ev.length; i += 1) {
    const prev = ev[i - 1]!;
    const cur = ev[i]!;
    if (prev.start > cur.start || (prev.start === cur.start && prev.end >= cur.end)) { fail("INVALID_JUDGE_EXT_UNIT"); }
  }
  return Object.freeze({ tx_locus_id: rec.tx_locus_id, eventType: rec.eventType, mentionRole: rec.mentionRole,
    entity: rec.entity, anchors, evidence: Object.freeze(ev) });
}

export function indexUnresolved(rawRows: unknown, cardDigest: Digest): ReadonlyMap<string, DeterministicUnresolvedRow> {
  const rows = snapArray(rawRows, "INVALID_DETERMINISTIC_UNRESOLVED");
  const byId = new Map<string, DeterministicUnresolvedRow>();
  for (const raw of rows) {
    if (!isCompatibleDeterministicUnresolvedRow(raw)) { fail("INVALID_DETERMINISTIC_UNRESOLVED"); }
    const row = raw as DeterministicUnresolvedRow;
    const texts = [row.unitId, ...row.endpointIds, ...(row.kind === "event-pair" ? row.relatedClassUnitIds ?? [] : []),
      ...(row.kind === "field-value" ? [row.fieldPath] : [])];
    if (!texts.every(isWellFormed)) { fail("INVALID_DETERMINISTIC_UNRESOLVED"); }
    if (row.cardDigest !== cardDigest || byId.has(row.unitId)) { fail("INVALID_DETERMINISTIC_UNRESOLVED", { conflicts: [row.unitId] }); }
    byId.set(row.unitId, row);
  }
  return byId;
}
