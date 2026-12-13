import { describe, expect, it } from "vitest";
import {
  admitBpmnComparison, MATCH_FAMILIES, type Admission,
} from "../src/sheet-ontology/bpmn-comparison/index.js";
import { callActivity, subProcess, task, type Obj } from "./bpmn-comparison-fixtures.js";
import { BINDING, comparisonTree, mutated } from "./bpmn-comparison-tree.js";

const admit = (matches: readonly { asIs: string; toBe: string }[], tree: Obj = comparisonTree()): Admission =>
  admitBpmnComparison(tree, { ...BINDING, matches });
const faults = (result: Admission): readonly string[] =>
  result.diagnostics.map((fault) => `${fault.code} ${fault.path}`);
const pairs = (result: Admission): readonly string[] =>
  result.ok ? result.bundle.pairs.matches.map((pair) => `${pair.family} ${pair.asIs} ${pair.toBe}`) : faults(result);

/** Both sides of every family in §2, the Definitions-level resource included. */
function eightFamilies(): Obj {
  return mutated((roots) => {
    const [before, after] = roots as Obj[];
    before.flowElements = [...(before.flowElements as Obj[]), subProcess("Sub_Before", [task("Task_Inner_Before")]), callActivity("Call_Before")];
    after.flowElements = [...(after.flowElements as Obj[]), subProcess("Sub_After", [task("Task_Inner_After")]), callActivity("Call_After")];
  });
}

describe("BPMN comparison pairing (§2)", () => {
  it("allows an empty list and keeps the two roots as the only implicit pair", () => {
    const result = admit([]);
    expect(result.ok).toBe(true);
    expect(result.ok && result.bundle.pairs.matches).toEqual([]);
    expect(result.ok && result.bundle.pairs.root).toEqual({ asIs: "Process_Before", toBe: "Process_After" });
  });

  it("sorts the pairs by family in note order then by BPMN id", () => {
    const listed = [
      { asIs: "Flow_Review_Before", toBe: "Flow_Review_After" },
      { asIs: "Resource_Operator", toBe: "Resource_Clerk" },
      { asIs: "Lane_Before", toBe: "Lane_After" },
      { asIs: "Start_Before", toBe: "Start_After" },
      { asIs: "Task_Review", toBe: "Task_ReviewAfter" },
      { asIs: "Gateway_Approved", toBe: "Gateway_ApprovedAfter" },
      { asIs: "Sub_Before", toBe: "Sub_After" },
      { asIs: "Call_Before", toBe: "Call_After" },
    ];
    expect(pairs(admit(listed, eightFamilies()))).toEqual([
      "task Task_Review Task_ReviewAfter", "subprocess Sub_Before Sub_After",
      "event Start_Before Start_After", "gateway Gateway_Approved Gateway_ApprovedAfter",
      "call-activity Call_Before Call_After", "lane Lane_Before Lane_After",
      "sequence-flow Flow_Review_Before Flow_Review_After", "resource Resource_Operator Resource_Clerk",
    ]);
    expect([...MATCH_FAMILIES]).toHaveLength(8);
  });

  it("refuses a process root pair, a family mismatch and an end from the other side", () => {
    expect(faults(admit([{ asIs: "Process_Before", toBe: "Process_After" }]))).toEqual([
      "bpmn-comparison-correspondence-invalid /matches/0/asIs",
      "bpmn-comparison-correspondence-invalid /matches/0/toBe",
    ]);
    expect(faults(admit([{ asIs: "Task_Review", toBe: "Gateway_ApprovedAfter" }])))
      .toEqual(["bpmn-comparison-correspondence-invalid /matches/0"]);
    expect(faults(admit([{ asIs: "Lane_After", toBe: "Lane_After" }])))
      .toEqual(["bpmn-comparison-correspondence-invalid /matches/0/asIs"]);
  });

  it("refuses an end that does not resolve and a repeated end on either side", () => {
    expect(faults(admit([{ asIs: "Task_Missing", toBe: "Task_ReviewAfter" }])))
      .toEqual(["bpmn-comparison-correspondence-invalid /matches/0/asIs"]);
    expect(faults(admit([
      { asIs: "Task_Review", toBe: "Task_ReviewAfter" },
      { asIs: "Task_Review", toBe: "Task_ReviewAfter" },
    ]))).toEqual([
      "bpmn-comparison-correspondence-invalid /matches/1/asIs",
      "bpmn-comparison-correspondence-invalid /matches/1/toBe",
    ]);
  });

  it("pairs a one-sided, directly used resource and refuses a shared one", () => {
    expect(pairs(admit([{ asIs: "Resource_Operator", toBe: "Resource_Clerk" }])))
      .toEqual(["resource Resource_Operator Resource_Clerk"]);
    expect(faults(admit([{ asIs: "Resource_Manager", toBe: "Resource_Clerk" }])))
      .toEqual(["bpmn-comparison-correspondence-invalid /matches/0/asIs"]);
    expect(faults(admit([{ asIs: "Resource_Operator", toBe: "Resource_Manager" }])))
      .toEqual(["bpmn-comparison-correspondence-invalid /matches/0/toBe"]);
  });

  it("reports every refused match of a list, in list order", () => {
    const result = admit([{ asIs: "Task_Review", toBe: "Task_Missing" }, { asIs: "Task_Missing", toBe: "Task_ReviewAfter" }]);
    expect(faults(result)).toEqual([
      "bpmn-comparison-correspondence-invalid /matches/0/toBe",
      "bpmn-comparison-correspondence-invalid /matches/1/asIs",
    ]);
    expect(result.ok).toBe(false);
    expect(result.bundle).toBeNull();
  });
});
