import { expect, it } from "vitest";
import { checkCharacteristicDefs, type CharacteristicDefRow } from "../../src/manufactured/characteristics.js";
import { computeRollup } from "../../src/manufactured/rollup.js";
import {
  addRational,
  compareDecimalStrings,
  convertUnit,
  formatDecimal,
  isIsoCurrency,
  parseDecimal,
  rational,
} from "../../src/manufactured/units.js";
import { char, line, massDef, tempDef } from "./rollup-fixtures.js";

it("computes exact decimal arithmetic and UCUM conversions without float drift", () => {
  expect(formatDecimal(addRational(parseDecimal("0.1")!, parseDecimal("0.2")!))).toBe("0.3");
  expect(
    formatDecimal(addRational(parseDecimal("1048576.9999999999")!, parseDecimal("0.0000000001")!)),
  ).toBe("1048577");
  expect(formatDecimal(convertUnit(parseDecimal("0")!, "Cel", "K")!)).toBe("273.15");
  expect(formatDecimal(convertUnit(parseDecimal("32")!, "[degF]", "Cel")!)).toBe("0");
  expect(formatDecimal(convertUnit(parseDecimal("1")!, "[lb_av]", "g")!)).toBe("453.59237");
  expect(formatDecimal(convertUnit(parseDecimal("1")!, "in", "mm")!)).toBe("25.4");
  expect(formatDecimal(convertUnit(parseDecimal("1")!, "[in_i]", "mm")!)).toBe("25.4");
  expect(formatDecimal(rational(1n, 3n), 4)).toBe("0.3333");
  expect(compareDecimalStrings("1048576.9999999999", "1048577")).toBe(-1);
  expect(compareDecimalStrings("-0", "0")).toBe(0);
  expect(compareDecimalStrings("1e3", "1000")).toBeNull();
  expect(formatDecimal(parseDecimal("90.422")!, 2)).toBe("90.42");
  expect(formatDecimal(parseDecimal("90.425")!, 2)).toBe("90.43");
  expect(convertUnit(parseDecimal("1")!, "g", "mm")).toBeNull();
  expect(isIsoCurrency("USD")).toBe(true);
  expect(isIsoCurrency("usd")).toBe(false);
  expect(isIsoCurrency("US")).toBe(false);
  for (const bad of ["abc", "1e3", "0x2", "", "  5  ", "+5", ".5", "5.", "--1"]) {
    expect(parseDecimal(bad)).toBeNull();
  }
});

it("refuses sum rollups over affine units Cel and [degF] while allowing max and K", () => {
  const celSum = { ...tempDef, rollupRule: "sum" as const, rollupBasis: "installed" as const };
  const fSum = { ...celSum, id: "def-temp-f", canonicalUnit: "[degF]" };
  const celMax = tempDef;
  const kSum = { ...celSum, id: "def-temp-k", canonicalUnit: "K" };
  expect(checkCharacteristicDefs([celSum, fSum, kSum, celMax])).toEqual([
    expect.objectContaining({ severity: "error", code: "mfg-unit-mismatch", subjectRef: "CharacteristicDef[0]" }),
    expect.objectContaining({ severity: "error", code: "mfg-unit-mismatch", subjectRef: "CharacteristicDef[1]" }),
  ]);
  const res = computeRollup({
    rootItemId: "asm",
    def: celSum,
    lines: [line("l1", { parentItemId: "asm", componentItemId: "p1" }), line("l2", { parentItemId: "asm", componentItemId: "p2" })],
    characteristics: [char("c1", "def-temp", { itemId: "p1", value: "20", unit: "Cel" }), char("c2", "def-temp", { itemId: "p2", value: "30", unit: "Cel" })],
  });
  expect(res.derived).toBeNull();
  expect(res.diagnostics).toEqual([expect.objectContaining({ severity: "error", code: "mfg-unit-mismatch" })]);
});

it("refuses rollupBasis none combined with rollupRule sum instead of assuming quantity 1", () => {
  const badDef = { ...massDef, rollupRule: "sum" as const, rollupBasis: "none" as const };
  const maxNone = { ...tempDef, rollupRule: "max" as const, rollupBasis: "none" as const };
  const ruleNone = { ...massDef, rollupRule: "none" as const, rollupBasis: "none" as const };
  expect(checkCharacteristicDefs([badDef, maxNone, ruleNone])).toEqual([
    expect.objectContaining({ severity: "error", code: "mfg-rollup-basis-invalid", subjectRef: "CharacteristicDef[0]" }),
  ]);
  const res = computeRollup({
    rootItemId: "asm",
    def: badDef,
    lines: [line("l1", { parentItemId: "asm", componentItemId: "p1", quantity: "8" })],
    characteristics: [char("c1", "def-mass", { itemId: "p1", value: "5", unit: "g" })],
  });
  expect(res.derived).toBeNull();
  expect(res.diagnostics).toEqual([expect.objectContaining({ severity: "error", code: "mfg-rollup-basis-invalid" })]);
});

it("refuses rollup on a money def without canonicalUnit and preserves original characteristic index", () => {
  const noUnitMoney: CharacteristicDefRow = {
    id: "def-money", label: "Cost", valueKind: "money", dimension: "money",
    canonicalUnit: null, rollupRule: "sum", rollupBasis: "installed", customRuleId: null,
  };
  const res = computeRollup({
    rootItemId: "asm", def: noUnitMoney, lines: [line("l1", { parentItemId: "asm", componentItemId: "p1" })], characteristics: [],
  });
  expect(res.derived).toBeNull();
  expect(res.diagnostics).toEqual([expect.objectContaining({ severity: "error", code: "mfg-unit-mismatch" })]);

  const idxRes = computeRollup({
    rootItemId: "asm",
    def: massDef,
    lines: [line("l1", { parentItemId: "asm", componentItemId: "p1" })],
    characteristics: [
      char("c-other", "def-temp", { itemId: "p1", value: "20", unit: "Cel" }),
      char("c-bad", "def-mass", { itemId: "p1", value: "5", unit: "mm" }),
    ],
  });
  expect(idxRes.diagnostics).toEqual([
    expect.objectContaining({ code: "mfg-unit-mismatch", subjectRef: "Characteristic[1]" }),
  ]);
});
