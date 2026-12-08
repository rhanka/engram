// archi@2 intent catalog + JCS mirror pin (ENGRAM D1 intentBindings, OQ-2).
import { digestOfPreimage } from "./canonical.js";
import type { Pin } from "./types.js";
export interface DiagramIntentCatalog {
  readonly id: string;
  readonly version: string;
  readonly intents: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
}
export const DIAGRAM_INTENTS_1: DiagramIntentCatalog = Object.freeze({
  id: "diagram-intents",
  version: "1.0.0",
  intents: Object.freeze({
    "architecture-components": Object.freeze({ requiredProfile: "archi@2", viewKind: "component", ruleSheet: "engram:archi2-dossier-rules@1" }),
    "architecture-deployment": Object.freeze({ requiredProfile: "archi@2", viewKind: "deployment", ruleSheet: "engram:archi2-dossier-rules@1" }),
    "architecture-mixed-erd": Object.freeze({ requiredProfiles: Object.freeze(["archi@2", "erd@1", "archi2-erd-bridge@1"]), viewKind: "component", ruleSheet: "engram:archi2-dossier-rules@1" }),
    "process-flow": Object.freeze({ allowedProfiles: Object.freeze(["bpmn@2", "process@1"]) }),
  }),
});
/** proposed: Pin of engram-diagram-intents-1 1.0.0 = sha256Hex(canonicalBytes(catalog)), mirrored byte-for-byte by contracts/diagram-intents-1.json. */
export const DIAGRAM_INTENTS_1_PIN: Pin = Object.freeze({ id: "diagram-intents", version: "1.0.0", contentDigest: digestOfPreimage(DIAGRAM_INTENTS_1) });
