import { expect, it } from "vitest";
import { checkCharacteristics } from "../../src/manufactured/characteristics.js";
import { checkRequirements, evaluateRequirements } from "../../src/manufactured/requirements.js";
import { computeRollup } from "../../src/manufactured/rollup.js";
import { char, enumDef, line, massDef, req } from "./rollup-fixtures.js";

it("refuses malformed decimals and checks declared dispersion intervals against limits", () => {
  expect(checkCharacteristics([char("c1", "def-mass", { itemId: "p1", value: "1e3", unit: "g" })], [massDef]))
    .toEqual([expect.objectContaining({ severity: "refusal", code: "mfg-decimal-invalid" })]);

  const r = req("r1", "def-mass", { nominal: "10", lowerLimit: "8", upperLimit: "12", unit: "g", criticality: "minor", verificationMethod: "calculation", itemId: "p1" });
  const spread = char("c-s", "def-mass", { itemId: "p1", value: "9", valueMax: "13", unit: "g" });
  const evalSpread = evaluateRequirements([r], [massDef], [spread]);
  expect(evalSpread.diagnostics).toEqual([
    expect.objectContaining({ severity: "error", code: "mfg-design-out-of-limits" }),
  ]);
  expect(evalSpread.evaluations[0]).toMatchObject({ status: "out-of-limits", margin: "-1" });
});

it("enforces §3.3 uniqueness for Requirement and Characteristic and refuses duplicates in rollup", () => {
  const r1 = req("r1", "def-mass", { upperLimit: "10", unit: "g", itemId: "p1", authority: "eng" });
  const r2 = req("r2", "def-mass", { upperLimit: "12", unit: "g", itemId: "p1", authority: "eng" });
  const rOtherAuth = req("r3", "def-mass", { upperLimit: "12", unit: "g", itemId: "p1", authority: "qa" });
  expect(checkRequirements([r1, r2, rOtherAuth], [massDef])).toEqual([
    expect.objectContaining({ severity: "error", code: "mfg-identity-duplicate", subjectRef: "Requirement[1]" }),
  ]);

  const c1 = char("c1", "def-mass", { itemId: "p1", value: "5", unit: "g" });
  const c2 = char("c2", "def-mass", { itemId: "p1", value: "7", unit: "g" });
  expect(checkCharacteristics([c1, c2], [massDef])).toEqual([
    expect.objectContaining({ severity: "error", code: "mfg-identity-duplicate", subjectRef: "Characteristic[1]" }),
  ]);

  const dupRollup = computeRollup({
    rootItemId: "asm",
    def: massDef,
    lines: [line("l1", { parentItemId: "asm", componentItemId: "p1" })],
    characteristics: [c1, c2],
  });
  expect(dupRollup.derived).toBeNull();
  expect(dupRollup.diagnostics).toEqual([
    expect.objectContaining({ severity: "error", code: "mfg-identity-duplicate", subjectRef: "Characteristic[1]" }),
  ]);

  const dupLineRollup = computeRollup({
    rootItemId: "asm",
    def: massDef,
    lines: [line("l1", { parentItemId: "asm", componentItemId: "p1" })],
    characteristics: [
      char("cl1", "def-mass", { bomLineId: "l1", value: "5", unit: "g" }),
      char("cl2", "def-mass", { bomLineId: "l1", value: "7", unit: "g" }),
    ],
  });
  expect(dupLineRollup.diagnostics).toEqual([
    expect.objectContaining({ severity: "error", code: "mfg-identity-duplicate", subjectRef: "Characteristic[1]" }),
  ]);

  const dupEval = evaluateRequirements([r1], [massDef], [c1, c2]);
  expect(dupEval.diagnostics).toEqual([
    expect.objectContaining({ severity: "error", code: "mfg-identity-duplicate", subjectRef: "Characteristic[1]" }),
  ]);
  expect(dupEval.evaluations).toEqual([]);
});

it("validates Requirement limit ordering, scalar completeness, and attribute omission", () => {
  const inverted = req("r-inv", "def-mass", { lowerLimit: "20", upperLimit: "10", unit: "g", itemId: "p1" });
  const emptyScalar = req("r-empty", "def-mass", { unit: "g", itemId: "p2" });
  const attrWithLimit = req("r-attr-lim", "def-visual", { upperLimit: "1", itemId: "p3" });
  const attrWithNom = req("r-attr-nom", "def-visual", { nominal: "1", itemId: "p4" });
  const attrOk = req("r-attr-ok", "def-visual", { itemId: "p5" });
  const equalLimits = req("r-eq", "def-mass", { lowerLimit: "5", upperLimit: "5", unit: "g", itemId: "p6" });

  expect(checkRequirements([inverted, emptyScalar, attrWithLimit, attrWithNom, attrOk, equalLimits], [massDef, enumDef])).toEqual([
    expect.objectContaining({ severity: "error", code: "mfg-range-invalid", subjectRef: "Requirement[0]" }),
    expect.objectContaining({ severity: "error", code: "mfg-range-invalid", subjectRef: "Requirement[1]" }),
    expect.objectContaining({ severity: "error", code: "mfg-range-invalid", subjectRef: "Requirement[2]" }),
    expect.objectContaining({ severity: "error", code: "mfg-range-invalid", subjectRef: "Requirement[3]" }),
  ]);
});

it("refuses a Characteristic with value greater than valueMax", () => {
  const inverted = char("c-bad", "def-mass", { itemId: "p1", value: "9", valueMax: "3", unit: "g" });
  const equal = char("c-eq", "def-mass", { itemId: "p2", value: "5", valueMax: "5", unit: "g" });
  expect(checkCharacteristics([inverted, equal], [massDef])).toEqual([
    expect.objectContaining({ severity: "error", code: "mfg-range-invalid", subjectRef: "Characteristic[0]" }),
  ]);
  const r = req("r1", "def-mass", { lowerLimit: "1", upperLimit: "10", unit: "g", itemId: "p1" });
  const evalRes = evaluateRequirements([r], [massDef], [inverted]);
  expect(evalRes.diagnostics).toEqual([
    expect.objectContaining({ severity: "error", code: "mfg-range-invalid", subjectRef: "Characteristic[0]" }),
  ]);
  expect(evalRes.evaluations).toEqual([]);
});

it("refuses an unresolved defId on Requirement and Characteristic", () => {
  const ghostReq = req("r-ghost", "def-ghost", { upperLimit: "10", unit: "g", itemId: "p1" });
  expect(checkRequirements([ghostReq], [massDef])).toEqual([
    expect.objectContaining({ severity: "refusal", code: "mfg-trace-unresolved", subjectRef: "Requirement[0]" }),
  ]);
  const ghostChar = char("c-ghost", "def-ghost", { itemId: "p1", value: "5", unit: "g" });
  expect(checkCharacteristics([ghostChar], [massDef])).toEqual([
    expect.objectContaining({ severity: "refusal", code: "mfg-trace-unresolved", subjectRef: "Characteristic[0]" }),
  ]);
});

it("checks override divergence using interval containment including straddling intervals", () => {
  const group = { parentItemId: "asm", selection: "one-of", alternativeGroup: "g" } as const;
  const lines = [line("l-a", { ...group, componentItemId: "p-a" }), line("l-b", { ...group, componentItemId: "p-b" })];
  const base = [char("c-a", "def-mass", { itemId: "p-a", value: "10", unit: "g" }), char("c-b", "def-mass", { itemId: "p-b", value: "20", unit: "g" })];
  const run = (value: string, valueMax: string | null, overrideTolerance: string | null = null) => computeRollup({
    rootItemId: "asm", def: massDef, lines, overrideTolerance,
    characteristics: [...base, char("c-asm", "def-mass", { itemId: "asm", value, valueMax, unit: "g" })],
  }).diagnostics;

  expect(run("15", null)).toEqual([]);
  expect(run("12", "18")).toEqual([]);
  expect(run("5", "25")).toEqual([expect.objectContaining({ severity: "warning", code: "mfg-override-divergence" })]);
  expect(run("8", "15")).toEqual([expect.objectContaining({ severity: "warning", code: "mfg-override-divergence" })]);
  expect(run("15", "22")).toEqual([expect.objectContaining({ severity: "warning", code: "mfg-override-divergence" })]);
  expect(run("8", "22", "2")).toEqual([]);
  expect(run("7", "22", "2")).toEqual([expect.objectContaining({ severity: "warning", code: "mfg-override-divergence" })]);
});
