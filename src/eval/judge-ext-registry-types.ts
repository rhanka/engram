// L13ad (SPEC §7): deterministic unresolved registry rows, code inventory and kind compatibility; JSONL parsing is L17.
// The row gate takes unknown: a plain object with a per-kind closed key set of own data members is checked before any
// member read, then every field's primitive type and array shape, then the §7.3/§7.4 invariants — loci sorted and
// duplicate-free, endpoint pairs distinct and code-unit sorted, class endpoints singular, relatedClassUnitIds
// required and non-empty iff ENDPOINT_UNRESOLVED, fieldPath present on field-value rows. It never throws.
import { isDigest } from "../ontology-guardian/types.js";
import { isTxLocusId, type Digest, type FieldPath, type Pair, type TxLocusId } from "./judge-ext-types.js";
import { isTrimmed } from "./judge-text.js";

export const DETERMINISTIC_UNRESOLVED_SCHEMA = "engram.eval.deterministic-unresolved/v1" as const;
export type DeterministicUnresolvedSchema = typeof DETERMINISTIC_UNRESOLVED_SCHEMA;
export const DETERMINISTIC_UNRESOLVED_CODES = Object.freeze(["UNBOUND_NO_NUCLEUS", "AMBIGUOUS_MULTI_TX", "UNSPLIT_MULTI_TX",
  "SERIALIZATION_COLLISION", "AMBIGUOUS_SERIALIZATION", "ENDPOINT_UNRESOLVED"] as const);
export type DeterministicUnresolvedCode = (typeof DETERMINISTIC_UNRESOLVED_CODES)[number];
export type UnresolvedClassCode = "UNBOUND_NO_NUCLEUS" | "AMBIGUOUS_MULTI_TX" | "UNSPLIT_MULTI_TX" | "SERIALIZATION_COLLISION" |
  "AMBIGUOUS_SERIALIZATION";
export type UnresolvedEventPairCode = "AMBIGUOUS_MULTI_TX" | "UNSPLIT_MULTI_TX" | "SERIALIZATION_COLLISION" |
  "AMBIGUOUS_SERIALIZATION" | "ENDPOINT_UNRESOLVED";
export type UnresolvedFieldValueCode = "SERIALIZATION_COLLISION" | "AMBIGUOUS_SERIALIZATION";
export interface UnresolvedBase {
  readonly schema: DeterministicUnresolvedSchema;
  readonly cardDigest: Digest;
  readonly sourceSha256: Digest;
  readonly unitId: string;
  readonly code: DeterministicUnresolvedCode;
  readonly loci: readonly TxLocusId[];
}
export interface UnresolvedClass extends UnresolvedBase {
  readonly kind: "class";
  readonly code: UnresolvedClassCode;
  readonly endpointIds: readonly [string];
}
export interface UnresolvedEventPair extends UnresolvedBase {
  readonly kind: "event-pair";
  readonly code: UnresolvedEventPairCode;
  readonly endpointIds: Pair<string>;
  readonly relatedClassUnitIds?: readonly string[];
}
export interface UnresolvedFieldValue extends UnresolvedBase {
  readonly kind: "field-value";
  readonly code: UnresolvedFieldValueCode;
  readonly endpointIds: Pair<string>;
  readonly fieldPath: FieldPath;
}
export type DeterministicUnresolvedRow = UnresolvedClass | UnresolvedEventPair | UnresolvedFieldValue;
export type DeterministicUnresolvedKind = DeterministicUnresolvedRow["kind"];
export const UNRESOLVED_KINDS_BY_CODE = Object.freeze({
  UNBOUND_NO_NUCLEUS: Object.freeze(["class"]),
  AMBIGUOUS_MULTI_TX: Object.freeze(["class", "event-pair"]),
  UNSPLIT_MULTI_TX: Object.freeze(["class", "event-pair"]),
  SERIALIZATION_COLLISION: Object.freeze(["class", "event-pair", "field-value"]),
  AMBIGUOUS_SERIALIZATION: Object.freeze(["class", "event-pair", "field-value"]),
  ENDPOINT_UNRESOLVED: Object.freeze(["event-pair"]),
});
export function isDeterministicUnresolvedCode(value: unknown): value is DeterministicUnresolvedCode {
  return typeof value === "string" && (DETERMINISTIC_UNRESOLVED_CODES as readonly string[]).includes(value);
}
export function isDeterministicUnresolvedCodeForKind(code: unknown, kind: unknown): boolean {
  if (!isDeterministicUnresolvedCode(code) || typeof kind !== "string") {
    return false;
  }
  return (UNRESOLVED_KINDS_BY_CODE[code] as readonly string[]).includes(kind);
}
const BASE_KEYS = Object.freeze(["schema", "cardDigest", "sourceSha256", "unitId", "code", "loci", "kind", "endpointIds"]);
const ROW_KEYS: Readonly<Record<DeterministicUnresolvedKind, readonly string[]>> = Object.freeze({
  class: BASE_KEYS,
  "event-pair": Object.freeze([...BASE_KEYS, "relatedClassUnitIds"]),
  "field-value": Object.freeze([...BASE_KEYS, "fieldPath"]),
});
const REQUIRED_KEYS: Readonly<Record<DeterministicUnresolvedKind, readonly string[]>> = Object.freeze({
  class: BASE_KEYS,
  "event-pair": BASE_KEYS,
  "field-value": Object.freeze([...BASE_KEYS, "fieldPath"]),
});
const isPlainRow = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null &&
  !Array.isArray(value) && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const isKind = (value: unknown): value is DeterministicUnresolvedKind =>
  value === "class" || value === "event-pair" || value === "field-value";
const isText = isTrimmed; // §1.3: unit ids, endpoint ids and field paths are well-formed trimmed text
const isDataMember = (row: Record<string, unknown>, key: string | symbol): boolean => {
  const descriptor = Object.getOwnPropertyDescriptor(row, key);
  return descriptor !== undefined && "value" in descriptor && descriptor.enumerable === true;
};
const isDenseArray = (value: unknown): value is unknown[] => Array.isArray(value) &&
  Object.getPrototypeOf(value) === Array.prototype && Reflect.ownKeys(value).length === value.length + 1;
const ascending = (values: readonly string[]): boolean => values.every((value, index) => index === 0 || String(values[index - 1]) < value);
const isTextTuple = (value: unknown, size: number): value is readonly string[] => isDenseArray(value) && value.length === size &&
  value.every(isText) && ascending(value as unknown as readonly string[]);
const isSortedText = (value: unknown): value is readonly string[] => isDenseArray(value) && value.every(isText) &&
  ascending(value as unknown as readonly string[]);
const isLocusList = (value: unknown): value is readonly string[] => isDenseArray(value) && value.every(isTxLocusId) &&
  ascending(value as unknown as readonly string[]);
const closedRow = (row: Record<string, unknown>, kind: DeterministicUnresolvedKind): boolean => {
  const allowed = ROW_KEYS[kind];
  const required = REQUIRED_KEYS[kind];
  return Reflect.ownKeys(row).every((key) => typeof key === "string" && allowed.includes(key) && isDataMember(row, key)) &&
    required.every((key) => Object.hasOwn(row, key));
};
export function isCompatibleDeterministicUnresolvedRow(row: unknown): boolean {
  try {
    if (!isPlainRow(row) || !isKind(row.kind) || !closedRow(row, row.kind)) {
      return false;
    }
    const kind = row.kind;
    const { schema, cardDigest, sourceSha256, unitId, code, loci, endpointIds } = row;
    if (schema !== DETERMINISTIC_UNRESOLVED_SCHEMA || !isDigest(cardDigest) || !isDigest(sourceSha256)) {
      return false;
    }
    if (!isText(unitId) || !isDeterministicUnresolvedCodeForKind(code, kind) || !isLocusList(loci)) {
      return false;
    }
    if (kind === "field-value") {
      return isTextTuple(endpointIds, 2) && isText(row.fieldPath);
    }
    if (kind === "class") {
      return isTextTuple(endpointIds, 1) && (code !== "UNBOUND_NO_NUCLEUS" || loci.length === 0) &&
        (code !== "AMBIGUOUS_MULTI_TX" || loci.length >= 2);
    }
    const related: unknown = Object.hasOwn(row, "relatedClassUnitIds") ? row.relatedClassUnitIds : undefined;
    if (!isTextTuple(endpointIds, 2)) {
      return false;
    }
    return code === "ENDPOINT_UNRESOLVED" ? isSortedText(related) && related.length > 0 : related === undefined;
  } catch {
    return false;
  }
}
