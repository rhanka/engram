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
export interface HarnessOverlayDecision {
  readonly entityId: string;
  readonly ruleKind: HarnessRuleKind;
  readonly summary: string;
  readonly constraint: Readonly<Record<string, unknown>>;
  readonly mandateDigest: Sha256Digest;
  readonly recordedInEngramTxId: string;
}
export interface SerializedH2aHarnessOverlayV1 {
  readonly schema: "h2a.harness-overlay/v1";
  readonly tier: HarnessTier;
  readonly precedence: "tighten-only";
  readonly repositoryId: string;
  readonly workspaceScopeSlug?: string;
  readonly developerPseudoId?: string;
  readonly derivedWorktreeId?: string;
  readonly harnessTemplateEnvelope: {
    readonly lineage: "h2a";
    readonly templateId: string;
    readonly templateVersion: string;
    readonly templateDigestSha256: Sha256Digest;
  };
  readonly masterHarnessProfileId: string;
  readonly decisions: readonly HarnessOverlayDecision[];
  readonly nonMemorySlicePolicyD18?: {
    readonly allowedSlices: readonly ("track" | "git" | "architecture" | "rules")[];
    readonly policyEnvelopePath: ".h2a/policies/d18-readonly-slices.v1.json";
    readonly policySignatureDigest: Sha256Digest;
  };
  readonly repoContextTransferPolicyD10?: { readonly allowRemoteContextLogsWhenMandated: boolean };
}
export interface H2aOverlayLinkEntry {
  readonly tier: HarnessTier;
  readonly relativePath: string;
  readonly contentSha256: Sha256Digest;
  readonly decisionCount: number;
}
export interface H2aEngramHarnessLinkSidecarV1 {
  readonly schema: "engram.h2a-harness-link-fingerprint/v1";
  readonly harnessTemplateEnvelope: SerializedH2aHarnessOverlayV1["harnessTemplateEnvelope"];
  readonly overlays: readonly H2aOverlayLinkEntry[];
  readonly linkFingerprint: Sha256Digest;
}
export interface RecordHarnessDecisionInput {
  readonly idempotencyKey: string;
  readonly tenantId: string;
  readonly workspaceId: string;
  readonly repositoryId: string;
  readonly tier: HarnessTier;
  readonly workspaceScopeSlug?: string;
  readonly developerPseudoId?: string;
  readonly derivedWorktreeId?: string;
  readonly mandateId: string;
  readonly writerMandate: unknown;
  readonly signedD18PolicyEnvelopeUtf8?: string;
  readonly harnessTemplateEnvelope: {
    readonly lineage: "h2a";
    readonly templateId: string;
    readonly templateVersion: string;
    readonly templateDigestSha256: Sha256Digest;
  };
  readonly masterHarnessRef: string;
  readonly parentOverlays?: {
    readonly repoOverlay?: { readonly decisions: readonly HarnessOverlayDecision[] };
    readonly workspaceOverlay?: { readonly decisions: readonly HarnessOverlayDecision[] };
  };
  readonly overlayDelta: {
    readonly ruleKind: HarnessRuleKind;
    readonly summary: string;
    readonly constraint: Readonly<Record<string, unknown>>;
    readonly supersedesDecisionNodeId?: string;
  };
}
export type RecordHarnessDecisionResult =
  | { readonly status: "recorded-and-serialized"; readonly decisionNodeId: DecisionNodeId;
    readonly serializedOverlayPath: string; readonly serializedOverlayUtf8Jcs: string;
    readonly serializedOverlaySha256: Sha256Digest; readonly linkSidecarPath: string;
    readonly linkSidecarUtf8Jcs: string; readonly linkFingerprint: Sha256Digest }
  | { readonly status: "refused"; readonly diagnosticCode: OverlayCode | "MM_SYNTAX_NON_PLAIN_OBJECT";
    readonly message: string };
export interface HarnessOverlayOptions {
  readonly clock: { readonly now: () => string };
  readonly trustRoot: { readonly resolvePublicKey: (keyId: string) => unknown };
}
type AdmittedInput = RecordHarnessDecisionInput;
type AdmittedOptions = HarnessOverlayOptions;
const enterHarness = <V>(root: string, read: () => V) => enterWith<V, C, ReturnType<typeof diag>>(
  root, read, CODE, (s) => diag(s.code as OverlayCode, s.path, s.expected),
);
type AdmitOk<V> = { readonly ok: true; readonly value: V };
type AdmitFail = { readonly ok: false; readonly diag: ReturnType<typeof diag> };
const SYNTAX_CODE = "MM_SYNTAX_NON_PLAIN_OBJECT" as OverlayCode;
const unreadable = (root: string): ReturnType<typeof diag> => diag(SYNTAX_CODE, root, "be readable");
function admitHarnessInput(raw: unknown): AdmitOk<AdmittedInput> | AdmitFail {
  const e = enterHarness("input", () => {
    const { data } = readRecord(raw, "input", [], reading("input"));
    return admitData<AdmittedInput, C>(INPUT_SPEC, data, "input", CODE) as AdmittedInput;
  });
  if (!e.ok) return { ok: false, diag: e.diagnostics[0] ?? unreadable("input") };
  return { ok: true, value: Object.freeze(e.value) as AdmittedInput };
}
function admitHarnessOptions(raw: unknown): AdmitOk<AdmittedOptions> | AdmitFail {
  const e = enterHarness("options", () => {
    const { data, apart } = readRecord(raw, "options", ["clock", "trustRoot"], reading("options"));
    admitData<Record<string, never>, C>(recSpec<C>({}), data, "options", CODE);
    const clock = capturePort(apart.get("clock"), ["now"], "options.clock", CODE);
    const trust = capturePort(apart.get("trustRoot"), ["resolvePublicKey"], "options.trustRoot", CODE);
    return { clock, trustRoot: trust } as unknown as AdmittedOptions;
  });
  if (!e.ok) return { ok: false, diag: e.diagnostics[0] ?? unreadable("options") };
  return { ok: true, value: e.value };
}
const denyList = (() => {
  const made = createConfidentialityDenyListV1({
    version: "engram.metamodel.d7-default/v1", saltedTermHashes: [],
    deterministicPatterns: [], piiCategoryRules: [...PII_CATEGORY_RULES_V1],
  });
  if (!made.ok) throw new Error("deny-list init failed");
  return made.value;
})();
function screensDeny(summary: string): boolean {
  const r = screenForDenyListV1(denyList, summary);
  if (!r.ok) return true;
  return !r.value.allowed;
}
function strList(v: unknown): v is readonly string[] {
  return Array.isArray(v) && v.every((e) => typeof e === "string" && e.trim().length > 0);
}
