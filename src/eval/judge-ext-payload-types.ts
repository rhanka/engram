// L13ab (SPEC_EVAL_JUDGE_EXT_V1_1.r3 §2.2-§2.8): the four canonical single-unit judge payload shapes
// and the evidence primitives they are built from. Declarations only — masking, operand ordering and
// closed parsing belong to later lots; the one runtime export is the closed discriminator list.
import type { AbsenceScope, ClassId, ExtUnitKind, FieldPath, FieldValue, Pair, TxLocusId } from "./judge-ext-types.js";

export interface QuoteSpan {
  readonly start: number;
  readonly end: number;
  readonly quote: string;
}

export interface SourceExcerpt {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

export interface MaskedAnchors {
  readonly buyer_norm?: string;
  readonly raised_amount_eur?: number;
  readonly round_norm?: string;
  readonly event_month_iso?: string;
  readonly target_norm?: string;
}

export interface MaskedEvent {
  readonly tx_locus_id: TxLocusId;
  readonly eventType: ClassId;
  readonly mentionRole: string;
  readonly entity: string;
  readonly anchors: MaskedAnchors;
  readonly evidence: readonly QuoteSpan[];
}

export interface ClassPayload {
  readonly kind: "class";
  readonly item: MaskedEvent;
  readonly sourceExcerpt: SourceExcerpt;
  readonly cardExcerpt: string;
}

export interface EventPairPayload {
  readonly kind: "event-pair";
  readonly itemX: MaskedEvent;
  readonly itemY: MaskedEvent;
  readonly sourceExcerpt: SourceExcerpt;
  readonly cardExcerpt: string;
}

export interface FieldValuePayload {
  readonly kind: "field-value";
  readonly fieldPath: FieldPath;
  readonly valueX: FieldValue;
  readonly valueY: FieldValue;
  readonly tx_locus_ids: Pair<TxLocusId>;
  readonly quotes: Pair<QuoteSpan>;
  readonly sourceExcerpt: SourceExcerpt;
  readonly cardExcerpt: string;
}

export interface AbsencePayload {
  readonly kind: "absence";
  readonly token: string;
  readonly scope: AbsenceScope;
  readonly checkedRegion: SourceExcerpt;
}

export interface FieldOperand {
  readonly value: FieldValue;
  readonly tx_locus_id: TxLocusId;
  readonly quote: QuoteSpan;
}

export type ExtJudgePayload = ClassPayload | EventPairPayload | FieldValuePayload | AbsencePayload;

export const EXT_PAYLOAD_KINDS = Object.freeze(["class", "event-pair", "field-value", "absence"] as const) satisfies readonly ExtUnitKind[];
