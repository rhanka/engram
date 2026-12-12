import { expect, expectTypeOf, it } from "vitest";
import * as ext from "../src/eval/judge-ext-types.js";

it.each(["C0#T0", "C0#T1", "C1#T0", "C12#T34", "C9007199254740991#T9007199254740991"])(
  "locus_closed_grammar accepts %s", (value) => expect(ext.isTxLocusId(value)).toBe(true),
);
it.each([
  null, undefined, 2, Object("C2#T1"), { toString: () => "C2#T1" },
  "", "C2", "X C2#T1", "C2#T1 trailing", "C2#T1\n", " C2#T1",
  "C02#T1", "C2#T01", "C-2#T1", "C2#T-1", "c2#t1", "c2#T1", "C2#t1", "C٢#T1",
  "C2.0#T1", "C2#T+1", "C2#T1e0", "C9007199254740992#T1", "C2#T9007199254740992",
])("locus_closed_grammar refuses case %#", (value: unknown) => expect(ext.isTxLocusId(value)).toBe(false));
it("keeps the extension type invariants", () => {
  expectTypeOf<ext.Pair<string>>().toEqualTypeOf<readonly [string, string]>();
  expectTypeOf<ext.PrimaryJudges>().toEqualTypeOf<readonly [ext.ExtJudgeIdentity, ext.ExtJudgeIdentity]>();
  expectTypeOf<ext.ExtJudgeType>().toEqualTypeOf<"J-CLASS" | "J-EQUIV" | "J-ABSENCE">();
  expectTypeOf<ext.ExtUnitKind>().toEqualTypeOf<"class" | "event-pair" | "field-value" | "absence">();
  expectTypeOf<ext.Quorum>().toEqualTypeOf<"unanimous_2of2" | "majority_2of3">();
  expectTypeOf<ext.AbsenceScope>().toEqualTypeOf<"whole-source" | "verified-region">();
  expectTypeOf<ext.FieldValue>().toEqualTypeOf<string | number | boolean | ext.AmountValue>();
  expectTypeOf<ext.ExtKeyUnit["kind"]>().toEqualTypeOf<ext.ExtUnitKind>();
  expectTypeOf<ext.ExtKeyUnit>().toEqualTypeOf<ext.ClassKeyUnit | ext.EventPairKeyUnit | ext.FieldValueKeyUnit | ext.AbsenceKeyUnit>();
  type Shape = ext.ExtJudgeIdentity | ext.AmountValue | ext.ExtKeyBase | ext.ExtKeyUnit;
  expectTypeOf<Shape>().toEqualTypeOf<Readonly<Shape>>();
});
