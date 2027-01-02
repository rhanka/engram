// archi@2 dossier rule-sheet descriptor + pin (ENGRAM D1/D3-D6, DEC-E5).
import { constantDigest } from "./canonical.js";
import { ARCHI2_PROFILE_REF_0_3_0 } from "./archi2-kinds.js";
import type { Pin } from "./types.js";
export const ARCHI2_DOSSIER_DESCRIPTOR = Object.freeze({
  id: "archi2-dossier-rules",
  version: "1.0.0",
  viewAdmissions: Object.freeze({
    component: Object.freeze({
      requiredProfile: "archi@2",
      allowedEntityTypes: Object.freeze(["system", "repo", "package", "component", "runtime", "service", "api", "store"]),
      allowedForeignProfiles: Object.freeze({ "generic@2": Object.freeze({ entityTypes: Object.freeze(["legend", "legend-key"]), relationTypes: Object.freeze(["contains"]) }) }),
      allowedArrowEdgeClasses: Object.freeze(["data-flow", "dependency"]),
      allowProcessStepEdges: false,
    }),
    logical: Object.freeze({
      requiredProfile: "archi@2",
      allowedEntityTypes: Object.freeze(["capability", "requirement", "actor", "bpmnRef", "dataEntity", "system", "repo", "package", "component", "runtime", "service", "api", "store", "artifact", "infraZone", "migrationUnit", "controlPolicy"]),
    }),
    deployment: Object.freeze({
      requiredProfile: "archi@2",
      allowedEntityTypes: Object.freeze(["computeNode", "infraZone", "facility", "storageVolume", "networkLink", "runtime", "service", "store"]),
    }),
  }),
  edgeClass: Object.freeze({
    "data-flow": Object.freeze(["calls", "routesTo", "accesses", "replicatesTo", "syncsIdentity", "restoresFrom"]),
    "dependency": Object.freeze(["dependsOn", "deployedAs", "realizesService", "backedByVolume", "connectedVia", "promotesTo"]),
    "invocation": Object.freeze(["invokes"]),
    "structure": Object.freeze(["partOf", "managedIn", "hostedOn", "ownedBy", "operates", "exposesApi", "executes", "loads", "governedBy", "performedBy", "representsEntity"]),
    "bridge": Object.freeze(["uses", "documents", "automatedBy", "persistsIn", "realizesPlateau", "realizesMigration"]),
  }),
  granularityMatrix: Object.freeze([
    Object.freeze(["system", "*", "system"]), Object.freeze(["repo", "*", "repo"]), Object.freeze(["package", "library", "lib"]), Object.freeze(["package", "app|plugin|container-image|vm-image|chart", "package"]),
    Object.freeze(["runtime", "*", "package|module"]), Object.freeze(["service", "*", "package|module"]), Object.freeze(["api", "*", "package|module"]), Object.freeze(["store", "*", "package|module"]),
    Object.freeze(["component", "module|guard|adapter|controller|engine", "module"]), Object.freeze(["component", "function", "function"]),
  ]),
  conditionalRequired: Object.freeze([
    Object.freeze(["ownershipScope", "system|repo|package|component|runtime|service|api|store"]), Object.freeze(["granularity", "runtime|service|api|store"]),
    Object.freeze(["qualifiedPath", "rank>1"]), Object.freeze(["registryType", "external-system"]), Object.freeze(["purl", "registry-package"]), Object.freeze(["dataPayload", "data-flow"]), Object.freeze(["protocol", "calls|routesTo"]),
  ]),
  forbiddenDataPayloadPatterns: Object.freeze(["^\\d+\\.?$", "^\\d+\\.\\s"]),
  identityKey: Object.freeze(["ownershipScope", "effectiveRepoKeyOrVendor", "kind", "granularity", "qualifiedPathOrRepoKeyOrName", "environmentOrStar"]),
  presetSelections: Object.freeze({
    dsValidateAndChecks: "Enabled", checkArchi2Controls: "Disabled", componentParentRequired: "Relaxed to 0..1 when qualifiedPath supplied",
    deferredS2SFields: "Optional", exposesApiAndDossierRules: "severity: error",
  }),
});
/** proposed: exact Pin for engram:archi2-dossier-rules@1 1.0.0 (closed preimage above). */
export const ARCHI2_DOSSIER_RULES_PIN: Pin = Object.freeze({ id: "archi2-dossier-rules", version: "1.0.0", contentDigest: constantDigest("rules:archi2-dossier-rules@1", ARCHI2_DOSSIER_DESCRIPTOR) });


const admissions = ARCHI2_DOSSIER_DESCRIPTOR.viewAdmissions;
export const ARCHI_DOSSIER_DESCRIPTOR_0_1_0 = Object.freeze({
  ...ARCHI2_DOSSIER_DESCRIPTOR,
  id: "archi-dossier-rules",
  version: "0.1.0",
  viewAdmissions: Object.freeze({
    component: Object.freeze({
      ...admissions.component, requiredProfile: ARCHI2_PROFILE_REF_0_3_0,
      allowedForeignProfiles: Object.freeze({ "generic@0.3.0": admissions.component.allowedForeignProfiles["generic@2"] }),
    }),
    logical: Object.freeze({ ...admissions.logical, requiredProfile: ARCHI2_PROFILE_REF_0_3_0 }),
    deployment: Object.freeze({ ...admissions.deployment, requiredProfile: ARCHI2_PROFILE_REF_0_3_0 }),
  }),
});
export const ARCHI_DOSSIER_RULES_PIN_0_1_0 = Object.freeze({
  id: ARCHI_DOSSIER_DESCRIPTOR_0_1_0.id,
  version: ARCHI_DOSSIER_DESCRIPTOR_0_1_0.version,
  contentDigest: constantDigest("rules:archi-dossier-rules@0.1.0", ARCHI_DOSSIER_DESCRIPTOR_0_1_0),
});
