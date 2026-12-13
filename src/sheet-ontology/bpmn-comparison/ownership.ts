// §5.2 step 3: the profile's structural check does not establish BPMN ownership.
// A boundary event attaches to a sibling Activity, carries an event definition
// and never has an incoming flow; a default names an outgoing, conditional-free
// SequenceFlow of its owner in the same immediate container.
import { comparisonFault, sortComparisonDiagnostics, type BpmnComparisonDiagnostic } from "./codes.js";
import type { IndexedNode, SemanticIndex } from "./semantic-index.js";
import { isPlainObject } from "../../bpmn-profile/tree-types.js";

type Fault = (code: "bpmn-comparison-scope-invalid" | "bpmn-comparison-profile-invalid",
  subjectRef: string, path: string, message: string) => void;

const NON_INTERRUPTING = new Set(["ErrorEventDefinition", "CancelEventDefinition", "CompensateEventDefinition"]);

/** The concrete types of the inline and referenced event definitions of a catch event. */
function eventDefinitionTypes(node: IndexedNode, semantic: SemanticIndex): readonly string[] {
  const types: string[] = [], inline = node.node["eventDefinitions"], refs = node.node["eventDefinitionRef"];
  if (Array.isArray(inline)) for (const item of inline) {
    const type = isPlainObject(item) && typeof item["$type"] === "string" ? item["$type"] : "";
    if (type.startsWith("bpmn:")) types.push(type.slice("bpmn:".length));
  }
  if (Array.isArray(refs)) for (const raw of refs) {
    const target = typeof raw === "string" ? semantic.byId.get(raw) : undefined;
    if (target !== undefined) types.push(target.localType);
  }
  return types;
}

function checkBoundary(node: IndexedNode, semantic: SemanticIndex, fault: Fault): void {
  const attached = node.node["attachedToRef"];
  const activity = typeof attached === "string" ? semantic.byId.get(attached) : undefined;
  if (activity !== undefined && (node.flowContainer === undefined || activity.flowContainer !== node.flowContainer)) {
    fault("bpmn-comparison-scope-invalid", node.recordId, `${node.path}.attachedToRef`,
      `boundary event ${node.id} must attach to an Activity of its own immediate flow container`);
    return;
  }
  const definitions = eventDefinitionTypes(node, semantic);
  if (definitions.length === 0) {
    fault("bpmn-comparison-profile-invalid", node.recordId, node.path,
      `boundary event ${node.id} needs an inline or referenced event definition`);
    return;
  }
  const fed = semantic.nodes.some((other) => other.flowContainer === node.flowContainer
    && other.localType === "SequenceFlow" && other.node["targetRef"] === node.id);
  if (fed) {
    fault("bpmn-comparison-profile-invalid", node.recordId, `${node.path}.incoming`,
      `boundary event ${node.id} must have no incoming sequence flow`);
    return;
  }
  if (node.node["cancelActivity"] === false && definitions.some((type) => NON_INTERRUPTING.has(type))) {
    fault("bpmn-comparison-profile-invalid", node.recordId, `${node.path}.cancelActivity`,
      `boundary event ${node.id} cannot set cancelActivity false with ${definitions.join(", ")}`);
  }
}

function checkDefault(node: IndexedNode, semantic: SemanticIndex, fault: Fault): void {
  const raw = node.node["default"];
  if (typeof raw !== "string") return;
  const flow = semantic.byId.get(raw);
  if (flow === undefined) return;
  if (flow.node["sourceRef"] !== node.id || flow.flowContainer !== node.flowContainer) {
    fault("bpmn-comparison-scope-invalid", node.recordId, `${node.path}.default`,
      `default ${raw} must be an outgoing sequence flow of ${node.id} in its own container`);
    return;
  }
  if (flow.node["conditionExpression"] !== undefined) {
    fault("bpmn-comparison-profile-invalid", node.recordId, `${flow.path}.conditionExpression`,
      `the default flow ${raw} must carry no condition`);
  }
}

/** Supplementary semantic rules of §5.2 step 3, after reference resolution. */
export function checkModelOwnership(semantic: SemanticIndex): readonly BpmnComparisonDiagnostic[] {
  const faults: BpmnComparisonDiagnostic[] = [];
  const fault: Fault = (code, subjectRef, path, message) =>
    faults.push(comparisonFault(code, subjectRef, path, message));
  for (const node of semantic.nodes) {
    if (semantic.treeIndex.isSubtype(node.localType, "BoundaryEvent")) checkBoundary(node, semantic, fault);
    checkDefault(node, semantic, fault);
  }
  return sortComparisonDiagnostics(faults);
}
