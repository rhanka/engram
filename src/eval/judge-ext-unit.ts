// L13bb (SPEC §3.2, §5.5, §13.2): closed four-kind key-unit parsing. Each kind is rebuilt member
// by member with exact keys, digests, loci and codec-narrowed field values; nothing supplied is
// spread into the result. Field order refuses only ascertainable violations: JCS(valueX) greater
// than JCS(valueY). Equal values tie-break on quotes held only as quotesDigest, and event-pair
// item order on digested items, so neither loci order nor equal values is refused here.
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
const isPlain = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const trimmed = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0 && value === value.trim();
const exactKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean =>
  Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
const fail = (reason: string): ExtKeyUnitResult => ({ ok: false, reason: `eval-judge-ext-unit: ${reason}` });
const ok = (unit: ExtKeyUnit): ExtKeyUnitResult => ({ ok: true, unit: Object.freeze(unit) });
const asDigest = (value: unknown): Digest | undefined => (isDigest(value) ? value : undefined);
const asText = (value: unknown): string | undefined => (trimmed(value) ? value : undefined);
const asLocus = (value: unknown): TxLocusId | undefined => (isTxLocusId(value) ? value : undefined);
const asPair = (value: unknown): Pair<TxLocusId> | undefined =>
  Array.isArray(value) && value.length === 2 && isTxLocusId(value[0]) && isTxLocusId(value[1])
    ? (Object.freeze([value[0], value[1]]) as Pair<TxLocusId>) : undefined;
const isCodec = (value: unknown): value is FieldCodec =>
  isPlain(value) && exactKeys(value, CODEC_KEYS) && value.currencies instanceof Set && value.roundLabels instanceof Set;
export function parseExtKeyUnit(value: unknown, codec: FieldCodec): ExtKeyUnitResult {
  if (!isPlain(value)) { return fail("unit must be a plain object"); }
  if (!isCodec(codec)) { return fail("registered field codec {currencies, roundLabels} is required"); }
  const sourceSha256 = asDigest(value.sourceSha256);
  const cardDigest = asDigest(value.cardDigest);
  if (!sourceSha256 || !cardDigest) { return fail("sourceSha256 and cardDigest must be 64 lowercase hex digits"); }
  if (value.kind === "class") {
    if (!exactKeys(value, CLASS_KEYS)) { return fail("class unit must have exactly the closed class members"); }
    const txLocusId = asLocus(value.tx_locus_id);
    const eventType = asText(value.eventType);
    const itemDigest = asDigest(value.itemDigest);
    const excerptDigest = asDigest(value.excerptDigest);
    const cardExcerptDigest = asDigest(value.cardExcerptDigest);
    if (!txLocusId || !eventType || !itemDigest || !excerptDigest || !cardExcerptDigest) { return fail("class unit members are malformed"); }
    return ok({ sourceSha256, cardDigest, kind: "class", tx_locus_id: txLocusId, eventType, itemDigest, excerptDigest, cardExcerptDigest });
  }
  if (value.kind === "event-pair") {
    if (!exactKeys(value, PAIR_KEYS)) { return fail("event-pair unit must have exactly the closed members"); }
    const txLocusIds = asPair(value.tx_locus_ids);
    const itemsDigest = asDigest(value.itemsDigest);
    const excerptDigest = asDigest(value.excerptDigest);
    const cardExcerptDigest = asDigest(value.cardExcerptDigest);
    if (!txLocusIds || !itemsDigest || !excerptDigest || !cardExcerptDigest) { return fail("event-pair unit members are malformed"); }
    return ok({ sourceSha256, cardDigest, kind: "event-pair", tx_locus_ids: txLocusIds, itemsDigest, excerptDigest, cardExcerptDigest });
  }
  if (value.kind === "field-value") {
    if (!exactKeys(value, FIELD_KEYS)) { return fail("field-value unit must have exactly the closed members"); }
    const fieldPath = asText(value.fieldPath);
    const txLocusIds = asPair(value.tx_locus_ids);
    const quotesDigest = asDigest(value.quotesDigest);
    const excerptDigest = asDigest(value.excerptDigest);
    const cardExcerptDigest = asDigest(value.cardExcerptDigest);
    if (!fieldPath || !txLocusIds || !quotesDigest || !excerptDigest || !cardExcerptDigest) { return fail("field-value unit members are malformed"); }
    const valueX = parseFieldValueForPath(fieldPath, value.valueX, codec);
    if (!valueX.ok) { return valueX; }
    const valueY = parseFieldValueForPath(fieldPath, value.valueY, codec);
    if (!valueY.ok) { return valueY; }
    if (compareCodeUnitStrings(canonicalBytes(valueX.value), canonicalBytes(valueY.value)) > 0) { return fail("field values violate JCS order"); }
    return ok({ sourceSha256, cardDigest, kind: "field-value", fieldPath, valueX: valueX.value,
      valueY: valueY.value, tx_locus_ids: txLocusIds, quotesDigest, excerptDigest, cardExcerptDigest });
  }
  if (value.kind === "absence") {
    if (!exactKeys(value, ABSENCE_KEYS)) { return fail("absence unit must have exactly the closed members"); }
    const token = asText(value.token);
    const scope: AbsenceScope | undefined = value.scope === "whole-source" || value.scope === "verified-region" ? value.scope : undefined;
    const regionDigest = asDigest(value.regionDigest);
    if (!token || !scope || !regionDigest) { return fail("absence unit members are malformed"); }
    return ok({ sourceSha256, cardDigest, kind: "absence", token, scope, regionDigest });
  }
  return fail("unit kind must be class, event-pair, field-value or absence");
}
