// Lot 1 fixtures: normal-form semantic trees for the BPMN comparison note §2.
// Every builder sets the explicit defaults N-1 requires and `wireFlowEnds`
// derives `incoming`/`outgoing` by N-3, so a fixture admits under bpmn@2 as-is.
export type Obj = Record<string, unknown>;

const activity = { isForCompensation: false, startQuantity: 1, completionQuantity: 1 };
const caught = { parallelMultiple: false };

export const messageEventDef = (id: string, messageRef: string): Obj =>
  ({ $type: "bpmn:MessageEventDefinition", id, messageRef });
export const errorEventDef = (id: string, errorRef: string): Obj =>
  ({ $type: "bpmn:ErrorEventDefinition", id, errorRef });
export const startEvent = (id: string, extra: Obj = {}): Obj =>
  ({ $type: "bpmn:StartEvent", id, isInterrupting: true, ...caught, ...extra });
export const endEvent = (id: string): Obj => ({ $type: "bpmn:EndEvent", id });
export const task = (id: string, extra: Obj = {}): Obj => ({ $type: "bpmn:Task", id, ...activity, ...extra });
export const serviceTask = (id: string, extra: Obj = {}): Obj =>
  ({ $type: "bpmn:ServiceTask", id, ...activity, ...extra });
export const subProcess = (id: string, flowElements: readonly Obj[], extra: Obj = {}): Obj =>
  ({ $type: "bpmn:SubProcess", id, triggeredByEvent: false, ...activity, flowElements, ...extra });
export const boundaryEvent = (id: string, attachedToRef: string, eventDefinitions: readonly Obj[]): Obj =>
  ({ $type: "bpmn:BoundaryEvent", id, attachedToRef, cancelActivity: true, ...caught, eventDefinitions });
export const callActivity = (id: string, extra: Obj = {}): Obj =>
  ({ $type: "bpmn:CallActivity", id, ...activity, ...extra });
export const gateway = (id: string, extra: Obj = {}): Obj =>
  ({ $type: "bpmn:ExclusiveGateway", id, gatewayDirection: "Diverging", ...extra });
export const flow = (id: string, sourceRef: string, targetRef: string): Obj =>
  ({ $type: "bpmn:SequenceFlow", id, sourceRef, targetRef });
export const laneSet = (id: string, lanes: readonly Obj[]): Obj => ({ $type: "bpmn:LaneSet", id, lanes });
export const lane = (id: string, flowNodeRef: readonly string[]): Obj => ({ $type: "bpmn:Lane", id, flowNodeRef });
export const resourceRole = (id: string, resourceRef: string): Obj =>
  ({ $type: "bpmn:ResourceRole", id, resourceRef });
export const dataInput = (id: string, extra: Obj = {}): Obj =>
  ({ $type: "bpmn:DataInput", id, isCollection: false, ...extra });
export const dataOutput = (id: string, extra: Obj = {}): Obj =>
  ({ $type: "bpmn:DataOutput", id, isCollection: false, ...extra });
export const dataObjectRef = (id: string, target: string): Obj =>
  ({ $type: "bpmn:DataObjectReference", id, dataObjectRef: target });
export const dataAssoc = (id: string, sourceRef: readonly string[], targetRef: string): Obj =>
  ({ $type: "bpmn:DataInputAssociation", id, sourceRef, targetRef });
export const annotation = (id: string, text: string): Obj =>
  ({ $type: "bpmn:TextAnnotation", id, text, textFormat: "text/plain" });
export const association = (id: string, sourceRef: string, targetRef: string): Obj =>
  ({ $type: "bpmn:Association", id, sourceRef, targetRef });

/** N-3: the incoming/outgoing lists every flow element carries, in container order. */
export function wireFlowEnds(flowElements: readonly Obj[]): readonly Obj[] {
  const incoming = new Map<string, string[]>(), outgoing = new Map<string, string[]>();
  for (const element of flowElements) {
    if (element.$type !== "bpmn:SequenceFlow") continue;
    const id = element.id as string, source = element.sourceRef as string, target = element.targetRef as string;
    outgoing.set(source, [...(outgoing.get(source) ?? []), id]);
    incoming.set(target, [...(incoming.get(target) ?? []), id]);
  }
  return flowElements.map((element) => {
    const id = element.id as string, inList = incoming.get(id), outList = outgoing.get(id);
    if (outList) return { ...element, outgoing: outList, ...(inList ? { incoming: inList } : {}) };
    if (inList) return { ...element, incoming: inList };
    return element;
  });
}

export const definitions = (rootElements: readonly Obj[]): Obj => ({
  $type: "bpmn:Definitions", id: "Definitions_Comparison",
  targetNamespace: "https://example.org/bpmn/comparison",
  expressionLanguage: "http://www.w3.org/1999/XPath", typeLanguage: "http://www.w3.org/2001/XMLSchema",
  rootElements,
});
