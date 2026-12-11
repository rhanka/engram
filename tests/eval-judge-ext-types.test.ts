import { expect, it } from "vitest";
import { isTxLocusId } from "../src/eval/judge-ext-types.js";

it("locus_closed_grammar accepts canonical safe indices", () => {
  expect(isTxLocusId("C0#T0")).toBe(true);
  expect(isTxLocusId("C12#T34")).toBe(true);
  expect(isTxLocusId("C9007199254740991#T9007199254740991")).toBe(true);
});

it("locus_closed_grammar refuses invalid strings and coerced inputs", () => {
  const invalid: readonly unknown[] = [
    null, undefined, 2, Object("C2#T1"), { toString: () => "C2#T1" },
    "", "C2", "X C2#T1", "C2#T1 trailing", "C2#T1\n", " C2#T1",
    "C02#T1", "C2#T01", "C-2#T1", "C2#T-1", "c2#t1", "C٢#T1",
    "C2.0#T1", "C2#T+1", "C2#T1e0", "C9007199254740992#T1", "C2#T9007199254740992",
  ];

  for (const [index, value] of invalid.entries()) {
    expect(isTxLocusId(value), `invalid locus case ${index}`).toBe(false);
  }
});
