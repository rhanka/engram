import { expect, it } from "vitest";
import { projectDesignView, projectManufacturingView } from "../../src/manufactured/manufacturing-view.js";
import { fixtureLines, fixtureOccs, line, mfgLine, occ, op, plan } from "./process-fixtures.js";

it("includes sub-assembly plans and nested lines in the projected views", () => {
  const nestedLines = [...fixtureLines, line("l4", { parentItemId: "asm-a", componentItemId: "asm-b" })];
  const nestedPlans = [plan("plan-1"), plan("plan-sub", { assemblyItemId: "asm-b" })];
  const nestedOps = [
    op("op-1", { sequence: 2 }), op("op-0", { sequence: 1 }),
    op("op-sub", { planId: "plan-sub", sequence: 1 }),
  ];
  const view = projectManufacturingView({
    rootItemId: "asm-a", lines: nestedLines, occurrences: fixtureOccs, plans: nestedPlans, operations: nestedOps,
  });
  expect(view.plans.map(p => p.planId)).toEqual(["plan-1", "plan-sub"]);
  expect(view.plans[0]!.steps.map(s => s.operationId)).toEqual(["op-0", "op-1"]); // sequence order
  const design = projectDesignView({
    rootItemId: "asm-a", lines: nestedLines, occurrences: fixtureOccs, plans: [], operations: [],
  });
  expect(design.lineIds).toEqual(["l1", "l2", "l3", "l4"]);
  expect(design.occurrenceIds).toEqual(["o1", "o2", "o3"]);
});

it("does not traverse manufacturing-only lines into the design view", () => {
  // asm-kit is reachable from asm-a ONLY through the manufacturing-only line l-kit.
  // Its design line l-inner and occurrence o-inner must not leak into the EBOM view.
  const kitLines = [
    ...fixtureLines,
    mfgLine("l-kit", { parentItemId: "asm-a", componentItemId: "asm-kit" }),
    line("l-inner", { parentItemId: "asm-kit", componentItemId: "part-b" }),
  ];
  const kitOccs = [...fixtureOccs, occ("o-inner", "l-inner")];
  const input = {
    rootItemId: "asm-a", lines: kitLines, occurrences: kitOccs, plans: [], operations: [],
  };
  const design = projectDesignView(input);
  expect(design.lineIds).toEqual(["l1", "l2"]);
  expect(design.occurrenceIds).toEqual(["o1", "o2"]);
  expect(JSON.stringify(design)).not.toContain("l-inner");
  expect(JSON.stringify(design)).not.toContain("o-inner");
  // The manufacturing view still sees the manufacturing-only line and the nested plan.
  const mfg = projectManufacturingView({
    ...input,
    plans: [plan("plan-1"), plan("plan-kit", { assemblyItemId: "asm-kit" })],
    operations: [op("op-1"), op("op-kit", { planId: "plan-kit" })],
  });
  expect(mfg.manufacturingOnlyLineIds).toContain("l-kit");
  expect(mfg.plans.map(p => p.planId)).toEqual(["plan-1", "plan-kit"]);
});

it("keeps design reachability through design lines at any depth", () => {
  // A design line nested under a design line is included, at any depth.
  const chained = [
    line("l-a", { parentItemId: "asm-a", componentItemId: "asm-mid" }),
    line("l-b", { parentItemId: "asm-mid", componentItemId: "part-b" }),
  ];
  const design = projectDesignView({
    rootItemId: "asm-a", lines: chained, occurrences: [occ("o-b", "l-b")], plans: [], operations: [],
  });
  expect(design.lineIds).toEqual(["l-a", "l-b"]);
  expect(design.occurrenceIds).toEqual(["o-b"]);
});
