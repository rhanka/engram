// L13af (SPEC §2.5, §2.6, §13.1): symmetric operand ordering — UTF-16 code units over JCS bytes,
// never locale collation; values, loci and quotes permute together.
import { expect, expectTypeOf, it } from "vitest";
import { canonicalBytes } from "../src/ontology-guardian/canonical.js";
import * as ext from "../src/eval/judge-ext-order.js";
import type { FieldValue } from "../src/eval/judge-ext-types.js";
import type { FieldOperand, MaskedEvent, QuoteSpan } from "../src/eval/judge-ext-payload-types.js";

const span = (start: number, end: number, quote: string): QuoteSpan => ({ start, end, quote });

const event = (tx_locus_id: string, entity: string, quote: string): MaskedEvent => ({
  tx_locus_id,
  eventType: "acquisition",
  mentionRole: "target",
  entity,
  anchors: {},
  evidence: [span(0, quote.length, quote)],
});

const operand = (value: string, tx_locus_id: string, quote: string): FieldOperand => ({
  value,
  tx_locus_id,
  quote: span(0, quote.length, quote),
});

it("event_pair_swap_invariant", () => {
  const zulu = event("C1#T2", "Zulu", "zul");
  const alpha = event("C0#T1", "alpha", "alp");
  const forward = ext.orderEventPair(zulu, alpha);
  const reversed = ext.orderEventPair(alpha, zulu);
  expect("alpha".localeCompare("Zulu")).toBe(-1);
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
});
