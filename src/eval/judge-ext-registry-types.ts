// L13ad (SPEC §7): deterministic unresolved registry rows, code inventory and kind compatibility; JSONL parsing is L17.
import type { Digest, FieldPath, Pair, TxLocusId } from "./judge-ext-types.js";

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
export function isCompatibleDeterministicUnresolvedRow(row: DeterministicUnresolvedRow): boolean {
  if (!isDeterministicUnresolvedCodeForKind(row.code, row.kind)) {
    return false;
  }
  if (row.code === "UNBOUND_NO_NUCLEUS" && row.loci.length !== 0) {
    return false;
  }
  if (row.kind === "class" && row.code === "AMBIGUOUS_MULTI_TX" && row.loci.length < 2) {
    return false;
  }
  if (row.kind === "event-pair" && row.code === "ENDPOINT_UNRESOLVED" && (row.relatedClassUnitIds === undefined || row.relatedClassUnitIds.length === 0)) {
    return false;
  }
  if (row.kind === "event-pair" && row.code !== "ENDPOINT_UNRESOLVED" && row.relatedClassUnitIds !== undefined) {
    return false;
  }
  return true;
}
