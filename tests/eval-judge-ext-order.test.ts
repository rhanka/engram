// L13af (SPEC §2.5, §2.6, §13.1): symmetric operand ordering — UTF-16 code units over JCS bytes,
// never locale collation; values, loci and quotes permute together.
import { expect, expectTypeOf, it } from "vitest";
import { canonicalBytes } from "../src/ontology-guardian/canonical.js";
import * as ext from "../src/eval/judge-ext-order.js";
import type { FieldValue, TxLocusId } from "../src/eval/judge-ext-types.js";
import type { FieldOperand, MaskedEvent, QuoteSpan } from "../src/eval/judge-ext-payload-types.js";

const span = (start: number, end: number, quote: string): QuoteSpan => ({ start, end, quote });

const event = (tx_locus_id: string, entity: string, quote: string): MaskedEvent => ({
  tx_locus_id, eventType: "acquisition", mentionRole: "target", entity, anchors: {}, evidence: [span(0, quote.length, quote)],
});

const operand = (value: FieldValue, tx_locus_id: string, quote: string): FieldOperand => ({ value, tx_locus_id, quote: span(0, quote.length, quote) });

it("event_pair_swap_invariant", () => {
  const zulu = event("C1#T2", "Zulu", "zul");
  const alpha = event("C0#T1", "alpha", "alp");
  const forward = ext.orderEventPair(zulu, alpha);
  const reversed = ext.orderEventPair(alpha, zulu);
  expect(forward[0]).toBe(zulu);
  expect(reversed[0]).toBe(zulu);
  expect(forward).toEqual(reversed);
  expect(canonicalBytes(forward[0]) < canonicalBytes(forward[1])).toBe(true);
  expect(ext.orderEventPair(alpha, alpha)).toEqual([alpha, alpha]);
  expectTypeOf(ext.orderEventPair).returns.toEqualTypeOf<readonly [MaskedEvent, MaskedEvent]>();
});

it("field_pair_swap_invariant", () => {
  const zeta = operand("zeta", "C0#T1", "zeta");
  const alpha = operand("alpha", "C1#T2", "alpha");
  const forward = ext.orderFieldOperands(zeta, alpha);
  expect(forward[0]).toBe(alpha);
  expect(forward[1]).toBe(zeta);
  expect(ext.orderFieldOperands(alpha, zeta)).toEqual(forward);
  expect(ext.compareFieldOperands(zeta, alpha)).toBeGreaterThan(0);
  expect(ext.compareFieldOperands(alpha, zeta)).toBeLessThan(0);
  expect(ext.compareFieldOperands(alpha, alpha)).toBe(0);
  expectTypeOf(ext.orderFieldOperands).returns.toEqualTypeOf<readonly [FieldOperand, FieldOperand]>();
});

it("field_equal_values_tiebreak", () => {
  const early = operand("same", "C2#T9", "qqqqqqqq");
  const late = operand("same", "C1#T1", "qqqqqqqqq");
  expect(canonicalBytes(early.value)).toEqual(canonicalBytes(late.value));
  expect(canonicalBytes(early)).not.toEqual(canonicalBytes(late));
  expect(ext.orderFieldOperands(late, early)[0]).toBe(early);
  expect(ext.orderFieldOperands(early, late)[0]).toBe(early);
  expect(ext.compareFieldOperands(early, late)).toBeLessThan(0);
});

it("field_side_association_preserved", () => {
  const alpha = operand("alpha", "C2#T9", "alpha");
  const zeta = operand("zeta", "C1#T1", "zeta");
  const projected = ext.projectOrderedFieldOperands(zeta, alpha);
  expect(projected).toEqual(ext.projectOrderedFieldOperands(alpha, zeta));
  expect(projected.values).toEqual(["alpha", "zeta"]);
  expect(projected.tx_locus_ids).toEqual(["C2#T9", "C1#T1"]);
  expect(projected.quotes.map((quote) => quote.quote)).toEqual(["alpha", "zeta"]);
  expect(projected.quotes[0]).toBe(alpha.quote);
  expect(projected.quotes[1]).toBe(zeta.quote);
  expectTypeOf(projected.values).toEqualTypeOf<readonly [FieldValue, FieldValue]>();
  expectTypeOf(projected.tx_locus_ids).toEqualTypeOf<readonly [TxLocusId, TxLocusId]>();
  expectTypeOf(projected.quotes).toEqualTypeOf<readonly [QuoteSpan, QuoteSpan]>();
  expectTypeOf(projected).toEqualTypeOf<ext.OrderedFieldOperands>();
});

it("event_pair_orders_by_locus_and_evidence", () => {
  const c0 = event("C0#T1", "same", "q");
  const c1 = event("C1#T1", "same", "q");
  const aaa = event("C0#T1", "same", "aaa");
  const bbb = event("C0#T1", "same", "bbb");
  expect(ext.orderEventPair(c1, c0)[0]).toBe(c0);
  expect(ext.orderEventPair(c0, c1)[0]).toBe(c0);
  expect(ext.orderEventPair(bbb, aaa)[0]).toBe(aaa);
  expect(ext.orderEventPair(aaa, bbb)[0]).toBe(aaa);
});

it("field_pair_jcs_order_amount_and_escape", () => {
  const nine = operand({ value: 9, currency: "EUR" }, "C0#T1", "nine");
  const ten = operand({ value: 10, currency: "EUR" }, "C1#T2", "ten");
  const lf = operand("\n", "C0#T1", "lf");
  const bang = operand("!", "C1#T2", "bang");
  expect(canonicalBytes("!") < canonicalBytes("\n")).toBe(true);
  expect(ext.orderFieldOperands(nine, ten)[0]).toBe(ten);
  expect(ext.orderFieldOperands(ten, nine)[0]).toBe(ten);
  expect(ext.orderFieldOperands(lf, bang)[0]).toBe(bang);
  expect(ext.orderFieldOperands(bang, lf)[0]).toBe(bang);
});

it("field_equal_values_tiebreak_locus_and_offsets", () => {
  const c2 = operand("same", "C2#T9", "same");
  const c1 = operand("same", "C1#T1", "same");
  const at10: FieldOperand = { value: "same", tx_locus_id: "C1#T1", quote: span(10, 20, "same") };
  const at9: FieldOperand = { value: "same", tx_locus_id: "C1#T1", quote: span(9, 20, "same") };
  expect(c2.quote).toEqual(c1.quote);
  expect(ext.orderFieldOperands(c2, c1)[0]).toBe(c1);
  expect(ext.orderFieldOperands(c1, c2)[0]).toBe(c1);
  expect(ext.orderFieldOperands(at9, at10)[0]).toBe(at10);
  expect(ext.orderFieldOperands(at10, at9)[0]).toBe(at10);
});

it("utf16_codeunit_order_both_paths", () => {
  const astral = "\u{10000}";
  const priv = "\uE000";
  const astralEvent = event("C0#T1", astral, "q");
  const privEvent = event("C0#T1", priv, "q");
  const astralOperand = operand(astral, "C0#T1", "q");
  const privOperand = operand(priv, "C0#T1", "q");
  expect(ext.orderEventPair(privEvent, astralEvent)[0]).toBe(astralEvent);
  expect(ext.orderEventPair(astralEvent, privEvent)[0]).toBe(astralEvent);
  expect(ext.orderFieldOperands(privOperand, astralOperand)[0]).toBe(astralOperand);
  expect(ext.orderFieldOperands(astralOperand, privOperand)[0]).toBe(astralOperand);
  expectTypeOf(ext.compareCodeUnitStrings).returns.toEqualTypeOf<number>();
});

it("canonical_order_insertion_order_independent", () => {
  const alpha = event("C0#T1", "alpha", "alp");
  const zuluReversed: MaskedEvent = {
    evidence: [{ quote: "zul", start: 0, end: 3 }], anchors: {}, entity: "zulu", mentionRole: "target", eventType: "acquisition", tx_locus_id: "C1#T2" };
  const revAmt: FieldOperand = { quote: { quote: "nine", start: 0, end: 4 }, tx_locus_id: "C0#T1", value: { currency: "EUR", value: 9 } };
  const other = operand("zzz", "C1#T2", "zzz");
  expect(ext.orderEventPair(zuluReversed, alpha)[0]).toBe(alpha);
  expect(canonicalBytes(ext.orderEventPair(zuluReversed, alpha))).toEqual(canonicalBytes(ext.orderEventPair(event("C1#T2", "zulu", "zul"), alpha)));
  expect(ext.projectOrderedFieldOperands(revAmt, other).values).toEqual(["zzz", { value: 9, currency: "EUR" }]);
  expect(canonicalBytes(ext.projectOrderedFieldOperands(revAmt, other))).toEqual(canonicalBytes(ext.projectOrderedFieldOperands(other, revAmt)));
});

it("r3_field_amount_insertion_order_independent", () => {
  const eur = operand({ value: 9, currency: "EUR" }, "C1#T2", "eur");
  const usd: FieldOperand = { quote: { quote: "usd", end: 3, start: 0 }, tx_locus_id: "C0#T1", value: { currency: "USD", value: 9 } };
  const eurFlip: FieldOperand = { quote: { quote: "eur", end: 3, start: 0 }, tx_locus_id: "C1#T2", value: { currency: "EUR", value: 9 } };
  const usdFlip = operand({ value: 9, currency: "USD" }, "C0#T1", "usd");
  expect(ext.orderFieldOperands(eur, usd)[0]).toBe(eur);
  expect(ext.orderFieldOperands(usd, eur)[0]).toBe(eur);
  const projected = ext.projectOrderedFieldOperands(eur, usd);
  expect(projected.tx_locus_ids).toEqual(["C1#T2", "C0#T1"]);
  expect(canonicalBytes(projected)).toBe(canonicalBytes(ext.projectOrderedFieldOperands(usd, eur)));
  expect(canonicalBytes(projected)).toBe(canonicalBytes(ext.projectOrderedFieldOperands(eurFlip, usdFlip)));
  expect(canonicalBytes(projected)).toBe(canonicalBytes(ext.projectOrderedFieldOperands(usdFlip, eurFlip)));
  const tieA = operand({ value: 9, currency: "EUR" }, "C1#T2", "aaa");
  const tieB: FieldOperand = { quote: { quote: "zzz", end: 3, start: 0 }, tx_locus_id: "C0#T1", value: { currency: "EUR", value: 9 } };
  const tieAFlip: FieldOperand = { quote: { quote: "aaa", end: 3, start: 0 }, tx_locus_id: "C1#T2", value: { currency: "EUR", value: 9 } };
  const tieBFlip = operand({ value: 9, currency: "EUR" }, "C0#T1", "zzz");
  expect(ext.projectOrderedFieldOperands(tieA, tieB).tx_locus_ids).toEqual(["C1#T2", "C0#T1"]);
  expect(canonicalBytes(ext.projectOrderedFieldOperands(tieA, tieB))).toBe(canonicalBytes(ext.projectOrderedFieldOperands(tieB, tieA)));
  expect(canonicalBytes(ext.projectOrderedFieldOperands(tieA, tieB))).toBe(canonicalBytes(ext.projectOrderedFieldOperands(tieBFlip, tieAFlip)));
  expectTypeOf(ext.compareFieldOperands).toEqualTypeOf<(left: FieldOperand, right: FieldOperand) => number>();
});
