// L13ag (SPEC §3, §13.1): closed extension key domain and exact hash preimage. Units are built
// member by member per kind, never spread from unchecked input; identity checks delegate to
// L13ae. Untrusted persisted units pass through L13b parsing before hashing.
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import { isDigest } from "../ontology-guardian/types.js";
import { parseExtJudgeIdentity } from "./judge-ext-identity.js";
import { isTxLocusId, type Digest, type ExtJudgeIdentity, type ExtKeyUnit, type FieldValue, type Pair, type TxLocusId } from "./judge-ext-types.js";
export const EXT_KEY_DOMAIN = "engram.eval.judge-key/v1.1";
const fail = (reason: string): never => { throw new Error(`eval-judge-ext-key: ${reason}`); };
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const trimmed = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0 && value === value.trim();
const digest = (value: unknown, name: string): Digest => (isDigest(value) ? value : fail(`${name} must be 64 lowercase hexadecimal digits`));
const text = (value: unknown, name: string): string => (trimmed(value) ? value : fail(`${name} must be a trimmed non-empty string`));
const locus = (value: unknown): TxLocusId => (isTxLocusId(value) ? value : fail("tx locus must match the C-index#T-index grammar"));
const pair = (value: unknown): Pair<TxLocusId> => (Array.isArray(value) && value.length === 2 && isTxLocusId(value[0]) && isTxLocusId(value[1])
  ? [value[0] as TxLocusId, value[1] as TxLocusId] : fail("tx_locus_ids must be a pair of valid transaction loci"));
const fieldValue = (value: unknown): FieldValue => {
  if (trimmed(value) || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) {
    return value as FieldValue;
  }
  if (isRecord(value) && Object.keys(value).length === 2 && Object.hasOwn(value, "value") && Object.hasOwn(value, "currency")) {
    if (Number.isSafeInteger(value.value) && (value.value as number) >= 0 && typeof value.currency === "string" && /^[A-Z]{3}$/.test(value.currency)) {
      return { value: value.value as number, currency: value.currency };
    }
  }
  return fail("field value must be a canonical string, finite number, boolean or closed amount");
};
const scope = (value: unknown): "whole-source" | "verified-region" => (value === "whole-source" || value === "verified-region"
  ? value : fail("scope must be whole-source or verified-region"));
const finish = (closed: ExtKeyUnit, judge: ExtJudgeIdentity): Digest => digestOfPreimage({ domain: EXT_KEY_DOMAIN, ...closed, judge });
export function extJudgeKey(unit: ExtKeyUnit, judge: ExtJudgeIdentity): Digest {
  const parsed = parseExtJudgeIdentity(judge);
  if (!parsed.ok) {
    return fail(parsed.reason);
  }
  if (!isRecord(unit)) {
    fail("unit must be an object");
  }
  const base = { sourceSha256: digest(unit.sourceSha256, "sourceSha256"), cardDigest: digest(unit.cardDigest, "cardDigest") };
  if (unit.kind === "class") {
    return finish({ ...base, kind: "class", tx_locus_id: locus(unit.tx_locus_id), eventType: text(unit.eventType, "eventType"),
      itemDigest: digest(unit.itemDigest, "itemDigest"), excerptDigest: digest(unit.excerptDigest, "excerptDigest"),
      cardExcerptDigest: digest(unit.cardExcerptDigest, "cardExcerptDigest") }, parsed.identity);
  }
  if (unit.kind === "event-pair") {
    return finish({ ...base, kind: "event-pair", tx_locus_ids: pair(unit.tx_locus_ids), itemsDigest: digest(unit.itemsDigest, "itemsDigest"),
      excerptDigest: digest(unit.excerptDigest, "excerptDigest"), cardExcerptDigest: digest(unit.cardExcerptDigest, "cardExcerptDigest") }, parsed.identity);
  }
  if (unit.kind === "field-value") {
    return finish({ ...base, kind: "field-value", fieldPath: text(unit.fieldPath, "fieldPath"), valueX: fieldValue(unit.valueX),
      valueY: fieldValue(unit.valueY), tx_locus_ids: pair(unit.tx_locus_ids), quotesDigest: digest(unit.quotesDigest, "quotesDigest"),
      excerptDigest: digest(unit.excerptDigest, "excerptDigest"), cardExcerptDigest: digest(unit.cardExcerptDigest, "cardExcerptDigest") }, parsed.identity);
  }
  if (unit.kind === "absence") {
    return finish({ ...base, kind: "absence", token: text(unit.token, "token"), scope: scope(unit.scope),
      regionDigest: digest(unit.regionDigest, "regionDigest") }, parsed.identity);
  }
  return fail("unit kind must be class, event-pair, field-value or absence");
}
