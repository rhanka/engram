import { expect, it } from "vitest";
import {
  checkBomAcyclicity,
  type BomLineRow, type OccurrenceRow,
} from "../../src/manufactured/structure-rules.js";
import {
  checkBomLineEffectivity, checkOccurrenceCount, checkOccurrencePlacement,
} from "../../src/manufactured/structure-checks.js";
import {
  checkConfigurationSelection, checkDefaultChoices,
  type ConfigurationRow,
} from "../../src/manufactured/configuration.js";
import { ManufacturedStructureRefusal } from "../../src/manufactured/diagnostics.js";

const line = (id: string, over: Partial<BomLineRow> = {}): BomLineRow => ({
  id, parentItemId: "asm-a", componentItemId: "part-b", findNumber: "1",
  quantity: "1", unit: "1", procuredQuantity: null, selection: "required",
  alternativeGroup: null, isDefaultChoice: false, lineScope: "design",
  effectiveFrom: null, effectiveTo: null, ...over,
});
const occ = (id: string, bomLineId = "l1", placement: unknown = null): OccurrenceRow =>
  ({ id, bomLineId, index: 1, label: id, placement });

// MAJOR-1: nested sub-assembly reachability (fails before the fix: direct-parent equality)
it("accepts a selection reachable through a nested sub-assembly", () => {
  const lines = [
    line("l1", { parentItemId: "root", componentItemId: "sub" }),
    line("l2", { parentItemId: "sub", componentItemId: "part-b", alternativeGroup: "g1", selection: "one-of" }),
    line("l3", { parentItemId: "sub", componentItemId: "part-c", alternativeGroup: "g1", selection: "one-of" }),
  ];
  const config: ConfigurationRow = { id: "cfg-1", rootItemId: "root" };
  expect(checkConfigurationSelection(config, [{ src: "cfg-1", dst: "l2" }], lines)).toEqual([]);
  const two = [{ src: "cfg-1", dst: "l2" }, { src: "cfg-1", dst: "l3" }];
  expect(checkConfigurationSelection(config, two, lines)).toEqual([
    expect.objectContaining({ code: "mfg-config-conflict", subjectRef: "selects[1]" }),
  ]);
});

it("refuses a selection whose line is not reachable from the configuration root", () => {
  const lines = [
    line("l1", { parentItemId: "root", componentItemId: "sub" }),
    line("l2", { parentItemId: "other", componentItemId: "part-b" }),
  ];
  const config: ConfigurationRow = { id: "cfg-1", rootItemId: "root" };
  expect(checkConfigurationSelection(config, [{ src: "cfg-1", dst: "l2" }], lines)).toEqual([
    expect.objectContaining({ code: "mfg-config-conflict", subjectRef: "selects[0]" }),
  ]);
});

it("refuses a duplicate (src, dst) selects edge", () => {
  const lines = [line("l1", { parentItemId: "root", componentItemId: "part-b" })];
  const config: ConfigurationRow = { id: "cfg-1", rootItemId: "root" };
  const dup = [{ src: "cfg-1", dst: "l1" }, { src: "cfg-1", dst: "l1" }];
  expect(checkConfigurationSelection(config, dup, lines)).toEqual([
    expect.objectContaining({ severity: "error", code: "mfg-identity-duplicate", subjectRef: "selects[1]" }),
  ]);
});

// MINOR-3: alternativeGroup iff selection = "one-of" (§3.3)
it("refuses an alternativeGroup on a non-one-of line and a one-of line without group", () => {
  const stray = [line("l1", { selection: "required", alternativeGroup: "g1", isDefaultChoice: true })];
  expect(checkDefaultChoices(stray)).toEqual([
    expect.objectContaining({ code: "mfg-config-conflict", subjectRef: "BomLine[0]" }),
  ]);
  const orphan = [line("l1", { selection: "one-of", alternativeGroup: null })];
  expect(checkDefaultChoices(orphan)).toEqual([
    expect.objectContaining({ code: "mfg-config-conflict", subjectRef: "BomLine[0]" }),
  ]);
});

// MINOR-2: canonical decimal parsing, BigInt comparison, refusal on malformed input
it("compares dec(38,10) quantities exactly without float drift", () => {
  // Number("1048576.9999999999") === 1048577 (17 significant digits round up in binary64),
  // so a float comparison misses the overflow at count 1048577; BigInt int-part comparison catches it.
  const drift = line("l1", { quantity: "1048576.9999999999", unit: "1" });
  const shared = occ("o-shared");
  const atBoundary = new Array<OccurrenceRow>(1048577).fill(shared);
  expect(checkOccurrenceCount([drift], atBoundary)).toEqual([
    expect.objectContaining({ code: "mfg-occurrence-overflow", subjectRef: "BomLine[0]" }),
  ]);
  const oneUnder = new Array<OccurrenceRow>(1048576).fill(shared);
  expect(checkOccurrenceCount([drift], oneUnder)).toEqual([]);
  const huge = line("l2", { quantity: "9007199254740993", unit: "1" });
  expect(checkOccurrenceCount([huge], [occ("o20", "l2")])).toEqual([]);
});

it("refuses a non-canonical decimal quantity instead of silently skipping", () => {
  for (const quantity of ["abc", "Infinity", "1e3", "0x2", "", "  5  ", "+5", ".5", "5.", "-3"]) {
    const bad = line("l1", { quantity });
    expect(() => checkOccurrenceCount([bad], [occ("o1")])).toThrow(ManufacturedStructureRefusal);
  }
});

// MINOR-4: UCUM length code validation and undefined placement
it("refuses a placement with a non-length or whitespace-only lengthUnit", () => {
  const base = { translation: [1, 2, 3], rotation: [0, 0, 0, 1] };
  for (const lengthUnit of ["kg", "   ", "invalid", ""]) {
    expect(checkOccurrencePlacement([occ("o1", "l1", { ...base, lengthUnit })])).toEqual([
      expect.objectContaining({ code: "mfg-placement-invalid", subjectRef: "Occurrence[0]" }),
    ]);
  }
  expect(checkOccurrencePlacement([occ("o1", "l1", { ...base, lengthUnit: "mm" })])).toEqual([]);
  expect(checkOccurrencePlacement([occ("o1", "l1", { ...base, lengthUnit: "m" })])).toEqual([]);
});

it("refuses an undefined placement where the schema requires null or a value", () => {
  // Built inline: the occ() helper defaults placement to null, which would mask undefined.
  const undef: OccurrenceRow = { id: "o1", bomLineId: "l1", index: 1, label: "o1", placement: undefined };
  expect(checkOccurrencePlacement([undef])).toEqual([
    expect.objectContaining({ code: "mfg-placement-invalid", subjectRef: "Occurrence[0]" }),
  ]);
  expect(checkOccurrencePlacement([occ("o1", "l1", null)])).toEqual([]);
});

// MINOR-5: date comparison, not lexicographic strings
it("compares effectivity dates as dates, not lexicographic strings", () => {
  const wrongLex = [line("l1", { effectiveFrom: "2026-2-1", effectiveTo: "2026-10-1" })];
  expect(checkBomLineEffectivity(wrongLex)).toEqual([]);
  const wrongDate = [line("l2", { effectiveFrom: "2026-10-1", effectiveTo: "2026-2-1" })];
  expect(checkBomLineEffectivity(wrongDate)).toEqual([
    expect.objectContaining({ code: "mfg-effectivity-range-invalid", subjectRef: "BomLine[0]" }),
  ]);
});

// MINOR-6: remaining edge cases — 3-node cycle, tail into cycle
it("refuses a 3-node cycle and a tail leading into a cycle", () => {
  const three = [
    line("l1", { parentItemId: "a", componentItemId: "b" }),
    line("l2", { parentItemId: "b", componentItemId: "c" }),
    line("l3", { parentItemId: "c", componentItemId: "a" }),
  ];
  expect(checkBomAcyclicity(three).map(d => d.code)).toEqual([
    "mfg-bom-cycle", "mfg-bom-cycle", "mfg-bom-cycle",
  ]);
  const tail = [
    line("l1", { parentItemId: "a", componentItemId: "b" }),
    line("l2", { parentItemId: "b", componentItemId: "c" }),
    line("l3", { parentItemId: "c", componentItemId: "b" }),
    line("l4", { parentItemId: "tail", componentItemId: "a" }),
  ];
  expect(checkBomAcyclicity(tail).map(d => d.code)).toEqual([
    "mfg-bom-cycle", "mfg-bom-cycle",
  ]);
});
