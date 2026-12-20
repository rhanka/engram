import { expect, it } from "vitest";
import type { ConfigurationRow } from "../../src/manufactured/configuration.js";
import { checkCharacteristicDefs, type CharacteristicDefRow } from "../../src/manufactured/characteristics.js";
import { computeRollup } from "../../src/manufactured/rollup.js";
import { addRational, rational } from "../../src/manufactured/units.js";
import { char, line as baseLine, massDef, tempDef } from "./rollup-fixtures.js";

const line = (id: string, over = {}) => baseLine(id, { parentItemId: "asm", componentItemId: "p1", ...over });

it("handles custom rollup rules and refuses unknown or prototype rule ids", () => {
  const customDef: CharacteristicDefRow = {
    ...massDef, id: "def-custom", rollupRule: "custom", customRuleId: "weighted-sum",
  };
  expect(checkCharacteristicDefs([customDef], {})).toEqual([
    expect.objectContaining({ severity: "error", code: "mfg-custom-rule-unknown" }),
  ]);
  const protoDef: CharacteristicDefRow = { ...customDef, customRuleId: "constructor" };
  expect(checkCharacteristicDefs([protoDef], {})).toEqual([
    expect.objectContaining({ severity: "error", code: "mfg-custom-rule-unknown" }),
  ]);
  const missingId: CharacteristicDefRow = { ...customDef, customRuleId: null };
  expect(checkCharacteristicDefs([missingId], {})).toEqual([
    expect.objectContaining({ severity: "error", code: "mfg-custom-rule-unknown" }),
  ]);
  const ok = computeRollup({
    rootItemId: "asm",
    def: customDef,
    lines: [line("l1", { componentItemId: "p1", quantity: "2" })],
    characteristics: [char("c1", "def-custom", { itemId: "p1", value: "5", unit: "g" })],
    customRules: {
      "weighted-sum": children => children.reduce(
        (acc, c) => addRational(acc, c.value),
        rational(0n, 1n),
      ),
    },
  });
  expect(ok.diagnostics).toEqual([]);
  expect(ok.derived).toMatchObject({ value: "5", unit: "g", coverage: "complete" });
});

it("computes max and min rollups without multiplying by quantity and respects rollupRule none", () => {
  const lines = [
    line("l1", { componentItemId: "p1", quantity: "8" }),
    line("l2", { componentItemId: "p2", quantity: "2" }),
  ];
  const chars = [
    char("c1", "def-temp", { itemId: "p1", value: "323.15", unit: "K" }),
    char("c2", "def-temp", { itemId: "p2", value: "104", unit: "[degF]" }),
  ];
  const maxRes = computeRollup({ rootItemId: "asm", def: tempDef, lines, characteristics: chars });
  expect(maxRes.derived).toMatchObject({ value: "50", unit: "Cel", coverage: "complete" });
  const minRes = computeRollup({
    rootItemId: "asm", def: { ...tempDef, rollupRule: "min" }, lines, characteristics: chars,
  });
  expect(minRes.derived).toMatchObject({ value: "40", unit: "Cel", coverage: "complete" });
  const noneRes = computeRollup({
    rootItemId: "asm", def: { ...tempDef, rollupRule: "none" }, lines, characteristics: chars,
  });
  expect(noneRes.derived).toBeNull();
});

it("never treats missing or unknown child values as zero and tracks unverified counts", () => {
  const lines = [
    line("l1", { componentItemId: "p1" }),
    line("l2", { componentItemId: "p2" }),
    line("l3", { componentItemId: "p3" }),
  ];
  const partial = [
    char("c1", "def-mass", { itemId: "p1", value: "10", unit: "g", status: "known" }),
    char("c2", "def-mass", { itemId: "p2", value: "5", unit: "g", status: "unverified" }),
    char("c3", "def-mass", { itemId: "p3", value: null, unit: "g", status: "unknown" }),
  ];
  const pRes = computeRollup({ rootItemId: "asm", def: massDef, lines, characteristics: partial });
  expect(pRes.derived).toMatchObject({
    value: "15", coverage: "partial", knownCount: 1, unverifiedCount: 1, unknownCount: 1, totalCount: 3,
  });

  const allUnknown = computeRollup({ rootItemId: "asm", def: massDef, lines, characteristics: [] });
  expect(allUnknown.derived).toMatchObject({
    value: null, valueMax: null, coverage: "unknown", knownCount: 0, unknownCount: 3, totalCount: 3,
  });
});

it("uses a sub-assembly direct override during parent rollup and reuses L2 cycle and config checks", () => {
  const lines = [
    line("l-sub", { parentItemId: "root", componentItemId: "sub" }),
    line("l-leaf", { parentItemId: "sub", componentItemId: "leaf" }),
  ];
  const chars = [
    char("c-leaf", "def-mass", { itemId: "leaf", value: "10", unit: "g" }),
    char("c-sub", "def-mass", { itemId: "sub", value: "12", unit: "g" }),
  ];
  const res = computeRollup({ rootItemId: "root", def: massDef, lines, characteristics: chars });
  expect(res.derived).toMatchObject({ value: "12", unit: "g", coverage: "complete" });
  expect(res.diagnostics).toEqual([
    expect.objectContaining({ severity: "warning", code: "mfg-override-divergence" }),
  ]);

  const cyclic = [
    line("l1", { parentItemId: "a", componentItemId: "b" }),
    line("l2", { parentItemId: "b", componentItemId: "a" }),
  ];
  expect(computeRollup({ rootItemId: "a", def: massDef, lines: cyclic, characteristics: [] }).diagnostics)
    .toEqual(expect.arrayContaining([expect.objectContaining({ code: "mfg-bom-cycle" })]));

  const cfgLines = [
    line("l1", { parentItemId: "root", componentItemId: "p1", selection: "one-of", alternativeGroup: "g" }),
    line("l2", { parentItemId: "root", componentItemId: "p2", selection: "one-of", alternativeGroup: "g" }),
  ];
  const cfg: ConfigurationRow = { id: "c", rootItemId: "root" };
  const badCfg = computeRollup({
    rootItemId: "root", def: massDef, lines: cfgLines, characteristics: [],
    configuration: cfg, selects: [{ src: "c", dst: "l1" }, { src: "c", dst: "l2" }],
  });
  expect(badCfg.derived).toBeNull();
  expect(badCfg.diagnostics).toEqual(expect.arrayContaining([expect.objectContaining({ code: "mfg-config-conflict" })]));
});

it("reports partial envelope when one branch of an unresolved one-of group is unknown", () => {
  const group = { parentItemId: "asm", selection: "one-of", alternativeGroup: "g" } as const;
  const res = computeRollup({
    rootItemId: "asm",
    def: massDef,
    lines: [
      line("l-a", { ...group, componentItemId: "p-known" }),
      line("l-b", { ...group, componentItemId: "p-unknown" }),
    ],
    characteristics: [char("c-a", "def-mass", { itemId: "p-known", value: "20", unit: "g" })],
  });
  expect(res.derived).toMatchObject({
    value: "20", coverage: "partial", isEnvelope: true, unknownCount: 1, totalCount: 1,
  });
});
