import { expect, it } from "vitest";
import { checkOperations, checkPlans } from "../../src/manufactured/process.js";
import { checkWorkCentres } from "../../src/manufactured/process-workcentres.js";
import { fixtureItems, op, plan, wc } from "./process-fixtures.js";

const opsFor = (...planIds: string[]) => planIds.map((id, i) => op(`op-${id}`, { planId: id, sequence: i + 1 }));

it("refuses a plan not anchored on an assembly, with a mismatched configuration, or without operation", () => {
  expect(checkPlans([plan("plan-1")], opsFor("plan-1"), fixtureItems)).toEqual([]);
  expect(checkPlans([plan("plan-bad", { assemblyItemId: "part-b" })], opsFor("plan-bad"), fixtureItems)).toEqual([
    expect.objectContaining({ severity: "error", code: "mfg-plan-invalid", subjectRef: "AssemblyPlan[0]" }),
  ]);
  expect(checkPlans([plan("plan-empty")], [], fixtureItems)).toEqual([
    expect.objectContaining({ code: "mfg-plan-invalid", subjectRef: "AssemblyPlan[0]" }),
  ]);
  expect(checkPlans([plan("plan-ghost", { assemblyItemId: "asm-9" })], opsFor("plan-ghost"), fixtureItems)).toEqual([
    expect.objectContaining({ severity: "refusal", code: "mfg-trace-unresolved", subjectRef: "AssemblyPlan[0]" }),
  ]);
  const configs = [{ id: "cfg-1", rootItemId: "asm-b" }, { id: "cfg-2", rootItemId: "asm-a" }];
  expect(checkPlans([plan("plan-cfg", { configurationId: "cfg-1" })], opsFor("plan-cfg"), fixtureItems, configs)).toEqual([
    expect.objectContaining({ code: "mfg-plan-invalid", subjectRef: "AssemblyPlan[0]" }),
  ]);
  expect(checkPlans([plan("plan-ok", { configurationId: "cfg-2" })], opsFor("plan-ok"), fixtureItems, configs)).toEqual([]);
});

it("refuses duplicate plan labels and duplicate operation sequences", () => {
  const dupPlans = [plan("plan-1", { label: "Assembly" }), plan("plan-2", { label: "Assembly" })];
  expect(checkPlans(dupPlans, opsFor("plan-1", "plan-2"), fixtureItems)).toEqual([
    expect.objectContaining({ severity: "error", code: "mfg-identity-duplicate", subjectRef: "AssemblyPlan[1]" }),
  ]);
  const dupOps = [op("op-1", { sequence: 1 }), op("op-2", { sequence: 1 })];
  expect(checkOperations(dupOps, [plan("plan-1")])).toEqual([
    expect.objectContaining({ code: "mfg-identity-duplicate", subjectRef: "Operation[1]" }),
  ]);
});

it("refuses out-of-range operation attributes and unresolved references", () => {
  const bad = [
    op("op-seq", { sequence: 0 }),
    op("op-operators", { sequence: 2, operators: 0 }),
    op("op-duration", { sequence: 3, durationMinutes: "-5" }),
    op("op-decimal", { sequence: 4, durationMinutes: "1e3" }),
    op("op-plan", { sequence: 5, planId: "plan-9" }),
    op("op-wc", { sequence: 6, workCentreId: "wc-9" }),
    op("op-yields", { sequence: 7, yieldsItemId: "item-9" }),
  ];
  // Deterministic order: refusals first (severity rank), then errors, then subjectRef.
  expect(checkOperations(bad, [plan("plan-1")], [], fixtureItems)).toEqual([
    expect.objectContaining({ severity: "refusal", code: "mfg-decimal-invalid", subjectRef: "Operation[3]" }),
    expect.objectContaining({ severity: "refusal", code: "mfg-trace-unresolved", subjectRef: "Operation[4]" }),
    expect.objectContaining({ severity: "refusal", code: "mfg-trace-unresolved", subjectRef: "Operation[5]" }),
    expect.objectContaining({ severity: "refusal", code: "mfg-trace-unresolved", subjectRef: "Operation[6]" }),
    expect.objectContaining({ severity: "error", code: "mfg-range-invalid", subjectRef: "Operation[0]" }),
    expect.objectContaining({ severity: "error", code: "mfg-range-invalid", subjectRef: "Operation[1]" }),
    expect.objectContaining({ severity: "error", code: "mfg-range-invalid", subjectRef: "Operation[2]" }),
  ]);
});

it("refuses a work centre hierarchy cycle or an unresolved parent", () => {
  const ok = [wc("wc-1"), wc("wc-2", { parentWorkCentreId: "wc-1" }), wc("wc-3", { parentWorkCentreId: "wc-2" })];
  expect(checkWorkCentres(ok)).toEqual([]);
  const cyclic = [wc("wc-1", { parentWorkCentreId: "wc-2" }), wc("wc-2", { parentWorkCentreId: "wc-1" })];
  expect(checkWorkCentres(cyclic)).toEqual([
    expect.objectContaining({ severity: "error", code: "mfg-bom-cycle", subjectRef: "WorkCentre[0]" }),
    expect.objectContaining({ severity: "error", code: "mfg-bom-cycle", subjectRef: "WorkCentre[1]" }),
  ]);
  expect(checkWorkCentres([wc("wc-9", { parentWorkCentreId: "wc-9" })])).toEqual([
    expect.objectContaining({ code: "mfg-bom-cycle", subjectRef: "WorkCentre[0]" }),
  ]);
  expect(checkWorkCentres([wc("wc-7", { parentWorkCentreId: "wc-9" })])).toEqual([
    expect.objectContaining({ severity: "refusal", code: "mfg-trace-unresolved", subjectRef: "WorkCentre[0]" }),
  ]);
});

it("flags only real cycle nodes, not tails leading into a cycle", () => {
  // wc-tail -> wc-1 -> wc-2 -> wc-1: wc-tail is not on the cycle and must not be flagged.
  const tail = [
    wc("wc-tail", { parentWorkCentreId: "wc-1" }),
    wc("wc-1", { parentWorkCentreId: "wc-2" }),
    wc("wc-2", { parentWorkCentreId: "wc-1" }),
  ];
  expect(checkWorkCentres(tail)).toEqual([
    expect.objectContaining({ severity: "error", code: "mfg-bom-cycle", subjectRef: "WorkCentre[1]" }),
    expect.objectContaining({ severity: "error", code: "mfg-bom-cycle", subjectRef: "WorkCentre[2]" }),
  ]);
});
