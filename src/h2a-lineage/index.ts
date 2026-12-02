/**
 * Public entry of the `@sentropic/engram/h2a-lineage` subpath (plan/10 row 65,
 * `4-E4a`; `S4:915` with delta `S4-e`: the proposals route is no longer marked
 * as waiting for a dossier). Closed re-export surface over lots `4-E1`
 * (registration gate), `4-E2` (proactive role analyzer) and `4-E3` (harness
 * decision ledger and overlay serializer): no new validation, no new branch,
 * every predicate stays owned by its module. The `__resetHarnessTestLedgers`
 * helper stays out of the packed surface; tests reach it by deep import.
 */
export {
  H2A_ARCHI_ALLOWED_TARGETS, H2A_ARTIFACT_KINDS, H2A_AUTHORITY_KEYS, H2A_AUTHORITY_MATRIX,
  H2A_CANONICAL_TEMPLATE_IDS, H2A_EXTERNAL_TRACK_SKILL_ANCHORS, H2A_GENERIC_HARNESS_SKILLS,
  H2A_GUARD_DIAGNOSTIC_CODES, H2A_HARNESS_TEMPLATE_ID, H2A_LINEAGE_ID, H2A_MANDATE_SIGNER_ROLES,
  H2A_METAMODEL_VERSION, H2A_OWNED_SKILLS, H2A_REGISTRATION_RIGHT, H2A_ROLES, H2A_ROLES_TEMPLATE_ID,
  H2A_SKILL_PACKAGE_OWNERS, H2A_SOLE_AUTHOR_PROVIDER, H2A_TRACK_ALLOWED_RELATIONS,
  H2A_TRACK_COUPLED_H2A_SKILLS, SUBAGENT_ADDRESS_RE, SUBAGENT_ADDRESS_SEPARATOR,
  SUBAGENT_INHERITED_ROLE, canSignArtifactKind,
} from "./contracts.js";
export type {
  EvaluateActorCapabilitiesResult, H2aActorCapabilityInput, H2aCanonicalTemplateId,
  H2aCompositionPinInput, H2aGuardDiagnostic, H2aGuardDiagnosticCode, H2aParentActorInput,
  H2aSeedGraphEdge, H2aSeedGraphNode, H2aSkillPackageOwner, H2aSubagentBindingInput,
  H2aTemplateEnvelopeRef, H2AArtifactKind, H2AAuthorityKey, H2AMandateSignerRole,
  H2AMandateTrustRootPort, H2ARole, H2AWireMandateEnvelope, LineageRegistryClock,
  LineageRegistryProvenance, LineageRegistryStore, MetamodelDiagnostic, MetamodelPrivacyContext,
  OntologyTemplateEnvelopeRef, ParseSubagentAddressResult, ResolveSubagentRoleResult, Sha256Digest,
  SignedH2AMandateWireEnvelope, UpsertH2aOntologyGraphInput, UpsertH2aOntologyGraphOptions,
  UpsertH2aOntologyGraphResult, VerifyArchiV1Result,
} from "./contracts.js";
export {
  PROACTIVE_ROLE_AMBIGUITY_MARGIN_BPS, PROACTIVE_ROLE_MAX_TIEBREAK_OPTIONS,
  PROACTIVE_ROLE_MIN_TIEBREAK_OPTIONS, PROACTIVE_ROLE_TIEBREAK_TIMEOUT_MS, PROACTIVE_ROLE_TOP1_FLOOR_BPS,
  PROACTIVE_TIEBREAK_REFUSAL_CODES, PROACTIVE_TIEBREAK_ROLES, isAmbiguousTopTwo,
} from "./role-decision-port.js";
export type {
  H2aRoleTieBreakPortV1, ProactiveTieBreakCandidateV1, ProactiveTieBreakRefusalCode,
  ProactiveTieBreakRequestV1, ProactiveTieBreakVerdictV1,
} from "./role-decision-port.js";
export {
  PROACTIVE_ARTIFACT_CLASSES, PROACTIVE_PATH_CLASSES, PROACTIVE_ROLE_DIAGNOSTIC_CODES,
  PROACTIVE_STAGE1_BASE_AGENTS_BPS, PROACTIVE_STAGE1_CODE_AGENTS_BPS, PROACTIVE_STAGE1_CONDUCTOR_BPS,
  PROACTIVE_STAGE1_CONTROL_BPS, PROACTIVE_STAGE1_EXECUTIF_BPS, PROACTIVE_STAGE1_MANDATAIRE_BPS,
  PROACTIVE_VERIFICATION_CATEGORIES, admitProactiveContext, admitProactiveEvent, analyzeProactiveRole,
  decideStageTwo, isPureControlActivity, isUnassignedTrigger, readClockMs,
  resolveProactiveRole, scoreProactiveRoles, touchesForbiddenPaths,
} from "./proactive-role-analyzer.js";
export type {
  AdmittedActivity, AdmittedClock, AdmittedContext, AdmittedEvent, AdmittedRuleScope, AdmittedTieBreak,
  AdmittedTemplateRef, AnalyzeProactiveRoleResult, AnalyzeProactiveRoleValue, ProposalId,
  ProactiveRoleDiagnosticCode, ProactiveRoleProposalV1, ProactiveRoleReceiptV1, ProactiveRoleRefusal,
  ProactiveRoleScores, ProposedRuleScopeV1, ResolvedProactiveRole, StageTwoOutcome,
} from "./proactive-role-analyzer.js";
export {
  HARNESS_ALLOWED_SLICES, HARNESS_MIN_RANKS, HARNESS_RULE_KINDS, HARNESS_STAGE_CEILINGS, HARNESS_TIERS,
  HARNESS_VERIFICATION_CATEGORIES, MASTER_ALLOWED_GLOBS, MASTER_CATEGORIES, MASTER_D10_ALLOW,
  MASTER_FORBIDDEN_PATHS, MASTER_MIN_RANK, MASTER_SLICES, MASTER_STAGE_CEILING, MASTER_WRAPPERS,
  OVERLAY_DIAGNOSTIC_CODES, containsTrackReference, evaluateAiAutonomyCeiling, evaluateAllowedDevScope,
  evaluateCommandWrappers, evaluateD10Policy, evaluateD18Slices, evaluateForbiddenPaths,
  evaluateVerificationCategories, isNarrowingChild, isPathEscape,
} from "./precedence-lattice.js";
export type {
  AutonomyCeiling, HarnessAllowedSlice, HarnessRuleKind, HarnessTier, OverlayDiagnostic,
  OverlayDiagnosticCode,
} from "./precedence-lattice.js";
export {
  D18_POLICY_ENVELOPE_PATH, recordHarnessDecisionAndSerializeOverlay, regenerateOverlayIfTampered,
} from "./harness-overlay-serializer.js";
export type {
  D18OverlayProjection, DecisionNodeId, EngramTxId, HarnessOverlayDecision, HarnessOverlayOptions,
  H2aEngramHarnessLinkSidecarV1, H2aOverlayLinkEntry, OverlayCode, RecordHarnessDecisionInput,
  RecordHarnessDecisionResult, SerializedH2aHarnessOverlayV1,
} from "./harness-overlay-serializer.js";
export {
  evaluateActorCapabilities, parseSubagentAddress, resolveSubagentRoleInheritance,
  upsertRoleOntologyGraph, verifyArchiV1Unchanged,
} from "./upsert-role-ontology.js";
export {
  RULES_SLICE_DIAGNOSTIC_CODES, createRulesSliceProvider,
} from "./context-slice-provider.js";
export type {
  RulesHarnessRuleInput, RulesSliceDiagnosticCode, RulesSliceRefusal,
  RulesSliceSnapshotInput,
} from "./context-slice-provider.js";

import type { ProposalId } from "./proactive-role-analyzer.js";
import type { DecisionNodeId, EngramTxId } from "./harness-overlay-serializer.js";
import type { H2ARole } from "./contracts.js";

/**
 * Compile-time proof that barrel brands cannot be forged from plain strings.
 * Never called at runtime; every `@ts-expect-error` directive is consumed by
 * `npm run lint` (`tsc --noEmit` reads this file), and the subpath suite
 * repeats the stripped-directive negative control through the TS API.
 */
function __h2aLineageBrandProof(): void {
  const takeProposal = (id: ProposalId): ProposalId => id;
  // @ts-expect-error - a plain string is not a branded ProposalId
  takeProposal("prp_cccccccccccccccccccccccccccccccc");
  const takeDecision = (id: DecisionNodeId): DecisionNodeId => id;
  // @ts-expect-error - a plain string is not a branded DecisionNodeId
  takeDecision("decision-1");
  const takeTx = (id: EngramTxId): EngramTxId => id;
  // @ts-expect-error - a plain string is not a branded EngramTxId
  takeTx("tx-1");
  const takeRole = (role: H2ARole): H2ARole => role;
  // @ts-expect-error - an unknown string is not a closed H2ARole
  takeRole("BOSS");
}
void __h2aLineageBrandProof;
