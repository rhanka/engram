// archi@2 intent catalog + JCS mirror pin (ENGRAM D1 intentBindings, OQ-2).
import { constantDigest } from "./canonical.js";
import { ARCHI2_PROFILE_REF_0_3_0 } from "./archi2-kinds.js";
import { ARCHI_0_3_0_PIN } from "./archi2-profile.js";
import { ARCHI_DOSSIER_RULES_PIN_0_1_0 } from "./archi2-rules.js";
import type { Pin } from "./types.js";

export type DiagramIntentId = "architecture-components" | "architecture-deployment" | "architecture-mixed-erd" | "process-flow";
export interface DiagramIntentBinding {
  readonly requiredProfile?: string;
  readonly requiredProfiles?: readonly string[];
  readonly allowedProfiles?: readonly string[];
  readonly viewKind?: "component" | "logical" | "deployment";
  readonly ruleSheet?: string;
}
export interface DiagramIntentCatalog {
  readonly id: "engram-diagram-intents-1" | "engram-diagram-intents-0.1.0";
  readonly version: "1.0.0" | "0.1.0";
  readonly profilePin?: Pin;
  readonly intents: Readonly<Record<DiagramIntentId, DiagramIntentBinding>>;
}
export const DIAGRAM_INTENTS_1 = Object.freeze({
  id: "engram-diagram-intents-1",
  version: "1.0.0",
  intents: Object.freeze({
    "architecture-components": Object.freeze({ requiredProfile: "archi@2", viewKind: "component", ruleSheet: "engram:archi2-dossier-rules@1" }),
    "architecture-deployment": Object.freeze({ requiredProfile: "archi@2", viewKind: "deployment", ruleSheet: "engram:archi2-dossier-rules@1" }),
    "architecture-mixed-erd": Object.freeze({ requiredProfiles: Object.freeze(["archi@2", "erd@1", "archi2-erd-bridge@1"]), viewKind: "component", ruleSheet: "engram:archi2-dossier-rules@1" }),
    "process-flow": Object.freeze({ allowedProfiles: Object.freeze(["bpmn@2", "process@1"]) }),
  }),
}) satisfies DiagramIntentCatalog;
/** proposed: Pin of engram-diagram-intents-1 1.0.0 = sha256Hex(canonicalBytes(catalog)), mirrored byte-for-byte by contracts/diagram-intents-1.json. */
export const DIAGRAM_INTENTS_1_PIN: Pin = Object.freeze({ id: "engram-diagram-intents-1", version: "1.0.0", contentDigest: constantDigest("intents:engram-diagram-intents-1", DIAGRAM_INTENTS_1) });


const draftArchi = ARCHI2_PROFILE_REF_0_3_0;
const dossierRules = `engram:${ARCHI_DOSSIER_RULES_PIN_0_1_0.id}@${ARCHI_DOSSIER_RULES_PIN_0_1_0.version}`;
export const DIAGRAM_INTENTS_0_1_0 = Object.freeze({
  id: "engram-diagram-intents-0.1.0",
  version: "0.1.0",
  profilePin: ARCHI_0_3_0_PIN,
  intents: Object.freeze({
    "architecture-components": Object.freeze({ requiredProfile: draftArchi, viewKind: "component", ruleSheet: dossierRules }),
    "architecture-deployment": Object.freeze({ requiredProfile: draftArchi, viewKind: "deployment", ruleSheet: dossierRules }),
    "architecture-mixed-erd": Object.freeze({ requiredProfiles: Object.freeze([draftArchi, "erd@1", "archi-erd-bridge@0.1.0"]), viewKind: "component", ruleSheet: dossierRules }),
    "process-flow": Object.freeze({ allowedProfiles: Object.freeze(["bpmn@0.3.0", "process@1"]) }),
  }),
}) satisfies DiagramIntentCatalog;
export const DIAGRAM_INTENTS_PIN_0_1_0 = Object.freeze({
  id: DIAGRAM_INTENTS_0_1_0.id,
  version: DIAGRAM_INTENTS_0_1_0.version,
  contentDigest: constantDigest("intents:engram-diagram-intents-0.1.0", DIAGRAM_INTENTS_0_1_0),
});
