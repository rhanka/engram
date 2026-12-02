import {
  createConfidentialityDenyListV1,
  PII_CATEGORY_RULES_V1,
  screenForDenyListV1,
} from "../../engram-memory/dist/privacy/deny-list.js";
import { createPublicKey, verify } from "node:crypto";
import { canonicalBytes, sha256Hex } from "../ontology-guardian/canonical.js";
import type { Sha256Digest } from "../metamodel-contracts.js";
import { verifySignedH2AMandate } from "../lineage-registry/store.js";
import {
  admitData,
  capturePort,
  enterWith,
  listOf,
  NON_EMPTY,
  oneOf,
  opt,
  reading,
  readRecord,
  recSpec,
  Refused,
  refuse,
  req,
  SEMVER_SPEC,
  SHA256_SPEC,
  textSpec,
  type Spec,
} from "../lineage-registry/verdict-ledger.js";
import {
  containsTrackReference,
  evaluateAllowedDevScope,
  evaluateAiAutonomyCeiling,
  evaluateCommandWrappers,
  evaluateD10Policy,
  evaluateD18Slices,
  evaluateForbiddenPaths,
  evaluateVerificationCategories,
  HARNESS_ALLOWED_SLICES,
  HARNESS_RULE_KINDS,
  HARNESS_STAGE_CEILINGS,
  HARNESS_TIERS,
  HARNESS_VERIFICATION_CATEGORIES,
  isPathEscape,
  MASTER_ALLOWED_GLOBS,
  MASTER_CATEGORIES,
  MASTER_D10_ALLOW,
  MASTER_FORBIDDEN_PATHS,
  MASTER_MIN_RANK,
  MASTER_SLICES,
  MASTER_STAGE_CEILING,
  MASTER_WRAPPERS,
  type HarnessRuleKind,
  type HarnessTier,
  type OverlayDiagnostic,
  type OverlayDiagnosticCode,
} from "./precedence-lattice.js";
declare const DECISION_BRAND: unique symbol;
export type DecisionNodeId = string & { readonly [DECISION_BRAND]: "decision" };
declare const TX_BRAND: unique symbol;
export type EngramTxId = string & { readonly [TX_BRAND]: "tx" };
export type OverlayCode = OverlayDiagnosticCode;
const CODE = "MM_SYNTAX_NON_PLAIN_OBJECT" as const;
type C = typeof CODE;
const diag = (
  code: OverlayCode, path: string, expected: string,
) => Object.freeze({ code, path, message: `${path} must ${expected}` });
const ASCII_RE = /^[\x20-\x7E]+$/;
const IDEMPOTENCY_SPEC: Spec<C> = textSpec<C>(
  (v) => v.length >= 16 && v.length <= 256 && ASCII_RE.test(v),
  "be 16..256 ASCII bytes",
);
const LEN128_SPEC: Spec<C> = textSpec<C>(
  (v) => v.length >= 1 && v.length <= 128 && v.trim().length > 0,
  "be 1..128 non-blank chars",
);
const SLUG_SPEC: Spec<C> = textSpec<C>(
  (v) => /^[a-z0-9._-]{1,64}$/.test(v) && v !== "." && v !== "..",
  "be a slug of 1..64 [a-z0-9._-] not . or ..",
);
const PSEUDO_SPEC: Spec<C> = textSpec<C>(
  (v) => /^dev_[0-9a-f]{32,64}$/.test(v),
  "be dev_ + 32..64 lowercase hex",
);
const WORKTREE_SPEC: Spec<C> = textSpec<C>(
  (v) => /^wt:[0-9a-f]{64}$/.test(v),
  "be wt: + 64 lowercase hex",
);
const TIER_SPEC: Spec<C> = oneOf<C>(...HARNESS_TIERS);
const KIND_SPEC: Spec<C> = oneOf<C>(...HARNESS_RULE_KINDS);
const TEMPLATE_SPEC = recSpec<C>({
  lineage: req<C>(oneOf<C>("h2a")), templateId: req<C>(oneOf<C>("sentropic.h2a-harness-and-skills")),
  templateVersion: req<C>(SEMVER_SPEC), templateDigestSha256: req<C>(SHA256_SPEC),
});
const OBJ_HOLDS = (v: unknown): boolean => typeof v === "object" && v !== null;
const OBJ_SPEC = { is: "check", holds: OBJ_HOLDS, expected: "be an object" } as const;
const PARENT_DECISION_SPEC = recSpec<C>({
  entityId: req<C>(NON_EMPTY), ruleKind: req<C>(KIND_SPEC),
  summary: req<C>(NON_EMPTY), mandateDigest: req<C>(SHA256_SPEC),
  constraint: req<C>(OBJ_SPEC), recordedInEngramTxId: req<C>(NON_EMPTY),
});
const PARENT_OVERLAY_SPEC = recSpec<C>({
  schema: opt<C>(NON_EMPTY), tier: opt<C>(TIER_SPEC),
  precedence: opt<C>(oneOf<C>("tighten-only")), repositoryId: opt<C>(NON_EMPTY),
  harnessTemplateEnvelope: opt<C>(TEMPLATE_SPEC), masterHarnessProfileId: opt<C>(NON_EMPTY),
  decisions: req<C>(listOf<C>(PARENT_DECISION_SPEC)),
});
const PARENTS_SPEC = recSpec<C>({
  repoOverlay: opt<C>(PARENT_OVERLAY_SPEC), workspaceOverlay: opt<C>(PARENT_OVERLAY_SPEC),
});
const DELTA_SPEC = recSpec<C>({
  ruleKind: req<C>(KIND_SPEC), summary: req<C>(NON_EMPTY),
  constraint: req<C>(OBJ_SPEC), supersedesDecisionNodeId: opt<C>(NON_EMPTY),
});
const INPUT_SPEC = recSpec<C>({
  idempotencyKey: req<C>(IDEMPOTENCY_SPEC), tenantId: req<C>(LEN128_SPEC),
  workspaceId: req<C>(LEN128_SPEC), repositoryId: req<C>(LEN128_SPEC),
  tier: req<C>(TIER_SPEC), workspaceScopeSlug: opt<C>(SLUG_SPEC),
  developerPseudoId: opt<C>(PSEUDO_SPEC), derivedWorktreeId: opt<C>(WORKTREE_SPEC),
  mandateId: req<C>(NON_EMPTY), writerMandate: req<C>(OBJ_SPEC),
  signedD18PolicyEnvelopeUtf8: opt<C>(NON_EMPTY), harnessTemplateEnvelope: req<C>(TEMPLATE_SPEC),
  masterHarnessRef: req<C>(NON_EMPTY), parentOverlays: opt<C>(PARENTS_SPEC),
  overlayDelta: req<C>(DELTA_SPEC),
});
