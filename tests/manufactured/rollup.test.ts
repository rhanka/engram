import { expect, it } from "vitest";
import { deepFreeze } from "../../src/ontology-profile.js";
import type { ConfigurationRow } from "../../src/manufactured/configuration.js";
import { computeRollup } from "../../src/manufactured/rollup.js";
import { char, line, massDef, quadChars, quadLines } from "./rollup-fixtures.js";

it("derives assembly mass as a sum over installed quantities", () => {
  const result = computeRollup({
    rootItemId: "stp-mp8", def: massDef, lines: quadLines, characteristics: quadChars,
  });
  expect(result.diagnostics).toEqual([]);
  expect(result.direct).toBeNull();
  expect(result.derived).toMatchObject({
    origin: "derived", value: "313.7", valueMax: null, unit: "g",
    coverage: "complete", knownCount: 4, totalCount: 4, unknownCount: 0,
  });
  expect(result.effective).toMatchObject({ origin: "derived", value: "313.7", unit: "g" });

  const procured = computeRollup({
    rootItemId: "stp-mp8",
    def: { ...massDef, rollupBasis: "procured" },
    lines: quadLines,
    characteristics: quadChars,
  });
  expect(procured.derived).toMatchObject({ value: "340.5", unit: "g", coverage: "complete" });
});

it("never persists a derived value", () => {
  const lines = deepFreeze(structuredClone(quadLines));
  const chars = deepFreeze(structuredClone(quadChars));
  const def = deepFreeze(structuredClone(massDef));
  const before = JSON.stringify(chars);
  const result = computeRollup({ rootItemId: "stp-mp8", def, lines, characteristics: chars });
  expect(JSON.stringify(chars)).toBe(before);
  expect(chars).toHaveLength(4);
  expect(chars.some(c => c.itemId === "stp-mp8")).toBe(false);
  expect(result.derived?.origin).toBe("derived");
  expect(Object.isFrozen(result)).toBe(true);
  expect(Object.isFrozen(result.derived)).toBe(true);
});

it("keeps direct and derived values and warns on divergence", () => {
  const withOverride = [...quadChars, char("c-asm", "def-mass", { itemId: "stp-mp8", value: "320", unit: "g" })];
  const res = computeRollup({
    rootItemId: "stp-mp8", def: massDef, lines: quadLines, characteristics: withOverride,
  });
  expect(res.direct).toMatchObject({ origin: "direct", value: "320", unit: "g", characteristicId: "c-asm" });
  expect(res.derived).toMatchObject({ origin: "derived", value: "313.7", unit: "g", coverage: "complete" });
  expect(res.effective).toMatchObject({ origin: "direct", value: "320", unit: "g" });
  expect(res.diagnostics).toEqual([
    expect.objectContaining({ severity: "warning", code: "mfg-override-divergence" }),
  ]);

  const withinTol = computeRollup({
    rootItemId: "stp-mp8", def: massDef, lines: quadLines, characteristics: withOverride,
    overrideTolerance: "10",
  });
  expect(withinTol.diagnostics).toEqual([]);
});

it("returns an envelope when a one-of group is unresolved", () => {
  const group = { parentItemId: "asm-e", selection: "one-of", alternativeGroup: "bat" } as const;
  const lines = [
    line("l-base", { parentItemId: "asm-e", componentItemId: "frame" }),
    line("l-a", { ...group, componentItemId: "bat-small" }),
    line("l-b", { ...group, componentItemId: "bat-large" }),
  ];
  const chars = [
    char("c-base", "def-mass", { itemId: "frame", value: "100", unit: "g" }),
    char("c-a", "def-mass", { itemId: "bat-small", value: "20", unit: "g" }),
    char("c-b", "def-mass", { itemId: "bat-large", value: "50", unit: "g" }),
  ];
  const unresolved = computeRollup({ rootItemId: "asm-e", def: massDef, lines, characteristics: chars });
  expect(unresolved.diagnostics).toEqual([]);
  expect(unresolved.derived).toMatchObject({
    origin: "derived", value: "120", valueMax: "150", unit: "g",
    coverage: "partial", isEnvelope: true,
  });

  const cfg: ConfigurationRow = { id: "cfg-large", rootItemId: "asm-e" };
  const resolved = computeRollup({
    rootItemId: "asm-e", def: massDef, lines, characteristics: chars,
    configuration: cfg, selects: [{ src: "cfg-large", dst: "l-b" }],
  });
  expect(resolved.derived).toMatchObject({
    value: "150", valueMax: null, coverage: "complete", isEnvelope: false, configurationId: "cfg-large",
  });
});

it("excludes an optional line unless selected", () => {
  const lines = [
    line("l-base", { parentItemId: "asm-o", componentItemId: "frame" }),
    line("l-opt", { parentItemId: "asm-o", componentItemId: "guard", selection: "optional" }),
  ];
  const chars = [
    char("c-base", "def-mass", { itemId: "frame", value: "100", unit: "g" }),
    char("c-opt", "def-mass", { itemId: "guard", value: "25", unit: "g" }),
  ];
  const base = computeRollup({ rootItemId: "asm-o", def: massDef, lines, characteristics: chars });
  expect(base.derived).toMatchObject({ value: "100", coverage: "complete", totalCount: 1 });

  const cfg: ConfigurationRow = { id: "cfg-guard", rootItemId: "asm-o" };
  const withOpt = computeRollup({
    rootItemId: "asm-o", def: massDef, lines, characteristics: chars,
    configuration: cfg, selects: [{ src: "cfg-guard", dst: "l-opt" }],
  });
  expect(withOpt.derived).toMatchObject({ value: "125", coverage: "complete", totalCount: 2 });
});

it("refuses a rollup across incompatible units", () => {
  const lines = [
    line("l-a", { parentItemId: "asm-u", componentItemId: "p-a" }),
    line("l-b", { parentItemId: "asm-u", componentItemId: "p-b" }),
  ];
  const badChars = [
    char("c-a", "def-mass", { itemId: "p-a", value: "10", unit: "g" }),
    char("c-b", "def-mass", { itemId: "p-b", value: "5", unit: "mm" }),
  ];
  const bad = computeRollup({ rootItemId: "asm-u", def: massDef, lines, characteristics: badChars });
  expect(bad.derived).toBeNull();
  expect(bad.diagnostics).toEqual([
    expect.objectContaining({ severity: "error", code: "mfg-unit-mismatch" }),
  ]);

  const goodChars = [
    char("c-a", "def-mass", { itemId: "p-a", value: "1", unit: "kg" }),
    char("c-b", "def-mass", { itemId: "p-b", value: "500", unit: "g" }),
  ];
  const ok = computeRollup({ rootItemId: "asm-u", def: massDef, lines, characteristics: goodChars });
  expect(ok.diagnostics).toEqual([]);
  expect(ok.derived).toMatchObject({ value: "1500", unit: "g", coverage: "complete" });
});
