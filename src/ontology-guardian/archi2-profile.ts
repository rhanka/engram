// archi@2 declaration + pin + corpus (PLAN P1). Frozen pre-pin: authored externalVendor stays; dataEntityRef bare text; §3.4 beyond D6+S2S out.
import { canonicalBytes, sha256Hex } from "./canonical.js";
import { contentDiagramDigest, pinsDigestOf } from "./digests.js";
import type { OntologyPayload, RegistryEnvelope } from "./catalog.js";
import type { OntologyRecord } from "./types.js";
import { DIAGRAM_SEMANTIC_SCHEMA } from "./diagram-schemas.js";
import { ARCHI2_DOSSIER_RULES_PIN } from "./archi2-rules.js";
import type { GovernedProfile } from "./diagram-profiles.js";
import type { CorpusFixturePin } from "./diagram-registry.js";
import { ARCHI2_KINDS, ARCHI2_LIFECYCLE } from "./archi2-kinds.js";
import { ARCHI2_RELATIONS, ARCHI2_TUPLES } from "./archi2-relations.js";
function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (!Object.isFrozen(value)) {
    Object.freeze(value);
  }
  for (const c of Object.values(value)) {
    deepFreeze(c);
  }
  return value;
}
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const role = (name: string, ts: readonly string[]) => ({ role: name, cardinality: { min: 1, max: 1 }, targets: ["entity"], entityTypes: [...ts] });
const commonRelation = [{ name: "lifecycle", kind: "enum" as const, values: [...ARCHI2_LIFECYCLE], required: true },
  { name: "evidence", kind: "collection" as const, required: true, item: { kind: "text" as const, maxLength: 200 }, minItems: 1, maxItems: 8 },
  { name: "label", kind: "text" as const, maxLength: 120 }];
export const ARCHI2_DECLARATION = deepFreeze({
  id: "archi@2", name: "archi", version: 2, completeness: "complete" as const, entityTypes: clone(ARCHI2_KINDS), portTypes: [], notes: [],
  relationTypes: ARCHI2_RELATIONS.map(([id, S, T, h, extra]) => ({
    id, label: id, direction: "directed", roles: [role("source", S), role("target", T)],
    attributes: [...commonRelation, ...extra.map((a) => clone(a))],
    ...(h ? { hierarchy: { id: h, shape: "tree", parentRole: "target", childRole: "source" } } : {}),
  })),
  constraints: [
    ...ARCHI2_RELATIONS.filter((r) => r[3] !== null).map(([id, , , h]) => ({
      kind: "hierarchy", relationType: id, hierarchyId: h!, parentRole: "target", childRole: "source" })),
    { kind: "acyclic-hierarchy", hierarchyId: "archi2-composition" },
    { kind: "required-parent", childTypes: ["component"], parentFamilyRoots: ["package"], hierarchyId: "archi2-composition" },
    { kind: "relationship-matrix", matrixId: "archi-2", sourceRole: "source", targetRole: "target", tuples: clone(ARCHI2_TUPLES) },
  ], limits: { maxEntities: 100000, maxRelations: 500000, maxEndpointsPerRelation: 2 },
});
export const ARCHI_V2: GovernedProfile = deepFreeze({ declaration: ARCHI2_DECLARATION,
  artifactDigest: sha256Hex(canonicalBytes(ARCHI2_DECLARATION)), contentDigest: contentDiagramDigest({
    profile: "archi@2", completeness: "complete", entityTypes: ARCHI2_KINDS, portTypes: [],
    relationTypes: ARCHI2_DECLARATION.relationTypes, constraints: ARCHI2_DECLARATION.constraints,
    limits: ARCHI2_DECLARATION.limits, notes: [] }) });
export const ARCHI_V2_PIN = deepFreeze({ id: "archi", version: "2.0.0", contentDigest: ARCHI_V2.contentDigest });
export const ARCHI2_CORPUS_REF = "engram:diagram-archi2-corpus/1" as const;
export const ARCHI2_CORPUS_FIXTURES: readonly CorpusFixturePin[] = deepFreeze([
  { path: "tests/fixtures/archi2/mandat-generic/document.json", sha256: "9f10d987fb39ac9b9b571b4873b3c2e6d0bee5179b5882de9f2cd2d22ddf6f97" },
  { path: "tests/fixtures/archi2/mandat-v2/document.json", sha256: "1427ceb3bf4b1a0a2663066df2a43775d82d9409d275870f2db4aa0e6644f96c" },
  { path: "tests/fixtures/archi2/usine-generic/document.json", sha256: "4dc782529e2ea51aec93ba9769f3b556cb953940e699a90530c9177dcf497954" },
]);
export const ARCHI2_CORPUS_DIGEST = sha256Hex(canonicalBytes({ corpus: ARCHI2_CORPUS_REF, fixtures: ARCHI2_CORPUS_FIXTURES }));
const ARCHI2_DIGESTS = {
  contentDigest: ARCHI_V2.contentDigest,
  pinsDigest: pinsDigestOf({ layers: [ARCHI_V2_PIN], ruleSheets: [ARCHI2_DOSSIER_RULES_PIN], mappingDigest: null }),
  resultEvidence: { evidenceState: "unresolved" as const },
};
/** proposed: draft G0 OntologyRecord for archi@2 (r4 §7.1, PLAN P2). */
export const RECORD_ARCHI_V2: OntologyRecord = deepFreeze({
  namespace: "diagram", id: "archi", version: ARCHI_V2_PIN.version, owner: "engram",
  lifecycle: "draft", completeness: "complete", visibility: "public", profileShape: "diagram-profile", artifactKind: "base",
  profileRef: { canonicalRef: "engram:archi@2", contentDigest: ARCHI_V2.contentDigest },
  corpusRef: { ref: ARCHI2_CORPUS_REF, digest: ARCHI2_CORPUS_DIGEST },
  digests: ARCHI2_DIGESTS,
  lineage: { parents: [], migrations: ["engram:archi-1-to-2@1"],
    mappings: ["engram:archi2-to-archimate2@1", "engram:archi2-to-cyclonedx-spdx@1", "engram:archi2-to-otel@1"] },
  consumers: [],
});
/** proposed: draft G0 OntologyPayload for archi@2 (r4 §7.1, PLAN P2, D-c). */
export const PAYLOAD_ARCHI_V2: OntologyPayload = deepFreeze({
  canonicalRef: "engram:archi@2", namespace: "diagram", owner: "engram",
  profileShape: "diagram-profile", artifactKind: "base", profilePin: ARCHI_V2_PIN, stack: [ARCHI_V2_PIN],
  digests: ARCHI2_DIGESTS, ruleSheets: [{ sheetPin: ARCHI2_DOSSIER_RULES_PIN, ruleIds: [], selections: [] }], lifecycle: "draft",
  provenance: { sourceRef: "spec/SPEC_EVOL_ARCHI_V2_ONTOLOGY.r4.md", sourceRevision: "r4" },
  lineage: { parents: [], migrations: ["engram:archi-1-to-2@1"],
    mappings: ["engram:archi2-to-archimate2@1", "engram:archi2-to-cyclonedx-spdx@1", "engram:archi2-to-otel@1"] },
  conflictPolicy: "engram:g0-conflicts@1", completeness: "complete",
  corpusRef: { ref: ARCHI2_CORPUS_REF, digest: ARCHI2_CORPUS_DIGEST },
  receipts: [], migrations: ["engram:archi-1-to-2@1"], consumers: [],
  compatibility: { renderer: "transitional:ds-diagram-core-executor-unqualified", adapter: "transitional:ds-schema-adapter-unqualified" },
  visibility: "public", linkedTools: [],
  artifactBinding: { artifactKind: "base", basePin: ARCHI_V2_PIN, bijectionEvidence: { evidenceState: "unresolved" } },
});
/** proposed: draft G0 RegistryEnvelope for archi@2 (r4 §7.2, PLAN P2). */
export const ENVELOPE_ARCHI_V2: RegistryEnvelope = deepFreeze({
  format: "sentropic.registry-entry/v1", contractVersion: "1.1.4", kind: "ontology",
  id: "engram-archi-2", name: "archi@2", description: "Governed archi@2 architecture vocabulary (draft).",
  entryVersion: "1", publisher: { packageName: "engram-diagram-lot", packageVersion: "0.1.0" },
  compatibility: {
    entryContract: "1.1.4", packages: [], schemaProfiles: [`${DIAGRAM_SEMANTIC_SCHEMA.pin.id}/${DIAGRAM_SEMANTIC_SCHEMA.pin.version}`],
    requiredHostFeatures: ["ontology-descriptors"], optionalHostFeatures: [],
  },
  parameters: { schemaVersion: DIAGRAM_SEMANTIC_SCHEMA.pin.version, schema: { $ref: `engram:${DIAGRAM_SEMANTIC_SCHEMA.pin.id}` }, defaults: {} },
  bindings: [{ key: "profile", contract: `engram:diagram-profile/1#sha256=${DIAGRAM_SEMANTIC_SCHEMA.digest}`, required: true }],
  assets: [{ role: "profile-data", path: "profiles/archi-2.json", mediaType: "application/json", sha256: ARCHI_V2.artifactDigest }],
  ontology: PAYLOAD_ARCHI_V2,
});
