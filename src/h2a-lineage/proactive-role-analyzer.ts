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
  SUBAGENT_ADDRESS_SEPARATOR,
  type H2ARole,
} from "./contracts.js";
import {
  PROACTIVE_ROLE_AMBIGUITY_MARGIN_BPS,
  PROACTIVE_ROLE_TIEBREAK_TIMEOUT_MS,
  PROACTIVE_ROLE_TOP1_FLOOR_BPS,
  type H2aRoleTieBreakPortV1,
  type ProactiveTieBreakCandidateV1,
} from "./role-decision-port.js";

declare const PROPOSAL_ID_BRAND: unique symbol;
/** Branded `prp_<32 lowercase hex>` proposal identifier (`S4 §2.3`). */
export type ProposalId = string & { readonly [PROPOSAL_ID_BRAND]: "proposal-id" };

export const PROACTIVE_ROLE_DIAGNOSTIC_CODES = Object.freeze([
  "PROACTIVE_ROLE_INVALID_SCHEMA",
  "PROACTIVE_ROLE_INVALID_CLOCK",
  "PROACTIVE_ROLE_NO_TRIGGER",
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
  "security",
  "ci",
  "uat",
  "integration",
  "e2e",
] as const);

/** Control-gate categories: pure security/compliance/scope-audit runs (`S4 §2.2`). */
const CONTROL_GATE_CATEGORIES: readonly string[] = Object.freeze(["security", "static", "ci", "uat"]);

const PROPOSAL_ID_RE = /^prp:[0-9a-f]{32}$/;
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
