import { createHash } from "node:crypto";
import { canonicalizeJcs } from "../../engram-memory/dist/canonical-json.js";
import {
  admitData,
  capturePort,
  enterWith,
  FLAG_SPEC,
  INSTANT_SPEC,
  listOf,
  NON_EMPTY,
  oneOf,
  opt,
  reading,
  readRecord,
  recSpec,
  refuse,
  req,
  SEMVER_SPEC,
  SHA256_SPEC,
  textSpec,
  type Spec,
} from "../lineage-registry/verdict-ledger.js";
import type { Sha256Digest } from "../metamodel-contracts.js";
import {
  H2A_HARNESS_TEMPLATE_ID,
  H2A_OWNED_SKILLS,
  H2A_ROLES,
  H2A_ROLES_TEMPLATE_ID,
  SUBAGENT_ADDRESS_RE,
  SUBAGENT_ADDRESS_SEPARATOR,
  type H2ARole,
} from "./contracts.js";
import {
  PROACTIVE_ROLE_MAX_TIEBREAK_OPTIONS,
  PROACTIVE_ROLE_MIN_TIEBREAK_OPTIONS,
  PROACTIVE_ROLE_TIEBREAK_TIMEOUT_MS,
  PROACTIVE_TIEBREAK_REFUSAL_CODES,
  isAmbiguousTopTwo,
  type ProactiveTieBreakCandidateV1,
  type ProactiveTieBreakRequestV1,
} from "./role-decision-port.js";

declare const PROPOSAL_ID_BRAND: unique symbol;
/** Branded `prp_<32 lowercase hex>` proposal identifier (`S4 §2.3`). */
export type ProposalId = string & { readonly [PROPOSAL_ID_BRAND]: "proposal-id" };

export const PROACTIVE_ROLE_DIAGNOSTIC_CODES = Object.freeze([
  "PROACTIVE_ROLE_INVALID_SCHEMA",
  "PROACTIVE_ROLE_INVALID_CLOCK",
  "PROACTIVE_ROLE_NO_TRIGGER",
  "MM_SYNTAX_NON_PLAIN_OBJECT",
  "MM_SYNTAX_FORBIDDEN_PROTO_KEY",
] as const);
export type ProactiveRoleDiagnosticCode = (typeof PROACTIVE_ROLE_DIAGNOSTIC_CODES)[number];

export interface ProactiveRoleRefusal {
  readonly code: ProactiveRoleDiagnosticCode;
  readonly path: string;
  readonly message: string;
} // { code, path, message } — exact triple asserted by every refusal test

/** Integer basis-point scores per candidate (`S4 §2.2`: `0..10_000` bps). */
export const PROACTIVE_STAGE1_BASE_AGENTS_BPS = 4_000;
export const PROACTIVE_STAGE1_CODE_AGENTS_BPS = 9_000;
export const PROACTIVE_STAGE1_EXECUTIF_BPS = 9_000;
export const PROACTIVE_STAGE1_CONDUCTOR_BPS = 8_000;
export const PROACTIVE_STAGE1_CONTROL_BPS = 7_000;
export const PROACTIVE_STAGE1_MANDATAIRE_BPS = 6_000;

/** Closed activity artifact classes (`S4 §1.2.1`): mechanical `PathClass` stays separate. */
export const PROACTIVE_VERIFICATION_CATEGORIES = Object.freeze([
  "none",
  "static",
  "unit",
  "security",
  "ci",
  "uat",
  "integration",
  "e2e",
] as const);

/** Mechanical `PathClass` evidence carried in the activity (`S4 §2.2`, `S4:332`). */
export const PROACTIVE_PATH_CLASSES = Object.freeze(["allowed", "forbidden", "conditional", "unknown"] as const);
/** Semantic `activityArtifactClasses` evidence carried in the activity (`S4 §2.2`, `S4:332`). */
export const PROACTIVE_ARTIFACT_CLASSES = Object.freeze([
  "allowed-source",
  "test",
  "spec-doc",
  "governance-config",
  "forbidden-protected",
] as const);

/** Control-gate categories: pure security/compliance/scope-audit runs (`S4 §2.2`). */
const CONTROL_GATE_CATEGORIES: readonly string[] = Object.freeze(["security", "static", "ci", "uat"]);

const PROPOSAL_ID_RE = /^prp_[0-9a-f]{32}$/;
const WORKTREE_ID_RE = /^wt:[0-9a-f]{64}$/;

type Code = ProactiveRoleDiagnosticCode;
const SCHEMA: Code = "PROACTIVE_ROLE_INVALID_SCHEMA";

const BOOL_SPEC: Spec<Code> = FLAG_SPEC as Spec<Code>;
const STRING_LIST_SPEC: Spec<Code> = listOf<Code>(NON_EMPTY as Spec<Code>);
const ROLE_SPEC: Spec<Code> = oneOf<Code>(...H2A_ROLES);
const WT_SPEC: Spec<Code> = textSpec<Code>(
  (value) => WORKTREE_ID_RE.test(value),
  "be a worktree id of the form wt:<64 lowercase hex>",
);
const ADDRESS_SPEC: Spec<Code> = textSpec<Code>(
  (value) => value.length <= 256 && /^[^/\\<>"|?*]+$/.test(value),
  "be an actor address without path separators",
);

const MANDATE_BODY_SPEC = recSpec<Code>({ role: req<Code>({ is: "orNull", of: ROLE_SPEC }) });
const MANDATE_SPEC: Spec<Code> = { is: "orNull", of: MANDATE_BODY_SPEC };

const ACTIVITY_SPEC = recSpec<Code>({
  editsCode: req<Code>(BOOL_SPEC),
  runsTestRunner: req<Code>(BOOL_SPEC),
  insideFeatureBranch: req<Code>(BOOL_SPEC),
  orchestratesMultiInstance: req<Code>(BOOL_SPEC),
  plansWorkpackage: req<Code>(BOOL_SPEC),
  reconcilesMultiPeerReview: req<Code>(BOOL_SPEC),
  verificationCategory: req<Code>(oneOf<Code>(...PROACTIVE_VERIFICATION_CATEGORIES)),
  presentsDecisionDossier: req<Code>(BOOL_SPEC),
  signsNormativeArtifact: req<Code>(BOOL_SPEC),
  issuesMandate: req<Code>(BOOL_SPEC),
  pathClasses: opt<Code>(listOf<Code>(oneOf<Code>(...PROACTIVE_PATH_CLASSES))),
  artifactClasses: opt<Code>(listOf<Code>(oneOf<Code>(...PROACTIVE_ARTIFACT_CLASSES))),
});

const TEMPLATE_REF_SPEC = recSpec<Code>({
  templateId: req<Code>(NON_EMPTY),
  templateVersion: req<Code>(SEMVER_SPEC),
  templateDigestSha256: req<Code>(SHA256_SPEC),
});

const RULE_SCOPE_SPEC = recSpec<Code>({
  allowedScopes: req<Code>(STRING_LIST_SPEC),
  allowedPathGlobs: req<Code>(STRING_LIST_SPEC),
  skillGraphIds: req<Code>(STRING_LIST_SPEC),
  overlayPaths: req<Code>(STRING_LIST_SPEC),
  harnessTemplate: req<Code>(TEMPLATE_REF_SPEC),
});

const EVENT_SPEC = recSpec<Code>({
  tenantId: req<Code>(NON_EMPTY),
  workspaceId: req<Code>(NON_EMPTY),
  derivedWorktreeId: req<Code>(WT_SPEC),
  sessionPseudoId: req<Code>(NON_EMPTY),
  actorPseudoId: req<Code>(NON_EMPTY),
  occurredAt: req<Code>(INSTANT_SPEC),
  mandate: req<Code>(MANDATE_SPEC),
  payloadKind: req<Code>(oneOf<Code>("session-event", "mandate_binding")),
  unboundRoleAnalysisRequested: req<Code>(BOOL_SPEC),
  actorAddress: opt<Code>(ADDRESS_SPEC),
  parentScopes: opt<Code>(STRING_LIST_SPEC),
  declaredCapabilities: opt<Code>(STRING_LIST_SPEC),
  verifiedPrincipalMatch: opt<Code>(BOOL_SPEC),
  activity: req<Code>(ACTIVITY_SPEC),
  ruleScope: req<Code>(RULE_SCOPE_SPEC),
  roleTemplate: req<Code>(TEMPLATE_REF_SPEC),
});

const CONTEXT_SPEC = recSpec<Code>({
  stage2OptIn: opt<Code>(BOOL_SPEC),
  clusterHealthy: opt<Code>(BOOL_SPEC),
  degradedActive: opt<Code>(BOOL_SPEC),
});
const TRIGGER_PATH = "event.mandate";

export interface AdmittedActivity {
  readonly editsCode: boolean;
  readonly runsTestRunner: boolean;
  readonly insideFeatureBranch: boolean;
  readonly orchestratesMultiInstance: boolean;
  readonly plansWorkpackage: boolean;
  readonly reconcilesMultiPeerReview: boolean;
  readonly verificationCategory: string;
  readonly presentsDecisionDossier: boolean;
  readonly signsNormativeArtifact: boolean;
  readonly issuesMandate: boolean;
  readonly pathClasses: readonly string[];
  readonly artifactClasses: readonly string[];
}
export interface AdmittedTemplateRef {
  readonly templateId: string;
  readonly templateVersion: string;
  readonly templateDigestSha256: Sha256Digest;
}
export interface AdmittedRuleScope {
  readonly allowedScopes: readonly string[];
  readonly allowedPathGlobs: readonly string[];
  readonly skillGraphIds: readonly string[];
  readonly overlayPaths: readonly string[];
  readonly harnessTemplate: AdmittedTemplateRef;
}
export interface AdmittedEvent {
  readonly tenantId: string;
  readonly workspaceId: string;
  readonly derivedWorktreeId: string;
  readonly sessionPseudoId: string;
  readonly actorPseudoId: string;
  readonly occurredAt: string;
  readonly mandate: null | { readonly role: null | H2ARole };
  readonly payloadKind: "session-event" | "mandate_binding";
  readonly unboundRoleAnalysisRequested: boolean;
  readonly actorAddress: string;
  readonly parentScopes: readonly string[];
  readonly declaredCapabilities: readonly string[];
  readonly verifiedPrincipalMatch: boolean;
  readonly activity: AdmittedActivity;
  readonly ruleScope: AdmittedRuleScope;
  readonly roleTemplate: AdmittedTemplateRef;
}

const diag = (code: Code, path: string, expected: string): ProactiveRoleRefusal =>
  Object.freeze({ code, path, message: `${path} must ${expected}` });
type Entered<V> =
  | { readonly ok: true; readonly value: V }
  | { readonly ok: false; readonly refusal: ProactiveRoleRefusal };
const entered = <V>(root: string, read: () => V): Entered<V> => {
  const settled = enterWith<V, Code, ProactiveRoleRefusal>(
    root,
    read,
    SCHEMA,
    (site) => diag(site.code, site.path, site.expected),
  );
  if (settled.ok) return { ok: true, value: settled.value };
  const head = settled.diagnostics[0] ?? diag(SCHEMA, root, "be readable as plain data");
  return { ok: false, refusal: head };
};

const CLOCK_INVALID: Code = "PROACTIVE_ROLE_INVALID_CLOCK";
const NO_TRIGGER: Code = "PROACTIVE_ROLE_NO_TRIGGER";

const rejectUndefined = (data: Record<string, unknown>, root: string): void => {
  for (const key of Object.keys(data)) {
    if (data[key] === undefined) refuse<Code>(SCHEMA, `${root}.${key}`, "be stated or omitted, never undefined");
  }
};

const checkTemplateId = (ref: { readonly templateId: string }, path: string, expected: string): void => {
  if (ref.templateId !== expected) refuse<Code>(SCHEMA, `${path}.templateId`, `be ${expected}`);
};

const checkOverlayPaths = (paths: readonly string[]): void => {
  paths.forEach((entry, index) => {
    if (!entry.startsWith(".h2a/overlays/") || entry.includes("..")) {
      refuse<Code>(SCHEMA, `event.ruleScope.overlayPaths[${index}]`, "stay under .h2a/overlays/ without escape");
    }
  });
};

const checkSubagentAddress = (address: string | undefined, parentScopes: readonly string[] | undefined): void => {
  if (address === undefined || !address.includes(SUBAGENT_ADDRESS_SEPARATOR)) return;
  if (!SUBAGENT_ADDRESS_RE.test(address)) {
    refuse<Code>(SCHEMA, "event.actorAddress", "match <parent>~<leaf> via lastIndexOf('~')");
  }
  const splitAt = address.lastIndexOf(SUBAGENT_ADDRESS_SEPARATOR);
  if (address.slice(0, splitAt).trim().length === 0 || address.slice(splitAt + 1).trim().length === 0) {
    refuse<Code>(SCHEMA, "event.actorAddress", "carry non-empty parent and leaf segments");
  }
  if ((parentScopes ?? []).length === 0) {
    refuse<Code>(SCHEMA, "event.parentScopes", "be non-empty when actorAddress is a subagent address");
  }
};

/** Single-read admission of the raw analysis event (`S4 §2.2` closed schema). */
export function admitProactiveEvent(rawEvent: unknown): Entered<AdmittedEvent> {
  return entered("event", () => {
    const { data } = readRecord(rawEvent, "event", [], reading("event"));
    rejectUndefined(data as Record<string, unknown>, "event");
    const settled = admitData<AdmittedEvent, Code>(EVENT_SPEC, data, "event", SCHEMA);
    checkTemplateId(settled.roleTemplate, "event.roleTemplate", H2A_ROLES_TEMPLATE_ID);
    checkTemplateId(settled.ruleScope.harnessTemplate, "event.ruleScope.harnessTemplate", H2A_HARNESS_TEMPLATE_ID);
    checkOverlayPaths(settled.ruleScope.overlayPaths);
    const effectiveAddress = settled.actorAddress ?? settled.actorPseudoId;
    checkSubagentAddress(effectiveAddress, settled.parentScopes);
    return Object.freeze({
      ...settled,
      actorAddress: effectiveAddress,
      parentScopes: Object.freeze([...(settled.parentScopes ?? [])]),
      declaredCapabilities: Object.freeze([...(settled.declaredCapabilities ?? [])]),
      verifiedPrincipalMatch: settled.verifiedPrincipalMatch ?? false,
      activity: Object.freeze({
        ...settled.activity,
        pathClasses: Object.freeze([...(settled.activity.pathClasses ?? [])]),
        artifactClasses: Object.freeze([...(settled.activity.artifactClasses ?? [])]),
      }),
    });
  });
}

/**
 * Unassigned-role trigger as two live alternatives (`S4 §2.1`): a null mandate,
 * or a null mandate role. The listed `mandate_binding` + `requested` case is
 * subsumed by the null-mandate alternative, so the request flag never gates a
 * null mandate and never triggers a bound one.
 */
export function isUnassignedTrigger(admitted: AdmittedEvent): boolean {
  if (admitted.mandate === null) return true;
  return admitted.mandate.role === null;
}

/** Static `refs_safe` choice summaries for Stage-2 options (`S4 §2.2`). */
const ROLE_DESCRIPTIONS: Readonly<Record<H2ARole, string>> = Object.freeze({
  PRINCIPAL: "human principal authority over the workspace",
  EXECUTIF: "mandate issuance and enforcement-plan adoption",
  CONDUCTOR: "multi-instance orchestration and workpackage planning",
  AGENTS: "scoped code and test implementation in a feature branch",
  CONTROL: "security and compliance scope-audit runs",
  MANDATAIRE: "decision-dossier presentation without signing",
});

export type ProactiveRoleScores = Readonly<Record<H2ARole, number>>;
export interface ResolvedProactiveRole {
  readonly role: H2ARole;
  readonly scores: ProactiveRoleScores;
  readonly top1Bps: number;
  readonly top2Bps: number;
  readonly subagentClamped: boolean;
  readonly ceilingApplied: boolean;
  readonly matchedAlternatives: readonly string[];
}

/** Pure security/compliance run: gate category with no code, orchestration, mandate or signing (`S4 §2.2`). */
export function isPureControlActivity(activity: AdmittedActivity): boolean {
  return CONTROL_GATE_CATEGORIES.includes(activity.verificationCategory) &&
    !activity.editsCode &&
    !activity.orchestratesMultiInstance &&
    !activity.plansWorkpackage &&
    !activity.reconcilesMultiPeerReview &&
    !activity.issuesMandate &&
    !activity.signsNormativeArtifact;
}

/** Forbidden-path evidence suppresses the code-test-branch peak (`S4:332`, `S4 §2.2`). */
export function touchesForbiddenPaths(activity: AdmittedActivity): boolean {
  return activity.pathClasses.includes("forbidden") ||
    activity.artifactClasses.includes("forbidden-protected");
}

/** Stage-1 deterministic activity-vector and scope matcher (`S4 §2.2`). */
export function scoreProactiveRoles(event: AdmittedEvent): ProactiveRoleScores {
  const activity = event.activity;
  const forbidden = touchesForbiddenPaths(activity);
  const agents = activity.editsCode && activity.runsTestRunner && activity.insideFeatureBranch && !forbidden
    ? PROACTIVE_STAGE1_CODE_AGENTS_BPS
    : PROACTIVE_STAGE1_BASE_AGENTS_BPS;
  const executif = activity.issuesMandate ? PROACTIVE_STAGE1_EXECUTIF_BPS : 0;
  const conductor = (activity.orchestratesMultiInstance || activity.plansWorkpackage ||
    activity.reconcilesMultiPeerReview) && !activity.editsCode
    ? PROACTIVE_STAGE1_CONDUCTOR_BPS
    : 0;
  const control = isPureControlActivity(activity)
    ? PROACTIVE_STAGE1_CONTROL_BPS
    : 0;
  const mandataire = activity.presentsDecisionDossier && !activity.signsNormativeArtifact
    ? PROACTIVE_STAGE1_MANDATAIRE_BPS
    : 0;
  return Object.freeze({
    PRINCIPAL: 0,
    EXECUTIF: executif,
    CONDUCTOR: conductor,
    AGENTS: agents,
    CONTROL: control,
    MANDATAIRE: mandataire,
  });
}

/** Winner resolution: exact ties to AGENTS, unauthenticated ceiling, subagent clamp (`S4 §2.2`). */
export function resolveProactiveRole(event: AdmittedEvent, scores: ProactiveRoleScores): ResolvedProactiveRole {
  const ceilingApplied = !event.verifiedPrincipalMatch && scores.EXECUTIF > 0;
  const effective: ProactiveRoleScores = Object.freeze({
    ...scores,
    EXECUTIF: event.verifiedPrincipalMatch ? scores.EXECUTIF : 0,
  });
  const ordered = (Object.keys(effective) as H2ARole[])
    .map((role) => ({ role, bps: effective[role] }))
    .sort((left, right) => right.bps - left.bps);
  const top1 = ordered[0] ?? { role: "AGENTS" as H2ARole, bps: 0 };
  const top2 = ordered[1] ?? { role: "AGENTS" as H2ARole, bps: 0 };
  let role: H2ARole = top1.bps === top2.bps ? "AGENTS" : top1.role;
  let subagentClamped = false;
  if (event.actorAddress.includes(SUBAGENT_ADDRESS_SEPARATOR)) {
    role = "AGENTS";
    subagentClamped = true;
  }
  return Object.freeze({
    role,
    scores: effective,
    top1Bps: top1.bps,
    top2Bps: top2.bps,
    subagentClamped,
    ceilingApplied,
    matchedAlternatives: matchedAlternatives(event, scores, ceilingApplied),
  });
}

const matchedAlternatives = (
  event: AdmittedEvent,
  scores: ProactiveRoleScores,
  ceilingApplied: boolean,
): readonly string[] => {
  const matched: string[] = [];
  if (scores.AGENTS === PROACTIVE_STAGE1_CODE_AGENTS_BPS) matched.push("code-test-branch");
  if (scores.EXECUTIF > 0) matched.push("executive-mandate");
  if (scores.CONDUCTOR > 0) matched.push("conduct-orchestration");
  if (scores.CONTROL > 0) matched.push("security-audit");
  if (scores.MANDATAIRE > 0) matched.push("decision-dossier");
  if (touchesForbiddenPaths(event.activity)) matched.push("forbidden-protected-path");
  if (ceilingApplied) matched.push("ceiling-unauthenticated");
  if (event.actorAddress.includes(SUBAGENT_ADDRESS_SEPARATOR)) matched.push("subagent-clamp");
  if (matched.length === 0) matched.push("base");
  return Object.freeze(matched);
};

export interface AdmittedClock {
  readonly now: () => unknown;
}
export interface AdmittedTieBreak {
  readonly isHealthy: () => unknown;
  readonly decide: (request: ProactiveTieBreakRequestV1) => unknown;
}
export interface AdmittedContext {
  readonly stage2OptIn: boolean;
  readonly clusterHealthy: boolean;
  readonly degradedActive: boolean;
  readonly clock: AdmittedClock;
  readonly tieBreak?: AdmittedTieBreak;
}

/** Single-read admission of the analysis context: injected clock plus Stage-2 flags (`S4 §2.2`). */
export function admitProactiveContext(rawContext: unknown): Entered<AdmittedContext> {
  return entered("context", () => {
    const { data, apart } = readRecord(rawContext, "context", ["clock", "tieBreak"], reading("context"));
    rejectUndefined(data as Record<string, unknown>, "context");
    const settled = admitData<
      { readonly stage2OptIn?: boolean; readonly clusterHealthy?: boolean; readonly degradedActive?: boolean },
      Code
    >(CONTEXT_SPEC, data, "context", SCHEMA);
    const rawClock = apart.get("clock");
    if (typeof rawClock !== "object" || rawClock === null || Array.isArray(rawClock)) {
      refuse<Code>(SCHEMA, "context.clock", "be an object exposing now");
    }
    const clock = capturePort(rawClock, ["now"], "context.clock", CLOCK_INVALID);
    const rawTie = apart.get("tieBreak");
    let tieBreak: AdmittedTieBreak | undefined;
    if (rawTie !== undefined) {
      if (typeof rawTie !== "object" || rawTie === null || Array.isArray(rawTie)) {
        refuse<Code>(SCHEMA, "context.tieBreak", "be an object exposing isHealthy, decide");
      }
      const port = capturePort(rawTie, ["isHealthy", "decide"], "context.tieBreak", SCHEMA);
      tieBreak = {
        isHealthy: () => port.isHealthy(),
        decide: (request) => port.decide(request),
      };
    }
    return Object.freeze({
      stage2OptIn: settled.stage2OptIn ?? false,
      clusterHealthy: settled.clusterHealthy ?? false,
      degradedActive: settled.degradedActive ?? false,
      clock: { now: () => clock.now() },
      ...(tieBreak === undefined ? {} : { tieBreak }),
    });
  });
}

const CLOCK_AT_SPEC = recSpec<Code>({ at: req<Code>(INSTANT_SPEC) });

/** The only clock read: `now()` twice per analysis, never the wall clock (`S4 §2.2`). */
export function readClockMs(clock: AdmittedClock): { readonly iso: string; readonly ms: number } {
  let answered: unknown;
  try {
    answered = clock.now();
  } catch {
    refuse<Code>(CLOCK_INVALID, "context.clock.now", "return an instant without throwing");
  }
  const checked = entered("context.clock.now", () => {
    const { data } = readRecord({ at: answered }, "context.clock.now", [], reading("context.clock.now"));
    return admitData<{ readonly at: string }, Code>(CLOCK_AT_SPEC, data, "context.clock.now", SCHEMA);
  });
  if (!checked.ok) {
    refuse<Code>(CLOCK_INVALID, "context.clock.now", "be an ISO 8601 UTC instant of the set form");
  }
  const ms = Date.parse((checked.value as { readonly at: string }).at);
  return { iso: (checked.value as { readonly at: string }).at, ms };
}

const sha256Digest = (bytes: string): Sha256Digest =>
  `sha256:${createHash("sha256").update(bytes, "utf8").digest("hex")}` as Sha256Digest;

const toProposalId = (hex32: string): ProposalId => {
  const id = `prp_${hex32}`;
  if (!PROPOSAL_ID_RE.test(id)) throw new Error("proactive-role-analyzer: proposal id shape");
  return id as ProposalId;
};

const uniqueSorted = (items: readonly string[]): readonly string[] =>
  Object.freeze([...new Set(items)].sort((left, right) => (left < right ? -1 : left > right ? 1 : 0)));

export interface ProposedRuleScopeV1 {
  readonly masterHarnessPin: AdmittedTemplateRef & { readonly lineage: "h2a" };
  readonly recommendedScopes: readonly string[];
  readonly recommendedAllowedPathGlobs: readonly string[];
  readonly recommendedSkillGraphIds: readonly string[];
  readonly applicableOverlayPaths: readonly string[];
}
export interface ProactiveRoleProposalV1 {
  readonly schemaVersion: "engram.h2a-proactive-role-proposal/v1";
  readonly proposalId: ProposalId;
  readonly proposalKind: "unassigned-session-role" | "role-change-suggestion";
  readonly status: "proposed-advisory-only";
  readonly authoritativeDecisionOwner: "h2a";
  readonly tenantId: string;
  readonly workspaceId: string;
  readonly derivedWorktreeId: string;
  readonly sessionPseudoId: string;
  readonly actorPseudoId: string;
  readonly proposedActorClass: "h2a-standard";
  readonly proposedRoleId: H2ARole;
  readonly proposedRuleScope: ProposedRuleScopeV1;
  readonly rationale: string;
  readonly confidenceBps: number;
  readonly engineKind: "deterministic-rules-v1" | "llm-mesh-decision-v1";
  readonly roleTemplateEnvelope: AdmittedTemplateRef & { readonly lineage: "h2a" };
  readonly supportingEventRecordIds: readonly string[];
  readonly candidateInstanceRoleDelta: {
    readonly rootScope: string;
    readonly role: H2ARole;
    readonly scopes: readonly string[];
  };
  readonly createdAt: string;
  readonly proposalDigest: Sha256Digest;
}
export interface ProactiveRoleReceiptV1 {
  readonly eventRecordId: string;
  readonly recordDigest: Sha256Digest;
  readonly h2aProactiveRoleAnalysisQueued: true;
  readonly elapsedMs: number;
}
export interface AnalyzeProactiveRoleValue {
  readonly receipt: ProactiveRoleReceiptV1;
  readonly proposal: ProactiveRoleProposalV1;
}
export type AnalyzeProactiveRoleResult =
  | { readonly ok: true; readonly value: AnalyzeProactiveRoleValue }
  | { readonly ok: false; readonly refusal: ProactiveRoleRefusal };

export interface StageTwoOutcome {
  readonly role: H2ARole;
  readonly engineKind: "deterministic-rules-v1" | "llm-mesh-decision-v1";
  readonly accepted: boolean;
}

const buildRuleScope = (event: AdmittedEvent): ProposedRuleScopeV1 => {
  const subagent = event.actorAddress.includes(SUBAGENT_ADDRESS_SEPARATOR);
  const recommendedScopes = subagent
    ? uniqueSorted(event.parentScopes.filter((scope) => event.ruleScope.allowedScopes.includes(scope)))
    : uniqueSorted(event.ruleScope.allowedScopes);
  if (recommendedScopes.length === 0) {
    if (subagent) {
      refuse<Code>(SCHEMA, "event.ruleScope.allowedScopes", "intersect parentScopes for a subagent session");
    }
    refuse<Code>(SCHEMA, "event.ruleScope.allowedScopes", "be non-empty");
  }
  const forbidden = touchesForbiddenPaths(event.activity);
  return Object.freeze({
    masterHarnessPin: Object.freeze({ ...event.ruleScope.harnessTemplate, lineage: "h2a" as const }),
    recommendedScopes,
    recommendedAllowedPathGlobs: forbidden ? [] : uniqueSorted(event.ruleScope.allowedPathGlobs),
    recommendedSkillGraphIds: uniqueSorted(
      event.ruleScope.skillGraphIds.filter((skill) => (H2A_OWNED_SKILLS as readonly string[]).includes(skill)),
    ),
    applicableOverlayPaths: uniqueSorted(event.ruleScope.overlayPaths),
  });
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const STAGE1: StageTwoOutcome["engineKind"] = "deterministic-rules-v1";

/**
 * Stage-2 gate with zero-retry fallback: one `decide` call at most (`S4 §2.2`, `OQ-S4-2`).
 * The unauthenticated ceiling holds structurally: candidates come from post-ceiling effective scores.
 * The subagent clamp holds structurally: a clamped session never reaches the port.
 * Only the ambiguous top-2 may be crowned; confidence always comes from the winning role's score.
 */
export function decideStageTwo(
  context: AdmittedContext,
  resolved: ResolvedProactiveRole,
  recordDigest: Sha256Digest,
): StageTwoOutcome & { readonly calls: number } {
  const fallback = { role: resolved.role, engineKind: STAGE1, accepted: false as const };
  if (!context.stage2OptIn || !context.clusterHealthy || context.degradedActive) return { ...fallback, calls: 0 };
  if (resolved.subagentClamped) return { ...fallback, calls: 0 };
  if (!isAmbiguousTopTwo(resolved.top1Bps, resolved.top2Bps)) return { ...fallback, calls: 0 };
  const port = context.tieBreak;
  if (port === undefined) return { ...fallback, calls: 0 };
  let healthy = false;
  try {
    healthy = port.isHealthy() === true;
  } catch {
    healthy = false;
  }
  if (!healthy) return { ...fallback, calls: 0 };
  const ordered = (Object.keys(resolved.scores) as H2ARole[])
    .map((role) => ({ role, bps: resolved.scores[role] }))
    .sort((left, right) => right.bps - left.bps);
  const topTwo = ordered.slice(0, 2);
  const candidates: ProactiveTieBreakCandidateV1[] = topTwo
    .filter((entry) => entry.bps > 0)
    .map((entry) => ({ roleId: entry.role, description: ROLE_DESCRIPTIONS[entry.role] }));
  if (
    candidates.length < PROACTIVE_ROLE_MIN_TIEBREAK_OPTIONS ||
    candidates.length > PROACTIVE_ROLE_MAX_TIEBREAK_OPTIONS
  ) {
    return { ...fallback, calls: 0 };
  }
  const request: ProactiveTieBreakRequestV1 = {
    candidates,
    stateDigest: recordDigest,
    contentAuthorized: false,
    timeoutMs: PROACTIVE_ROLE_TIEBREAK_TIMEOUT_MS,
  };
  let verdict: unknown;
  try {
    verdict = port.decide(request);
  } catch {
    return { ...fallback, calls: 1 };
  }
  try {
    if (!isRecord(verdict)) return { ...fallback, calls: 1 };
    const verdictRecord = verdict as Record<string, unknown>;
    if (verdictRecord.ok === true) {
      const keys = Object.keys(verdictRecord).sort();
      if (keys.length !== 2 || keys[0] !== "ok" || keys[1] !== "roleId") return { ...fallback, calls: 1 };
      const roleId: unknown = verdictRecord.roleId;
      if (typeof roleId !== "string" || !(H2A_ROLES as readonly string[]).includes(roleId)) {
        return { ...fallback, calls: 1 };
      }
      if (!candidates.some((candidate) => candidate.roleId === roleId)) return { ...fallback, calls: 1 };
      return { role: roleId as H2ARole, engineKind: "llm-mesh-decision-v1", accepted: true, calls: 1 };
    }
    if (verdictRecord.ok === false) {
      const keys = Object.keys(verdictRecord).sort();
      if (keys.length !== 2 || keys[0] !== "code" || keys[1] !== "ok") return { ...fallback, calls: 1 };
      const code: unknown = verdictRecord.code;
      if (typeof code !== "string" ||
        !(PROACTIVE_TIEBREAK_REFUSAL_CODES as readonly string[]).includes(code)) {
        return { ...fallback, calls: 1 };
      }
    }
  } catch {
    return { ...fallback, calls: 1 };
  }
  return { ...fallback, calls: 1 };
};

const buildProposal = (
  event: AdmittedEvent,
  resolved: ResolvedProactiveRole,
  stage2: StageTwoOutcome,
  recordDigest: Sha256Digest,
  eventRecordId: string,
  createdAt: string,
): ProactiveRoleProposalV1 => {
  const ruleScope = buildRuleScope(event);
  const role = stage2.accepted ? stage2.role : resolved.role;
  const rationale = `stage1:${resolved.role}:${resolved.matchedAlternatives.join("+")}` +
    (stage2.accepted ? `|stage2:${stage2.role}` : "");
  const confidenceBps = stage2.accepted ? resolved.scores[stage2.role] : resolved.top1Bps;
  const body = {
    schemaVersion: "engram.h2a-proactive-role-proposal/v1",
    proposalKind: "unassigned-session-role",
    status: "proposed-advisory-only",
    authoritativeDecisionOwner: "h2a",
    tenantId: event.tenantId,
    workspaceId: event.workspaceId,
    derivedWorktreeId: event.derivedWorktreeId,
    sessionPseudoId: event.sessionPseudoId,
    actorPseudoId: event.actorPseudoId,
    proposedActorClass: "h2a-standard",
    proposedRoleId: role,
    proposedRuleScope: ruleScope,
    rationale,
    confidenceBps,
    engineKind: stage2.engineKind,
    roleTemplateEnvelope: { ...event.roleTemplate, lineage: "h2a" as const },
    supportingEventRecordIds: [eventRecordId],
    candidateInstanceRoleDelta: {
      rootScope: ruleScope.recommendedScopes[0] as string,
      role,
      scopes: ruleScope.recommendedScopes,
    },
    createdAt,
  } as const;
  const bodyDigest = sha256Digest(canonicalizeJcs(body));
  const seedHex = sha256Digest(`${recordDigest}|${bodyDigest}`).slice("sha256:".length).slice(0, 32);
  return Object.freeze({ ...body, proposalId: toProposalId(seedHex), proposalDigest: bodyDigest });
};

/**
 * Commits the raw event first, queues the analysis, and proposes by deterministic scoring
 * (`S4 §2.1`, `§2.2`): pure, advisory-only, strictly `under 25 ms` of injected clock, zero model
 * calls. An elapsed `>= 25 ms` refuses instead of proposing.
 */
export function analyzeProactiveRole(rawEvent: unknown, rawContext: unknown): AnalyzeProactiveRoleResult {
  const event = admitProactiveEvent(rawEvent);
  if (!event.ok) return event;
  const context = admitProactiveContext(rawContext);
  if (!context.ok) return context;
  const pipeline = entered("analysis", () => {
    const start = readClockMs(context.value.clock);
    if (!isUnassignedTrigger(event.value)) {
      refuse<Code>(NO_TRIGGER, TRIGGER_PATH, "be null or carry a null role for D16");
    }
    const resolved = resolveProactiveRole(event.value, scoreProactiveRoles(event.value));
    const recordDigest = sha256Digest(canonicalizeJcs(event.value));
    const eventRecordId = `raw_${recordDigest.slice("sha256:".length).slice(0, 32)}`;
    const stage2 = decideStageTwo(context.value, resolved, recordDigest);
    const end = readClockMs(context.value.clock);
    const elapsedMs = end.ms - start.ms;
    if (elapsedMs < 0) {
      refuse<Code>(CLOCK_INVALID, "context.clock.now", "not move backward between reads");
    }
    if (elapsedMs >= 25) {
      refuse<Code>(CLOCK_INVALID, "context.clock.now", "complete within 25 ms of injected clock");
    }
    return Object.freeze({
      receipt: Object.freeze({
        eventRecordId,
        recordDigest,
        h2aProactiveRoleAnalysisQueued: true as const,
        elapsedMs,
      }),
      proposal: buildProposal(event.value, resolved, stage2, recordDigest, eventRecordId, end.iso),
    });
  });
  if (!pipeline.ok) return pipeline;
  return { ok: true, value: pipeline.value };
}

/** Compile-time proof that proposal brands cannot be forged from plain strings. */
export function brandsAreRequired(): void {
  const seed = toProposalId("c".repeat(32));
  const good: ProposalId = seed;
  void good;
  // @ts-expect-error - a plain string is not a branded ProposalId
  const badShape: ProposalId = "prp_cccccccccccccccccccccccccccccccc";
  void badShape;
  // @ts-expect-error - a number is not a branded ProposalId
  const badKind: ProposalId = 42;
  void badKind;
  const takeDigest = (digest: Sha256Digest): string => digest;
  // @ts-expect-error - an unprefixed string is not a Sha256Digest
  takeDigest("cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc");
  // @ts-expect-error - an empty string is not a Sha256Digest
  takeDigest("");
  const takeRole = (role: H2ARole): H2ARole => role;
  // @ts-expect-error - an unknown string is not a closed H2ARole
  takeRole("BOSS");
  const pinned = {
    templateId: "sentropic.h2a-roles-and-activities",
    templateVersion: "1.0.0",
    templateDigestSha256: seed as unknown as Sha256Digest,
  };
  // @ts-expect-error - a template ref without lineage is not a lineage-pinned envelope
  const pin: AdmittedTemplateRef & { readonly lineage: "h2a" } = pinned;
  void pin;
}
