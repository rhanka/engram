// L13af (SPEC §2.5, §2.6, §3.3, §13.1): canonical ordering of the two symmetric extension operands.
// JCS bytes compared by UTF-16 code units — never locale collation — so reversing caller operands
// yields identical canonical payloads, locus pairs, quote pairs and judge keys.
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import type { FieldValue, Pair, TxLocusId } from "./judge-ext-types.js";
import type { FieldOperand, MaskedEvent, QuoteSpan } from "./judge-ext-payload-types.js";

export function compareCodeUnitStrings(left: string, right: string): number {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
}

export function compareFieldOperands(left: FieldOperand, right: FieldOperand): number {
  const byValue = compareCodeUnitStrings(canonicalBytes(left.value), canonicalBytes(right.value));
  if (byValue !== 0) {
    return byValue;
  }
  return compareCodeUnitStrings(canonicalBytes(left), canonicalBytes(right));
}

export function orderEventPair(itemX: MaskedEvent, itemY: MaskedEvent): Pair<MaskedEvent> {
  if (compareCodeUnitStrings(canonicalBytes(itemX), canonicalBytes(itemY)) <= 0) {
    return [itemX, itemY];
  }
  return [itemY, itemX];
}

export function orderFieldOperands(left: FieldOperand, right: FieldOperand): Pair<FieldOperand> {
  if (compareFieldOperands(left, right) <= 0) {
    return [left, right];
  }
  return [right, left];
}

export interface OrderedFieldOperands {
  readonly values: Pair<FieldValue>;
  readonly tx_locus_ids: Pair<TxLocusId>;
  readonly quotes: Pair<QuoteSpan>;
}

export function projectOrderedFieldOperands(left: FieldOperand, right: FieldOperand): OrderedFieldOperands {
  const [first, second] = orderFieldOperands(left, right);
  return {
    values: [first.value, second.value],
    tx_locus_ids: [first.tx_locus_id, second.tx_locus_id],
    quotes: [first.quote, second.quote],
  };
}
