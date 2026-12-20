import { expect, it } from "vitest";
import { checkJoinDuplicates } from "../../src/manufactured/process.js";
import { checkOperationScope, reportUninstalled } from "../../src/manufactured/process-checks.js";
import { fixtureItems, fixtureLines, fixtureOccs, iface, item, line, occ, op, plan } from "./process-fixtures.js";

const plans = [plan("plan-1")];
const ops = [op("op-1", { sequence: 1 }), op("op-2", { sequence: 2 })];
const toolItem = item("tool-1", { itemKind: "tool" });

it("validates consumes quantity and endpoint resolution", () => {
  const ok = { consumes: [{ src: "op-1", dst: "l1", quantity: "0.5" }] };
  expect(checkOperationScope(ops, plans, ok, fixtureOccs, fixtureLines, [], fixtureItems)).toEqual([]);
  const zero = { consumes: [{ src: "op-1", dst: "l1", quantity: "0" }] };
  expect(checkOperationScope(ops, plans, zero, fixtureOccs, fixtureLines, [], fixtureItems)).toEqual([
    expect.objectContaining({ severity: "error", code: "mfg-range-invalid", subjectRef: "consumes[0]" }),
  ]);
  const negative = { consumes: [{ src: "op-1", dst: "l1", quantity: "-1" }] };
  expect(checkOperationScope(ops, plans, negative, fixtureOccs, fixtureLines, [], fixtureItems)).toEqual([
    expect.objectContaining({ severity: "error", code: "mfg-range-invalid", subjectRef: "consumes[0]" }),
  ]);
  const badDecimal = { consumes: [{ src: "op-1", dst: "l1", quantity: "1e3" }] };
  expect(checkOperationScope(ops, plans, badDecimal, fixtureOccs, fixtureLines, [], fixtureItems)).toEqual([
    expect.objectContaining({ severity: "refusal", code: "mfg-decimal-invalid", subjectRef: "consumes[0]" }),
  ]);
  const ghostLine = { consumes: [{ src: "op-1", dst: "l-9", quantity: "1" }] };
  expect(checkOperationScope(ops, plans, ghostLine, fixtureOccs, fixtureLines, [], fixtureItems)).toEqual([
    expect.objectContaining({ severity: "refusal", code: "mfg-trace-unresolved", subjectRef: "consumes[0]" }),
  ]);
  const ghostOp = { consumes: [{ src: "op-9", dst: "l1", quantity: "1" }] };
  expect(checkOperationScope(ops, plans, ghostOp, fixtureOccs, fixtureLines, [], fixtureItems)).toEqual([
    expect.objectContaining({ severity: "refusal", code: "mfg-trace-unresolved", subjectRef: "consumes[0]" }),
  ]);
});

it("validates actsOnInterface and usesTool endpoint resolution", () => {
  const interfaces = [iface("if-1")];
  const okInterface = { actsOnInterface: [{ src: "op-1", dst: "if-1", effect: "make" as const }] };
  expect(checkOperationScope(ops, plans, okInterface, fixtureOccs, fixtureLines, interfaces, fixtureItems)).toEqual([]);
  const ghostInterface = { actsOnInterface: [{ src: "op-1", dst: "if-9", effect: "make" as const }] };
  expect(checkOperationScope(ops, plans, ghostInterface, fixtureOccs, fixtureLines, interfaces, fixtureItems)).toEqual([
    expect.objectContaining({ severity: "refusal", code: "mfg-trace-unresolved", subjectRef: "actsOnInterface[0]" }),
  ]);
  const items = [...fixtureItems, toolItem];
  const okTool = { usesTool: [{ src: "op-1", dst: "tool-1" }] };
  expect(checkOperationScope(ops, plans, okTool, fixtureOccs, fixtureLines, [], items)).toEqual([]);
  const notTool = { usesTool: [{ src: "op-1", dst: "part-b" }] };
  expect(checkOperationScope(ops, plans, notTool, fixtureOccs, fixtureLines, [], items)).toEqual([
    expect.objectContaining({ severity: "error", code: "mfg-operation-scope-invalid", subjectRef: "usesTool[0]" }),
  ]);
  const ghostTool = { usesTool: [{ src: "op-1", dst: "tool-9" }] };
  expect(checkOperationScope(ops, plans, ghostTool, fixtureOccs, fixtureLines, [], items)).toEqual([
    expect.objectContaining({ severity: "refusal", code: "mfg-trace-unresolved", subjectRef: "usesTool[0]" }),
  ]);
});

it("refuses unresolved actsOn endpoints", () => {
  const ghostOcc = { actsOn: [{ src: "op-1", dst: "o-9", role: "install" as const }] };
  expect(checkOperationScope(ops, plans, ghostOcc, fixtureOccs, fixtureLines, [], fixtureItems)).toEqual([
    expect.objectContaining({ severity: "refusal", code: "mfg-trace-unresolved", subjectRef: "actsOn[0]" }),
  ]);
  const ghostSrc = { actsOn: [{ src: "op-9", dst: "o1", role: "install" as const }] };
  expect(checkOperationScope(ops, plans, ghostSrc, fixtureOccs, fixtureLines, [], fixtureItems)).toEqual([
    expect.objectContaining({ severity: "refusal", code: "mfg-trace-unresolved", subjectRef: "actsOn[0]" }),
  ]);
});

it("refuses duplicate (src, dst) join edges", () => {
  const edges = {
    precedes: [{ src: "op-1", dst: "op-2" }, { src: "op-1", dst: "op-2" }],
    actsOn: [{ src: "op-1", dst: "o1", role: "install" as const }, { src: "op-1", dst: "o1", role: "install" as const }],
    consumes: [{ src: "op-1", dst: "l1", quantity: "1" }, { src: "op-1", dst: "l1", quantity: "2" }],
    actsOnInterface: [{ src: "op-1", dst: "if-1", effect: "make" as const }, { src: "op-1", dst: "if-1", effect: "break" as const }],
    usesTool: [{ src: "op-1", dst: "tool-1" }, { src: "op-1", dst: "tool-1" }],
    verifies: [{ src: "op-1", dst: "r-1" }, { src: "op-1", dst: "r-1" }],
  };
  const diags = checkJoinDuplicates(edges);
  expect(diags).toEqual([
    expect.objectContaining({ severity: "error", code: "mfg-identity-duplicate", subjectRef: "actsOnInterface[1]" }),
    expect.objectContaining({ severity: "error", code: "mfg-identity-duplicate", subjectRef: "actsOn[1]" }),
    expect.objectContaining({ severity: "error", code: "mfg-identity-duplicate", subjectRef: "consumes[1]" }),
    expect.objectContaining({ severity: "error", code: "mfg-identity-duplicate", subjectRef: "precedes[1]" }),
    expect.objectContaining({ severity: "error", code: "mfg-identity-duplicate", subjectRef: "usesTool[1]" }),
    expect.objectContaining({ severity: "error", code: "mfg-identity-duplicate", subjectRef: "verifies[1]" }),
  ]);
  // Distinct pairs pass.
  expect(checkJoinDuplicates({ precedes: [{ src: "op-1", dst: "op-2" }, { src: "op-2", dst: "op-1" }] })).toEqual([]);
});

it("does not flatten a nested sub-assembly into the parent plan scope", () => {
  // asm-a has line l-sub -> asm-b (occurrence o-sub); asm-b has l3/o3.
  // plan-sub (asm-b) installs o3; plan-1 (asm-a) installs o-sub.
  // plan-1 must NOT report l3/o3: plan-sub owns them.
  const subLines = [
    ...fixtureLines,
    line("l-sub", { parentItemId: "asm-a", componentItemId: "asm-b" }),
  ];
  const subOccs = [...fixtureOccs, occ("o-sub", "l-sub")];
  const allPlans = [plan("plan-1"), plan("plan-sub", { assemblyItemId: "asm-b" })];
  const allOps = [op("op-1"), op("op-sub", { planId: "plan-sub" })];
  const actsOn = [
    { src: "op-1", dst: "o-sub", role: "install" as const },
    { src: "op-1", dst: "o1", role: "install" as const },
    { src: "op-1", dst: "o2", role: "install" as const },
    { src: "op-sub", dst: "o3", role: "install" as const },
  ];
  // plan-1 sees only its own direct lines; o3/l3 belong to plan-sub.
  expect(reportUninstalled(allPlans[0]!, allOps, actsOn, [], subOccs, subLines, null, [], allPlans)).toEqual([]);
  // plan-sub sees only asm-b's direct lines; o3 is installed by op-sub.
  expect(reportUninstalled(allPlans[1]!, allOps, actsOn, [], subOccs, subLines, null, [], allPlans)).toEqual([]);
  // Without passing plans, plan-1 does not know plan-sub exists and still scopes to direct lines.
  const diags = reportUninstalled(allPlans[0]!, allOps, actsOn, [], subOccs, subLines);
  expect(diags).toEqual([]);
  // If op-sub never installs o3, plan-sub reports it (not plan-1).
  const noSub = actsOn.filter(e => e.dst !== "o3");
  expect(reportUninstalled(allPlans[1]!, allOps, noSub, [], subOccs, subLines, null, [], allPlans)).toEqual([
    expect.objectContaining({ severity: "warning", code: "mfg-uninstalled-occurrence", subjectRef: "BomLine[2]" }),
    expect.objectContaining({ severity: "warning", code: "mfg-uninstalled-occurrence", subjectRef: "Occurrence[2]" }),
  ]);
  expect(reportUninstalled(allPlans[0]!, allOps, noSub, [], subOccs, subLines, null, [], allPlans)).toEqual([]);
});

it("counts only install-role actsOn edges as coverage", () => {
  const lines = [...fixtureLines];
  const inspectOnly = [{ src: "op-1", dst: "o1", role: "inspect" as const }];
  const diags = reportUninstalled(plan("plan-1"), ops, inspectOnly, [], fixtureOccs, lines);
  // o1 is only inspected, not installed: it is still reported, as are o2 and l2.
  expect(diags).toEqual([
    expect.objectContaining({ code: "mfg-uninstalled-occurrence", subjectRef: "BomLine[0]" }),
    expect.objectContaining({ code: "mfg-uninstalled-occurrence", subjectRef: "BomLine[1]" }),
    expect.objectContaining({ code: "mfg-uninstalled-occurrence", subjectRef: "Occurrence[0]" }),
    expect.objectContaining({ code: "mfg-uninstalled-occurrence", subjectRef: "Occurrence[1]" }),
  ]);
  const removeOnly = [{ src: "op-1", dst: "o1", role: "remove" as const }];
  expect(reportUninstalled(plan("plan-1"), ops, removeOnly, [], fixtureOccs, lines)).toHaveLength(4);
  const install = [{ src: "op-1", dst: "o1", role: "install" as const }];
  expect(reportUninstalled(plan("plan-1"), ops, install, [], fixtureOccs, lines)).toHaveLength(2);
});

it("refuses a configuration mismatch with the plan configurationId", () => {
  const cfgPlan = plan("plan-cfg", { configurationId: "cfg-1" });
  const cfg = { id: "cfg-2", rootItemId: "asm-a" };
  expect(reportUninstalled(cfgPlan, ops, [], [], fixtureOccs, fixtureLines, cfg)).toEqual([
    expect.objectContaining({ severity: "refusal", code: "mfg-trace-unresolved", subjectRef: "AssemblyPlan:plan-cfg" }),
  ]);
  const matching = { id: "cfg-1", rootItemId: "asm-a" };
  expect(reportUninstalled(cfgPlan, ops, [], [], fixtureOccs, fixtureLines, matching)).not.toEqual([
    expect.objectContaining({ severity: "refusal" }),
  ]);
});
