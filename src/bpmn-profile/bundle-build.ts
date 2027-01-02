// Builds the BPMN 2.0 G0 bundle from an already-parsed descriptor: the pure
// half of ./bundle.js. The Node entry parses the vendored file (./bundle.js);
// the browser entry parses the inlined descriptor text (./bundle-inline.js), so
// both sides run this one generator and cannot drift (§2.2, §3.1).
import { constantDigest } from "../ontology-guardian/canonical.js";
import type { OntologyPayload, RegistryEnvelope } from "../ontology-guardian/catalog.js";
import { DIAGRAM_SEMANTIC_SCHEMA, DIAGRAM_SEMANTIC_SCHEMA_0_2_0, type GovernedSchema } from "../ontology-guardian/diagram-schemas.js";
import { contentDiagramDigest, pinsDigestOf } from "../ontology-guardian/digests.js";
import type { OntologyRecord, Pin } from "../ontology-guardian/types.js";
import type { BpmnDescriptor } from "./descriptor-core.js";
import { deepFreeze } from "./freeze.js";
import { generateProfile, generateProfile0xy, type Profile } from "./profile.js";
import { BPMN_PROFILE_ID_0_3_0 } from "./pins-constants.js";
import classes from "./tables/classes.json" with { type: "json" };
import draftCorpus from "./tables/draft-corpus.json" with { type: "json" };
import excluded from "./tables/excluded-slots.json" with { type: "json" };
import requiredSlots from "./tables/required-slots.json" with { type: "json" };
import tiers from "./tables/tiers.json" with { type: "json" };

/** The five exports of ./bundle.js, derived from one descriptor read. */
export function buildBpmnBundle(descriptor: BpmnDescriptor) {
  const declaration = generateProfile(descriptor, { classes, excluded, requiredSlots, tiers });
  const built = buildBundle(declaration, "2.0.0", DIAGRAM_SEMANTIC_SCHEMA, draftCorpus, {
    entryId: "engram-bpmn-2", entryVersion: "1", asset: "profiles/bpmn-2.json",
    conflictPolicy: "engram:g0-conflicts@1", contract: "engram:diagram-profile/1", schemaRef: "engram:diagram-semantic-schema",
  });
  return {
    BPMN_V2: built.profile, BPMN_V2_PIN: built.pin, RECORD_BPMN_V2: built.record,
    PAYLOAD_BPMN_V2: built.payload, ENVELOPE_BPMN_V2: built.envelope,
  };
}

export function buildBpmnBundle0xy(descriptor: BpmnDescriptor) {
  const tables = {
    classes: { ...classes, profileId: BPMN_PROFILE_ID_0_3_0 },
    excluded: { ...excluded, profileId: BPMN_PROFILE_ID_0_3_0 },
    requiredSlots: { ...requiredSlots, profileId: BPMN_PROFILE_ID_0_3_0 },
    tiers: { ...tiers, profileId: BPMN_PROFILE_ID_0_3_0 },
  };
  const declaration = generateProfile0xy(descriptor, tables, BPMN_PROFILE_ID_0_3_0);
  const corpus = { ...draftCorpus, corpus: "engram:bpmn-neutral-corpus/0.1.0" };
  return buildBundle(declaration, declaration.version, DIAGRAM_SEMANTIC_SCHEMA_0_2_0, corpus, {
    entryId: "engram-bpmn-0.3.0", entryVersion: "0.1.0", asset: "profiles/bpmn-0.3.0.json",
    conflictPolicy: "engram:g0-conflicts@0.1.0", contract: "engram:diagram-profile/0.1.0",
    schemaRef: "engram:diagram-semantic-schema/0.2.0",
  });
}

function buildBundle<D extends Profile<string, string | number>, V extends string>(
  declaration: D, version: V, schema: GovernedSchema, corpus: typeof draftCorpus,
  entry: { entryId: string; entryVersion: string; asset: string; conflictPolicy: string; contract: string; schemaRef: string },
) {
  const contentDigest = contentDiagramDigest({ ...declaration, profile: declaration.id });

  const profile = deepFreeze({
    declaration, contentDigest, artifactDigest: constantDigest(`declaration:${declaration.id}`, declaration),
  });
  const pin = deepFreeze({
    id: declaration.name, version, contentDigest,
  } as const satisfies Pin);

  const canonicalRef = `engram:${declaration.id}`;
  const stack = [pin] as const;
  // L2e-5 supplies the unit sheet and its selections. Only existing sheets enter the draft pins digest.
  const ruleSheets = [] as const;
  const shared = {
    namespace: "diagram", owner: "engram", lifecycle: "draft", completeness: declaration.completeness,
    visibility: "public", profileShape: "diagram-profile", artifactKind: "base",
    // §6.7 pins the two neutral examples by raw SHA-256. L3a/L3b extend the corpus manifest.
    corpusRef: { ref: corpus.corpus, digest: constantDigest(`corpus:${corpus.corpus}`, corpus) },
    digests: { contentDigest, pinsDigest: pinsDigestOf({ layers: stack }),
      resultEvidence: { evidenceState: "unresolved" } },
    lineage: { parents: [], mappings: [], migrations: [] }, consumers: [],
  } as const;

  const record = deepFreeze({
    ...shared, id: pin.id, version: pin.version, profileRef: { canonicalRef, contentDigest },
  } as const satisfies OntologyRecord);

  const payload = deepFreeze({
    ...shared, canonicalRef, profilePin: pin, stack, ruleSheets,
    provenance: {
      sourceRef: "spec/SPEC_ENGRAM_BPMN_PROFILE.md", sourceRevision: "d722426ef7d3e0620255ab65545a50b28d104aec",
    },
    conflictPolicy: entry.conflictPolicy,
    compatibility: {
      renderer: "transitional:ds-diagram-core-executor-unqualified",
      adapter: "transitional:ds-schema-adapter-unqualified",
    },
    receipts: [], migrations: [], linkedTools: [],
    artifactBinding: { artifactKind: "base", basePin: pin, bijectionEvidence: { evidenceState: "unresolved" } },
  } as const satisfies OntologyPayload);

  const envelope = deepFreeze({
    format: "sentropic.registry-entry/v1", contractVersion: "1.1.4", kind: "ontology",
    id: entry.entryId, name: declaration.id, description: "Generated BPMN 2.0 diagram profile (draft).",
    entryVersion: entry.entryVersion, publisher: { packageName: "engram-diagram-lot", packageVersion: "0.1.0" },
    compatibility: {
      entryContract: "1.1.4", packages: [], schemaProfiles: [`${schema.pin.id}/${schema.pin.version}`],
      requiredHostFeatures: ["ontology-descriptors"], optionalHostFeatures: [],
    },
    parameters: { schemaVersion: schema.pin.version, schema: { $ref: entry.schemaRef }, defaults: {} },
    bindings: [{ key: "profile", contract: `${entry.contract}#sha256=${schema.digest}`, required: true }],
    assets: [{
      role: "profile-data", path: entry.asset, mediaType: "application/json", sha256: profile.artifactDigest,
    }],
    ontology: payload,
  } as const satisfies RegistryEnvelope);

  return { profile, pin, record, payload, envelope };
}
