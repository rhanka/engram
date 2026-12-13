// Lot 1 admission: the §6.1 stages that only need the semantic tree, in order —
// identity claims, the pinned profile and its normal form, §2 scope and typed
// references, §5.2 model ownership, then §2 correspondence. No rows, no DI.
import { getTreeIndex } from "../../bpmn-profile/tree-index.js";
import { validateBpmnTree } from "../../bpmn-profile/tree-normal-form.js";
import type { NativeSemanticDocument } from "../../ontology-guardian/diagram-native-types.js";
import type { NativeProfilePin } from "../types.js";
import {
  comparisonFault, sortComparisonDiagnostics, type BpmnComparisonDiagnostic,
} from "./codes.js";
import { deriveComparisonDocument } from "./document.js";
import { checkComparisonIdentity } from "./identity.js";
import { checkModelOwnership } from "./ownership.js";
import { resolveComparisonPairs, type ComparisonPairs } from "./pairing.js";
import { comparisonProfile } from "./profile.js";
import { resolveComparisonScope, type ComparisonClaim, type ComparisonScope } from "./scope.js";
import { indexSemanticTree } from "./semantic-index.js";

export interface ComparisonBundle {
  readonly document: NativeSemanticDocument;
  readonly scope: ComparisonScope;
  readonly pairs: ComparisonPairs;
  readonly profile: NativeProfilePin;
}

export type Admission =
  | { readonly ok: true; readonly bundle: ComparisonBundle; readonly diagnostics: readonly BpmnComparisonDiagnostic[] }
  | { readonly ok: false; readonly bundle: null; readonly diagnostics: readonly BpmnComparisonDiagnostic[] };

const refuse = (diagnostics: readonly BpmnComparisonDiagnostic[]): Admission =>
  ({ ok: false, bundle: null, diagnostics: sortComparisonDiagnostics(diagnostics) });

/** Admits one comparison semantic tree; a refusal returns no partial bundle. */
export function admitBpmnComparison(tree: unknown, claim: ComparisonClaim): Admission {
  const treeIndex = getTreeIndex();
  const identity = checkComparisonIdentity(tree, treeIndex);
  if (identity.length > 0) return refuse(identity);
  const report = validateBpmnTree(tree, { index: treeIndex });
  if (!report.valid) {
    return refuse(report.findings.map((finding) => comparisonFault(
      "bpmn-comparison-profile-invalid", "$", finding.path, finding.message, finding.code,
    )));
  }
  const semantic = indexSemanticTree(tree, { index: treeIndex });
  const scoped = resolveComparisonScope(semantic, claim);
  if (!scoped.ok) return refuse(scoped.diagnostics);
  const ownership = checkModelOwnership(semantic);
  if (ownership.length > 0) return refuse(ownership);
  const paired = resolveComparisonPairs(scoped.scope, semantic, claim.matches);
  if (!paired.ok) return refuse(paired.diagnostics);
  return {
    ok: true, diagnostics: [],
    bundle: {
      document: deriveComparisonDocument(semantic, scoped.scope.documentId),
      scope: scoped.scope, pairs: paired.pairs, profile: comparisonProfile(),
    },
  };
}
