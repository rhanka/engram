// Builds the BPMN 2.0 G0 bundle from an already-parsed descriptor: the pure
// half of ./bundle.js. The Node entry parses the vendored file (./bundle.js);
// the browser entry parses the inlined descriptor text (./bundle-inline.js), so
// both sides run this one generator and cannot drift (§2.2, §3.1).
import { constantDigest } from "../ontology-guardian/canonical.js";
import type { OntologyPayload, RegistryEnvelope } from "../ontology-guardian/catalog.js";
import { DIAGRAM_SEMANTIC_SCHEMA } from "../ontology-guardian/diagram-schemas.js";
import { contentDiagramDigest, pinsDigestOf } from "../ontology-guardian/digests.js";
import type { OntologyRecord, Pin } from "../ontology-guardian/types.js";
import type { BpmnDescriptor } from "./descriptor-core.js";
import { deepFreeze } from "./freeze.js";
import { generateProfile } from "./profile.js";
import classes from "./tables/classes.json" with { type: "json" };
import draftCorpus from "./tables/draft-corpus.json" with { type: "json" };
import excluded from "./tables/excluded-slots.json" with { type: "json" };
import requiredSlots from "./tables/required-slots.json" with { type: "json" };
import tiers from "./tables/tiers.json" with { type: "json" };

/** The five exports of ./bundle.js, derived from one descriptor read. */
export function buildBpmnBundle(descriptor: BpmnDescriptor) {
  const declaration = generateProfile(descriptor, { classes, excluded, requiredSlots, tiers });
  const contentDigest = contentDiagramDigest({ ...declaration, profile: declaration.id });

  const BPMN_V2 = deepFreeze({
    declaration, contentDigest, artifactDigest: constantDigest(`declaration:${declaration.id}`, declaration),
  });
  const BPMN_V2_PIN = deepFreeze({
    id: declaration.name, version: `${declaration.version}.0.0`, contentDigest,
  } as const satisfies Pin);

  const canonicalRef = `engram:${declaration.id}`;
  const stack = [BPMN_V2_PIN] as const;
  // L2e-5 supplies the unit sheet and its selections. Only existing sheets enter the draft pins digest.
  const ruleSheets = [] as const;
  const shared = {
    namespace: "diagram", owner: "engram", lifecycle: "draft", completeness: declaration.completeness,
    visibility: "public", profileShape: "diagram-profile", artifactKind: "base",
    // §6.7 pins the two neutral examples by raw SHA-256. L3a/L3b extend the corpus manifest.
    corpusRef: { ref: draftCorpus.corpus, digest: constantDigest(`corpus:${draftCorpus.corpus}`, draftCorpus) },
    digests: { contentDigest, pinsDigest: pinsDigestOf({ layers: stack }),
      resultEvidence: { evidenceState: "unresolved" } },
    lineage: { parents: [], mappings: [], migrations: [] }, consumers: [],
  } as const;

  const RECORD_BPMN_V2 = deepFreeze({
    ...shared, id: BPMN_V2_PIN.id, version: BPMN_V2_PIN.version, profileRef: { canonicalRef, contentDigest },
  } as const satisfies OntologyRecord);

  const PAYLOAD_BPMN_V2 = deepFreeze({
    ...shared, canonicalRef, profilePin: BPMN_V2_PIN, stack, ruleSheets,
    provenance: {
      sourceRef: "spec/SPEC_ENGRAM_BPMN_PROFILE.md", sourceRevision: "d722426ef7d3e0620255ab65545a50b28d104aec",
    },
    conflictPolicy: "engram:g0-conflicts@1",
    compatibility: {
      renderer: "transitional:ds-diagram-core-executor-unqualified",
      adapter: "transitional:ds-schema-adapter-unqualified",
    },
    receipts: [], migrations: [], linkedTools: [],
    artifactBinding: { artifactKind: "base", basePin: BPMN_V2_PIN, bijectionEvidence: { evidenceState: "unresolved" } },
  } as const satisfies OntologyPayload);

  const schema = DIAGRAM_SEMANTIC_SCHEMA;
  const ENVELOPE_BPMN_V2 = deepFreeze({
    format: "sentropic.registry-entry/v1", contractVersion: "1.1.4", kind: "ontology",
    id: "engram-bpmn-2", name: declaration.id, description: "Generated BPMN 2.0 diagram profile (draft).",
    entryVersion: "1", publisher: { packageName: "engram-diagram-lot", packageVersion: "0.1.0" },
    compatibility: {
      entryContract: "1.1.4", packages: [], schemaProfiles: [`${schema.pin.id}/${schema.pin.version}`],
      requiredHostFeatures: ["ontology-descriptors"], optionalHostFeatures: [],
    },
    parameters: { schemaVersion: schema.pin.version, schema: { $ref: `engram:${schema.pin.id}` }, defaults: {} },
    bindings: [{ key: "profile", contract: `engram:diagram-profile/1#sha256=${schema.digest}`, required: true }],
    assets: [{
      role: "profile-data", path: "profiles/bpmn-2.json", mediaType: "application/json", sha256: BPMN_V2.artifactDigest,
    }],
    ontology: PAYLOAD_BPMN_V2,
  } as const satisfies RegistryEnvelope);

  return { BPMN_V2, BPMN_V2_PIN, RECORD_BPMN_V2, PAYLOAD_BPMN_V2, ENVELOPE_BPMN_V2 };
}
