// archi@2 intent catalog + JCS mirror (ENGRAM D1 intentBindings, OQ-2).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { canonicalBytes, digestOfPreimage } from "../src/ontology-guardian/canonical.js";
import { DIAGRAM_INTENTS_1, DIAGRAM_INTENTS_1_PIN } from "../src/ontology-guardian/archi2-intents.js";
const MIRROR = "contracts/diagram-intents-1.json";
describe("archi@2 intent catalog (I1)", () => {
  it("keeps the JSON mirror identical to the canonical catalog bytes", () => {
    expect(readFileSync(MIRROR, "utf8")).toBe(`${canonicalBytes(DIAGRAM_INTENTS_1)}\n`);
  });
  it("recomputes the pin from the canonical catalog", () => {
    expect(DIAGRAM_INTENTS_1_PIN).toEqual({ id: "diagram-intents", version: "1.0.0", contentDigest: digestOfPreimage(DIAGRAM_INTENTS_1) });
    expect(Object.isFrozen(DIAGRAM_INTENTS_1)).toBe(true);
  });
  it("binds the 4 frozen intents to the dossier rule sheet", () => {
    const i = DIAGRAM_INTENTS_1.intents as Record<string, Record<string, unknown>>;
    expect(Object.keys(i)).toEqual(["architecture-components", "architecture-deployment", "architecture-mixed-erd", "process-flow"]);
    expect(i["architecture-components"]).toEqual({ requiredProfile: "archi@2", viewKind: "component", ruleSheet: "engram:archi2-dossier-rules@1" });
    expect(i["architecture-deployment"]).toEqual({ requiredProfile: "archi@2", viewKind: "deployment", ruleSheet: "engram:archi2-dossier-rules@1" });
    expect(i["architecture-mixed-erd"]).toEqual({ requiredProfiles: ["archi@2", "erd@1", "archi2-erd-bridge@1"], viewKind: "component", ruleSheet: "engram:archi2-dossier-rules@1" });
    expect(i["process-flow"]).toEqual({ allowedProfiles: ["bpmn@2", "process@1"] });
  });
});
