import { describe, expect, it } from "vitest";
import { admit, codes, only } from "./bpmn-comparison-admit.js";
import { comparisonTree, mutated } from "./bpmn-comparison-tree.js";
import {
  boundaryEvent, errorEventDef, flow, subProcess, wireFlowEnds,
} from "./bpmn-comparison-fixtures.js";

describe("BPMN comparison model ownership (§5.2 step 3)", () => {
  const withBoundary = (patch: Record<string, unknown>, mutate?: (elements: Record<string, unknown>[]) => void) =>
    mutated((roots) => {
      const before = roots[0]!, elements = before.flowElements as Record<string, unknown>[];
      const boundary = elements.find((element) => element.id === "Boundary_Before")!;
      Object.assign(boundary, patch);
      mutate?.(elements);
      before.flowElements = elements;
    });

  it("accepts a sibling boundary event and an owned default flow", () => {
    expect(codes(admit(comparisonTree()))).toEqual([]);
  });

  it("refuses a boundary event attached outside its immediate flow container", () => {
    const nested = mutated((roots) => {
      const before = roots[0]!;
      before.flowElements = [...(before.flowElements as Record<string, unknown>[]),
        subProcess("SubProcess_Work", [boundaryEvent("Boundary_Inner", "Task_Review", [errorEventDef("ErrDef_Inner", "Error_Only")])])];
    });
    expect(only(admit(nested))).toBe("bpmn-comparison-scope-invalid");
  });

  it("refuses a boundary event without an event definition or with an incoming flow", () => {
    const bare = mutated((roots) => {
      const before = roots[0]!, elements = before.flowElements as Record<string, unknown>[];
      delete (elements.find((element) => element.id === "Boundary_Before") as Record<string, unknown>).eventDefinitions;
    });
    expect(only(admit(bare))).toBe("bpmn-comparison-profile-invalid");
    expect(only(admit(withBoundary({ cancelActivity: false })))).toBe("bpmn-comparison-profile-invalid");
    const incoming = mutated((roots) => {
      const before = roots[0]!, elements = before.flowElements as Record<string, unknown>[];
      before.flowElements = wireFlowEnds([...elements, flow("Flow_Boundary_In", "Task_Rekey", "Boundary_Before")]);
    });
    expect(only(admit(incoming))).toBe("bpmn-comparison-profile-invalid");
  });

  it("refuses a default flow owned by another source and a conditional default", () => {
    const foreign = mutated((roots) => {
      const before = roots[0]!, elements = before.flowElements as Record<string, unknown>[];
      const gatewayBefore = elements.find((element) => element.id === "Gateway_Approved")!;
      Object.assign(gatewayBefore, { default: "Flow_Start_Before" });
      before.flowElements = elements;
    });
    expect(only(admit(foreign))).toBe("bpmn-comparison-scope-invalid");
    const conditional = mutated((roots) => {
      const before = roots[0]!, elements = before.flowElements as Record<string, unknown>[];
      const fallback = elements.find((element) => element.id === "Flow_No_Before")!;
      Object.assign(fallback, { conditionExpression: { $type: "bpmn:FormalExpression", id: "Cond_No", body: "no" } });
      before.flowElements = elements;
    });
    expect(only(admit(conditional))).toBe("bpmn-comparison-profile-invalid");
  });

  it("refuses a boundary event that attaches to a non-Activity", () => {
    const wrong = mutated((roots) => {
      const before = roots[0]!, elements = before.flowElements as Record<string, unknown>[];
      const boundary = elements.find((element) => element.id === "Boundary_Before")!;
      Object.assign(boundary, { attachedToRef: "Gateway_Approved" });
      before.flowElements = elements;
    });
    expect(only(admit(wrong))).toBe("bpmn-comparison-reference-invalid");
  });
});
