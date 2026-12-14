import { expect, expectTypeOf, it } from "vitest";
import * as ext from "../src/eval/judge-ext-payload-types.js";
import type { AbsenceScope, FieldValue, TxLocusId } from "../src/eval/judge-ext-types.js";

it("payload_kind_shapes keeps exactly four discriminated payloads", () => {
  expect(ext.EXT_PAYLOAD_KINDS).toEqual(["class", "event-pair", "field-value", "absence"]);
  expectTypeOf<ext.ExtJudgePayload>().toEqualTypeOf<ext.ClassPayload | ext.EventPairPayload | ext.FieldValuePayload | ext.AbsencePayload>();
  // one closed discriminator per payload, in the §2.4-§2.7 order
  expectTypeOf<[ext.ClassPayload["kind"], ext.EventPairPayload["kind"], ext.FieldValuePayload["kind"], ext.AbsencePayload["kind"]]>()
    .toEqualTypeOf<["class", "event-pair", "field-value", "absence"]>();
  // member sets are closed per payload: no card excerpt on absence, no pair on class or absence
  expectTypeOf<keyof ext.ClassPayload>().toEqualTypeOf<"kind" | "item" | "sourceExcerpt" | "cardExcerpt">();
  expectTypeOf<keyof ext.EventPairPayload>().toEqualTypeOf<"kind" | "itemX" | "itemY" | "sourceExcerpt" | "cardExcerpt">();
  expectTypeOf<keyof ext.AbsencePayload>().toEqualTypeOf<"kind" | "token" | "scope" | "checkedRegion">();
  expectTypeOf<keyof ext.FieldValuePayload>().toEqualTypeOf<"kind" | "fieldPath" | "valueX" | "valueY" | "tx_locus_ids"
    | "quotes" | "sourceExcerpt" | "cardExcerpt">();
  expectTypeOf<keyof ext.MaskedEvent>().toEqualTypeOf<"tx_locus_id" | "eventType" | "mentionRole" | "entity" | "anchors" | "evidence">();
  expectTypeOf<keyof ext.MaskedAnchors>().toEqualTypeOf<"buyer_norm" | "raised_amount_eur" | "round_norm" | "event_month_iso" | "target_norm">();
  // operands stay attached to their own payload, and every excerpt member stays a source excerpt
  expectTypeOf<[ext.ClassPayload["item"], ext.EventPairPayload["itemX"], ext.EventPairPayload["itemY"], ext.MaskedEvent["tx_locus_id"]]>()
    .toEqualTypeOf<[ext.MaskedEvent, ext.MaskedEvent, ext.MaskedEvent, TxLocusId]>();
  expectTypeOf<[ext.ClassPayload["sourceExcerpt"], ext.AbsencePayload["checkedRegion"], ext.AbsencePayload["scope"]]>()
    .toEqualTypeOf<[ext.SourceExcerpt, ext.SourceExcerpt, AbsenceScope]>();
  // ordered field operands: two values, two spans and two loci, never a widened array
  expectTypeOf<[ext.FieldValuePayload["fieldPath"], ext.FieldValuePayload["valueX"], ext.FieldValuePayload["valueY"]]>()
    .toEqualTypeOf<[string, FieldValue, FieldValue]>();
  expectTypeOf<[ext.FieldValuePayload["quotes"], ext.FieldValuePayload["tx_locus_ids"]]>()
    .toEqualTypeOf<[readonly [ext.QuoteSpan, ext.QuoteSpan], readonly [TxLocusId, TxLocusId]]>();
  // evidence primitives: absolute half-open offsets, readonly spans, readonly evidence arrays
  expectTypeOf<ext.QuoteSpan>().toEqualTypeOf<{ readonly start: number; readonly end: number; readonly quote: string }>();
  expectTypeOf<ext.SourceExcerpt>().toEqualTypeOf<{ readonly start: number; readonly end: number; readonly text: string }>();
  expectTypeOf<ext.MaskedEvent["evidence"]>().toEqualTypeOf<readonly ext.QuoteSpan[]>();
  expectTypeOf<ext.MaskedAnchors["raised_amount_eur"]>().toEqualTypeOf<number | undefined>();
  expectTypeOf<ext.FieldOperand>().toEqualTypeOf<{ readonly value: FieldValue; readonly tx_locus_id: TxLocusId; readonly quote: ext.QuoteSpan }>();
  expectTypeOf<ext.ExtJudgePayload | ext.MaskedEvent>().toEqualTypeOf<Readonly<ext.ExtJudgePayload | ext.MaskedEvent>>();
});
