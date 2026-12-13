
import {
  annotation, association, boundaryEvent, dataAssoc, dataInput, dataObjectRef, dataOutput, definitions,
  endEvent, errorEventDef, flow, gateway, lane, laneSet, messageEventDef, resourceRole, serviceTask,
  startEvent, task, wireFlowEnds, type Obj,
} from "./bpmn-comparison-fixtures.js";

/** The role claim of the canonical fixture: lot 1 binds semantic roots, not diagrams. */
export const BINDING = Object.freeze({ asIs: "Process_Before", toBe: "Process_After" });

const dataObject = (id: string): Obj => ({ $type: "bpmn:DataObject", id, isCollection: false });
const set = (type: string, id: string): Obj => ({ $type: `bpmn:${type}`, id });
const ioSpecification = (id: string, inputs: readonly Obj[], outputs: readonly Obj[]): Obj =>
  ({ $type: "bpmn:InputOutputSpecification", id, dataInputs: inputs, dataOutputs: outputs,
     inputSets: [set("InputSet", "InputSet_Before")], outputSets: [set("OutputSet", "OutputSet_Before")] });
const ioBinding = (inputDataRef: string, outputDataRef: string): Obj =>
  ({ $type: "bpmn:InputOutputBinding", inputDataRef, outputDataRef, operationRef: "Operation_Operate" });

const processBefore = (): Obj => ({
  $type: "bpmn:Process", id: "Process_Before",
  flowElements: wireFlowEnds([
    startEvent("Start_Before", { eventDefinitions: [messageEventDef("MsgDef_Before", "Message_Shared")] }),
    task("Task_Review", { dataInputAssociations: [dataAssoc("DataAssoc_Request", ["DataObjectRef_Request"], "DataInput_Request")] }),
    boundaryEvent("Boundary_Before", "Task_Review", [errorEventDef("ErrDef_Before", "Error_Only")]),
    gateway("Gateway_Approved", { default: "Flow_No_Before" }),
    task("Task_Rekey"), endEvent("End_Before"),
    flow("Flow_Start_Before", "Start_Before", "Task_Review"),
    flow("Flow_Review_Before", "Task_Review", "Gateway_Approved"),
    flow("Flow_Yes_Before", "Gateway_Approved", "Task_Rekey"),
    flow("Flow_No_Before", "Gateway_Approved", "End_Before"),
    dataObject("DataObject_Request"), dataObjectRef("DataObjectRef_Request", "DataObject_Request"),
  ]),
  laneSets: [laneSet("LaneSet_Before", [lane("Lane_Before", ["Task_Review"])])],
  artifacts: [annotation("Note_Before", "Review the request"),
    association("Assoc_Note", "Note_Before", "Flow_Review_Before")],
  resources: [resourceRole("Role_Mgr_Before", "Resource_Manager"), resourceRole("Role_Op_Before", "Resource_Operator")],
  ioSpecification: ioSpecification("Io_Before", [dataInput("DataInput_Request", { name: "Request" })],
    [dataOutput("DataOutput_Result", { name: "Result" })]),
  ioBinding: [ioBinding("InputSet_Before", "OutputSet_Before")],
});

const processAfter = (): Obj => ({
  $type: "bpmn:Process", id: "Process_After",
  flowElements: wireFlowEnds([
    startEvent("Start_After", { eventDefinitions: [messageEventDef("MsgDef_After", "Message_Shared")] }),
    serviceTask("Task_ReviewAfter"), gateway("Gateway_ApprovedAfter", { default: "Flow_End_After" }),
    endEvent("End_After"),
    flow("Flow_Start_After", "Start_After", "Task_ReviewAfter"),
    flow("Flow_Review_After", "Task_ReviewAfter", "Gateway_ApprovedAfter"),
    flow("Flow_End_After", "Gateway_ApprovedAfter", "End_After"),
  ]),
  laneSets: [laneSet("LaneSet_After", [lane("Lane_After", ["Task_ReviewAfter"])])],
  resources: [resourceRole("Role_Mgr_After", "Resource_Manager"), resourceRole("Role_Clerk_After", "Resource_Clerk")],
});

/** §2: two process trees plus Definitions-level declarations (shared, one-sided, unreferenced). */
export function comparisonTree(): Obj {
  return definitions([
    processBefore(), processAfter(),
    { $type: "bpmn:Message", id: "Message_Shared", name: "Shared request", itemRef: "ItemDefinition_Detail" },
    { $type: "bpmn:Signal", id: "Signal_Unused", name: "Unused" },
    { $type: "bpmn:Error", id: "Error_Only", name: "Only before" },
    { $type: "bpmn:ItemDefinition", id: "ItemDefinition_Detail", structureRef: "xsd:string",
      itemKind: "Information", isCollection: false },
    { $type: "bpmn:Resource", id: "Resource_Manager", name: "Manager" },
    { $type: "bpmn:Resource", id: "Resource_Operator", name: "Operator" },
    { $type: "bpmn:Resource", id: "Resource_Clerk", name: "Clerk" },
    { $type: "bpmn:Interface", id: "Interface_Service", name: "Service",
      operations: [{ $type: "bpmn:Operation", id: "Operation_Operate", name: "operate", inMessageRef: "Message_Shared" }] },
  ]);
}

/** A fresh copy so one test can mutate one root element without touching the next. */
export function mutated(mutate: (roots: Obj[], tree: Obj) => void): Obj {
  const tree = comparisonTree();
  const roots = tree.rootElements as Obj[];
  mutate(roots, tree);
  return tree;
}
