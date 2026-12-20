import type { AnnotationRow, AssemblyPlanRow, FeatureRow, InterfaceRow, ItemRow, OperationRow, WorkCentreRow } from "../../src/manufactured/plan-types.js";
import type { BomLineRow, OccurrenceRow } from "../../src/manufactured/structure-rules.js";
import { line, req } from "./rollup-fixtures.js";

export const item = (id: string, over: Partial<ItemRow> = {}): ItemRow => ({
  id, label: id, partNumber: `PN-${id}`, revision: "A", itemKind: "part", makeOrBuy: "buy", ...over,
});
export const assembly = (id: string): ItemRow => item(id, { itemKind: "assembly", makeOrBuy: "make" });

export const occ = (id: string, bomLineId: string, index = 1): OccurrenceRow =>
  ({ id, bomLineId, index, label: id, placement: null });

export const feature = (id: string, itemId: string): FeatureRow =>
  ({ id, itemId, code: id, featureKind: "form", featureClass: "mounting-hole", label: id });

export const iface = (id: string, over: Partial<InterfaceRow> = {}): InterfaceRow => ({
  id, assemblyItemId: "asm-a", aOccurrenceId: "o1", bOccurrenceId: "o2", aFeatureId: null,
  bFeatureId: null, joinMode: "screw", mobility: "fixed", fastenerLineId: null, ...over,
});

export const plan = (id: string, over: Partial<AssemblyPlanRow> = {}): AssemblyPlanRow =>
  ({ id, assemblyItemId: "asm-a", configurationId: null, label: id, ...over });

export const op = (id: string, over: Partial<OperationRow> = {}): OperationRow => ({
  id, planId: "plan-1", sequence: 1, operationKind: "install", label: id, instruction: `Do ${id}`,
  durationMinutes: null, operators: 1, skill: null, workCentreId: null, yieldsItemId: null, ...over,
});

export const wc = (id: string, over: Partial<WorkCentreRow> = {}): WorkCentreRow =>
  ({ id, label: id, kind: "work-center", parentWorkCentreId: null, ...over });

export const ann = (id: string, over: Partial<AnnotationRow> = {}): AnnotationRow => ({
  id, kind: "note", text: `Text of ${id}`, operationId: null, occurrenceId: null,
  itemId: null, featureId: null, ...over,
});

export const mfgLine = (id: string, over: Partial<BomLineRow> = {}): BomLineRow =>
  line(id, { lineScope: "manufacturing-only", ...over });

/** Synthetic fixture: asm-a owns l1/o1 and l2/o2; asm-b owns l3/o3. */
export const fixtureItems: ItemRow[] = [assembly("asm-a"), assembly("asm-b"), item("part-b"), item("part-c")];
export const fixtureLines: BomLineRow[] = [
  line("l1", { parentItemId: "asm-a", componentItemId: "part-b" }),
  line("l2", { parentItemId: "asm-a", componentItemId: "part-c" }),
  line("l3", { parentItemId: "asm-b", componentItemId: "part-b" }),
];
export const fixtureOccs: OccurrenceRow[] = [occ("o1", "l1"), occ("o2", "l2"), occ("o3", "l3")];

/** Shared plan/operation fixture: plan-1 for asm-a, plan-2 for asm-b. */
export const fixturePlans = [plan("plan-1"), plan("plan-2", { assemblyItemId: "asm-b" })];
export const fixtureOps = [
  op("op-1", { sequence: 1 }), op("op-2", { sequence: 2 }),
  op("op-9", { planId: "plan-2", sequence: 1 }),
];
export const fixtureRefs = {
  items: fixtureItems, lines: fixtureLines, occurrences: fixtureOccs, features: [], interfaces: [],
};

/** Shared view fixture: asm-a with design lines l1/l2 plus manufacturing-only l-bulk/l-mfg-occ. */
export const viewBulk = mfgLine("l-bulk", { parentItemId: "asm-a", componentItemId: "part-c", unit: "kg", quantity: "0.5" });
export const viewMfgOcc = mfgLine("l-mfg-occ", { parentItemId: "asm-a", componentItemId: "part-b" });
export const viewLines = [...fixtureLines, viewBulk, viewMfgOcc];
export const viewOccs = [...fixtureOccs, occ("o9", "l-mfg-occ")];
export const viewInput = {
  rootItemId: "asm-a",
  lines: viewLines,
  occurrences: viewOccs,
  plans: [plan("plan-1")],
  operations: [
    op("op-1", { sequence: 1, workCentreId: "wc-1", yieldsItemId: "part-b" }),
    op("op-2", { sequence: 2 }),
  ],
  actsOn: [
    { src: "op-1", dst: "o1", role: "install" as const },
    { src: "op-2", dst: "o2", role: "install" as const },
  ],
  consumes: [{ src: "op-2", dst: "l-bulk", quantity: "0.5" }],
  actsOnInterface: [{ src: "op-1", dst: "if-1", effect: "make" as const }],
  usesTool: [{ src: "op-1", dst: "tool-1" }],
};

export { line, req };
