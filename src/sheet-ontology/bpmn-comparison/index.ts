// BPMN before/after — lot 1 of design note r2 §9.1 ("semantic scope and
// pairing"). The folder is internal for now: lot 2 adds the tab and workbook
// entry points, lot 3 the DI comparison, lot 4 the XML exchange.
export { admitBpmnComparison, type Admission, type ComparisonBundle } from "./admit.js";
export {
  BPMN_COMPARISON_CODES, sortComparisonDiagnostics,
  type BpmnComparisonCode, type BpmnComparisonDiagnostic, type BpmnComparisonDiagnosticCode,
} from "./codes.js";
export { deriveComparisonDocument } from "./document.js";
export { checkComparisonIdentity } from "./identity.js";
export { reconstructSemanticTree } from "./inverse.js";
export { checkModelOwnership } from "./ownership.js";
export {
  MATCH_FAMILIES, matchFamilyOf, resolveComparisonPairs,
  type ComparisonPairs, type MatchFamily, type MatchPair, type PairingResult,
} from "./pairing.js";
export { comparisonProfile } from "./profile.js";
export {
  SIDES, resolveComparisonScope,
  type ComparisonClaim, type ComparisonScope, type ComparisonSide, type ComparisonState,
  type DeclarationScope, type MatchClaim, type ScopeEntry, type ScopeResult,
} from "./scope.js";
export { indexSemanticTree, type IndexedNode, type IndexedReference, type SemanticIndex } from "./semantic-index.js";
export { PROFILE_REF } from "./record-keys.js";
