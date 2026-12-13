import { describe, expect, it } from "vitest";
import { admit, only } from "./bpmn-comparison-admit.js";
import type { Obj } from "./bpmn-comparison-fixtures.js";
import { comparisonTree, mutated } from "./bpmn-comparison-tree.js";

/** `document:` is 9 UTF-16 units, so a 191-unit Definitions id gives exactly 200. */
const withDefinitionsId = (units: number): Obj => {
  const tree = comparisonTree();
  tree.id = `D${"a".repeat(units - 1)}`;
  return tree;
};

describe("BPMN comparison refusal boundaries (§3.2, §6.1)", () => {
  it("accepts a derived document id of 200 UTF-16 units and refuses 201", () => {
    const at200 = withDefinitionsId(191), at201 = withDefinitionsId(192);
    const accepted = admit(at200);
    expect(accepted.ok).toBe(true);
    expect(accepted.ok && accepted.bundle.document.documentId).toHaveLength(200);
    expect(only(admit(at201))).toBe("sheet-meta-field-invalid");
    expect(admit(at201).diagnostics[0]).toEqual(expect.objectContaining({
      code: "sheet-meta-field-invalid", path: "/documentId", severity: "error", origin: "engram",
    }));
  });

  it("lets the unsupported collaboration root win over the role bindings", () => {
    const collaboration = mutated((roots) => {
      roots.unshift({ $type: "bpmn:Collaboration", id: "Collaboration_Main" });
    });
    expect(only(admit(collaboration))).toBe("bpmn-comparison-unsupported-content");
    expect(only(admit(collaboration, { asIs: "Message_Shared" }))).toBe("bpmn-comparison-unsupported-content");
  });
});
