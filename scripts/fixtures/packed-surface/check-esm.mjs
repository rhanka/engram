import { readFileSync } from "node:fs";
import {
  classifyRouteFailure,
  createGraphifyMesh,
  meshTextJsonClient,
  textClientToCallLlm,
} from "@sentropic/engram/llm-mesh";
import {
  createEngramSessionIngestFront,
  deriveSessionFrontIdempotencyKey,
  isValidWorktreeId,
  validateRawSessionEventEnvelope,
  validateSessionExtractionProposalBatch,
} from "@sentropic/engram/session-front-contracts";
import * as rootNamespace from "@sentropic/engram";
import * as dreamingNamespace from "@sentropic/engram/dreaming";
import { acceptanceRule, clopperPearson, pairedClusterBootstrap, scores, weightedRecallBootstrap } from "@sentropic/engram/evaluation";
import * as lineageRegistryNamespace from "@sentropic/engram/lineage-registry";
import * as h2aLineageNamespace from "@sentropic/engram/h2a-lineage";
import {
  canSignArtifactKind,
  D18_POLICY_ENVELOPE_PATH,
  H2A_CANONICAL_TEMPLATE_IDS,
  H2A_LINEAGE_ID,
  H2A_MANDATE_SIGNER_ROLES,
  isAmbiguousTopTwo,
  readClockMs,
} from "@sentropic/engram/h2a-lineage";
import {
  ARCHI_V1_BOOTSTRAP_KEY,
  ARCHI_V1_BOOTSTRAP_RECORD,
  LINEAGE_REGISTRATION_RIGHTS,
  LINEAGE_REGISTRY_PORT_VERSION,
  LINEAGE_SOLE_AUTHOR_PROVIDER,
  createInMemoryLineageRegistryStorage,
  createLineageRegistryStore,
  openLineageRegistryStore,
  verifySignedH2AMandate,
} from "@sentropic/engram/lineage-registry";

for (const [name, value] of Object.entries({
  classifyRouteFailure,
  createGraphifyMesh,
  meshTextJsonClient,
  textClientToCallLlm,
})) {
  if (typeof value !== "function") {
    throw new Error(`Missing ESM mesh export: ${name}`);
  }
}

if (typeof createEngramSessionIngestFront !== "function") {
  throw new Error("Missing ESM session-front-contracts export: createEngramSessionIngestFront");
}
for (const [name, value] of Object.entries({
  deriveSessionFrontIdempotencyKey,
  isValidWorktreeId,
  validateRawSessionEventEnvelope,
  validateSessionExtractionProposalBatch,
})) {
  if (typeof value !== "function") {
    throw new Error(`Missing ESM session-front-contracts export: ${name}`);
  }
}

const key = deriveSessionFrontIdempotencyKey({ sourceKind: "entry", sourceId: "session/entry/7" });
if (key !== "idem:v1:49a77900f4dc7c91cf7bd0f0b4076e6f3e9583d8d2efccc8d8337ff7b9df3d68") {
  throw new Error("session-front-contracts idempotency derivation differs from the installed contract");
}

console.log("ESM mesh runtime exports verified");
console.log("ESM session-front-contracts runtime exports verified");

const installedRoot = new URL("../node_modules/@sentropic/engram/", import.meta.url);
const installedManifest = JSON.parse(readFileSync(new URL("package.json", installedRoot), "utf8"));
if (installedManifest.dependencies && "@sentropic/llm-mesh" in installedManifest.dependencies) {
  throw new Error("Installed @sentropic/engram must not declare @sentropic/llm-mesh in dependencies");
}
if (installedManifest.peerDependencies?.["@sentropic/llm-mesh"] !== ">=0.38.0 <0.40.0") {
  throw new Error(
    `Installed @sentropic/engram peerDependencies["@sentropic/llm-mesh"] drifted: ` +
      `${String(installedManifest.peerDependencies?.["@sentropic/llm-mesh"])}`,
  );
}
if (installedManifest.peerDependenciesMeta?.["@sentropic/llm-mesh"]?.optional !== true) {
  throw new Error("Installed @sentropic/engram must mark @sentropic/llm-mesh as an optional peer");
}
const declaration = readFileSync(new URL("dist/session-front-contracts.d.ts", installedRoot), "utf8");
for (const name of [
  "createEngramSessionIngestFront",
  "EngramSessionIngestFrontPort",
  "EngramSessionIngestFrontOptionsV1",
  "validateRawSessionEventEnvelope",
  "validateSessionExtractionProposalBatch",
  "RawSessionEventEnvelope",
  "RawSessionEventReceipt",
  "SessionExtractionProposalBatch",
  "SessionExtractionReceipt",
]) {
  if (!declaration.includes(name)) {
    throw new Error(`Installed session-front-contracts declarations miss ${name}`);
  }
}
if (declaration.includes("$1")) {
  throw new Error("Installed session-front-contracts declarations carry $1 alias drift");
}

console.log("session-front-contracts declarations verified");

for (const [name, value] of Object.entries({
  createInMemoryLineageRegistryStorage,
  createLineageRegistryStore,
  openLineageRegistryStore,
  verifySignedH2AMandate,
})) {
  if (typeof value !== "function") {
    throw new Error(`Missing ESM lineage-registry export: ${name}`);
  }
}
const EXPECTED_LINEAGE_EXPORTS = [
  "ARCHI_V1_BOOTSTRAP_KEY",
  "ARCHI_V1_BOOTSTRAP_RECORD",
  "LINEAGE_REGISTRATION_RIGHTS",
  "LINEAGE_REGISTRY_PORT_VERSION",
  "LINEAGE_SOLE_AUTHOR_PROVIDER",
  "createInMemoryLineageRegistryStorage",
  "createLineageRegistryStore",
  "openLineageRegistryStore",
  "verifySignedH2AMandate",
];
const actualLineageExports = Object.keys(lineageRegistryNamespace).sort();
if (JSON.stringify(actualLineageExports) !== JSON.stringify(EXPECTED_LINEAGE_EXPORTS)) {
  throw new Error(`Unexpected lineage-registry exports: ${actualLineageExports.join(", ")}`);
}
const FORBIDDEN_INTERNAL_EXPORTS = [
  "admitMandateCheck",
  "admitOptions",
  "admitRegistration",
  "admitRow",
  "admitStoredRow",
  "brandsAreRequired",
  "executeRegisterTemplateVersion",
  "verifyAdmittedMandate",
];
const FORBIDDEN_INTERNAL_TYPES = [
  "Admitted",
  "AdmittedStoredRow",
  "ReadData",
  "SignedEnvelope",
];
for (const internalName of [...FORBIDDEN_INTERNAL_EXPORTS, "hydrate", "persist"]) {
  if (internalName in lineageRegistryNamespace || internalName in rootNamespace) {
    throw new Error(`Internal symbol ${internalName} leaked onto packed runtime surface`);
  }
}
if (ARCHI_V1_BOOTSTRAP_KEY.templateId !== "archi" || ARCHI_V1_BOOTSTRAP_KEY.templateVersion !== "1.0.0") {
  throw new Error("lineage-registry bootstrap key differs from contract");
}
if (ARCHI_V1_BOOTSTRAP_RECORD.locked !== true || LINEAGE_REGISTRY_PORT_VERSION !== "engram.lineage-registry/v1") {
  throw new Error("lineage-registry bootstrap record or port version differs from contract");
}
if (
  LINEAGE_SOLE_AUTHOR_PROVIDER.track !== "sentropic.track" ||
  LINEAGE_REGISTRATION_RIGHTS.h2a !== "engram:register-template:h2a"
) {
  throw new Error("lineage-registry author provider or rights constants differ from contract");
}
const openedRegistry = await openLineageRegistryStore();
if (!openedRegistry.ok) {
  throw new Error("lineage-registry failed to bootstrap archi@1");
}
const bootstrappedArchi1 = await openedRegistry.store.resolveTemplateVersion(ARCHI_V1_BOOTSTRAP_KEY);
if (!bootstrappedArchi1.ok || bootstrappedArchi1.record.locked !== true) {
  throw new Error("lineage-registry archi@1 bootstrap lock check failed");
}

function readDeclarationClosure(entryRel) {
  const seen = new Set();
  const queue = [new URL(entryRel, installedRoot)];
  let combined = "";
  while (queue.length > 0) {
    const target = queue.pop();
    if (seen.has(target.href)) continue;
    seen.add(target.href);
    const text = readFileSync(target, "utf8");
    if (text.includes("$1")) {
      throw new Error(`Installed ${target.pathname} carries $1 alias drift`);
    }
    combined += `\n${text}`;
    for (const m of text.matchAll(/from\s+["'](\.[^"']+)["']/g)) {
      const rel = m[1].endsWith(".js") ? m[1].replace(/\.js$/, ".d.ts") : `${m[1]}.d.ts`;
      queue.push(new URL(rel, target));
    }
  }
  return combined;
}

const evaluationDecl = readDeclarationClosure("dist/evaluation.d.ts");
for (const [name, value] of Object.entries({ acceptanceRule, clopperPearson, pairedClusterBootstrap, scores, weightedRecallBootstrap })) {
  if (typeof value !== "function" || !evaluationDecl.includes(name)) {
    throw new Error(`Missing evaluation runtime or declaration export: ${name}`);
  }
}
const perfectCounts = { tp: 1, fp: 0, fn: 0 };
if (scores(perfectCounts, { zeroDenominator: 0 }).f1 !== 1) {
  throw new Error("Installed evaluation scored a perfect match incorrectly");
}
const exact = clopperPearson(1, 1, { side: "lower" });
if (!exact || Math.abs(exact[0] - 0.05) > 1e-12 || exact[1] !== 1) {
  throw new Error("Installed evaluation returned an incorrect Clopper–Pearson interval");
}
const paired = pairedClusterBootstrap([{ tp: 0, fp: 1, fn: 1 }], [[perfectCounts]], { repetitions: 1 });
const comparison = paired.candidates[0];
if (comparison?.f1.diffCi?.[0] !== 1 || comparison.f1.diffCi[1] !== 1) {
  throw new Error("Installed evaluation returned an incorrect paired F1 interval");
}
const decision = acceptanceRule(comparison, { recallGain: 0.01, precisionMargin: 0.005 });
if (!decision.accepted || !decision.f1Significant || !decision.recallGainOk
    || !decision.precisionOk || decision.reasons.length !== 0) {
  throw new Error("Installed evaluation refused a perfect candidate against a failing baseline");
}

const weighted = weightedRecallBootstrap([
  { cluster: "a", weight: 3, kept: true },
  { cluster: "a", weight: 1, kept: false },
], { repetitions: 1 });
if (weighted.point !== 0.75 || weighted.lower !== 0.75 || weighted.ci[1] !== 0.75) {
  throw new Error("Installed evaluation returned incorrect weighted recall");
}

const lineageDecl = readDeclarationClosure("dist/lineage-registry.d.ts");
const rootDecl = readDeclarationClosure("dist/index.d.ts");
for (const name of [
  "ARCHI_V1_BOOTSTRAP_KEY",
  "ARCHI_V1_BOOTSTRAP_RECORD",
  "LINEAGE_REGISTRATION_RIGHTS",
  "LINEAGE_REGISTRY_PORT_VERSION",
  "LINEAGE_SOLE_AUTHOR_PROVIDER",
  "createInMemoryLineageRegistryStorage",
  "createLineageRegistryStore",
  "openLineageRegistryStore",
  "verifySignedH2AMandate",
  "LineageRegistryStore",
  "H2AMandateTrustRootPort",
]) {
  if (!lineageDecl.includes(name)) {
    throw new Error(`Installed lineage-registry declarations miss ${name}`);
  }
}
for (const internalName of [...FORBIDDEN_INTERNAL_EXPORTS, ...FORBIDDEN_INTERNAL_TYPES]) {
  const pattern = new RegExp(`\\b${internalName}\\b`);
  if (pattern.test(lineageDecl) || pattern.test(rootDecl)) {
    throw new Error(`Installed declarations leaked internal symbol ${internalName}`);
  }
}

console.log("ESM lineage-registry runtime exports and declarations verified");

for (const [name, value] of Object.entries({
  canSignArtifactKind,
  isAmbiguousTopTwo,
  readClockMs,
})) {
  if (typeof value !== "function") {
    throw new Error(`Missing ESM h2a-lineage export: ${name}`);
  }
}
const EXPECTED_H2A_LINEAGE_EXPORTS = [
  "D18_POLICY_ENVELOPE_PATH",
  "H2A_ARCHI_ALLOWED_TARGETS",
  "H2A_ARTIFACT_KINDS",
  "H2A_AUTHORITY_KEYS",
  "H2A_AUTHORITY_MATRIX",
  "H2A_CANONICAL_TEMPLATE_IDS",
  "H2A_EXTERNAL_TRACK_SKILL_ANCHORS",
  "H2A_GENERIC_HARNESS_SKILLS",
  "H2A_GUARD_DIAGNOSTIC_CODES",
  "H2A_HARNESS_TEMPLATE_ID",
  "H2A_LINEAGE_ID",
  "H2A_MANDATE_SIGNER_ROLES",
  "H2A_METAMODEL_VERSION",
  "H2A_OWNED_SKILLS",
  "H2A_REGISTRATION_RIGHT",
  "H2A_ROLES",
  "H2A_ROLES_TEMPLATE_ID",
  "H2A_SKILL_PACKAGE_OWNERS",
  "H2A_SOLE_AUTHOR_PROVIDER",
  "H2A_TRACK_ALLOWED_RELATIONS",
  "H2A_TRACK_COUPLED_H2A_SKILLS",
  "HARNESS_ALLOWED_SLICES",
  "HARNESS_MIN_RANKS",
  "HARNESS_RULE_KINDS",
  "HARNESS_STAGE_CEILINGS",
  "HARNESS_TIERS",
  "HARNESS_VERIFICATION_CATEGORIES",
  "MASTER_ALLOWED_GLOBS",
  "MASTER_CATEGORIES",
  "MASTER_D10_ALLOW",
  "MASTER_FORBIDDEN_PATHS",
  "MASTER_MIN_RANK",
  "MASTER_SLICES",
  "MASTER_STAGE_CEILING",
  "MASTER_WRAPPERS",
  "OVERLAY_DIAGNOSTIC_CODES",
  "PROACTIVE_ARTIFACT_CLASSES",
  "PROACTIVE_PATH_CLASSES",
  "PROACTIVE_ROLE_AMBIGUITY_MARGIN_BPS",
  "PROACTIVE_ROLE_DIAGNOSTIC_CODES",
  "PROACTIVE_ROLE_MAX_TIEBREAK_OPTIONS",
  "PROACTIVE_ROLE_MIN_TIEBREAK_OPTIONS",
  "PROACTIVE_ROLE_TIEBREAK_TIMEOUT_MS",
  "PROACTIVE_ROLE_TOP1_FLOOR_BPS",
  "PROACTIVE_STAGE1_BASE_AGENTS_BPS",
  "PROACTIVE_STAGE1_CODE_AGENTS_BPS",
  "PROACTIVE_STAGE1_CONDUCTOR_BPS",
  "PROACTIVE_STAGE1_CONTROL_BPS",
  "PROACTIVE_STAGE1_EXECUTIF_BPS",
  "PROACTIVE_STAGE1_MANDATAIRE_BPS",
  "PROACTIVE_TIEBREAK_REFUSAL_CODES",
  "PROACTIVE_TIEBREAK_ROLES",
  "PROACTIVE_VERIFICATION_CATEGORIES",
  "RULES_SLICE_DIAGNOSTIC_CODES",
  "SUBAGENT_ADDRESS_RE",
  "SUBAGENT_ADDRESS_SEPARATOR",
  "SUBAGENT_INHERITED_ROLE",
  "admitProactiveContext",
  "admitProactiveEvent",
  "analyzeProactiveRole",
  "canSignArtifactKind",
  "containsTrackReference",
  "createRulesSliceProvider",
  "decideStageTwo",
  "evaluateActorCapabilities",
  "evaluateAiAutonomyCeiling",
  "evaluateAllowedDevScope",
  "evaluateCommandWrappers",
  "evaluateD10Policy",
  "evaluateD18Slices",
  "evaluateForbiddenPaths",
  "evaluateVerificationCategories",
  "isAmbiguousTopTwo",
  "isNarrowingChild",
  "isPathEscape",
  "isPureControlActivity",
  "isUnassignedTrigger",
  "parseSubagentAddress",
  "readClockMs",
  "recordHarnessDecisionAndSerializeOverlay",
  "regenerateOverlayIfTampered",
  "resolveProactiveRole",
  "resolveSubagentRoleInheritance",
  "scoreProactiveRoles",
  "touchesForbiddenPaths",
  "upsertRoleOntologyGraph",
  "verifyArchiV1Unchanged",
];
const actualH2aLineageExports = Object.keys(h2aLineageNamespace).sort();
if (JSON.stringify(actualH2aLineageExports) !== JSON.stringify(EXPECTED_H2A_LINEAGE_EXPORTS)) {
  throw new Error(`Unexpected h2a-lineage exports: ${actualH2aLineageExports.join(", ")}`);
}
if ("__resetHarnessTestLedgers" in h2aLineageNamespace) {
  throw new Error("Test ledger reset leaked onto the packed h2a-lineage surface");
}
if ("brandsAreRequired" in h2aLineageNamespace) {
  throw new Error("Proof helper brandsAreRequired leaked onto the packed h2a-lineage surface");
}
if (H2A_LINEAGE_ID !== "h2a") {
  throw new Error("h2a-lineage lineage id differs from contract");
}
if (JSON.stringify(H2A_CANONICAL_TEMPLATE_IDS) !== JSON.stringify([
  "sentropic.h2a-roles-and-activities",
  "sentropic.h2a-harness-and-skills",
])) {
  throw new Error("h2a-lineage canonical template pair differs from contract");
}
if (JSON.stringify(H2A_MANDATE_SIGNER_ROLES) !== JSON.stringify(["PRINCIPAL", "EXECUTIF"])) {
  throw new Error("h2a-lineage mandate signer pair differs from contract");
}
if (
  canSignArtifactKind("PRINCIPAL", "MANDATE") !== true ||
  canSignArtifactKind("CONTROL", "MANDATE") !== false
) {
  throw new Error("h2a-lineage mandate signing rule differs from contract");
}
if (D18_POLICY_ENVELOPE_PATH !== ".h2a/policies/d18-readonly-slices.v1.json") {
  throw new Error("h2a-lineage D18 policy path differs from contract");
}
const h2aClock = readClockMs({ now: () => "2026-05-01T10:00:00.000Z" });
if (h2aClock.iso !== "2026-05-01T10:00:00.000Z" || h2aClock.ms !== 1777629600000) {
  throw new Error("h2a-lineage clock read differs from contract");
}
if (isAmbiguousTopTwo(4500, 4499) !== true || isAmbiguousTopTwo(6000, 4500) !== false) {
  throw new Error("h2a-lineage Stage-2 gate differs from contract");
}

const EXPECTED_H2A_LINEAGE_TYPES = [
  "AdmittedActivity",
  "AdmittedClock",
  "AdmittedContext",
  "AdmittedEvent",
  "AdmittedRuleScope",
  "AdmittedTemplateRef",
  "AdmittedTieBreak",
  "AnalyzeProactiveRoleResult",
  "AnalyzeProactiveRoleValue",
  "AutonomyCeiling",
  "D18OverlayProjection",
  "DecisionNodeId",
  "EngramTxId",
  "EvaluateActorCapabilitiesResult",
  "H2AArtifactKind",
  "H2AAuthorityKey",
  "H2AMandateSignerRole",
  "H2AMandateTrustRootPort",
  "H2ARole",
  "H2AWireMandateEnvelope",
  "H2aActorCapabilityInput",
  "H2aCanonicalTemplateId",
  "H2aCompositionPinInput",
  "H2aEngramHarnessLinkSidecarV1",
  "H2aGuardDiagnostic",
  "H2aGuardDiagnosticCode",
  "H2aOverlayLinkEntry",
  "H2aParentActorInput",
  "H2aRoleTieBreakPortV1",
  "H2aSeedGraphEdge",
  "H2aSeedGraphNode",
  "H2aSkillPackageOwner",
  "H2aSubagentBindingInput",
  "H2aTemplateEnvelopeRef",
  "HarnessAllowedSlice",
  "HarnessOverlayDecision",
  "HarnessOverlayOptions",
  "HarnessRuleKind",
  "HarnessTier",
  "LineageRegistryClock",
  "LineageRegistryProvenance",
  "LineageRegistryStore",
  "MetamodelDiagnostic",
  "MetamodelPrivacyContext",
  "OntologyTemplateEnvelopeRef",
  "OverlayCode",
  "OverlayDiagnostic",
  "OverlayDiagnosticCode",
  "ParseSubagentAddressResult",
  "ProactiveRoleDiagnosticCode",
  "ProactiveRoleProposalV1",
  "ProactiveRoleReceiptV1",
  "ProactiveRoleRefusal",
  "ProactiveRoleScores",
  "ProactiveTieBreakCandidateV1",
  "ProactiveTieBreakRefusalCode",
  "ProactiveTieBreakRequestV1",
  "ProactiveTieBreakVerdictV1",
  "ProposalId",
  "ProposedRuleScopeV1",
  "RecordHarnessDecisionInput",
  "RecordHarnessDecisionResult",
  "ResolveSubagentRoleResult",
  "ResolvedProactiveRole",
  "RulesHarnessRuleInput",
  "RulesSliceDiagnosticCode",
  "RulesSliceRefusal",
  "RulesSliceSnapshotInput",
  "SerializedH2aHarnessOverlayV1",
  "Sha256Digest",
  "SignedH2AMandateWireEnvelope",
  "StageTwoOutcome",
  "UpsertH2aOntologyGraphInput",
  "UpsertH2aOntologyGraphOptions",
  "UpsertH2aOntologyGraphResult",
  "VerifyArchiV1Result",
];

function parseH2aDeclExportNames(declText) {
  const match = declText.match(/export\s*\{([\s\S]*?)\}/);
  if (!match) throw new Error("Installed h2a-lineage declarations miss the export statement");
  const runtime = [];
  const types = [];
  for (const part of (match[1] ?? "").split(",")) {
    const trimmed = part.trim();
    if (trimmed.length === 0) continue;
    if (trimmed.startsWith("type ")) types.push(trimmed.slice(5).trim());
    else runtime.push(trimmed);
  }
  return { runtime: runtime.sort(), types: types.sort() };
}

const h2aLineageDecl = readDeclarationClosure("dist/h2a-lineage.d.ts");
const h2aTopDecl = readFileSync(new URL("dist/h2a-lineage.d.ts", installedRoot), "utf8");
const parsedDecl = parseH2aDeclExportNames(h2aTopDecl);
const parsedCombined = [...parsedDecl.runtime, ...parsedDecl.types].sort();
const expectedCombined = [...EXPECTED_H2A_LINEAGE_EXPORTS, ...EXPECTED_H2A_LINEAGE_TYPES].sort();
if (JSON.stringify(parsedCombined) !== JSON.stringify(expectedCombined)) {
  const missing = expectedCombined.filter((name) => !parsedCombined.includes(name));
  const extra = parsedCombined.filter((name) => !expectedCombined.includes(name));
  throw new Error(`Installed h2a-lineage declaration inventory differs (missing ${missing.join(",")} extra ${extra.join(",")})`);
}
for (const leaked of ["__resetHarnessTestLedgers", "brandsAreRequired"]) {
  const pattern = new RegExp(`\\b${leaked}\\b`);
  if (pattern.test(h2aTopDecl) || pattern.test(h2aLineageDecl)) {
    throw new Error(`Installed h2a-lineage declarations leaked ${leaked}`);
  }
}

console.log("ESM h2a-lineage runtime exports and declarations verified");

if (dreamingNamespace.DREAMING_SERVICE_NHI_ID !== "nhi:dreaming-service:v1") {
  throw new Error("dreaming service principal differs from contract");
}
if (dreamingNamespace.TRACK_SOLE_ACCEPTING_AUTHORITY !== "track") {
  throw new Error("dreaming sole accepting authority differs from contract");
}
for (const [name, value] of Object.entries({
  TEMPLATE_EVOLUTION_CHANGE_KINDS_V1: dreamingNamespace.TEMPLATE_EVOLUTION_CHANGE_KINDS_V1,
  PROMOTION_CANDIDATE_KINDS_V1: dreamingNamespace.PROMOTION_CANDIDATE_KINDS_V1,
})) {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`Missing ESM dreaming export: ${name}`);
  }
}
if (!dreamingNamespace.TEMPLATE_EVOLUTION_CHANGE_KINDS_V1.includes("requires_new_metamodel_construct")) {
  throw new Error("dreaming change kinds miss requires_new_metamodel_construct");
}
for (const [name, value] of Object.entries({
  FORGOTTEN_DELIVERY_WINDOW_V1: dreamingNamespace.FORGOTTEN_DELIVERY_WINDOW_V1,
  selectForgottenPermanentFactsV1: dreamingNamespace.selectForgottenPermanentFactsV1,
  invalidateRecalledMarksV1: dreamingNamespace.invalidateRecalledMarksV1,
  verifyPromotionOverwriteGuardV1: dreamingNamespace.verifyPromotionOverwriteGuardV1,
  verifyPromotionEligibilityV1: dreamingNamespace.verifyPromotionEligibilityV1,
  verifyPromotionAuthorshipV1: dreamingNamespace.verifyPromotionAuthorshipV1,
  verifyPromotionResubmissionV1: dreamingNamespace.verifyPromotionResubmissionV1,
  computePromotionExtinctionDigestV1: dreamingNamespace.computePromotionExtinctionDigestV1,
  verifyTrackTemplateEvolutionRequestV1: dreamingNamespace.verifyTrackTemplateEvolutionRequestV1,
  routeDreamingPromotionV1: dreamingNamespace.routeDreamingPromotionV1,
})) {
  if (value === undefined || value === null) {
    throw new Error(`Missing ESM dreaming export: ${name}`);
  }
}
if (dreamingNamespace.FORGOTTEN_DELIVERY_WINDOW_V1 !== 8) {
  throw new Error("dreaming forgotten window differs from contract");
}
const dreamingDecl = readDeclarationClosure("dist/dreaming.d.ts");
for (const name of [
  "DREAMING_SERVICE_NHI_ID",
  "TRACK_SOLE_ACCEPTING_AUTHORITY",
  "TrackTemplateEvolutionRequestV1",
  "PromotionCandidateKindV1",
]) {
  if (!dreamingDecl.includes(name)) {
    throw new Error(`Installed dreaming declarations miss ${name}`);
  }
}
for (const internalName of ["admitRow", "hydrate", "persist", "verifyAdmittedMandate"]) {
  if (new RegExp(`\\b${internalName}\\b`).test(dreamingDecl)) {
    throw new Error(`Installed dreaming declarations leaked internal symbol ${internalName}`);
  }
}

console.log("ESM dreaming runtime exports and declarations verified");

const extraction = await import("@sentropic/engram/extraction-batch");
const { deepStrictEqual } = await import("node:assert");
const proposed = {
  verdictAuthority: "track",
  verdict: null,
  proposalDisposition: "stays-proposed",
};
deepStrictEqual(extraction.projectTrackReview(proposed), {
  ok: true,
  value: {
    reviewStatus: "proposed",
    substrateState: "pending",
  },
});
deepStrictEqual(await extraction.runSessionExtraction(null, {}), {
  ok: false,
  error: {
    operation: "capture",
    code: "INVALID_SCHEMA",
    message: "Invalid session extraction input.",
    retryable: false,
  },
});
console.log("ESM session extraction and Track review verified");

const corpusNamespace = await import("@sentropic/engram/corpus");
for (const name of ["writeTrainingProjection", "verifyRelease", "verifySplit", "encodeSessionHandoff", "encodeDreamHandoff"]) {
  if (typeof corpusNamespace[name] !== "function") {
    throw new Error(`Missing ESM corpus export: ${name}`);
  }
}
for (const forbidden of ["advanceFrame", "latentQuery", "learningReceipt"]) {
  if (forbidden in corpusNamespace) {
    throw new Error(`Forbidden corpus export leaked onto packed surface: ${forbidden}`);
  }
}
console.log("ESM corpus runtime exports verified");
