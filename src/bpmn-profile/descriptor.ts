// Node half of the descriptor module (spec §2.2, §3.1): reads the vendored
// bpmn.json from disk. The pure descriptor algebra lives in ./descriptor-core.js
// and is re-exported here, so the browser build imports no filesystem (H3).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BPMN_MODDLE_VENDOR_DIR } from "./pins.js";
import type { BpmnDescriptor } from "./descriptor-core.js";

export * from "./descriptor-core.js";

/** Reads the vendored bpmn.json descriptor (spec §2.2, §3.1). */
export function loadBpmnDescriptor(vendorDir: string = BPMN_MODDLE_VENDOR_DIR): BpmnDescriptor {
  return JSON.parse(readFileSync(join(vendorDir, "resources/bpmn/json/bpmn.json"), "utf8")) as BpmnDescriptor;
}
