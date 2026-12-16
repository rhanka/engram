// L13bb (SPEC §3.2, §5.5, §13.2): closed four-kind key-unit parsing. Each kind is rebuilt member
// by member with exact keys, digests, loci and codec-narrowed field values; nothing supplied is
// spread into the result. Inputs are snapshotted once via own data descriptors (rejecting
// symbols, non-enumerables, accessors and decorated/subclassed/sparse arrays) and the whole
// parse is fail-closed: revoked proxies and throwing getters/types become a constant refusal.
// Field order refuses only ascertainable violations: JCS(valueX) greater than JCS(valueY).
// Equal values tie-break on quotes held only as quotesDigest, and event-pair item order on
// digested items, so neither loci order nor equal values is refused here.
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import { isDigest } from "../ontology-guardian/types.js";
import { compareCodeUnitStrings } from "./judge-ext-order.js";
import { parseFieldValueForPath, type FieldCodec } from "./judge-ext-value.js";
import { isTxLocusId, type AbsenceScope, type Digest, type ExtKeyUnit, type Pair, type TxLocusId } from "./judge-ext-types.js";
export type ExtKeyUnitResult =
  | { readonly ok: true; readonly unit: ExtKeyUnit }
  | { readonly ok: false; readonly reason: string };
const CLASS_KEYS: readonly string[] = ["sourceSha256", "cardDigest", "kind", "tx_locus_id", "eventType", "itemDigest", "excerptDigest", "cardExcerptDigest"];
const PAIR_KEYS: readonly string[] = ["sourceSha256", "cardDigest", "kind", "tx_locus_ids", "itemsDigest", "excerptDigest", "cardExcerptDigest"];
const FIELD_KEYS: readonly string[] = ["sourceSha256", "cardDigest", "kind", "fieldPath", "valueX", "valueY",
  "tx_locus_ids", "quotesDigest", "excerptDigest", "cardExcerptDigest"];
const ABSENCE_KEYS: readonly string[] = ["sourceSha256", "cardDigest", "kind", "token", "scope", "regionDigest"];
const CODEC_KEYS: readonly string[] = ["currencies", "roundLabels"];
const AMOUNT_KEYS: readonly string[] = ["value", "currency"];
const fail = (reason: string): ExtKeyUnitResult => ({ ok: false, reason: `eval-judge-ext-unit: ${reason}` });
const ok = (unit: ExtKeyUnit): ExtKeyUnitResult => ({ ok: true, unit: Object.freeze(unit) });
const trimmed = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0 && value === value.trim();
const exactKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean =>
  Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
const snapshot = (value: unknown): Record<string, unknown> | undefined => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) { return undefined; }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) { return undefined; }
  const descriptors = Object.getOwnPropertyDescriptors(value);
  const keys = Reflect.ownKeys(descriptors);
  const out: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const key of keys) {
    if (typeof key !== "string") { return undefined; }
    const descriptor = descriptors[key];
    if (!descriptor || descriptor.enumerable !== true || !("value" in descriptor)) { return undefined; }
    out[key] = descriptor.value;
  }
  return out;
};
const cleanCodec = (value: unknown): FieldCodec | undefined => {
  const codec = snapshot(value);
  if (!codec || !exactKeys(codec, CODEC_KEYS)) { return undefined; }
  const currencies: unknown = codec.currencies;
  const roundLabels: unknown = codec.roundLabels;
  if (!(currencies instanceof Set) || !(roundLabels instanceof Set)) { return undefined; }
  return { currencies, roundLabels } as FieldCodec;
};
const cleanFieldValue = (value: unknown): unknown => {
  if (typeof value !== "object" || value === null) { return value; }
  const amount = snapshot(value);
  if (!amount || !exactKeys(amount, AMOUNT_KEYS)) { return undefined; }
  return amount;
};
const asDigest = (value: unknown): Digest | undefined => (isDigest(value) ? value : undefined);
const asText = (value: unknown): string | undefined => (trimmed(value) ? value : undefined);
const asLocus = (value: unknown): TxLocusId | undefined => (isTxLocusId(value) ? value : undefined);
const asPair = (value: unknown): Pair<TxLocusId> | undefined => {
  if (!Array.isArray(value)) { return undefined; }
  if (Object.getPrototypeOf(value) !== Array.prototype) { return undefined; }
  const descriptors = Object.getOwnPropertyDescriptors(value) as Record<string, PropertyDescriptor | undefined>;
  const keys = Reflect.ownKeys(descriptors);
  if (keys.length !== 3 || !keys.includes("0") || !keys.includes("1") || !keys.includes("length")) { return undefined; }
  const first = descriptors["0"];
  const second = descriptors["1"];
  const length: PropertyDescriptor | undefined = descriptors["length"];
  if (!first || !second || !length || !("value" in first) || !("value" in second) || !("value" in length)) { return undefined; }
  if (first.enumerable !== true || second.enumerable !== true || length.value !== 2) { return undefined; }
  const firstValue: unknown = first.value;
  const secondValue: unknown = second.value;
  if (!isTxLocusId(firstValue) || !isTxLocusId(secondValue)) { return undefined; }
  return Object.freeze([firstValue, secondValue]) as Pair<TxLocusId>;
};
const parseUnit = (value: unknown, codec: FieldCodec): ExtKeyUnitResult => {
  const unit = snapshot(value);
  if (!unit) { return fail("unit must be a plain object"); }
  const clean = cleanCodec(codec);
  if (!clean) { return fail("registered field codec {currencies, roundLabels} is required"); }
  const sourceSha256 = asDigest(unit.sourceSha256);
  const cardDigest = asDigest(unit.cardDigest);
  if (!sourceSha256 || !cardDigest) { return fail("sourceSha256 and cardDigest must be 64 lowercase hex digits"); }
  const kind: unknown = unit.kind;
  if (kind === "class") {
    if (!exactKeys(unit, CLASS_KEYS)) { return fail("class unit must have exactly the closed class members"); }
    const txLocusId = asLocus(unit.tx_locus_id);
    const eventType = asText(unit.eventType);
    const itemDigest = asDigest(unit.itemDigest);
    const excerptDigest = asDigest(unit.excerptDigest);
    const cardExcerptDigest = asDigest(unit.cardExcerptDigest);
    if (!txLocusId || !eventType || !itemDigest || !excerptDigest || !cardExcerptDigest) { return fail("class unit members are malformed"); }
    return ok({ sourceSha256, cardDigest, kind: "class", tx_locus_id: txLocusId, eventType, itemDigest, excerptDigest, cardExcerptDigest });
  }
  if (kind === "event-pair") {
    if (!exactKeys(unit, PAIR_KEYS)) { return fail("event-pair unit must have exactly the closed members"); }
    const txLocusIds = asPair(unit.tx_locus_ids);
    const itemsDigest = asDigest(unit.itemsDigest);
    const excerptDigest = asDigest(unit.excerptDigest);
    const cardExcerptDigest = asDigest(unit.cardExcerptDigest);
    if (!txLocusIds || !itemsDigest || !excerptDigest || !cardExcerptDigest) { return fail("event-pair unit members are malformed"); }
    return ok({ sourceSha256, cardDigest, kind: "event-pair", tx_locus_ids: txLocusIds, itemsDigest, excerptDigest, cardExcerptDigest });
  }
  if (kind === "field-value") {
    if (!exactKeys(unit, FIELD_KEYS)) { return fail("field-value unit must have exactly the closed members"); }
    const fieldPath = asText(unit.fieldPath);
    const txLocusIds = asPair(unit.tx_locus_ids);
    const quotesDigest = asDigest(unit.quotesDigest);
    const excerptDigest = asDigest(unit.excerptDigest);
    const cardExcerptDigest = asDigest(unit.cardExcerptDigest);
    if (!fieldPath || !txLocusIds || !quotesDigest || !excerptDigest || !cardExcerptDigest) { return fail("field-value unit members are malformed"); }
    const valueX = parseFieldValueForPath(fieldPath, cleanFieldValue(unit.valueX), clean);
    if (!valueX.ok) { return valueX; }
    const valueY = parseFieldValueForPath(fieldPath, cleanFieldValue(unit.valueY), clean);
    if (!valueY.ok) { return valueY; }
    if (compareCodeUnitStrings(canonicalBytes(valueX.value), canonicalBytes(valueY.value)) > 0) { return fail("field values violate JCS order"); }
    return ok({ sourceSha256, cardDigest, kind: "field-value", fieldPath, valueX: valueX.value,
      valueY: valueY.value, tx_locus_ids: txLocusIds, quotesDigest, excerptDigest, cardExcerptDigest });
  }
  if (kind === "absence") {
    if (!exactKeys(unit, ABSENCE_KEYS)) { return fail("absence unit must have exactly the closed members"); }
    const token = asText(unit.token);
    const scopeValue: unknown = unit.scope;
    const scope: AbsenceScope | undefined = scopeValue === "whole-source" ? "whole-source"
      : scopeValue === "verified-region" ? "verified-region" : undefined;
    const regionDigest = asDigest(unit.regionDigest);
    if (!token || !scope || !regionDigest) { return fail("absence unit members are malformed"); }
    return ok({ sourceSha256, cardDigest, kind: "absence", token, scope, regionDigest });
  }
  return fail("unit kind must be class, event-pair, field-value or absence");
};
export function parseExtKeyUnit(value: unknown, codec: FieldCodec): ExtKeyUnitResult {
  try {
    return parseUnit(value, codec);
  } catch {
    return fail("unit is malformed");
  }
}
