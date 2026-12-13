import { describe, expect, it } from "vitest";
import { BPMN_V2_PIN } from "../src/bpmn-profile/bundle.js";
import { NATIVE_DIAGRAM_PROFILE_PINS } from "../src/sheet-ontology/metamodel-pins.js";
import { admit, codes, only } from "./bpmn-comparison-admit.js";
import { comparisonTree, mutated } from "./bpmn-comparison-tree.js";
import { serviceTask, subProcess } from "./bpmn-comparison-fixtures.js";

describe("BPMN comparison semantic scope (§2)", () => {
  it("reads the two process trees, keeps Definitions common and sorts the declarations", () => {
    const result = admit(comparisonTree());
    expect(codes(result)).toEqual([]);
    expect(result.ok).toBe(true);
    const scope = result.ok ? result.bundle.scope : null;
    expect(scope?.states["as-is"].processId).toBe("Process_Before");
    expect(scope?.states["to-be"].processId).toBe("Process_After");
    expect(scope?.scopeOf.get("Task_Review")?.scope).toBe("as-is");
    expect(scope?.scopeOf.get("Task_ReviewAfter")?.scope).toBe("to-be");
    expect(scope?.scopeOf.get("Definitions_Comparison")?.scope).toBe("common");
    expect(scope?.declarations.map((d) => d.id)).toEqual([
      "Message_Shared", "Signal_Unused", "Error_Only", "ItemDefinition_Detail",
      "Resource_Manager", "Resource_Operator", "Resource_Clerk", "Interface_Service",
    ]);
  });

  it("refuses a third process root and a role claim that names no process", () => {
    const three = mutated((roots) => roots.splice(2, 0, { $type: "bpmn:Process", id: "Process_Third" }));
    expect(only(admit(three))).toBe("bpmn-comparison-state-invalid");
    expect(only(admit(comparisonTree(), { asIs: "Message_Shared" }))).toBe("bpmn-comparison-state-invalid");
    expect(only(admit(comparisonTree(), { toBe: "Process_Before" }))).toBe("bpmn-comparison-state-invalid");
  });

  it("reaches shared, one-sided and transitive declarations and leaves the unreferenced one alone", () => {
    const result = admit(comparisonTree());
    const scope = result.ok ? result.bundle.scope : null;
    const states = (id: string): readonly string[] => scope?.scopeOf.get(id)?.states ?? [];
    expect(states("Message_Shared")).toEqual(["as-is", "to-be"]);
    expect(states("ItemDefinition_Detail")).toEqual(["as-is", "to-be"]);
    expect(states("Error_Only")).toEqual(["as-is"]);
    expect(states("Operation_Operate")).toEqual(["as-is"]);
    expect(states("Signal_Unused")).toEqual([]);
    expect(scope?.scopeOf.get("Signal_Unused")?.scope).toBe("declaration");
  });

  it("refuses a typed reference that crosses the two states", () => {
    const cross = mutated((roots) => {
      const after = roots[1]!;
      after.artifacts = [{ $type: "bpmn:Association", id: "Assoc_Cross", sourceRef: "Note_Before", targetRef: "Task_ReviewAfter" }];
    });
    expect(only(admit(cross))).toBe("bpmn-comparison-scope-invalid");
  });

  it("refuses a shared declaration that refers into a process tree", () => {
    const global = mutated((roots) => roots.push({
      $type: "bpmn:GlobalTask", id: "Global_Shared",
      ioBinding: [{ $type: "bpmn:InputOutputBinding", inputDataRef: "InputSet_Before",
        outputDataRef: "OutputSet_Before", operationRef: "Operation_Operate" }],
    }));
    expect(only(admit(global))).toBe("bpmn-comparison-scope-invalid");
  });

  it("refuses a sequence flow that crosses a nested container", () => {
    const nested = mutated((roots) => {
      const before = roots[0]!, elements = before.flowElements as Record<string, unknown>[];
      const review = elements.find((element) => element.id === "Task_Review")!;
      const { incoming: _in, outgoing: _out, ...bare } = review;
      before.flowElements = [...elements.filter((element) => element.id !== "Task_Review"),
        subProcess("SubProcess_Work", [bare])];
    });
    expect(only(admit(nested))).toBe("bpmn-comparison-scope-invalid");
  });

  it("refuses duplicate and profile-illegal BPMN IDs", () => {
    const duplicate = mutated((roots) => {
      const after = roots[1]!;
      after.flowElements = [...(after.flowElements as Record<string, unknown>[]),
        serviceTask("Task_ReviewAfter")];
    });
    expect(only(admit(duplicate))).toBe("bpmn-comparison-id-conflict");
    const illegal = mutated((roots) => {
      const after = roots[1]!;
      after.flowElements = [...(after.flowElements as Record<string, unknown>[]), serviceTask("_Task")];
    });
    expect(only(admit(illegal))).toBe("bpmn-comparison-id-conflict");
  });

  it("owns every record of a containment subtree, synthetic identities included", () => {
    const result = admit(comparisonTree());
    if (!result.ok) throw new Error(only(result));
    const { scope, document } = result.bundle;
    const owned = [...Object.keys(document.entities), ...Object.keys(document.ports),
      ...Object.keys(document.relations).filter((key) => !/^relation:[01]\./.test(key))];
    expect(owned.filter((key) => !scope.recordScopeOf.has(key))).toEqual([]);
    expect(scope.recordScopeOf.get("entity:0.Process_Before.ioBinding.0")).toEqual({ scope: "as-is", states: ["as-is"] });
    expect(scope.recordScopeOf.get("relation:Flow_Review_Before")).toEqual({ scope: "as-is", states: ["as-is"] });
    expect(scope.recordScopeOf.get("entity:Operation_Operate")).toEqual({ scope: "declaration", states: ["as-is"] });
    expect(scope.recordScopeOf.get("entity:Definitions_Comparison")).toEqual({ scope: "common", states: ["as-is", "to-be"] });
    expect(scope.states["as-is"].records).toEqual(expect.arrayContaining([
      "entity:Process_Before", "entity:0.Process_Before.ioBinding.0", "port:DataInput_Request",
    ]));
    expect(scope.states["as-is"].records).not.toContain("entity:Task_ReviewAfter");
    expect([...scope.scopeOf.keys()].filter((key) => key.includes(":"))).toEqual([]);
  });

  it("pins the exact bpmn@2 profile and derives the document and record IDs", () => {
    const result = admit(comparisonTree());
    if (!result.ok) throw new Error(only(result));
    const { document, profile } = result.bundle;
    expect(document.documentId).toBe("document:Definitions_Comparison");
    expect(document.schemaVersion).toEqual({ major: 1, minor: 1 });
    expect(document.revision).toBe(0);
    expect(document.profileRefs).toEqual(["bpmn@2"]);
    expect(Object.values(document.entities)[0]?.profile).toBe("bpmn@2");
    const authoritative = NATIVE_DIAGRAM_PROFILE_PINS.filter((pin) => pin.profileId === "bpmn@2");
    expect(authoritative).toHaveLength(1);
    expect(Object.keys(profile).sort()).toEqual([
      "artifactDigest", "contentDigest", "engramPackageVersion", "lifecycle", "metamodel", "profileId", "ref",
    ]);
    expect({ metamodel: profile.metamodel, ref: profile.ref, contentDigest: profile.contentDigest })
      .toEqual({ metamodel: BPMN_V2_PIN.id, ref: BPMN_V2_PIN.version, contentDigest: BPMN_V2_PIN.contentDigest });
    expect(profile).toEqual(authoritative[0]);
  });
});
