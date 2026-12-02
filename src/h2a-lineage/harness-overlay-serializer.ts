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
  isNarrowingChild,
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
// Envelope shape is admitted structurally; lineage/templateId are refused manually
// with MM_COMPOSE_TARGET_NOT_REGISTERED so the spec-named branch stays reachable.
const TEMPLATE_SPEC = recSpec<C>({
  lineage: req<C>(NON_EMPTY), templateId: req<C>(NON_EMPTY),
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
  workspaceScopeSlug: opt<C>(SLUG_SPEC), developerPseudoId: opt<C>(PSEUDO_SPEC),
  derivedWorktreeId: opt<C>(WORKTREE_SPEC),
  harnessTemplateEnvelope: opt<C>(TEMPLATE_SPEC), masterHarnessProfileId: opt<C>(NON_EMPTY),
  nonMemorySlicePolicyD18: opt<C>(OBJ_SPEC), repoContextTransferPolicyD10: opt<C>(OBJ_SPEC),
  decisions: req<C>(listOf<C>(PARENT_DECISION_SPEC)),
});
const PARENTS_SPEC = recSpec<C>({
  repoOverlay: opt<C>(PARENT_OVERLAY_SPEC), workspaceOverlay: opt<C>(PARENT_OVERLAY_SPEC),
});
const DELTA_SPEC = recSpec<C>({
  ruleKind: req<C>(KIND_SPEC), summary: req<C>(NON_EMPTY),
  constraint: req<C>(OBJ_SPEC), supersedesDecisionNodeId: opt<C>(NON_EMPTY),
});
// S4 3.4: developerPseudoId (D33) is always stated; slug is required on workspace only;
// derivedWorktreeId is required on worktree only. Tier placement governs file paths.
const INPUT_SPEC = recSpec<C>({
  idempotencyKey: req<C>(IDEMPOTENCY_SPEC), tenantId: req<C>(LEN128_SPEC),
  workspaceId: req<C>(LEN128_SPEC), repositoryId: req<C>(LEN128_SPEC),
  tier: req<C>(TIER_SPEC), workspaceScopeSlug: opt<C>(SLUG_SPEC),
  developerPseudoId: req<C>(PSEUDO_SPEC), derivedWorktreeId: opt<C>(WORKTREE_SPEC),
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
  readonly recordedInEngramTxId: EngramTxId;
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
/**
 * Single-entry sidecar emitted per call. Merge duty: the export caller
 * merges entries across tiers into `.h2a/engram-harness-link.json`; this
 * type never implies a complete link file on its own.
 */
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
  readonly developerPseudoId: string;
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
    readonly repoOverlay?: {
      readonly schema?: string; readonly tier?: string;
      readonly precedence?: string; readonly repositoryId?: string;
      readonly workspaceScopeSlug?: string; readonly developerPseudoId?: string;
      readonly derivedWorktreeId?: string;
      readonly harnessTemplateEnvelope?: {
        readonly lineage?: string; readonly templateId?: string;
      };
      readonly masterHarnessProfileId?: string;
      readonly nonMemorySlicePolicyD18?: unknown;
      readonly repoContextTransferPolicyD10?: unknown;
      readonly decisions: readonly HarnessOverlayDecision[];
    };
    readonly workspaceOverlay?: {
      readonly schema?: string; readonly tier?: string;
      readonly precedence?: string; readonly repositoryId?: string;
      readonly workspaceScopeSlug?: string; readonly developerPseudoId?: string;
      readonly derivedWorktreeId?: string;
      readonly harnessTemplateEnvelope?: {
        readonly lineage?: string; readonly templateId?: string;
      };
      readonly masterHarnessProfileId?: string;
      readonly nonMemorySlicePolicyD18?: unknown;
      readonly repoContextTransferPolicyD10?: unknown;
      readonly decisions: readonly HarnessOverlayDecision[];
    };
  };
  readonly overlayDelta: {
    readonly ruleKind: HarnessRuleKind;
    readonly summary: string;
    readonly constraint: Readonly<Record<string, unknown>>;
    readonly supersedesDecisionNodeId?: string;
  };
}
// Row-64 extension: S4 3.4 names 8 closed codes; MM_SYNTAX_NON_PLAIN_OBJECT
// is the lot-visible 9th code for unreadable/non-plain input and tier-field
// shape faults (see TierFail). Spec consumers treat it as a syntax refusal.
// Merge duty: linkSidecar holds one entry for this call; the export caller
// merges entries across tiers into `.h2a/engram-harness-link.json`.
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
  if (!e.ok) {
    const first = e.diagnostics[0] ?? unreadable("input");
    if (first.path.includes("workspaceScopeSlug") || first.path.includes("developerPseudoId") ||
      first.path.includes("derivedWorktreeId")) {
      return { ok: false, diag: diag("MM_FILE_SHAPE_PATH_ESCAPE" as OverlayCode, first.path, first.message) };
    }
    return { ok: false, diag: first };
  }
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
// Row-64 recording ledger: in-memory and scoped by the full slot binding
// (tenant, workspace, repository, tier, slug/pseudo/worktree, template
// envelope, master ref). Both ledgers are keyed by that binding so one
// repository never emits another repository's decisions; idempotency is
// scoped to the slot, not global. The slot append happens before overlay
// bytes are derived (recorded-first); known overlay SHAs gate regeneration.
interface LedgerEntry {
  readonly inputDigest: string;
  readonly result: Extract<RecordHarnessDecisionResult, { status: "recorded-and-serialized" }>;
}
const idemLedger = new Map<string, LedgerEntry>();
const slotLedger = new Map<string, HarnessOverlayDecision[]>();
const slotD18Ledger = new Map<string, D18OverlayProjection>();
const slotD10Ledger = new Map<string, boolean>();
const knownOverlayShas = new Set<string>();
function slotKeyFor(i: {
  readonly tenantId: string; readonly workspaceId: string;
  readonly repositoryId: string; readonly tier: HarnessTier;
  readonly workspaceScopeSlug?: string; readonly developerPseudoId?: string;
  readonly derivedWorktreeId?: string;
  readonly harnessTemplateEnvelope: unknown; readonly masterHarnessRef: string;
}): string {
  return canonicalBytes({
    tenant: i.tenantId, ws: i.workspaceId, repo: i.repositoryId, tier: i.tier,
    slug: i.workspaceScopeSlug ?? "", pseudo: i.developerPseudoId ?? "",
    wt: i.derivedWorktreeId ?? "", template: i.harnessTemplateEnvelope,
    master: i.masterHarnessRef,
  });
}
function idemKeyFor(slotKey: string, idempotencyKey: string): string {
  return `${slotKey}::${idempotencyKey}`;
}
/**
 * Test-only reset for ledger isolation between RED cases. Not for
 * production use and never re-exported: it erases history and exists
 * only so vitest cases start from a clean slot.
 */
export function __resetHarnessTestLedgers(): void {
  if (
    typeof process !== "undefined"
    && process.env["VITEST_WORKER_ID"] === undefined
    && process.env["VITEST"] === undefined
  ) {
    throw new Error("__resetHarnessTestLedgers is test-only");
  }
  idemLedger.clear();
  slotLedger.clear();
  slotD18Ledger.clear();
  slotD10Ledger.clear();
  knownOverlayShas.clear();
}
function canonConstraint(
  kind: HarnessRuleKind, c: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(c)) {
    if (Array.isArray(v) && v.every((e) => typeof e === "string")) {
      out[k] = canonStrList(v as readonly string[]);
    } else {
      out[k] = v;
    }
  }
  return Object.freeze(out);
}
function strList(v: unknown): v is readonly string[] {
  return Array.isArray(v) && v.every((e) => typeof e === "string" && e.trim().length > 0);
}
const badSyntax = (path: string, expected: string): never => refuse<OverlayCode>(SYNTAX_CODE, path, expected);
const ESCAPE_CODE = "MM_FILE_SHAPE_PATH_ESCAPE" as OverlayCode;
const CROSS_CODE = "MM_OVERLAY_CROSS_LINEAGE_MUTATION_FORBIDDEN" as OverlayCode;
const ESCALATE_CODE = "H2A_OVERLAY_PRECEDENCE_CONFLICT_ESCALATED" as OverlayCode;
const badEscape = (path: string, expected: string): never => refuse<OverlayCode>(ESCAPE_CODE, path, expected);
const badCross = (path: string, expected: string): never => refuse<OverlayCode>(CROSS_CODE, path, expected);
const badEscalate = (path: string, expected: string): never =>
  refuse<OverlayCode>(ESCALATE_CODE, path, expected);
const canonStrList = (v: readonly string[]): string[] => [...new Set(v)].sort();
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
    if ((rawForbid as readonly string[]).length === 0) {
      badEscalate(`${path}.forbiddenPaths`, "hold a non-empty list");
    }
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
    if ((rawGlobs as readonly string[]).length === 0) {
      badEscalate(`${path}.allowedDevScopeGlobs`, "hold a non-empty scope");
    }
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
    if ((v as readonly string[]).length === 0) {
      badEscalate(`${path}.requiredVerificationCategories`, "hold a non-empty list");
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
    if ((rawWrap as readonly string[]).length === 0) {
      badEscalate(`${path}.commandWrappers`, "hold a non-empty list");
    }
    return;
  }
  if (kind === "d18-non-memory-slice-policy") {
    only("allowedSlices");
    const v = (c as Record<string, unknown>)["allowedSlices"];
    const slices = HARNESS_ALLOWED_SLICES as readonly string[];
    if (!Array.isArray(v) || !v.every((e) => slices.includes(e as string))) {
      badSyntax(`${path}.allowedSlices`, "use track,git,architecture,rules");
    }
    if ((v as readonly string[]).length === 0) {
      badEscalate(`${path}.allowedSlices`, "hold a non-empty slice set");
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
  supersedeId?: string,
): readonly HarnessOverlayDecision[] {
  const out: HarnessOverlayDecision[] = [];
  const push = (d: readonly HarnessOverlayDecision[] | undefined): void => {
    if (d === undefined) return;
    if (!Array.isArray(d)) return;
    for (const e of d) {
      if (e === null || typeof e !== "object") continue;
      if ((e as HarnessOverlayDecision).ruleKind !== kind) continue;
      if (supersedeId !== undefined && (e as HarnessOverlayDecision).entityId === supersedeId) continue;
      out.push(e as HarnessOverlayDecision);
    }
  };
  try {
    push(parents?.repoOverlay?.decisions);
    push(parents?.workspaceOverlay?.decisions);
  } catch {
    return out;
  }
  return out;
}
function strListOf(d: HarnessOverlayDecision, key: string): string[] {
  try {
    const v = (d.constraint as StrMap)[key];
    if (!Array.isArray(v)) return [];
    return [...(v as string[]).filter((e) => typeof e === "string")];
  } catch {
    return [];
  }
}
function admitParentOverlays(
  parents: AdmittedInput["parentOverlays"], path: string,
): ReturnType<typeof diag> | null {
  if (parents === undefined) return null;
  const checkOne = (
    ov: { readonly decisions?: readonly HarnessOverlayDecision[] } | undefined,
    at: string,
  ): ReturnType<typeof diag> | null => {
    if (ov === undefined) return null;
    if (typeof ov !== "object" || ov === null || !Array.isArray(ov.decisions)) {
      return diag(SYNTAX_CODE, at, "hold a decisions list");
    }
    for (let i = 0; i < ov.decisions.length; i++) {
      const d = ov.decisions[i] as HarnessOverlayDecision;
      if (d === null || typeof d !== "object") return diag(SYNTAX_CODE, `${at}[${i}]`, "be a decision");
      if (typeof d.entityId !== "string" || typeof d.summary !== "string") {
        return diag(SYNTAX_CODE, `${at}[${i}]`, "hold id and summary");
      }
      if (typeof d.ruleKind !== "string") return diag(SYNTAX_CODE, `${at}[${i}]`, "hold a rule kind");
      if (d.constraint === null || typeof d.constraint !== "object" || Array.isArray(d.constraint)) {
        return diag(SYNTAX_CODE, `${at}.constraint`, "be an object");
      }
      try {
        checkConstraint(
          d.ruleKind as HarnessRuleKind,
          d.constraint as Readonly<Record<string, unknown>>,
          `${at}[${i}].constraint`,
        );
      } catch (thrown) {
        const site = (thrown as unknown as ThrownSites).sites?.[0];
        if (site !== undefined) return diag(site.code as OverlayCode, site.path, site.expected);
        return diag(SYNTAX_CODE, `${at}[${i}].constraint`, "be valid");
      }
      const ceil = d.constraint as unknown as {
        minRank?: unknown; stageCeiling?: unknown; allowQuickTask?: unknown;
      };
      if (d.ruleKind === "lower-ai-autonomy-ceiling" && ceil["allowQuickTask"] === true) {
        return diag(
          "MM_OVERLAY_RELAXATION_FORBIDDEN" as OverlayCode,
          `${at}[${i}].constraint.allowQuickTask`,
          "hold parent w/o quickTask",
        );
      }
    }
    return null;
  };
  return checkOne(parents.repoOverlay, `${path}.repoOverlay`) ??
    checkOne(parents.workspaceOverlay, `${path}.workspaceOverlay`);
}
function checkTightening(
  kind: HarnessRuleKind, childC: Readonly<Record<string, unknown>>,
  parents: readonly HarnessOverlayDecision[], path: string,
): OverlayDiagnostic | null {
  if (kind === "forbid-paths") {
    const p: string[] = [...MASTER_FORBIDDEN_PATHS];
    for (const d of parents) for (const e of strListOf(d, "forbiddenPaths")) p.push(e);
    const child = canonStrList((childC as StrMap)["forbiddenPaths"] as string[]);
    return evaluateForbiddenPaths(p, child, path);
  }
  if (kind === "narrow-dev-scope") {
    const child = canonStrList((childC as StrMap)["allowedDevScopeGlobs"] as string[]);
    if (parents.length === 0) {
      return evaluateAllowedDevScope([...MASTER_ALLOWED_GLOBS], child, path);
    }
    if (parents.length >= 2) {
      const lists = parents.map((d) => strListOf(d, "allowedDevScopeGlobs"));
      for (let a = 0; a < lists.length; a++) {
        for (let b = a + 1; b < lists.length; b++) {
          const ab = isNarrowingChild(lists[b] as string[], lists[a] as string[]);
          const ba = isNarrowingChild(lists[a] as string[], lists[b] as string[]);
          const same = (lists[a] as string[]).length === (lists[b] as string[]).length
            && (lists[a] as string[]).every((g) => (lists[b] as string[]).includes(g));
          if (!ab && !ba && !same) {
            return diag(
              "H2A_OVERLAY_PRECEDENCE_CONFLICT_ESCALATED" as OverlayCode,
              path,
              "escalate disjoint parent scopes",
            );
          }
        }
      }
    }
    for (const d of parents) {
      const p = strListOf(d, "allowedDevScopeGlobs");
      const hit = evaluateAllowedDevScope(p, child, path);
      if (hit !== null) return hit;
    }
    return null;
  }
  if (kind === "require-verification-categories") {
    const p: string[] = [...MASTER_CATEGORIES];
    for (const d of parents) for (const e of strListOf(d, "requiredVerificationCategories")) p.push(e);
    const child = canonStrList((childC as StrMap)["requiredVerificationCategories"] as string[]);
    return evaluateVerificationCategories(p, child, path);
  }
  if (kind === "lower-ai-autonomy-ceiling") {
    type Ceil = { minRank: number; stageCeiling: string; allowQuickTask: boolean };
    const r = childC as unknown as Ceil;
    let maxRank: number = MASTER_MIN_RANK;
    let minCeilIdx = (HARNESS_STAGE_CEILINGS as readonly string[]).indexOf(MASTER_STAGE_CEILING);
    for (const d of parents) {
      const c = d.constraint as unknown as Ceil;
      if (typeof c.minRank === "number" && c.minRank > maxRank) maxRank = c.minRank;
      const idx = (HARNESS_STAGE_CEILINGS as readonly string[]).indexOf(c.stageCeiling);
      if (idx >= 0 && idx < minCeilIdx) minCeilIdx = idx;
      if (c.allowQuickTask === true) {
        return diag(
          "MM_OVERLAY_RELAXATION_FORBIDDEN" as OverlayCode,
          `${path}.allowQuickTask`,
          "hold parent w/o quickTask",
        );
      }
    }
    const parentCeil = {
      minRank: maxRank,
      stageCeiling: (HARNESS_STAGE_CEILINGS as readonly string[])[minCeilIdx] as string,
      allowQuickTask: false,
    };
    return evaluateAiAutonomyCeiling(parentCeil, r, path);
  }
  if (kind === "require-command-wrapper") {
    const p: string[] = [...MASTER_WRAPPERS];
    for (const d of parents) for (const e of strListOf(d, "commandWrappers")) p.push(e);
    const child = canonStrList((childC as StrMap)["commandWrappers"] as string[]);
    return evaluateCommandWrappers(p, child, path);
  }
  if (kind === "d18-non-memory-slice-policy") {
    const child = canonStrList((childC as StrMap)["allowedSlices"] as string[]);
    if (parents.length === 0) return evaluateD18Slices([...MASTER_SLICES], child, path);
    for (const d of parents) {
      const hit = evaluateD18Slices(strListOf(d, "allowedSlices"), child, path);
      if (hit !== null) return hit;
    }
    return null;
  }
  let repoAllow: boolean = MASTER_D10_ALLOW;
  if (parents.length > 0) {
    repoAllow = parents.every(
      (d) => (d.constraint as unknown as BoolMap)["allowRemoteContextLogsWhenMandated"] === true,
    );
  }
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
// Internal only: emitting an overlay without a recorded decision, mandate check,
// and tightening screen is forbidden (row 65 must not re-export this).
function buildOverlayJson(
  input: AdmittedInput, decision: HarnessOverlayDecision,
  effD18: D18OverlayProjection | null, effD10: boolean | null,
  priorSlot: readonly HarnessOverlayDecision[],
): SerializedH2aHarnessOverlayV1 {
  // Ancestor overlays constrain tightening only; the child tier file holds
  // its own slot-ledger decisions (sorted), never ancestor decisions.
  // D18/D10 project from the effective slot, not the current delta alone.
  const decisions = [...priorSlot, decision].sort(byEntity);
  const base = {
    schema: "h2a.harness-overlay/v1", tier: input.tier, precedence: "tighten-only",
    repositoryId: input.repositoryId, harnessTemplateEnvelope: input.harnessTemplateEnvelope,
    masterHarnessProfileId: input.masterHarnessRef, decisions,
  };
  const withTier = input.tier === "repo" ? base : input.tier === "workspace"
    ? { ...base, workspaceScopeSlug: input.workspaceScopeSlug, developerPseudoId: input.developerPseudoId }
    : input.workspaceScopeSlug === undefined
      ? { ...base, derivedWorktreeId: input.derivedWorktreeId }
      : { ...base, workspaceScopeSlug: input.workspaceScopeSlug, derivedWorktreeId: input.derivedWorktreeId };
  let out = withTier as SerializedH2aHarnessOverlayV1;
  if (effD18 !== null) {
    const slices = [...effD18.allowedSlices].sort() as
      ("track" | "git" | "architecture" | "rules")[];
    out = {
      ...out,
      nonMemorySlicePolicyD18: {
        allowedSlices: slices,
        policyEnvelopePath: D18_POLICY_ENVELOPE_PATH,
        policySignatureDigest: effD18.signatureDigest,
      },
    } as SerializedH2aHarnessOverlayV1;
  }
  if (effD10 !== null) {
    out = {
      ...out, repoContextTransferPolicyD10: { allowRemoteContextLogsWhenMandated: effD10 },
    } as SerializedH2aHarnessOverlayV1;
  }
  return out;
}
type TierFail = {
  readonly code: OverlayCode | "MM_SYNTAX_NON_PLAIN_OBJECT";
  readonly path: string; readonly message: string;
};
const tierFail = (field: string, where: string): TierFail => ({
  code: "MM_SYNTAX_NON_PLAIN_OBJECT", path: `input.${field}`, message: `input.${field} must ${where}`,
});
function checkTierFields(i: AdmittedInput): TierFail | null {
  if (i.workspaceScopeSlug === ".." || i.workspaceScopeSlug === ".") {
    return {
      code: "MM_FILE_SHAPE_PATH_ESCAPE" as TierFail["code"],
      path: "input.workspaceScopeSlug",
      message: "input.workspaceScopeSlug must stay without escape",
    };
  }
  if (i.tier === "repo") {
    if (i.workspaceScopeSlug !== undefined) return tierFail("workspaceScopeSlug", "be absent on repo");
    if (i.derivedWorktreeId !== undefined) return tierFail("derivedWorktreeId", "be absent on repo");
    return null;
  }
  if (i.tier === "workspace") {
    if (i.workspaceScopeSlug === undefined) return tierFail("workspaceScopeSlug", "be stated on workspace");
    if (i.derivedWorktreeId !== undefined) return tierFail("derivedWorktreeId", "be absent on workspace");
    return null;
  }
  if (i.derivedWorktreeId === undefined) return tierFail("derivedWorktreeId", "be stated on worktree");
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
type D18Verified =
  | { readonly ok: true; readonly value: VerifiedD18Policy }
  | { readonly ok: false; readonly diag: OverlayDiagnostic };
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
  const topKeys = Object.keys(doc).sort();
  const wantTop = ["actor", "artifactKind", "body", "createdAt", "id", "protocol", "signatures", "type", "version"];
  if (topKeys.length !== wantTop.length || !wantTop.every((k, idx) => topKeys[idx] === k)) {
    return { ok: false, diag: d18Fail("policy must hold exactly the closed top keys") };
  }
  if (doc["protocol"] !== "sentropic.h2a") return { ok: false, diag: d18Fail("policy protocol must be sentropic.h2a") };
  if (doc["version"] !== "0.1") return { ok: false, diag: d18Fail("policy version must be 0.1") };
  if (doc["artifactKind"] !== "POLICY") return { ok: false, diag: d18Fail("policy artifactKind must be POLICY") };
  if (doc["type"] !== "event") return { ok: false, diag: d18Fail("policy type must be event") };
  if (typeof doc["id"] !== "string" || (doc["id"] as string).length === 0) {
    return { ok: false, diag: d18Fail("policy id must be stated") };
  }
  if (typeof doc["createdAt"] !== "string" || (doc["createdAt"] as string).length === 0) {
    return { ok: false, diag: d18Fail("policy createdAt must be stated") };
  }
  const actor = doc["actor"] as Record<string, unknown> | undefined;
  if (actor === null || typeof actor !== "object" || Array.isArray(actor)) {
    return { ok: false, diag: d18Fail("policy actor must be an object") };
  }
  const actorKeys = Object.keys(actor).sort();
  if (actorKeys.length !== 3 || actorKeys[0] !== "instance" || actorKeys[1] !== "role" || actorKeys[2] !== "scope") {
    return { ok: false, diag: d18Fail("policy actor must hold exactly instance,role,scope") };
  }
  if (actor?.["role"] !== "PRINCIPAL" && actor?.["role"] !== "EXECUTIF") {
    return { ok: false, diag: d18Fail("policy actor must be PRINCIPAL or EXECUTIF") };
  }
  const body = doc["body"] as Record<string, unknown> | undefined;
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, diag: d18Fail("policy body must be an object") };
  }
  const bodyKeys = Object.keys(body).sort();
  const wantBody = ["adoptionMode", "id", "kind", "parameters", "rule", "scope", "sourceAuthority"];
  if (bodyKeys.length !== wantBody.length || !wantBody.every((k, idx) => bodyKeys[idx] === k)) {
    return { ok: false, diag: d18Fail("policy body must hold exactly the closed keys") };
  }
  if (body?.["kind"] !== "POLICY") return { ok: false, diag: d18Fail("policy body.kind must be POLICY") };
  if (body?.["rule"] !== "d18-readonly-slices/v1") {
    return { ok: false, diag: d18Fail("policy body.rule must be d18 slices v1") };
  }
  if (typeof body?.["id"] !== "string" || (body?.["id"] as string).length === 0) {
    return { ok: false, diag: d18Fail("policy body.id must be stated") };
  }
  if (typeof body?.["scope"] !== "string" || (body?.["scope"] as string).length === 0) {
    return { ok: false, diag: d18Fail("policy body.scope must be stated") };
  }
  const bodyTokens = new Set((body?.["scope"] as string).split(/\s+/).filter((t) => t.length > 0));
  const wantBodyTokens = [
    `tenant:${i.tenantId}`, `repo:${i.repositoryId}`, `ws:${i.workspaceId}`,
  ];
  for (const want of wantBodyTokens) {
    if (!bodyTokens.has(want)) {
      return { ok: false, diag: d18Fail(`policy body.scope must bind ${want}`) };
    }
  }
  if (typeof (actor?.["scope"]) !== "string" || ((actor?.["scope"] as string).length === 0)) {
    return { ok: false, diag: d18Fail("policy actor.scope must be stated") };
  }
  const actorTokens = new Set(((actor?.["scope"] as string).split(/\s+/).filter((t) => t.length > 0)));
  for (const want of wantBodyTokens) {
    if (!actorTokens.has(want)) {
      return { ok: false, diag: d18Fail(`policy actor.scope must bind ${want}`) };
    }
  }
  if (typeof body?.["sourceAuthority"] !== "string" || (body?.["sourceAuthority"] as string).length === 0) {
    return { ok: false, diag: d18Fail("policy body.sourceAuthority must be stated") };
  }
  if (typeof body?.["adoptionMode"] !== "string" || (body?.["adoptionMode"] as string).length === 0) {
    return { ok: false, diag: d18Fail("policy body.adoptionMode must be stated") };
  }
  const params = body?.["parameters"] as Record<string, unknown> | undefined;
  if (params === null || typeof params !== "object" || Array.isArray(params)) {
    return { ok: false, diag: d18Fail("policy parameters must be an object") };
  }
  const paramKeys = Object.keys(params);
  if (paramKeys.length !== 1 || paramKeys[0] !== "allowedSlices") {
    return { ok: false, diag: d18Fail("policy parameters must hold exactly allowedSlices") };
  }
  const slices = params?.["allowedSlices"] as unknown;
  const vocab = HARNESS_ALLOWED_SLICES as readonly string[];
  if (!Array.isArray(slices) || !slices.every((e) => vocab.includes(e as string))) {
    return { ok: false, diag: d18Fail("policy slices must use track,git,architecture,rules") };
  }
  if ((slices as readonly string[]).length === 0) {
    return { ok: false, diag: d18Fail("policy slices must be non-empty") };
  }
  const allowed = slices as readonly string[];
  const sigs = doc["signatures"] as readonly { by: string; alg: string; value: string }[] | undefined;
  if (!Array.isArray(sigs) || sigs.length === 0) return { ok: false, diag: d18Fail("policy must carry signatures") };
  for (const entry of sigs) {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
      return { ok: false, diag: d18Fail("policy signature must be an object") };
    }
    const keys = Object.keys(entry).sort();
    if (keys.length !== 3 || keys[0] !== "alg" || keys[1] !== "by" || keys[2] !== "value") {
      return { ok: false, diag: d18Fail("policy signature must hold exactly alg,by,value") };
    }
    if ((entry as { alg: unknown }).alg !== "ed25519") {
      return { ok: false, diag: d18Fail("policy signature alg must be ed25519") };
    }
    if (typeof (entry as { by: unknown }).by !== "string" || typeof (entry as { value: unknown }).value !== "string") {
      return { ok: false, diag: d18Fail("policy signature by/value must be strings") };
    }
  }
  const { signatures: _drop, ...view } = doc;
  const bytes = canonicalBytes(view);
  for (const s of sigs) {
    let entry: { publicKeyPem?: string; revoked?: boolean } | null = null;
    try {
      entry = (trust.resolvePublicKey(s.by) as { publicKeyPem?: string; revoked?: boolean } | null) ?? null;
    } catch {
      return { ok: false, diag: d18Fail("policy signer must be trusted") };
    }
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
export function recordHarnessDecisionAndSerializeOverlay(
  rawInput: unknown, rawOptions: unknown,
): RecordHarnessDecisionResult {
  const ai = admitHarnessInput(rawInput);
  if (!ai.ok) return refused(ai.diag.code as OverlayCode, ai.diag.message);
  const ao = admitHarnessOptions(rawOptions);
  if (!ao.ok) return refused(ao.diag.code as OverlayCode, ao.diag.message);
  const input = ai.value;
  const opts = ao.value;
  const tierErr = checkTierFields(input);
  if (tierErr !== null) return refused(tierErr.code as OverlayCode, tierErr.message);
  if (typeof input.masterHarnessRef !== "string" || input.masterHarnessRef.length === 0) {
    return refused(NOT_REGISTERED, "masterHarnessRef must be stated");
  }
  if (input.masterHarnessRef !== "sentropic") {
    return refused(NOT_REGISTERED, "masterHarnessRef must name the bound profile");
  }
  if (input.harnessTemplateEnvelope.lineage !== "h2a") {
    return refused(NOT_REGISTERED, "lineage must be h2a");
  }
  if (input.harnessTemplateEnvelope.templateId !== "sentropic.h2a-harness-and-skills") {
    return refused(NOT_REGISTERED, "templateId must be harness skills");
  }
  // Parent overlays are untrusted input: bind slot/tier/repository/template,
  // then validate every parent decision constraint through the closed per-kind
  // check so non-iterable, string, extra-key, or unlawful parents refuse here.
  try {
    for (const [key, wantTier] of [["repoOverlay", "repo"], ["workspaceOverlay", "workspace"]] as const) {
      const ov = (input.parentOverlays as Record<string, unknown> | undefined)?.[key] as
        | { tier?: unknown; repositoryId?: unknown; harnessTemplateEnvelope?: unknown }
        | undefined;
      if (ov === undefined) continue;
      if (ov.tier !== undefined && ov.tier !== wantTier) {
        return refused(NOT_REGISTERED, `${key}.tier must bind the slot`);
      }
      if (ov.repositoryId !== undefined && ov.repositoryId !== input.repositoryId) {
        return refused(NOT_REGISTERED, `${key}.repositoryId must bind the input repository`);
      }
      const env = ov.harnessTemplateEnvelope as { lineage?: unknown; templateId?: unknown } | undefined;
      if (env !== undefined) {
        if (env.lineage !== undefined && env.lineage !== input.harnessTemplateEnvelope.lineage) {
          return refused(NOT_REGISTERED, `${key}.template lineage must bind the input`);
        }
        if (env.templateId !== undefined && env.templateId !== input.harnessTemplateEnvelope.templateId) {
          return refused(NOT_REGISTERED, `${key}.template id must bind the input`);
        }
      }
    }
  } catch {
    return refused(SYNTAX_CODE, "input.parentOverlays must be readable");
  }
  const parentBad = admitParentOverlays(input.parentOverlays, "input.parentOverlays");
  if (parentBad !== null) return refused(parentBad.code as OverlayCode, parentBad.message);
  let admittedConstraint: Readonly<Record<string, unknown>>;
  try {
    const c = input.overlayDelta.constraint as Readonly<Record<string, unknown>>;
    checkConstraint(input.overlayDelta.ruleKind, c, "input.overlayDelta.constraint");
    admittedConstraint = canonConstraint(input.overlayDelta.ruleKind, c);
  } catch (thrown) {
    const site = (thrown as unknown as ThrownSites).sites?.[0];
    const code = site?.code ?? SYNTAX_CODE;
    const at = site?.path ?? "input.overlayDelta.constraint";
    const want = site?.expected ?? "be valid";
    return refused(code, `${at} must ${want}`);
  }
  const summaryText = input.overlayDelta.summary;
  if (containsTrackReference(summaryText)) return refused(CROSS_CODE, "summary must stay off Track");
  if (screensDeny(summaryText)) {
    return refused("MM_PRIVACY_DENYLIST_VIOLATION", "summary must pass the deny-list");
  }
  for (const v of Object.values(input.overlayDelta.constraint as Record<string, unknown>)) {
    const flat = typeof v === "string" ? v : JSON.stringify(v) ?? "";
    if (containsTrackReference(flat)) return refused(CROSS_CODE, "constraint must stay off Track");
  }
  for (const v of Object.values(input.overlayDelta.constraint as Record<string, unknown>)) {
    const leaves = typeof v === "string" ? [v] : Array.isArray(v) && v.every((e) => typeof e === "string")
      ? (v as string[]) : [];
    for (const leaf of leaves) {
      if (screensDeny(leaf)) return refused("MM_PRIVACY_DENYLIST_VIOLATION", "constraint must pass the deny-list");
    }
  }
  const verified = verifySignedH2AMandate(
    { wireEnvelope: input.writerMandate }, { trustRoot: opts.trustRoot, clock: opts.clock },
  );
  if (!verified.ok) {
    const first = verified.diagnostics[0];
    if (first !== undefined && first.code === "MM_DIGEST_MISMATCH") {
      return refused("MM_DIGEST_MISMATCH", `mandate must verify: ${first.message}`);
    }
    return refused(AUTH_FAIL, "mandate must verify with harness:decision:write");
  }
  if (verified.mandate.mandateId !== input.mandateId) {
    return refused(AUTH_FAIL, "mandateId must equal writerMandate.body.id");
  }
  if (!verified.mandate.rights.includes("harness:decision:write")) {
    return refused(AUTH_FAIL, "rights must grant harness:decision:write");
  }
  const role = verified.mandate.role;
  const isRepoPolicy = input.tier === "repo" && (
    input.overlayDelta.ruleKind === "d18-non-memory-slice-policy" ||
    input.overlayDelta.ruleKind === "d10-context-transfer-policy"
  );
  if (isRepoPolicy && role !== "PRINCIPAL" && role !== "EXECUTIF") {
    return refused(AUTH_FAIL, "role must be PRINCIPAL or EXECUTIF on repo policies");
  }
  let d18policy: D18Verified | null = null;
  try {
    d18policy = verifyD18Policy(input, opts.trustRoot);
  } catch {
    return refused(SYNTAX_CODE, `${D18_PATH} must be readable`);
  }
  if (d18policy !== null && !d18policy.ok) return refused(d18policy.diag.code as OverlayCode, d18policy.diag.message);
  const slotKeyEarly = slotKeyFor(input);
  let slotPriorEarly: readonly HarnessOverlayDecision[] = [];
  try {
    slotPriorEarly = slotLedger.get(slotKeyEarly) ?? [];
  } catch {
    return refused(SYNTAX_CODE, "input.parentOverlays must be readable");
  }
  const supersedeId = input.overlayDelta.supersedesDecisionNodeId;
  if (supersedeId !== undefined) {
    const allParents: HarnessOverlayDecision[] = [...slotPriorEarly];
    try {
      for (const ov of [input.parentOverlays?.repoOverlay, input.parentOverlays?.workspaceOverlay]) {
        if (ov?.decisions !== undefined && Array.isArray(ov.decisions)) {
          for (const e of ov.decisions) allParents.push(e as HarnessOverlayDecision);
        }
      }
    } catch {
      return refused(SYNTAX_CODE, "input.parentOverlays must be readable");
    }
    const target = allParents.find((e) => e.entityId === supersedeId);
    if (target === undefined) return refused("MM_DIGEST_MISMATCH", "supersede target must exist");
    if (target.ruleKind !== input.overlayDelta.ruleKind) {
      return refused("MM_OVERLAY_RELAXATION_FORBIDDEN", "supersede target must share the rule kind");
    }
  }
  let sameKindParents: readonly HarnessOverlayDecision[] = [];
  try {
    sameKindParents = parentDecisionsOf(input.parentOverlays, input.overlayDelta.ruleKind, supersedeId);
  } catch {
    return refused(SYNTAX_CODE, "input.parentOverlays must be readable");
  }
  const deltaPath = "input.overlayDelta.constraint";
  const skipD10Repo = input.tier === "repo" && input.overlayDelta.ruleKind === "d10-context-transfer-policy";
  let tight: OverlayDiagnostic | null = null;
  try {
    tight = skipD10Repo ? null : checkTightening(
      input.overlayDelta.ruleKind, admittedConstraint, sameKindParents, deltaPath,
    );
  } catch {
    return refused(SYNTAX_CODE, "input.parentOverlays must be readable");
  }
  if (tight !== null) return refused(tight.code, tight.message);
  if (d18policy !== null && d18policy.ok) {
    const deltaSlices = [...((admittedConstraint as Record<string, string[]>)["allowedSlices"] as string[])].sort();
    const envelopeSlices = [...d18policy.value.allowedSlices].sort();
    const same = deltaSlices.length === envelopeSlices.length &&
      deltaSlices.every((s, idx) => s === envelopeSlices[idx]);
    if (!same) return refused("MM_DIGEST_MISMATCH", `${D18_PATH} must equal delta allowedSlices`);
  }
  const mandateDigest = verified.envelopeDigest;
  const constraintCanon = canonicalBytes(admittedConstraint);
  const preimage = {
    tenant: input.tenantId, ws: input.workspaceId, repo: input.repositoryId,
    tier: input.tier, kind: input.overlayDelta.ruleKind, digest: mandateDigest, summary: summaryText,
    constraint: constraintCanon, idem: input.idempotencyKey,
    slug: input.workspaceScopeSlug ?? "", pseudo: input.developerPseudoId,
    wt: input.derivedWorktreeId ?? "", template: input.harnessTemplateEnvelope,
    supersede: supersedeId ?? "",
  };
  const decisionId = `hd_${sha256Hex(canonicalBytes(preimage)).slice(0, 32)}` as DecisionNodeId;
  const txSeed = { d: decisionId, k: input.idempotencyKey };
  const txId = `tx_${sha256Hex(canonicalBytes(txSeed)).slice(0, 32)}` as EngramTxId;
  const inputDigest = sha256Hex(canonicalBytes({
    tenant: input.tenantId, ws: input.workspaceId, repo: input.repositoryId, tier: input.tier,
    slug: input.workspaceScopeSlug ?? "", pseudo: input.developerPseudoId, wt: input.derivedWorktreeId ?? "",
    kind: input.overlayDelta.ruleKind, constraint: constraintCanon, summary: summaryText,
    mandate: input.mandateId, master: input.masterHarnessRef, template: input.harnessTemplateEnvelope,
    supersede: supersedeId ?? "", d18: d18policy !== null && d18policy.ok ? d18policy.value.signatureDigest : "",
  }));
  const idemKey = idemKeyFor(slotKeyEarly, input.idempotencyKey);
  const seen = idemLedger.get(idemKey);
  if (seen !== undefined) {
    if (seen.inputDigest === inputDigest) return seen.result;
    return refused("MM_DIGEST_MISMATCH", "idempotencyKey replay must repeat the input digest");
  }
  const decision: HarnessOverlayDecision = {
    entityId: decisionId, ruleKind: input.overlayDelta.ruleKind, summary: summaryText,
    constraint: admittedConstraint, mandateDigest, recordedInEngramTxId: txId,
  };
  const curD18: D18OverlayProjection | null = d18policy !== null && d18policy.ok
    ? {
      allowedSlices: [...d18policy.value.allowedSlices].sort() as
        ("track" | "git" | "architecture" | "rules")[],
      signatureDigest: d18policy.value.signatureDigest,
    }
    : null;
  const curD10: boolean | null = input.overlayDelta.ruleKind === "d10-context-transfer-policy"
    ? Boolean((admittedConstraint as Record<string, boolean>)["allowRemoteContextLogsWhenMandated"])
    : null;
  const effD18 = curD18 ?? slotD18Ledger.get(slotKeyEarly) ?? null;
  const effD10 = curD10 ?? slotD10Ledger.get(slotKeyEarly) ?? null;
  const inner = overlayPathFor(input.tier, input.workspaceScopeSlug, input.developerPseudoId, input.derivedWorktreeId);
  if (isPathEscape(inner)) return refused(ESCAPE_CODE, "generated overlay path must stay without escape");
  const relPath = `.h2a/${inner}`;
  if (isPathEscape(relPath)) return refused(ESCAPE_CODE, "generated overlay path must stay without escape");
  const priorSlot = [...slotPriorEarly].filter((e) => e.entityId !== supersedeId);
  const slotNext = [...priorSlot, decision].sort(byEntity);
  slotLedger.set(slotKeyEarly, slotNext);
  if (curD18 !== null) slotD18Ledger.set(slotKeyEarly, curD18);
  if (curD10 !== null) slotD10Ledger.set(slotKeyEarly, curD10);
  const overlay = buildOverlayJson(input, decision, effD18, effD10, priorSlot);
  const overlayUtf8 = `${canonicalBytes(overlay)}\n`;
  const overlaySha = `sha256:${sha256Hex(overlayUtf8)}` as Sha256Digest;
  const linkOverlays: readonly H2aOverlayLinkEntry[] = [{
    tier: input.tier, relativePath: relPath,
    contentSha256: overlaySha, decisionCount: overlay.decisions.length,
  }];
  const linkBody = { harnessTemplateEnvelope: input.harnessTemplateEnvelope, overlays: linkOverlays };
  const fingerprint = `sha256:${sha256Hex(canonicalBytes(linkBody))}` as Sha256Digest;
  const sidecar = {
    schema: "engram.h2a-harness-link-fingerprint/v1",
    harnessTemplateEnvelope: input.harnessTemplateEnvelope,
    overlays: linkOverlays, linkFingerprint: fingerprint,
  };
  const sidecarUtf8 = `${canonicalBytes(sidecar)}\n`;
  const done = {
    status: "recorded-and-serialized", decisionNodeId: decisionId, serializedOverlayPath: relPath,
    serializedOverlayUtf8Jcs: overlayUtf8, serializedOverlaySha256: overlaySha,
    linkSidecarPath: ".h2a/engram-harness-link.json",
    linkSidecarUtf8Jcs: sidecarUtf8, linkFingerprint: fingerprint,
  } as Extract<RecordHarnessDecisionResult, { status: "recorded-and-serialized" }>;
  knownOverlayShas.add(overlaySha);
  knownOverlayShas.add(sha256Hex(overlayUtf8));
  idemLedger.set(idemKey, { inputDigest, result: done });
  return done;
}
export function regenerateOverlayIfTampered(storedUtf8: string, canonicalUtf8: string): string {
  if (storedUtf8 === canonicalUtf8) return storedUtf8;
  try {
    const parsed = JSON.parse(canonicalUtf8) as { schema?: unknown; decisions?: unknown };
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return storedUtf8;
    if (parsed.schema !== "h2a.harness-overlay/v1" || !Array.isArray(parsed.decisions)) return storedUtf8;
    if (!canonicalUtf8.endsWith("\n")) return storedUtf8;
    const roundTrip = `${canonicalBytes(parsed)}\n`;
    if (roundTrip !== canonicalUtf8) return storedUtf8;
    const sha = `sha256:${sha256Hex(canonicalUtf8)}`;
    if (!knownOverlayShas.has(sha) && !knownOverlayShas.has(sha256Hex(canonicalUtf8))) {
      return storedUtf8;
    }
  } catch {
    return storedUtf8;
  }
  return canonicalUtf8;
}
