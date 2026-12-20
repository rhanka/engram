import { expect, it } from "vitest";
import { annotationsFor, checkAnnotations } from "../../src/manufactured/annotations.js";
import { checkControlPlan, listControlPlan } from "../../src/manufactured/control-plan.js";
import { checkInterfaces } from "../../src/manufactured/interfaces.js";
import { projectDesignView, projectManufacturingView } from "../../src/manufactured/manufacturing-view.js";
import { checkPrecedence } from "../../src/manufactured/process.js";
import { checkOperationScope, reportUninstalled } from "../../src/manufactured/process-checks.js";
import {
  ann, fixtureLines, fixtureOccs, fixtureOps, fixturePlans, fixtureRefs, iface, mfgLine, op,
  plan, req, viewInput,
} from "./process-fixtures.js";

const ops = [op("op-1", { sequence: 1 }), op("op-2", { sequence: 2 }), op("op-3", { sequence: 3 })];
const criticalReq = req("r-1", "def-mass", {
  upperLimit: "10", unit: "g", criticality: "critical", occurrenceId: "o1",
});

it("refuses an interface joining occurrences of two assemblies", () => {
  expect(checkInterfaces([iface("i-ok")], fixtureOccs, fixtureLines, fixtureRefs.items)).toEqual([]);
  const crossed = iface("i-x", { aOccurrenceId: "o1", bOccurrenceId: "o3" });
  expect(checkInterfaces([crossed], fixtureOccs, fixtureLines, fixtureRefs.items)).toEqual([
    expect.objectContaining({ severity: "error", code: "mfg-interface-scope-invalid", subjectRef: "Interface[0]" }),
  ]);
  const crossedB = iface("i-y", { assemblyItemId: "asm-b", aOccurrenceId: "o1", bOccurrenceId: "o3" });
  expect(checkInterfaces([crossedB], fixtureOccs, fixtureLines, fixtureRefs.items)).toEqual([
    expect.objectContaining({ code: "mfg-interface-scope-invalid", subjectRef: "Interface[0]" }),
  ]);
});

it("refuses a precedence contradicting the sequence", () => {
  expect(checkPrecedence([{ src: "op-1", dst: "op-2" }, { src: "op-2", dst: "op-3" }], ops)).toEqual([]);
  expect(checkPrecedence([{ src: "op-2", dst: "op-1" }], ops)).toEqual([
    expect.objectContaining({ severity: "error", code: "mfg-precedence-order-conflict", subjectRef: "precedes[0]" }),
  ]);
  expect(checkPrecedence([{ src: "op-3", dst: "op-3" }], ops)).toEqual([
    expect.objectContaining({ code: "mfg-precedence-order-conflict", subjectRef: "precedes[0]" }),
  ]);
  const otherPlan = [op("op-9", { planId: "plan-2", sequence: 4 })];
  expect(checkPrecedence([{ src: "op-1", dst: "op-9" }], [...ops, ...otherPlan])).toEqual([
    expect.objectContaining({ code: "mfg-precedence-order-conflict", subjectRef: "precedes[0]" }),
  ]);
});

it("refuses an operation acting on an occurrence outside its assembly", () => {
  const plans = [plan("plan-1")];
  const inside = { actsOn: [{ src: "op-1", dst: "o1", role: "install" as const }] };
  expect(checkOperationScope([ops[0]!], plans, inside, fixtureOccs, fixtureLines, [], fixtureRefs.items)).toEqual([]);
  const outside = { actsOn: [{ src: "op-1", dst: "o3", role: "install" as const }] };
  expect(checkOperationScope([ops[0]!], plans, outside, fixtureOccs, fixtureLines, [], fixtureRefs.items)).toEqual([
    expect.objectContaining({ severity: "error", code: "mfg-operation-scope-invalid", subjectRef: "actsOn[0]" }),
  ]);
});

it("reports occurrences and lines never installed by any operation", () => {
  const bulk = mfgLine("l-bulk", { parentItemId: "asm-a", componentItemId: "part-c", unit: "kg", quantity: "0.5" });
  const lines = [...fixtureLines, bulk];
  const operations = [op("op-1", { sequence: 1 }), op("op-2", { sequence: 2 })];
  const actsOn = [{ src: "op-1", dst: "o1", role: "install" as const }];
  const consumes = [{ src: "op-2", dst: "l-bulk", quantity: "0.5" }];
  expect(reportUninstalled(plan("plan-1"), operations, actsOn, consumes, fixtureOccs, lines)).toEqual([
    expect.objectContaining({ severity: "warning", code: "mfg-uninstalled-occurrence", subjectRef: "BomLine[1]" }),
    expect.objectContaining({ severity: "warning", code: "mfg-uninstalled-occurrence", subjectRef: "Occurrence[1]" }),
  ]);
  const full = [...actsOn, { src: "op-2", dst: "o2", role: "install" as const }];
  expect(reportUninstalled(plan("plan-1"), operations, full, consumes, fixtureOccs, lines)).toEqual([]);
});

it("refuses an annotation without a target", () => {
  expect(checkAnnotations([
    ann("a-op", { operationId: "op-1" }), ann("a-occ", { occurrenceId: "o1" }),
    ann("a-item", { itemId: "part-b" }), ann("a-feat", { featureId: "f-1" }),
    ann("a-multi", { operationId: "op-1", itemId: "part-b" }),
  ])).toEqual([]);
  expect(checkAnnotations([ann("a-none")])).toEqual([
    expect.objectContaining({ severity: "error", code: "mfg-annotation-target-missing", subjectRef: "Annotation[0]" }),
  ]);
});

it("flags a critical requirement no operation verifies", () => {
  expect(checkControlPlan([criticalReq], [], fixtureOps, fixturePlans, fixtureRefs)).toEqual([
    expect.objectContaining({ severity: "error", code: "mfg-requirement-unverified", subjectRef: "Requirement[0]" }),
  ]);
  expect(checkControlPlan([criticalReq], [{ src: "op-1", dst: "r-1" }], fixtureOps, fixturePlans, fixtureRefs)).toEqual([]);
  expect(checkControlPlan([criticalReq], [{ src: "op-9", dst: "r-1" }], fixtureOps, fixturePlans, fixtureRefs)).toEqual([
    expect.objectContaining({ code: "mfg-requirement-unverified", subjectRef: "Requirement[0]" }),
  ]);
});

it("exempts a critical or major requirement when verificationMethod is calculation", () => {
  const calc = req("r-calc", "def-mass", {
    upperLimit: "10", unit: "g", criticality: "critical", verificationMethod: "calculation", occurrenceId: "o1",
  });
  const majorCalc = req("r-major", "def-mass", {
    upperLimit: "10", unit: "g", criticality: "major", verificationMethod: "calculation", occurrenceId: "o1",
  });
  expect(checkControlPlan([calc, majorCalc], [], fixtureOps, fixturePlans, fixtureRefs)).toEqual([]);
  const incoming = req("r-in", "def-mass", {
    upperLimit: "10", unit: "g", criticality: "critical", verificationMethod: "incoming-inspection", occurrenceId: "o1",
  });
  expect(checkControlPlan([incoming], [], fixtureOps, fixturePlans, fixtureRefs)).toEqual([
    expect.objectContaining({ code: "mfg-requirement-unverified", subjectRef: "Requirement[0]" }),
  ]);
  const minor = req("r-min", "def-mass", { upperLimit: "10", unit: "g", criticality: "minor", occurrenceId: "o1" });
  expect(checkControlPlan([minor], [], fixtureOps, fixturePlans, fixtureRefs)).toEqual([]);
});

it("lists the control plan as operation and requirement pairs", () => {
  const r2 = req("r-2", "def-mass", { upperLimit: "10", unit: "g", occurrenceId: "o2" });
  const verifies = [{ src: "op-2", dst: "r-1" }, { src: "op-1", dst: "r-2" }, { src: "op-1", dst: "r-1" }];
  expect(listControlPlan(verifies, fixtureOps, [criticalReq, r2])).toEqual([
    { planId: "plan-1", operationId: "op-1", sequence: 1, requirementId: "r-1" },
    { planId: "plan-1", operationId: "op-1", sequence: 1, requirementId: "r-2" },
    { planId: "plan-1", operationId: "op-2", sequence: 2, requirementId: "r-1" },
  ]);
  expect(listControlPlan([{ src: "op-9x", dst: "r-1" }], fixtureOps, [criticalReq])).toEqual([]);
});

it("projects the manufacturing view without storing a second tree", () => {
  const snapshot = JSON.stringify(viewInput);
  const view = projectManufacturingView(viewInput);
  expect(JSON.stringify(viewInput)).toBe(snapshot);
  expect(Object.isFrozen(view)).toBe(true);
  expect(projectManufacturingView(viewInput)).toEqual(view);
  const serialized = JSON.stringify(view);
  expect(serialized).not.toContain("parentItemId");
  expect(serialized).not.toContain("placement");
  expect(view.plans).toHaveLength(1);
  const steps = view.plans[0]!.steps;
  expect(steps.map(s => s.operationId)).toEqual(["op-1", "op-2"]);
  expect(steps[0]).toMatchObject({
    sequence: 1, workCentreId: "wc-1", yieldsItemId: "part-b",
    actsOnOccurrenceIds: ["o1"], actsOnInterfaceIds: ["if-1"], usesToolItemIds: ["tool-1"],
  });
  expect(steps[1]).toMatchObject({ actsOnOccurrenceIds: ["o2"], consumesLineIds: ["l-bulk"] });
  expect(view.manufacturingOnlyLineIds).toEqual(["l-bulk", "l-mfg-occ"]);
});

it("keeps manufacturing-only lines out of the design view", () => {
  const design = projectDesignView(viewInput);
  expect(design.lineIds).toEqual(["l1", "l2"]);
  expect(design.occurrenceIds).toEqual(["o1", "o2"]);
  const mfg = projectManufacturingView(viewInput);
  expect(mfg.manufacturingOnlyLineIds).toEqual(["l-bulk", "l-mfg-occ"]);
  expect(JSON.stringify(mfg)).toContain("l-mfg-occ");
  expect(JSON.stringify(design)).not.toContain("l-mfg-occ");
  expect(JSON.stringify(design)).not.toContain("o9");
});
