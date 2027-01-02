// G0 BPMN 2.0 bundle, Node side: reads the vendored bpmn.json and runs the
// shared generator (§2.2, §3.1). The browser entry builds the same five values
// from the inlined descriptor (./bundle-inline.js).
import { buildBpmnBundle, buildBpmnBundle0xy } from "./bundle-build.js";
import { loadBpmnDescriptor } from "./descriptor.js";

const descriptor = loadBpmnDescriptor();
const built = buildBpmnBundle(descriptor);

export const BPMN_V2 = built.BPMN_V2;
export const BPMN_V2_PIN = built.BPMN_V2_PIN;
export const RECORD_BPMN_V2 = built.RECORD_BPMN_V2;
export const PAYLOAD_BPMN_V2 = built.PAYLOAD_BPMN_V2;
export const ENVELOPE_BPMN_V2 = built.ENVELOPE_BPMN_V2;
export const BPMN_BUNDLE_0_3_0 = buildBpmnBundle0xy(descriptor);
