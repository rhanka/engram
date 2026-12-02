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
const badSyntax = (path: string, expected: string): never => refuse<OverlayCode>(SYNTAX_CODE, path, expected);
const ESCAPE_CODE = "MM_FILE_SHAPE_PATH_ESCAPE" as OverlayCode;
const CROSS_CODE = "MM_OVERLAY_CROSS_LINEAGE_MUTATION_FORBIDDEN" as OverlayCode;
const badEscape = (path: string, expected: string): never => refuse<OverlayCode>(ESCAPE_CODE, path, expected);
const badCross = (path: string, expected: string): never => refuse<OverlayCode>(CROSS_CODE, path, expected);
function checkConstraint(
  kind: HarnessRuleKind, c: Readonly<Record<string, unknown>>, path: string,
): void {
  const keys = Object.keys(c).sort();
  const only = (...want: readonly string[]): void => {
    const same = keys.length === want.length && want.every((w, i) => keys[i] === w);
    if (!same) badSyntax(path, `hold exactly ${want.join(",")}`);
  };
  if (kind === "forbid-paths") {
    only("forbiddenPaths");
    const rawForbid = (c as Record<string, unknown>)["forbiddenPaths"];
    if (!strList(rawForbid)) badSyntax(`${path}.forbiddenPaths`, "be a string list");
    const forbid = rawForbid as readonly string[];
    forbid.forEach((p, i) => {
      if (isPathEscape(p)) badEscape(`${path}.forbiddenPaths[${i}]`, "stay without escape");
      if (containsTrackReference(p)) badCross(`${path}.forbiddenPaths[${i}]`, "stay off Track");
    });
    return;
  }
  if (kind === "narrow-dev-scope") {
    only("allowedDevScopeGlobs");
    const rawGlobs = (c as Record<string, unknown>)["allowedDevScopeGlobs"];
    if (!strList(rawGlobs)) badSyntax(`${path}.allowedDevScopeGlobs`, "be a string list");
    const globs = rawGlobs as readonly string[];
    globs.forEach((p, i) => {
      if (isPathEscape(p)) badEscape(`${path}.allowedDevScopeGlobs[${i}]`, "stay without escape");
      if (containsTrackReference(p)) badCross(`${path}.allowedDevScopeGlobs[${i}]`, "stay off Track");
    });
    return;
  }
  if (kind === "require-verification-categories") {
    only("requiredVerificationCategories");
    const v = (c as Record<string, unknown>)["requiredVerificationCategories"];
    const known = HARNESS_VERIFICATION_CATEGORIES as readonly string[];
    if (!Array.isArray(v) || !v.every((e) => known.includes(e as string))) {
      badSyntax(`${path}.requiredVerificationCategories`, "use known categories");
    }
    if (new Set(v as string[]).size !== (v as string[]).length) {
      badSyntax(`${path}.requiredVerificationCategories`, "hold unique categories");
    }
    return;
  }
  if (kind === "lower-ai-autonomy-ceiling") {
    only("allowQuickTask", "minRank", "stageCeiling");
    const r = c as Record<string, unknown>;
    if (r["minRank"] !== 2 && r["minRank"] !== 3) badSyntax(`${path}.minRank`, "be 2 or 3");
    const ceilings = HARNESS_STAGE_CEILINGS as readonly string[];
    if (!ceilings.includes(r["stageCeiling"] as string)) badSyntax(`${path}.stageCeiling`, "name a known ceiling");
    if (typeof r["allowQuickTask"] !== "boolean") badSyntax(`${path}.allowQuickTask`, "be a boolean");
    return;
  }
  if (kind === "require-command-wrapper") {
    only("commandWrappers");
    const rawWrap = (c as Record<string, unknown>)["commandWrappers"];
    if (!strList(rawWrap)) badSyntax(`${path}.commandWrappers`, "be a string list");
    return;
  }
  if (kind === "d18-non-memory-slice-policy") {
    only("allowedSlices");
    const v = (c as Record<string, unknown>)["allowedSlices"];
    const slices = HARNESS_ALLOWED_SLICES as readonly string[];
    if (!Array.isArray(v) || !v.every((e) => slices.includes(e as string))) {
      badSyntax(`${path}.allowedSlices`, "use track,git,architecture,rules");
    }
    return;
  }
  only("allowRemoteContextLogsWhenMandated");
  const w = (c as Record<string, unknown>)["allowRemoteContextLogsWhenMandated"];
  if (typeof w !== "boolean") badSyntax(`${path}.allowRemoteContextLogsWhenMandated`, "be a boolean");
}
const refused = (
  code: OverlayCode | "MM_SYNTAX_NON_PLAIN_OBJECT", message: string,
): RecordHarnessDecisionResult => Object.freeze({ status: "refused", diagnosticCode: code, message });
type StrMap = Record<string, string[]>;
type BoolMap = Record<string, boolean>;
function overlayPathFor(tier: HarnessTier, slug?: string, pseudo?: string, wt?: string): string {
  if (tier === "repo") return "overlays/repo/harness-overlay.json";
  if (tier === "worktree") return `overlays/worktrees/${(wt as string).slice(3)}.json`;
  return `overlays/workspaces/${slug as string}/${pseudo as string}.json`;
}
function parentDecisionsOf(
  parents: AdmittedInput["parentOverlays"], kind: HarnessRuleKind,
): readonly HarnessOverlayDecision[] {
  const out: HarnessOverlayDecision[] = [];
  const push = (d: readonly HarnessOverlayDecision[] | undefined): void => {
    if (d === undefined) return;
    for (const e of d) if (e.ruleKind === kind) out.push(e);
  };
  push(parents?.repoOverlay?.decisions);
  push(parents?.workspaceOverlay?.decisions);
  return out;
}
function strListOf(d: HarnessOverlayDecision, key: string): string[] {
  return [...(((d.constraint as StrMap)[key] ?? []) as string[])];
}
function checkTightening(
  kind: HarnessRuleKind, childC: Readonly<Record<string, unknown>>,
  parents: readonly HarnessOverlayDecision[], path: string,
): OverlayDiagnostic | null {
  if (kind === "forbid-paths") {
    const p: string[] = [...MASTER_FORBIDDEN_PATHS];
    for (const d of parents) for (const e of strListOf(d, "forbiddenPaths")) p.push(e);
    return evaluateForbiddenPaths(p, (childC as StrMap)["forbiddenPaths"] as string[], path);
  }
  if (kind === "narrow-dev-scope") {
    const last = parents.length === 0 ? null : (parents[parents.length - 1] as HarnessOverlayDecision);
    const p = last === null ? [...MASTER_ALLOWED_GLOBS] : strListOf(last, "allowedDevScopeGlobs");
    return evaluateAllowedDevScope(p, (childC as StrMap)["allowedDevScopeGlobs"] as string[], path);
  }
  if (kind === "require-verification-categories") {
    const p: string[] = [...MASTER_CATEGORIES];
    for (const d of parents) for (const e of strListOf(d, "requiredVerificationCategories")) p.push(e);
    const child = (childC as StrMap)["requiredVerificationCategories"] as string[];
    return evaluateVerificationCategories(p, child, path);
  }
  if (kind === "lower-ai-autonomy-ceiling") {
    type Ceil = { minRank: number; stageCeiling: string; allowQuickTask: boolean };
    const r = childC as unknown as Ceil;
    const prevRaw = parents.length === 0 ? null : (parents[parents.length - 1] as HarnessOverlayDecision);
    const prev = prevRaw === null ? null : (prevRaw.constraint as unknown as Ceil);
    const base: Ceil = { minRank: MASTER_MIN_RANK, stageCeiling: MASTER_STAGE_CEILING, allowQuickTask: false };
    const p = prev ?? base;
    const parentCeil = { minRank: p.minRank, stageCeiling: p.stageCeiling, allowQuickTask: false };
    return evaluateAiAutonomyCeiling(parentCeil, r, path);
  }
  if (kind === "require-command-wrapper") {
    const p: string[] = [...MASTER_WRAPPERS];
    for (const d of parents) for (const e of strListOf(d, "commandWrappers")) p.push(e);
    const child = (childC as StrMap)["commandWrappers"] as string[];
    return evaluateCommandWrappers(p, child, path);
  }
  if (kind === "d18-non-memory-slice-policy") {
    const last = parents.length === 0 ? null : (parents[parents.length - 1] as HarnessOverlayDecision);
    const p = last === null ? [...MASTER_SLICES] : strListOf(last, "allowedSlices");
    const child = (childC as StrMap)["allowedSlices"] as string[];
    return evaluateD18Slices(p, child, path);
  }
  const prevRaw = parents.length === 0 ? null : (parents[parents.length - 1] as HarnessOverlayDecision);
  const prevD10 = prevRaw === null ? null : (prevRaw.constraint as unknown as BoolMap);
  const repoAllow = prevD10 === null ? MASTER_D10_ALLOW : Boolean(prevD10["allowRemoteContextLogsWhenMandated"]);
  const childAllow = Boolean((childC as BoolMap)["allowRemoteContextLogsWhenMandated"]);
  return evaluateD10Policy(repoAllow, childAllow, path);
}
type Cmp = (a: HarnessOverlayDecision, b: HarnessOverlayDecision) => number;
const byEntity: Cmp = (a, b) => (a.entityId < b.entityId ? -1 : a.entityId > b.entityId ? 1 : 0);
export interface D18OverlayProjection {
  readonly allowedSlices: readonly ("track" | "git" | "architecture" | "rules")[];
  readonly signatureDigest: Sha256Digest;
}
export const D18_POLICY_ENVELOPE_PATH = ".h2a/policies/d18-readonly-slices.v1.json" as const;
export function buildOverlayJson(
  input: AdmittedInput, decision: HarnessOverlayDecision, d18: D18OverlayProjection | null,
): SerializedH2aHarnessOverlayV1 {
  const prior: HarnessOverlayDecision[] = [];
  const pushPrior = (d: readonly HarnessOverlayDecision[] | void): void => {
    if (d === undefined) return;
    for (const e of d) {
      if (input.overlayDelta.supersedesDecisionNodeId !== undefined) {
        if (e.entityId === input.overlayDelta.supersedesDecisionNodeId) continue;
      }
      prior.push(e);
    }
  };
  pushPrior(input.parentOverlays?.repoOverlay?.decisions);
  pushPrior(input.parentOverlays?.workspaceOverlay?.decisions);
  const decisions = [...prior, decision].sort(byEntity);
  const base = {
    schema: "h2a.harness-overlay/v1", tier: input.tier, precedence: "tighten-only",
    repositoryId: input.repositoryId, harnessTemplateEnvelope: input.harnessTemplateEnvelope,
    masterHarnessProfileId: input.masterHarnessRef, decisions,
  };
  const withTier = input.tier === "repo" ? base : input.tier === "workspace"
    ? { ...base, workspaceScopeSlug: input.workspaceScopeSlug, developerPseudoId: input.developerPseudoId }
    : { ...base, workspaceScopeSlug: input.workspaceScopeSlug, derivedWorktreeId: input.derivedWorktreeId };
  if (input.overlayDelta.ruleKind === "d18-non-memory-slice-policy" && d18 !== null) {
    const slices = [...d18.allowedSlices].sort() as ("track" | "git" | "architecture" | "rules")[];
    const policy = {
      allowedSlices: slices,
      policyEnvelopePath: D18_POLICY_ENVELOPE_PATH,
      policySignatureDigest: d18.signatureDigest,
    };
    return { ...withTier, nonMemorySlicePolicyD18: policy } as SerializedH2aHarnessOverlayV1;
  }
  if (input.overlayDelta.ruleKind === "d10-context-transfer-policy") {
    const raw = (decision.constraint as Record<string, boolean>)["allowRemoteContextLogsWhenMandated"] as boolean;
    const policy = { allowRemoteContextLogsWhenMandated: raw };
    return { ...withTier, repoContextTransferPolicyD10: policy } as SerializedH2aHarnessOverlayV1;
  }
  return withTier as SerializedH2aHarnessOverlayV1;
}
type TierFail = { readonly code: "MM_SYNTAX_NON_PLAIN_OBJECT"; readonly path: string; readonly message: string };
const tierFail = (field: string, where: string): TierFail => ({
  code: "MM_SYNTAX_NON_PLAIN_OBJECT", path: `input.${field}`, message: `input.${field} must ${where}`,
});
function checkTierFields(i: AdmittedInput): TierFail | null {
  if (i.tier === "repo") {
    if (i.workspaceScopeSlug !== undefined) return tierFail("workspaceScopeSlug", "be absent on repo");
    if (i.developerPseudoId !== undefined) return tierFail("developerPseudoId", "be absent on repo");
    if (i.derivedWorktreeId !== undefined) return tierFail("derivedWorktreeId", "be absent on repo");
    return null;
  }
  if (i.tier === "workspace") {
    if (i.workspaceScopeSlug === undefined) return tierFail("workspaceScopeSlug", "be stated on workspace");
    if (i.developerPseudoId === undefined) return tierFail("developerPseudoId", "be stated on workspace");
    if (i.derivedWorktreeId !== undefined) return tierFail("derivedWorktreeId", "be absent on workspace");
    return null;
  }
  if (i.workspaceScopeSlug === undefined) return tierFail("workspaceScopeSlug", "be stated on worktree");
  if (i.derivedWorktreeId === undefined) return tierFail("derivedWorktreeId", "be stated on worktree");
  if (i.developerPseudoId !== undefined) return tierFail("developerPseudoId", "be absent on worktree");
  return null;
}
const D18_PATH = "input.signedD18PolicyEnvelopeUtf8";
const d18Fail = (msg: string): OverlayDiagnostic => ({
  code: "MM_AUTH_MANDATE_MISSING_OR_INVALID", path: D18_PATH, message: msg,
});
const d18DigestFail = (msg: string): OverlayDiagnostic => ({
  code: "MM_DIGEST_MISMATCH", path: D18_PATH, message: msg,
});
interface VerifiedD18Policy {
  readonly allowedSlices: readonly string[];
  readonly signatureDigest: Sha256Digest;
}
type D18Verified = { readonly ok: true; readonly value: VerifiedD18Policy } | { readonly ok: false; readonly diag: OverlayDiagnostic };
function verifyD18Policy(i: AdmittedInput, trust: AdmittedOptions["trustRoot"]): D18Verified | null {
  const need = i.overlayDelta.ruleKind === "d18-non-memory-slice-policy" && i.tier === "repo";
  if (!need) return null;
  const raw = i.signedD18PolicyEnvelopeUtf8;
  if (raw === undefined) return { ok: false, diag: d18Fail("must be stated on repo D18") };
  let doc: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("object");
    doc = parsed as Record<string, unknown>;
  } catch {
    return { ok: false, diag: d18Fail("must parse as JSON object") };
  }
  if (doc["protocol"] !== "sentropic.h2a") return { ok: false, diag: d18Fail("policy protocol must be sentropic.h2a") };
  if (doc["version"] !== "0.1") return { ok: false, diag: d18Fail("policy version must be 0.1") };
  if (doc["artifactKind"] !== "POLICY") return { ok: false, diag: d18Fail("policy artifactKind must be POLICY") };
  const actor = doc["actor"] as Record<string, unknown> | undefined;
  if (actor?.["role"] !== "PRINCIPAL" && actor?.["role"] !== "EXECUTIF") {
    return { ok: false, diag: d18Fail("policy actor must be PRINCIPAL or EXECUTIF") };
  }
  const body = doc["body"] as Record<string, unknown> | undefined;
  if (body?.["kind"] !== "POLICY") return { ok: false, diag: d18Fail("policy body.kind must be POLICY") };
  if (body?.["rule"] !== "d18-readonly-slices/v1") return { ok: false, diag: d18Fail("policy body.rule must be d18 slices v1") };
  if (typeof body?.["id"] !== "string" || (body?.["id"] as string).length === 0) {
    return { ok: false, diag: d18Fail("policy body.id must be stated") };
  }
  if (typeof body?.["scope"] !== "string" || (body?.["scope"] as string).length === 0) {
    return { ok: false, diag: d18Fail("policy body.scope must be stated") };
  }
  if (typeof body?.["sourceAuthority"] !== "string" || (body?.["sourceAuthority"] as string).length === 0) {
    return { ok: false, diag: d18Fail("policy body.sourceAuthority must be stated") };
  }
  if (typeof body?.["adoptionMode"] !== "string" || (body?.["adoptionMode"] as string).length === 0) {
    return { ok: false, diag: d18Fail("policy body.adoptionMode must be stated") };
  }
  const params = body?.["parameters"] as Record<string, unknown> | undefined;
  const slices = params?.["allowedSlices"] as unknown;
  const vocab = HARNESS_ALLOWED_SLICES as readonly string[];
  if (!Array.isArray(slices) || !slices.every((e) => vocab.includes(e as string))) {
    return { ok: false, diag: d18Fail("policy parameters.allowedSlices must use track,git,architecture,rules") };
  }
  const allowed = slices as readonly string[];
  const sigs = doc["signatures"] as readonly { by: string; alg: string; value: string }[] | undefined;
  if (!Array.isArray(sigs) || sigs.length === 0) return { ok: false, diag: d18Fail("policy must carry signatures") };
  const { signatures: _drop, ...view } = doc;
  const bytes = canonicalBytes(view);
  for (const s of sigs) {
    const entry = (trust.resolvePublicKey(s.by) as { publicKeyPem?: string; revoked?: boolean } | null) ?? null;
    if (entry === null || entry.revoked === true || typeof entry.publicKeyPem !== "string") {
      return { ok: false, diag: d18Fail("policy signer must be trusted") };
    }
    let key: ReturnType<typeof createPublicKey> | null = null;
    try {
      key = createPublicKey(entry.publicKeyPem);
    } catch {
      return { ok: false, diag: d18DigestFail("policy key must parse") };
    }
    let sig: Buffer | null = null;
    try {
      sig = Buffer.from(s.value, "base64");
    } catch {
      return { ok: false, diag: d18DigestFail("policy signature must be base64") };
    }
    if (sig.length !== 64 || !verify(null, Buffer.from(bytes, "utf8"), key, sig)) {
      return { ok: false, diag: d18DigestFail("policy signature must verify") };
    }
  }
  const signatureDigest = `sha256:${sha256Hex(raw)}` as Sha256Digest;
  return { ok: true as const, value: Object.freeze({ allowedSlices: [...allowed], signatureDigest }) };
}
const NOT_REGISTERED = "MM_COMPOSE_TARGET_NOT_REGISTERED" as OverlayCode;
const AUTH_FAIL = "MM_AUTH_MANDATE_MISSING_OR_INVALID" as OverlayCode;
type ThrownSites = {
  sites: readonly { code: OverlayCode | "MM_SYNTAX_NON_PLAIN_OBJECT"; path: string; expected: string }[];
};
