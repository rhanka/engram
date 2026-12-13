// §2 structural refusals of the comparison scope: an unsupported root, a typed
// reference that leaves its state or lands outside its kind and type, and a
// sequence flow whose ends are not flow elements of the same container.
import type { BpmnTreeIndex } from "../../bpmn-profile/tree-types.js";
import { admitsType, slotKinds } from "./record-kinds.js";
import type { ComparisonSide } from "./scope.js";
import type { SemanticIndex } from "./semantic-index.js";

export type Fault = (code: "bpmn-comparison-state-invalid" | "bpmn-comparison-scope-invalid"
  | "bpmn-comparison-reference-invalid" | "bpmn-comparison-unsupported-content",
  subjectRef: string, path: string, message: string) => void;

/** §2/§5.3: collaboration and choreography roots are outside this format. */
export function checkAdmittedRoots(semantic: SemanticIndex, fault: Fault): void {
  for (const root of semantic.roots) {
    if (semantic.treeIndex.isSubtype(root.localType, "Collaboration")) {
      fault("bpmn-comparison-unsupported-content", root.recordId, root.path,
        "a collaboration root is outside the comparison format");
    }
  }
}

/** §2 bullets 3 and 4: typed targets resolve by kind and type, and never leave their state. */
export function checkReferences(
  semantic: SemanticIndex,
  sides: ReadonlyMap<string, ComparisonSide>,
  fault: Fault,
): void {
  const treeIndex: BpmnTreeIndex = semantic.treeIndex;
  for (const reference of semantic.references) {
    const { from, target } = reference;
    if (target === undefined) {
      fault("bpmn-comparison-reference-invalid", from.recordId, reference.path,
        `reference ${reference.targetId} does not resolve to a record of this document`);
      continue;
    }
    if (!slotKinds(reference.slot.type, treeIndex).has(target.kind)
      || !admitsType(reference.slot, target.localType, treeIndex)) {
      fault("bpmn-comparison-reference-invalid", from.recordId, reference.path,
        `${target.recordId} is not an allowed ${reference.slot.type} target of ${reference.slot.declaringType}.${reference.slot.name}`);
      continue;
    }
    const fromSide = sides.get(from.ownerRoot ?? ""), targetSide = sides.get(target.ownerRoot ?? "");
    if (fromSide !== undefined && targetSide !== undefined && fromSide !== targetSide) {
      fault("bpmn-comparison-scope-invalid", from.recordId, reference.path,
        `a ${fromSide} record must not refer to the ${targetSide} tree`);
    } else if (fromSide === undefined && targetSide !== undefined && from.ownerRoot !== undefined) {
      fault("bpmn-comparison-scope-invalid", from.recordId, reference.path,
        `declaration ${from.ownerRoot} must not refer into the ${targetSide} tree`);
    }
  }
}

/** §2: a sequence flow and both its ends are direct flow elements of one container. */
export function checkFlowContainers(semantic: SemanticIndex, fault: Fault): void {
  for (const flow of semantic.nodes) {
    if (!semantic.treeIndex.isSubtype(flow.localType, "SequenceFlow")) continue;
    for (const end of ["sourceRef", "targetRef"] as const) {
      const raw = flow.node[end];
      if (typeof raw !== "string") continue;
      const target = semantic.byId.get(raw);
      if (target === undefined) continue;
      if (flow.flowContainer === undefined || target.flowContainer !== flow.flowContainer) {
        fault("bpmn-comparison-scope-invalid", flow.recordId, `${flow.path}.${end}`,
          `sequence flow ${flow.id} and ${raw} must be direct flow elements of one container`);
      }
    }
  }
}
