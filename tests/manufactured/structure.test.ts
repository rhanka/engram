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

const line = (id: string, over: Partial<BomLineRow> = {}): BomLineRow => ({
  id, parentItemId: "asm-a", componentItemId: "part-b", findNumber: "1",
  quantity: "1", unit: "1", procuredQuantity: null, selection: "required",
  alternativeGroup: null, isDefaultChoice: false, lineScope: "design",
  effectiveFrom: null, effectiveTo: null, ...over,
});
const occ = (id: string, bomLineId = "l1", placement: unknown = null): OccurrenceRow =>
  ({ id, bomLineId, index: 1, label: id, placement });

it("refuses a bill of materials cycle", () => {
  const acyclic = [
    line("l1", { parentItemId: "asm-a", componentItemId: "asm-b" }),
    line("l2", { parentItemId: "asm-b", componentItemId: "part-c" }),
  ];
  expect(checkBomAcyclicity(acyclic)).toEqual([]);
  const cyclic = [
    line("l1", { parentItemId: "asm-a", componentItemId: "asm-b" }),
    line("l2", { parentItemId: "asm-b", componentItemId: "asm-a" }),
  ];
  expect(checkBomAcyclicity(cyclic).map(d => d.code)).toEqual(["mfg-bom-cycle", "mfg-bom-cycle"]);
  const self = [line("l3", { parentItemId: "asm-a", componentItemId: "asm-a" })];
  expect(checkBomAcyclicity(self).map(d => d.code)).toEqual(["mfg-bom-cycle"]);
});

it("refuses two default choices in one alternative group", () => {
  const group = { parentItemId: "asm-a", alternativeGroup: "g1", selection: "one-of" } as const;
  const single = [line("l1", { ...group, isDefaultChoice: true }), line("l2", group)];
  expect(checkDefaultChoices(single)).toEqual([]);
  const twoGroups = [
    line("l1", { ...group, isDefaultChoice: true }),
    line("l2", { ...group, alternativeGroup: "g2", isDefaultChoice: true }),
  ];
  expect(checkDefaultChoices(twoGroups)).toEqual([]);
  const clash = [line("l1", { ...group, isDefaultChoice: true }), line("l2", { ...group, isDefaultChoice: true })];
  expect(checkDefaultChoices(clash)).toEqual([
    expect.objectContaining({ code: "mfg-config-conflict", subjectRef: "BomLine[1]" }),
  ]);
});

it("refuses a configuration selecting two lines of one group", () => {
  const group = { parentItemId: "asm-a", alternativeGroup: "g1", selection: "one-of" } as const;
  const lines = [
    line("l1", { ...group, componentItemId: "part-b" }),
    line("l2", { ...group, componentItemId: "part-c" }),
    line("l3", { parentItemId: "asm-x", componentItemId: "part-d" }),
  ];
  const config: ConfigurationRow = { id: "cfg-1", rootItemId: "asm-a" };
  expect(checkConfigurationSelection(config, [{ src: "cfg-1", dst: "l1" }], lines)).toEqual([]);
  const two = [{ src: "cfg-1", dst: "l1" }, { src: "cfg-1", dst: "l2" }];
  expect(checkConfigurationSelection(config, two, lines)).toEqual([
    expect.objectContaining({ code: "mfg-config-conflict", subjectRef: "selects[1]" }),
  ]);
  expect(checkConfigurationSelection(config, [{ src: "cfg-1", dst: "l3" }], lines)).toEqual([
    expect.objectContaining({ code: "mfg-config-conflict", subjectRef: "selects[0]" }),
  ]);
});

it("refuses more occurrences than the line quantity", () => {
  const discrete = line("l1", { quantity: "2", unit: "1" });
  expect(checkOccurrenceCount([discrete], [occ("o1"), occ("o2")])).toEqual([]);
  expect(checkOccurrenceCount([discrete], [occ("o1"), occ("o2"), occ("o3")])).toEqual([
    expect.objectContaining({ code: "mfg-occurrence-overflow", subjectRef: "BomLine[0]" }),
  ]);
  const bulk = line("l2", { quantity: "0.5", unit: "kg" });
  expect(checkOccurrenceCount([bulk], [occ("o4", "l2"), occ("o5", "l2"), occ("o6", "l2")])).toEqual([]);
  const each = line("l3", { quantity: "1", unit: "{each}" });
  expect(checkOccurrenceCount([each], [occ("o7", "l3"), occ("o8", "l3")])).toEqual([
    expect.objectContaining({ code: "mfg-occurrence-overflow" }),
  ]);
});

it("refuses a placement outside the fixed schema", () => {
  const valid = { translation: [1, 2, 3], rotation: [0, 0, 0, 1], lengthUnit: "mm" };
  expect(checkOccurrencePlacement([occ("o1", "l1", valid), occ("o2")])).toEqual([]);
  const bad: unknown[] = [
    { translation: [1, 2], rotation: [0, 0, 0, 1], lengthUnit: "mm" },
    { translation: [1, 2, 3], rotation: [0, 0, 0, 2], lengthUnit: "mm" },
    { translation: [1, 2, 3], rotation: [0, 0, 0, 1] },
    { translation: [1, 2, 3], rotation: [0, 0, 0, 1], lengthUnit: "mm", scale: 1 },
    { translation: [1, Number.NaN, 3], rotation: [0, 0, 0, 1], lengthUnit: "mm" },
    { translation: [1, Number.POSITIVE_INFINITY, 3], rotation: [0, 0, 0, 1], lengthUnit: "mm" },
    { translation: [1, 2, 3], rotation: [1, 1, 1, 1], lengthUnit: "mm" },
    "not-an-object",
  ];
  for (const placement of bad) {
    expect(checkOccurrencePlacement([occ("o1", "l1", placement)])).toEqual([
      expect.objectContaining({ code: "mfg-placement-invalid", subjectRef: "Occurrence[0]" }),
    ]);
  }
});

it("refuses an effectivity range with effectiveFrom after effectiveTo", () => {
  const ok = [
    line("l1", { effectiveFrom: "2026-01-01", effectiveTo: "2026-12-31" }),
    line("l2", { effectiveFrom: "2026-06-01", effectiveTo: "2026-06-01" }),
    line("l3", { effectiveFrom: "2026-01-01" }),
    line("l4"),
  ];
  expect(checkBomLineEffectivity(ok)).toEqual([]);
  const bad = [line("l5", { effectiveFrom: "2026-02-01", effectiveTo: "2026-01-01" })];
  expect(checkBomLineEffectivity(bad)).toEqual([
    expect.objectContaining({ code: "mfg-effectivity-range-invalid", subjectRef: "BomLine[0]" }),
  ]);
});
