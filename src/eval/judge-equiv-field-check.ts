/// <reference lib="es2024.string" />
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import { checkSpan, fail, isTrimmed, JudgeEquivRefusal, snapArray, snapRecord, snapSet } from "./judge-equiv-closed.js";
import { parseFieldValueForPath, type FieldCodec } from "./judge-ext-value.js";
import { isTxLocusId, type FieldValue } from "./judge-ext-types.js";
import type { FieldOperand, QuoteSpan, SourceExcerpt } from "./judge-ext-payload-types.js";

const UNIT = "INVALID_JUDGE_EXT_UNIT" as const;
const PATHS = new Set(["buyer", "raised_amount", "valuation_amount", "round", "event_month", "investors[]"]);
export const isFieldText = (value: unknown): value is string => isTrimmed(value) && value.isWellFormed();

export type FieldCheckStatus = "satisfied" | "missing" | "needs_judge";

/** Frozen source with registered D0 clauses and the registered codec's exact-quote parse results. */
export interface FieldBindings {
  readonly source: string;
  readonly codec: FieldCodec;
  readonly loci: readonly {
    readonly tx_locus_id: string;
    readonly clauses: readonly SourceExcerpt[];
    readonly parsedQuotes: readonly { readonly fieldPath: string; readonly quote: QuoteSpan; readonly value: FieldValue }[];
  }[];
}

type LocusBinding = { readonly clauses: readonly SourceExcerpt[]; readonly values: ReadonlyMap<string, FieldValue> };
export type FieldContext = { readonly source: string; readonly codec: FieldCodec; readonly loci: ReadonlyMap<string, LocusBinding> };

export function closedFieldResult<T>(run: () => T): T | JudgeEquivRefusal {
  try {
    return run();
  } catch (error) {
    return error instanceof JudgeEquivRefusal ? error : new JudgeEquivRefusal("INVALID_JUDGE_EXT_SCHEMA");
  }
}

export function fieldDigest<T>(run: () => T): T {
  try {
    return run();
  } catch {
    return fail("INVALID_JUDGE_EXT_DIGEST", {}, "integrity_failure");
  }
}

export function fieldPathOf(value: unknown): string {
  if (!PATHS.has(value as string)) { fail(UNIT); }
  return value as string;
}

function checkValue(path: string, raw: unknown, codec: FieldCodec): FieldValue {
  const data = typeof raw === "object" ? snapRecord(raw, ["value", "currency"], [], UNIT) : raw;
  const parsed = parseFieldValueForPath(path, data, codec);
  if (!parsed.ok) { fail(UNIT); }
  const { value } = parsed;
  if (typeof value === "string" && !value.isWellFormed()) { fail(UNIT); }
  if (typeof value === "object" && Object.is(value.value, -0)) { fail(UNIT); }
  return value;
}

export function fieldSpan<K extends "text" | "quote">(raw: unknown, key: K, text: string, offset: number) {
  const span = checkSpan(raw, key, text, offset);
  if (!span[key].isWellFormed() || Object.is(span.start, -0)) { fail(UNIT); }
  return span;
}

const quoteKey = (path: string, quote: QuoteSpan): string => `${path}:${quote.start}:${quote.end}`;
const within = (span: { start: number; end: number }, clause: SourceExcerpt): boolean =>
  clause.start <= span.start && span.end <= clause.end;

export function readFieldBindings(raw: unknown): FieldContext {
  const data = snapRecord(raw, ["source", "codec", "loci"], [], UNIT);
  const source = data.source;
  if (typeof source !== "string" || source.length === 0 || !source.isWellFormed()) { fail(UNIT); }
  const inventories = snapRecord(data.codec, ["currencies", "roundLabels"], [], UNIT);
  const codec = {
    currencies: new Set(snapSet(inventories.currencies, isFieldText, UNIT)),
    roundLabels: new Set(snapSet(inventories.roundLabels, isFieldText, UNIT)),
  };
  const loci = new Map<string, LocusBinding>();
  for (const rawLocus of snapArray(data.loci, UNIT)) {
    const row = snapRecord(rawLocus, ["tx_locus_id", "clauses", "parsedQuotes"], [], UNIT);
    const { tx_locus_id } = row;
    if (!isTxLocusId(tx_locus_id)) { fail(UNIT); }
    if (loci.has(tx_locus_id)) { fail(UNIT, { conflicts: [tx_locus_id] }); }
    const clauses = snapArray(row.clauses, UNIT).map((span) => fieldSpan(span, "text", source, 0));
    if (clauses.length === 0) { fail(UNIT); }
    const values = new Map<string, FieldValue>();
    for (const rawQuote of snapArray(row.parsedQuotes, UNIT)) {
      const parsed = snapRecord(rawQuote, ["fieldPath", "quote", "value"], [], UNIT);
      const path = fieldPathOf(parsed.fieldPath);
      const quote = fieldSpan(parsed.quote, "quote", source, 0);
      if (!clauses.some((clause) => within(quote, clause))) { fail(UNIT); }
      const key = quoteKey(path, quote);
      if (values.has(key)) { fail(UNIT, { conflicts: [key] }); }
      values.set(key, checkValue(path, parsed.value, codec));
    }
    loci.set(tx_locus_id, { clauses, values });
  }
  return { source, codec, loci };
}

export function readFieldOperand(raw: unknown, path: string, ctx: FieldContext, excerpt: SourceExcerpt): FieldOperand {
  const { value, tx_locus_id, quote } = snapRecord(raw, ["value", "tx_locus_id", "quote"], [], UNIT);
  if (!isTxLocusId(tx_locus_id)) { fail(UNIT); }
  return Object.freeze({
    value: checkValue(path, value, ctx.codec), tx_locus_id, quote: fieldSpan(quote, "quote", excerpt.text, excerpt.start),
  });
}

export function readFieldCandidate(pair: Record<string, unknown>, fieldPath: string, ctx: FieldContext) {
  const ex = fieldSpan(pair.sourceExcerpt, "text", ctx.source, 0);
  const { cardExcerpt } = pair;
  if (typeof cardExcerpt !== "string" || cardExcerpt.trim().length === 0 || !cardExcerpt.isWellFormed()) { fail(UNIT); }
  const ref = Object.hasOwn(pair, "ref") ? readFieldOperand(pair.ref, fieldPath, ctx, ex) : undefined;
  const pred = Object.hasOwn(pair, "pred") ? readFieldOperand(pair.pred, fieldPath, ctx, ex) : undefined;
  return { ref, pred, ex, cardExcerpt };
}

export function routeField(path: string, ref: FieldOperand, pred: FieldOperand, ctx: FieldContext): FieldCheckStatus {
  const refBinding = ctx.loci.get(ref.tx_locus_id);
  const predBinding = ctx.loci.get(pred.tx_locus_id);
  if (!refBinding || !predBinding) { return "missing"; }
  if (ref.tx_locus_id !== pred.tx_locus_id) { return "needs_judge"; }
  // The reference value is source-attested. Prediction evidence was indexed only within bound clauses.
  const parsed = predBinding.values.get(quoteKey(path, pred.quote));
  if (parsed === undefined) { return "needs_judge"; }
  return fieldDigest(() => {
    const predicted = canonicalBytes(pred.value);
    return canonicalBytes(parsed) === predicted && canonicalBytes(ref.value) === predicted ? "satisfied" : "needs_judge";
  });
}

export function deterministicFieldCheck(fieldPath: unknown, ref: unknown, pred: unknown, bindings: unknown): FieldCheckStatus | JudgeEquivRefusal {
  return closedFieldResult(() => {
    const path = fieldPathOf(fieldPath);
    const ctx = readFieldBindings(bindings);
    const whole = { start: 0, end: ctx.source.length, text: ctx.source };
    const refOperand = ref === undefined ? undefined : readFieldOperand(ref, path, ctx, whole);
    const predOperand = pred === undefined ? undefined : readFieldOperand(pred, path, ctx, whole);
    return refOperand && predOperand ? routeField(path, refOperand, predOperand, ctx) : "missing";
  });
}

export function requireVisibleClause(operand: FieldOperand, ctx: FieldContext, excerpt: SourceExcerpt): void {
  const { clauses } = ctx.loci.get(operand.tx_locus_id)!;
  if (!clauses.every((clause) => within(clause, excerpt))) { fail(UNIT, { conflicts: [operand.tx_locus_id] }); }
}
