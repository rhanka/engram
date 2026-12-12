import type { Digest } from "../ontology-guardian/types.js";

export type { Digest };
export type TxLocusId = string;
export type FieldPath = string;
export type ClassId = string;
export type ExtJudgeType = "J-CLASS" | "J-EQUIV" | "J-ABSENCE";
export type ExtUnitKind = "class" | "event-pair" | "field-value" | "absence";
export type Quorum = "unanimous_2of2" | "majority_2of3";
export type Pair<T> = readonly [T, T];

export interface ExtJudgeIdentity {
  readonly model: string;
  readonly modelVersion?: string;
  readonly promptDigest: Digest;
  readonly rubricVersion: string;
}

export type PrimaryJudges = Pair<ExtJudgeIdentity>;

export interface AmountValue {
  readonly value: number;
  readonly currency: string;
}

export type FieldValue = string | number | boolean | AmountValue;
export type AbsenceScope = "whole-source" | "verified-region";

export interface ExtKeyBase {
  readonly sourceSha256: Digest;
  readonly cardDigest: Digest;
}

export interface ClassKeyUnit extends ExtKeyBase {
  readonly kind: "class";
  readonly tx_locus_id: TxLocusId;
  readonly eventType: ClassId;
  readonly itemDigest: Digest;
  readonly excerptDigest: Digest;
  readonly cardExcerptDigest: Digest;
}

export interface EventPairKeyUnit extends ExtKeyBase {
  readonly kind: "event-pair";
  readonly tx_locus_ids: Pair<TxLocusId>;
  readonly itemsDigest: Digest;
  readonly excerptDigest: Digest;
  readonly cardExcerptDigest: Digest;
}

export interface FieldValueKeyUnit extends ExtKeyBase {
  readonly kind: "field-value";
  readonly fieldPath: FieldPath;
  readonly valueX: FieldValue;
  readonly valueY: FieldValue;
  readonly tx_locus_ids: Pair<TxLocusId>;
  readonly quotesDigest: Digest;
  readonly excerptDigest: Digest;
  readonly cardExcerptDigest: Digest;
}

export interface AbsenceKeyUnit extends ExtKeyBase {
  readonly kind: "absence";
  readonly token: string;
  readonly scope: AbsenceScope;
  readonly regionDigest: Digest;
}

export type ExtKeyUnit = ClassKeyUnit | EventPairKeyUnit | FieldValueKeyUnit | AbsenceKeyUnit;

const locusPattern = /^C(0|[1-9][0-9]*)#T(0|[1-9][0-9]*)$/;

export function isTxLocusId(value: unknown): value is TxLocusId {
  if (typeof value !== "string") {
    return false;
  }
  const match = locusPattern.exec(value);
  if (match === null) {
    return false;
  }
  return Number.isSafeInteger(Number(match[1])) && Number.isSafeInteger(Number(match[2]));
}
