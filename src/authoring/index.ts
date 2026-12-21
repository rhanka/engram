/**
 * Bounded public core authoring surface for domain ontology packages
 * (`src/togaf`, `src/manufactured`, and future catalogue families).
 *
 * Exports only the functions, constants, and types actually consumed by domain
 * code. Frozen by `tests/core-authoring-surface.test.ts`.
 *
 * Note: this surface may be re-homed under `./schema` after the schema-library
 * decision.
 */
export { canonDecimal, compareDecimal } from "../decimal.js";
export {
  GRAPH_FORMAT_VERSION,
  assertionIdentityOf,
  edgeKey,
  upsertRelationEdge,
} from "../graph.js";
export {
  checkAdmission,
  checkProfilePayloadCoherence,
  projectProfileAdmissionEntry,
} from "../ontology-guardian/admission.js";
export type { OntologyPayload, RegistryEnvelope } from "../ontology-guardian/catalog.js";
export { pinsDigestOf } from "../ontology-guardian/digests.js";
export { isDigest } from "../ontology-guardian/types.js";
export type { Pin } from "../ontology-guardian/types.js";
export {
  deepFreeze,
  normalizeOntologyProfile,
  parseOntologyProfile,
  validateOntologyProfile,
} from "../ontology-profile.js";
export {
  PROFILE_BUNDLE_SCHEMA_0_1_0,
  bundleProfileCanonical,
  verifyProfileBundle,
} from "../profile-bundle.js";
export { isRecord, validateProfileExtraction } from "../profile-validate.js";
export { buildProfileVersionIndex } from "../profile-version-index.js";
export type {
  ProfileVersionIndex,
  ProfileVersionPin,
  ProfileVersionRegistration,
} from "../profile-version-index.js";
export { LinkedRefusal } from "../retrieval/linked/refusal.js";
export { parseFormatVersion } from "../sheet-ontology/format-version.js";
export { subjectKeyOf } from "../status-confidence/annotation.js";
export { parseAnnotation } from "../status-confidence/annotation-parse.js";
export { computeConfidence } from "../status-confidence/confidence.js";
export type { FormulaDoc, FormulaPin } from "../status-confidence/confidence.js";
export type { Result } from "../status-confidence/diagnostics.js";
export { resolveAnnotations } from "../status-confidence/resolve.js";
export { CANONICAL, VOCAB_FORMAT } from "../status-confidence/vocabulary.js";
export { scanJsonDuplicateKeys } from "../status-confidence/vocabulary-parse.js";
export type {
  EvidenceObservation,
  Extraction,
  GraphEdge,
  GraphNode,
  NormalizedOntologyProfile,
} from "../types.js";
export { archimateMatrixAllows, getArchimateAuthority } from "./archimate-authority.js";
