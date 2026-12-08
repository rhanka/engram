// archi@2 intent catalog + JCS mirror (ENGRAM D1 intentBindings, OQ-2).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DIAGRAM_INTENTS_1, DIAGRAM_INTENTS_1_PIN } from "../src/ontology-guardian/archi2-intents.js";
import { canonicalBytes } from "../src/ontology-guardian/canonical.js";
import { GOVERNED_PROFILES } from "../src/ontology-guardian/diagram-profiles.js";

const MIRROR = new URL("../contracts/diagram-intents-1.json", import.meta.url);
const EXPECTED_DIGEST = "9b9a6fdc8fc749eafa7b71c1b8b4843452cf22edf2c70b2248d93792bd98a8b8";
const sha256Hex = (bytes: string) => createHash("sha256").update(bytes, "utf8").digest("hex");

describe("archi@2 intent catalog (I1)", () => {
  it("keeps the JSON mirror byte-identical and deep-equal to the canonical catalog", () => {
    const raw = readFileSync(MIRROR, "utf8");
    expect(raw).toBe(canonicalBytes(DIAGRAM_INTENTS_1));
    expect(JSON.parse(raw)).toEqual(DIAGRAM_INTENTS_1);
  });
  it("recomputes the frozen pin from canonical and mirror bytes", () => {
    const raw = readFileSync(MIRROR, "utf8");
    expect(sha256Hex(canonicalBytes(DIAGRAM_INTENTS_1))).toBe(EXPECTED_DIGEST);
    expect(sha256Hex(raw)).toBe(EXPECTED_DIGEST);
    expect(DIAGRAM_INTENTS_1_PIN).toEqual({ id: "engram-diagram-intents-1", version: "1.0.0", contentDigest: EXPECTED_DIGEST });
    expect([DIAGRAM_INTENTS_1, DIAGRAM_INTENTS_1_PIN, DIAGRAM_INTENTS_1.intents, ...Object.values(DIAGRAM_INTENTS_1.intents)].every(Object.isFrozen)).toBe(true);
    expect(Object.isFrozen(DIAGRAM_INTENTS_1.intents["architecture-mixed-erd"].requiredProfiles)).toBe(true);
    expect(Object.isFrozen(DIAGRAM_INTENTS_1.intents["process-flow"].allowedProfiles)).toBe(true);
  });
  it("binds archi intents to the dossier rule sheet and keeps process-flow outside engram profiles", () => {
    const i = DIAGRAM_INTENTS_1.intents;
    expect(Object.keys(i)).toEqual(["architecture-components", "architecture-deployment", "architecture-mixed-erd", "process-flow"]);
    for (const k of ["architecture-components", "architecture-deployment", "architecture-mixed-erd"] as const) expect(i[k].ruleSheet).toBe("engram:archi2-dossier-rules@1");
    expect("ruleSheet" in i["process-flow"] || "requiredProfile" in i["process-flow"] || "requiredProfiles" in i["process-flow"]).toBe(false);
    for (const p of i["process-flow"].allowedProfiles) expect(p in GOVERNED_PROFILES || p === "archi@2").toBe(false);
  });
});
