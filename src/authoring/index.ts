/**
 * Bounded public core authoring surface for domain ontology packages
 * (`src/togaf`, `src/manufactured`, `src/fragrance`, `src/refstd`, and future
 * catalogue families).
 *
 * Exports only the functions, constants, and types actually consumed by domain
 * code. Frozen by `tests/core-authoring-surface.test.ts`.
 *
 * Note: this surface may be re-homed under `./schema` after the schema-library
 * decision.
 */
export { canonicalizeJcs } from "../canonical-json.js";
export { canonDecimal, compareDecimal, decimalDigitStats, splitDecimal } from "../decimal.js";
export { CANONICAL_DATA_MODEL_FORMAT } from "../model-schemas.js";
export type { ModelAttribute } from "../model-schemas.js";
export {
  GRAPH_FORMAT_VERSION,
  assertionIdentityOf,
  edgeKey,
  upsertRelationEdge,
} from "../graph.js";
export { parseStrictIJson } from "../ontology-guardian/archi-shapes.js";
export {
  checkAdmission,
  checkProfilePayloadCoherence,
  projectProfileAdmissionEntry,
} from "../ontology-guardian/admission.js";
export { canonicalBytes, digestOfPreimage } from "../ontology-guardian/canonical.js";
export type { OntologyPayload, RegistryEnvelope } from "../ontology-guardian/catalog.js";
export { pinsDigestOf } from "../ontology-guardian/digests.js";
export { sortDiagnostics } from "../ontology-guardian/diagnostics.js";
export type { EngramDiagnostic } from "../ontology-guardian/diagnostics.js";
export { isDigest } from "../ontology-guardian/types.js";
export type { Digest, Pin } from "../ontology-guardian/types.js";
export {
  bindOntologyProfile,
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
export type { CanonicalProfileBundle } from "../profile-bundle.js";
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
  NormalizedProjectConfig,
} from "../types.js";
export { archimateMatrixAllows, getArchimateAuthority } from "./archimate-authority.js";
export { signMessage, verifyMessage } from "../signed-record.js";
export { syncVisibleReceipt, writeDurable } from "../storage/corpus-head-write.js";
export { findImmutableRecord } from "../storage/immutable-record.js";
export { withCorpusHeadFence } from "../storage/publication-fence.js";
