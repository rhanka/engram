// archi@2 dossier rule-sheet descriptor + pin (ENGRAM D1/D3-D6, DEC-E5).
import { describe, expect, it } from "vitest";
import { digestOfPreimage } from "../src/ontology-guardian/canonical.js";
import { ARCHI2_RELATIONS } from "../src/ontology-guardian/archi2-relations.js";
import {
  ARCHI2_DOSSIER_DESCRIPTOR, ARCHI2_DOSSIER_RULES_PIN,
  ARCHI_DOSSIER_DESCRIPTOR_0_1_0, ARCHI_DOSSIER_RULES_PIN_0_1_0,
} from "../src/ontology-guardian/archi2-rules.js";
const D = ARCHI2_DOSSIER_DESCRIPTOR as Record<string, any>;
it("pins the reissued dossier rules and their exact component view profiles", () => {
  const digest = "667cf7c875060bed2f4bce723f05c22bac5821fddbb29c413ffe514c000a1677";
  expect(digestOfPreimage(ARCHI_DOSSIER_DESCRIPTOR_0_1_0)).toBe(digest);
  expect(ARCHI_DOSSIER_RULES_PIN_0_1_0).toEqual({ id: "archi-dossier-rules", version: "0.1.0", contentDigest: digest });
  expect(ARCHI_DOSSIER_DESCRIPTOR_0_1_0.viewAdmissions.component).toMatchObject({
    requiredProfile: "archi@0.3.0",
    allowedForeignProfiles: { "generic@0.3.0": { entityTypes: ["legend", "legend-key"], relationTypes: ["contains"] } },
  });
});
describe("archi@2 dossier rules (S1)", () => {
  it("pins the closed 9-key preimage", () => {
    expect(Object.keys(D).sort()).toEqual(["conditionalRequired", "edgeClass", "forbiddenDataPayloadPatterns", "granularityMatrix", "id", "identityKey", "presetSelections", "version", "viewAdmissions"]);
    expect(D.id).toBe("archi2-dossier-rules"); expect(D.version).toBe("1.0.0");
    expect(ARCHI2_DOSSIER_RULES_PIN).toEqual({ id: "archi2-dossier-rules", version: "1.0.0", contentDigest: digestOfPreimage(D) });
  });
  it("covers 30 relations disjoint 6+6+1+11+6", () => {
    const e = D.edgeClass as Record<string, readonly string[]>;
    expect(Object.keys(e)).toEqual(["data-flow", "dependency", "invocation", "structure", "bridge"]);
    expect(e["data-flow"]).toEqual(["calls", "routesTo", "accesses", "replicatesTo", "syncsIdentity", "restoresFrom"]);
    expect(e["dependency"]).toEqual(["dependsOn", "deployedAs", "realizesService", "backedByVolume", "connectedVia", "promotesTo"]);
    expect(e["invocation"]).toEqual(["invokes"]);
    expect(e["structure"]).toEqual(["partOf", "managedIn", "hostedOn", "ownedBy", "operates", "exposesApi", "executes", "loads", "governedBy", "performedBy", "representsEntity"]);
    expect(e["bridge"]).toEqual(["uses", "documents", "automatedBy", "persistsIn", "realizesPlateau", "realizesMigration"]);
    expect(Object.values(e).map((v) => v.length)).toEqual([6, 6, 1, 11, 6]);
    const all = Object.values(e).flat();
    expect(new Set(all).size).toBe(30); expect([...all].sort()).toEqual(ARCHI2_RELATIONS.map((r) => r[0]).sort());
  });
  it("admits 8 component kinds legend-only", () => {
    const c = D.viewAdmissions.component;
    expect(c.allowedEntityTypes).toEqual(["system", "repo", "package", "component", "runtime", "service", "api", "store"]);
    expect(c.allowedForeignProfiles).toEqual({ "generic@2": { entityTypes: ["legend", "legend-key"], relationTypes: ["contains"] } });
    expect(c.allowedArrowEdgeClasses).toEqual(["data-flow", "dependency"]); expect(c.allowProcessStepEdges).toBe(false);
    expect(c.requiredProfile).toBe("archi@2");
  });
  it("pins tables exactly", () => {
    expect(D.viewAdmissions.logical.allowedEntityTypes).toEqual(["capability", "requirement", "actor", "bpmnRef", "dataEntity", "system", "repo", "package", "component", "runtime", "service", "api", "store", "artifact", "infraZone", "migrationUnit", "controlPolicy"]);
    expect(D.viewAdmissions.deployment.allowedEntityTypes).toEqual(["computeNode", "infraZone", "facility", "storageVolume", "networkLink", "runtime", "service", "store"]);
    expect(D.granularityMatrix).toEqual([["system", "*", "system"], ["repo", "*", "repo"], ["package", "library", "lib"], ["package", "app|plugin|container-image|vm-image|chart", "package"], ["runtime", "*", "package|module"], ["service", "*", "package|module"], ["api", "*", "package|module"], ["store", "*", "package|module"], ["component", "module|guard|adapter|controller|engine", "module"], ["component", "function", "function"]]);
    expect(D.conditionalRequired).toEqual([["ownershipScope", "system|repo|package|component|runtime|service|api|store"], ["granularity", "runtime|service|api|store"], ["qualifiedPath", "rank>1"], ["registryType", "external-system"], ["purl", "registry-package"], ["dataPayload", "data-flow"], ["protocol", "calls|routesTo"]]);
    expect(D.identityKey).toEqual(["ownershipScope", "effectiveRepoKeyOrVendor", "kind", "granularity", "qualifiedPathOrRepoKeyOrName", "environmentOrStar"]);
    expect(D.presetSelections).toEqual({ dsValidateAndChecks: "Enabled", checkArchi2Controls: "Disabled", componentParentRequired: "Relaxed to 0..1 when qualifiedPath supplied", deferredS2SFields: "Optional", exposesApiAndDossierRules: "severity: error" });
    expect(D.forbiddenDataPayloadPatterns).toEqual(["^\\d+\\.?$", "^\\d+\\.\\s"]);
    expect(Object.isFrozen(D.granularityMatrix[0])).toBe(true); expect(Object.isFrozen(D.conditionalRequired[0])).toBe(true);
  });
  it("changes digest on any admission mutation", () => {
    const m = JSON.parse(JSON.stringify(D)) as Record<string, any>;
    m.viewAdmissions.component.allowedEntityTypes = [...m.viewAdmissions.component.allowedEntityTypes, "actor"];
    expect(digestOfPreimage(m)).not.toBe(ARCHI2_DOSSIER_RULES_PIN.contentDigest);
  });
});
