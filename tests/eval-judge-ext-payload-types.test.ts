import { expect, expectTypeOf, it } from "vitest";
import * as ext from "../src/eval/judge-ext-payload-types.js";
import type { AbsenceScope, ClassId, FieldPath, FieldValue, TxLocusId } from "../src/eval/judge-ext-types.js";

// `toEqualTypeOf` ignores `readonly` modifiers, so each interface also pins its own ReadonlyKeys against its full key set.
type IfEquals<X, Y, A = X, B = never> = (<T>() => T extends X ? 1 : 2) extends (<T>() => T extends Y ? 1 : 2) ? A : B;
type ReadonlyKeys<T> = { [P in keyof T]-?: IfEquals<{ [Q in P]: T[P] }, { -readonly [Q in P]: T[P] }, never, P> }[keyof T];

it("r1_payload_kind_shapes keeps exactly four frozen discriminators", () => {
  expect(ext.EXT_PAYLOAD_KINDS).toEqual(["class", "event-pair", "field-value", "absence"]);
  expectTypeOf<typeof ext.EXT_PAYLOAD_KINDS>().toEqualTypeOf<readonly ["class", "event-pair", "field-value", "absence"]>();
  expect(Object.isFrozen(ext.EXT_PAYLOAD_KINDS)).toBe(true);
  expectTypeOf<ext.ExtJudgePayload>().toEqualTypeOf<ext.ClassPayload | ext.EventPairPayload | ext.FieldValuePayload | ext.AbsencePayload>();
  // one closed discriminator per payload, in the §2.4-§2.7 order
  expectTypeOf<[ext.ClassPayload["kind"], ext.EventPairPayload["kind"], ext.FieldValuePayload["kind"], ext.AbsencePayload["kind"]]>()
    .toEqualTypeOf<["class", "event-pair", "field-value", "absence"]>();
});

it("r1_evidence_and_mask_shapes pin every member, modifier and optionality", () => {
  expectTypeOf<ext.QuoteSpan>().toEqualTypeOf<{ readonly start: number; readonly end: number; readonly quote: string }>();
  expectTypeOf<ext.SourceExcerpt>().toEqualTypeOf<{ readonly start: number; readonly end: number; readonly text: string }>();
  expectTypeOf<ext.MaskedAnchors>().toEqualTypeOf<{ readonly buyer_norm?: string; readonly raised_amount_eur?: number;
    readonly round_norm?: string; readonly event_month_iso?: string; readonly target_norm?: string }>();
  expectTypeOf<ext.MaskedEvent>().toEqualTypeOf<{ readonly tx_locus_id: TxLocusId; readonly eventType: ClassId; readonly mentionRole: string;
    readonly entity: string; readonly anchors: ext.MaskedAnchors; readonly evidence: readonly ext.QuoteSpan[] }>();
  expectTypeOf<ReadonlyKeys<ext.QuoteSpan>>().toEqualTypeOf<keyof ext.QuoteSpan>();
  expectTypeOf<ReadonlyKeys<ext.SourceExcerpt>>().toEqualTypeOf<keyof ext.SourceExcerpt>();
  expectTypeOf<ReadonlyKeys<ext.MaskedAnchors>>().toEqualTypeOf<keyof ext.MaskedAnchors>();
  expectTypeOf<ReadonlyKeys<ext.MaskedEvent>>().toEqualTypeOf<keyof ext.MaskedEvent>();
});

it("r1_payload_shapes pin each complete payload, its excerpts and its operands", () => {
  expectTypeOf<ext.ClassPayload>().toEqualTypeOf<{ readonly kind: "class"; readonly item: ext.MaskedEvent;
    readonly sourceExcerpt: ext.SourceExcerpt; readonly cardExcerpt: string }>();
  expectTypeOf<ext.EventPairPayload>().toEqualTypeOf<{ readonly kind: "event-pair"; readonly itemX: ext.MaskedEvent; readonly itemY: ext.MaskedEvent;
    readonly sourceExcerpt: ext.SourceExcerpt; readonly cardExcerpt: string }>();
  expectTypeOf<ext.FieldValuePayload>().toEqualTypeOf<{ readonly kind: "field-value"; readonly fieldPath: FieldPath;
    readonly valueX: FieldValue; readonly valueY: FieldValue; readonly tx_locus_ids: readonly [TxLocusId, TxLocusId];
    readonly quotes: readonly [ext.QuoteSpan, ext.QuoteSpan]; readonly sourceExcerpt: ext.SourceExcerpt; readonly cardExcerpt: string }>();
  expectTypeOf<ext.AbsencePayload>().toEqualTypeOf<{ readonly kind: "absence"; readonly token: string; readonly scope: AbsenceScope;
    readonly checkedRegion: ext.SourceExcerpt }>();
  expectTypeOf<ext.FieldOperand>().toEqualTypeOf<{ readonly value: FieldValue; readonly tx_locus_id: TxLocusId; readonly quote: ext.QuoteSpan }>();
  expectTypeOf<ReadonlyKeys<ext.ClassPayload>>().toEqualTypeOf<keyof ext.ClassPayload>();
  expectTypeOf<ReadonlyKeys<ext.EventPairPayload>>().toEqualTypeOf<keyof ext.EventPairPayload>();
  expectTypeOf<ReadonlyKeys<ext.FieldValuePayload>>().toEqualTypeOf<keyof ext.FieldValuePayload>();
  expectTypeOf<ReadonlyKeys<ext.AbsencePayload>>().toEqualTypeOf<keyof ext.AbsencePayload>();
  expectTypeOf<ReadonlyKeys<ext.FieldOperand>>().toEqualTypeOf<keyof ext.FieldOperand>();
});
