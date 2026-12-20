import { expect, it } from "vitest";
import { checkControlPlan } from "../../src/manufactured/control-plan.js";
import {
  feature, fixtureItems, fixtureLines, fixtureOps, fixturePlans, fixtureRefs, iface, item, line, req,
} from "./process-fixtures.js";

const criticalReq = req("r-1", "def-mass", {
  upperLimit: "10", unit: "g", criticality: "critical", occurrenceId: "o1",
});

it("refuses verifies edges with unresolved endpoints", () => {
  expect(checkControlPlan([criticalReq], [{ src: "op-9x", dst: "r-1" }], fixtureOps, fixturePlans, fixtureRefs)).toEqual([
    expect.objectContaining({ severity: "refusal", code: "mfg-trace-unresolved", subjectRef: "verifies[0]" }),
    expect.objectContaining({ severity: "error", code: "mfg-requirement-unverified", subjectRef: "Requirement[0]" }),
  ]);
  expect(checkControlPlan([criticalReq], [{ src: "op-1", dst: "r-9" }], fixtureOps, fixturePlans, fixtureRefs)).toEqual([
    expect.objectContaining({ severity: "refusal", code: "mfg-trace-unresolved", subjectRef: "verifies[0]" }),
    expect.objectContaining({ severity: "error", code: "mfg-requirement-unverified", subjectRef: "Requirement[0]" }),
  ]);
});

it("considers every assembly scope of a reusable part, independent of line order", () => {
  // part-b is used by asm-a (l1) and asm-b (l3): a critical requirement on part-b is
  // verified by a plan for EITHER using assembly, whichever line appears first.
  const shared = req("r-shared", "def-mass", {
    upperLimit: "10", unit: "g", criticality: "critical", itemId: "part-b",
  });
  expect(checkControlPlan([shared], [{ src: "op-1", dst: "r-shared" }], fixtureOps, fixturePlans, fixtureRefs)).toEqual([]);
  expect(checkControlPlan([shared], [{ src: "op-9", dst: "r-shared" }], fixtureOps, fixturePlans, fixtureRefs)).toEqual([]);
  // Reversing the line order must not change the verdict.
  const reversed = { ...fixtureRefs, lines: [...fixtureLines].reverse() };
  expect(checkControlPlan([shared], [{ src: "op-9", dst: "r-shared" }], fixtureOps, fixturePlans, reversed)).toEqual([]);
  expect(checkControlPlan([shared], [], fixtureOps, fixturePlans, reversed)).toEqual([
    expect.objectContaining({ code: "mfg-requirement-unverified", subjectRef: "Requirement[0]" }),
  ]);
});

it("accepts verification from an ancestor assembly of the subject scope", () => {
  // A requirement on o3 (asm-b) is verified by plan-1 (asm-a) only if asm-b is nested in asm-a.
  const nestedLines = [...fixtureLines, line("l4", { parentItemId: "asm-a", componentItemId: "asm-b" })];
  const refs = { ...fixtureRefs, lines: nestedLines };
  const onO3 = req("r-o3", "def-mass", { upperLimit: "10", unit: "g", criticality: "critical", occurrenceId: "o3" });
  expect(checkControlPlan([onO3], [{ src: "op-1", dst: "r-o3" }], fixtureOps, fixturePlans, refs)).toEqual([]);
  // Without the nesting line, plan-1 (asm-a) does not cover asm-b's occurrence.
  expect(checkControlPlan([onO3], [{ src: "op-1", dst: "r-o3" }], fixtureOps, fixturePlans, fixtureRefs)).toEqual([
    expect.objectContaining({ code: "mfg-requirement-unverified", subjectRef: "Requirement[0]" }),
  ]);
});

it("fails closed on a dangling requirement subject FK", () => {
  // A dangling subject FK must refuse (mfg-trace-unresolved) and never count as verified,
  // even when an unrelated verifies edge exists.
  const dangling = [
    req("r-g1", "def-mass", { upperLimit: "10", unit: "g", criticality: "critical", itemId: "part-ghost" }),
    req("r-g2", "def-mass", { upperLimit: "10", unit: "g", criticality: "critical", bomLineId: "l-ghost" }),
    req("r-g3", "def-mass", { upperLimit: "10", unit: "g", criticality: "critical", occurrenceId: "o-ghost" }),
    req("r-g4", "def-mass", { upperLimit: "10", unit: "g", criticality: "critical", featureId: "f-ghost" }),
    req("r-g5", "def-mass", { upperLimit: "10", unit: "g", criticality: "critical", interfaceId: "if-ghost" }),
    req("r-g6", "def-mass", { upperLimit: "10", unit: "g", criticality: "critical", operationId: "op-ghost" }),
  ];
  for (const r of dangling) {
    expect(checkControlPlan([r], [{ src: "op-1", dst: r.id }], fixtureOps, fixturePlans, fixtureRefs)).toEqual([
      expect.objectContaining({ severity: "refusal", code: "mfg-trace-unresolved", subjectRef: "Requirement[0]" }),
      expect.objectContaining({ severity: "error", code: "mfg-requirement-unverified", subjectRef: "Requirement[0]" }),
    ]);
  }
});

it("treats a valid orphan item as having no owning assembly", () => {
  // A valid Item referenced by no BomLine is an orphan: any resolvable verifies edge
  // counts (recorded judgment call, spec gap §8.1 T3).
  const refs = { ...fixtureRefs, items: [...fixtureItems, item("part-orphan")] };
  const r = req("r-orphan", "def-mass", {
    upperLimit: "10", unit: "g", criticality: "critical", itemId: "part-orphan",
  });
  expect(checkControlPlan([r], [{ src: "op-9", dst: "r-orphan" }], fixtureOps, fixturePlans, refs)).toEqual([]);
  expect(checkControlPlan([r], [], fixtureOps, fixturePlans, refs)).toEqual([
    expect.objectContaining({ code: "mfg-requirement-unverified", subjectRef: "Requirement[0]" }),
  ]);
});

it("resolves feature and interface subjects to their owning assembly", () => {
  const refs = { ...fixtureRefs, features: [feature("f-b", "part-b")], interfaces: [iface("if-1")] };
  const onFeature = req("r-f", "def-mass", {
    upperLimit: "10", unit: "g", criticality: "critical", featureId: "f-b",
  });
  // f-b belongs to part-b, used by asm-a and asm-b: either plan verifies.
  expect(checkControlPlan([onFeature], [{ src: "op-9", dst: "r-f" }], fixtureOps, fixturePlans, refs)).toEqual([]);
  const onIface = req("r-i", "def-mass", {
    upperLimit: "10", unit: "g", criticality: "critical", interfaceId: "if-1",
  });
  expect(checkControlPlan([onIface], [{ src: "op-1", dst: "r-i" }], fixtureOps, fixturePlans, refs)).toEqual([]);
  expect(checkControlPlan([onIface], [{ src: "op-9", dst: "r-i" }], fixtureOps, fixturePlans, refs)).toEqual([
    expect.objectContaining({ code: "mfg-requirement-unverified", subjectRef: "Requirement[0]" }),
  ]);
});
