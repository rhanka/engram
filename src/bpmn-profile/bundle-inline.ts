// G0 BPMN 2.0 bundle, browser side: the same generator as ./bundle.js, fed by
// the inlined descriptor instead of the vendored file. tsup substitutes this
// module for ./bundle.js in the browser build (see `sheetBrowserSubstitutions`
// in tsup.config.ts); tests/sheet-ontology-browser-parity.test.ts proves the
// five values identical to the Node entry's.
import { BPMN_DESCRIPTOR_JSON } from "./descriptor-inline.generated.js";
import { buildBpmnBundle, buildBpmnBundle0xy } from "./bundle-build.js";
import type { BpmnDescriptor } from "./descriptor-core.js";

export * from "./descriptor-core.js";
export const loadBpmnDescriptor = (): BpmnDescriptor => JSON.parse(BPMN_DESCRIPTOR_JSON);
const descriptor = loadBpmnDescriptor();
const built = buildBpmnBundle(descriptor);

export const BPMN_V2 = built.BPMN_V2;
export const BPMN_V2_PIN = built.BPMN_V2_PIN;
export const RECORD_BPMN_V2 = built.RECORD_BPMN_V2;
export const PAYLOAD_BPMN_V2 = built.PAYLOAD_BPMN_V2;
export const ENVELOPE_BPMN_V2 = built.ENVELOPE_BPMN_V2;
export const BPMN_BUNDLE_0_3_0 = buildBpmnBundle0xy(descriptor);
