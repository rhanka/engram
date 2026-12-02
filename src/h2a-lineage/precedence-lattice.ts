import type { Sha256Digest } from "../metamodel-contracts.js";
export type { Sha256Digest };
export const HARNESS_TIERS = Object.freeze(["repo", "workspace", "worktree"] as const);
export type HarnessTier = (typeof HARNESS_TIERS)[number];
export const HARNESS_RULE_KINDS = Object.freeze([
  "forbid-paths", "narrow-dev-scope", "require-verification-categories",
  "lower-ai-autonomy-ceiling", "require-command-wrapper",
  "d18-non-memory-slice-policy", "d10-context-transfer-policy",
] as const);
export type HarnessRuleKind = (typeof HARNESS_RULE_KINDS)[number];
export const HARNESS_VERIFICATION_CATEGORIES = Object.freeze(
  ["none", "static", "unit", "integration", "e2e", "ci", "uat", "security"] as const,
);
export const HARNESS_ALLOWED_SLICES = Object.freeze(["track", "git", "architecture", "rules"] as const);
export type HarnessAllowedSlice = (typeof HARNESS_ALLOWED_SLICES)[number];
export const HARNESS_MIN_RANKS = Object.freeze([2, 3] as const);
// Stage order is governed by Spec 0 :323-332 via S4 3.3 (M2): task < user-story < feature < epic.
export const HARNESS_STAGE_CEILINGS = Object.freeze(["task", "user-story", "feature", "epic"] as const);
export const OVERLAY_DIAGNOSTIC_CODES = Object.freeze([
  "MM_AUTH_MANDATE_MISSING_OR_INVALID", "MM_COMPOSE_TARGET_NOT_REGISTERED",
  "MM_DIGEST_MISMATCH", "MM_FILE_SHAPE_PATH_ESCAPE",
  "MM_OVERLAY_CROSS_LINEAGE_MUTATION_FORBIDDEN", "MM_OVERLAY_RELAXATION_FORBIDDEN",
  "MM_PRIVACY_DENYLIST_VIOLATION", "H2A_OVERLAY_PRECEDENCE_CONFLICT_ESCALATED",
] as const);
export type OverlayDiagnosticCode = (typeof OVERLAY_DIAGNOSTIC_CODES)[number];
export interface OverlayDiagnostic {
  readonly code: OverlayDiagnosticCode;
  readonly path: string;
  readonly message: string;
}
const diag = (code: OverlayDiagnosticCode, path: string, expected: string): OverlayDiagnostic =>
  Object.freeze({ code, path, message: `${path} must ${expected}` });
// T0 baselines are the row-64 contract for the named masterHarnessRef
// profile: permissive placeholders kept in this lot. Tightening against
// them is vacuous for forbid-paths/categories.
export const MASTER_FORBIDDEN_PATHS: readonly string[] = Object.freeze([]);
export const MASTER_ALLOWED_GLOBS: readonly string[] = Object.freeze(["**"]);
export const MASTER_CATEGORIES: readonly string[] = Object.freeze([]);
export const MASTER_MIN_RANK = 2 as const;
export const MASTER_STAGE_CEILING = "epic" as const;
export const MASTER_WRAPPERS: readonly string[] = Object.freeze([]);
export const MASTER_SLICES: readonly HarnessAllowedSlice[] = HARNESS_ALLOWED_SLICES;
export const MASTER_D10_ALLOW = false as const;
const WRAP_A = "make-only";
const WRAP_B = "npm-direct";
const hasAll = (sup: readonly string[], sub: readonly string[]): boolean => sub.every((e) => sup.includes(e));
const globToRegExp = (glob: string): RegExp => {
  let out = "^";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i] as string;
    if (c === "*") {
      if (glob[i + 1] === "*") {
        out += ".*";
        i++;
      } else {
        out += "[^/]*";
      }
    } else if (c === "?") {
      out += "[^/]";
    } else if ("+()^$.{}|[]\\".includes(c)) {
      out += `\\${c}`;
    } else {
      out += c;
    }
  }
  return new RegExp(`${out}$`);
};
const coversGlob = (parent: string, child: string): boolean => {
  if (child === parent) return true;
  if (parent === "**") return true;
  const parentHasWild = parent.includes("*") || parent.includes("?");
  const childHasWild = child.includes("*") || child.includes("?");
  if (!parentHasWild) return false;
  if (!childHasWild) {
    try {
      return globToRegExp(parent).test(child);
    } catch {
      return false;
    }
  }
  if (parent.endsWith("/**")) {
    const stem = parent.slice(0, -3);
    const slash = `${stem}/`;
    if (child === stem) return true;
    if (child.startsWith(slash)) return true;
    return false;
  }
  return false;
};
export function isNarrowingChild(parent: readonly string[], child: readonly string[]): boolean {
  return child.every((c) => parent.some((p) => coversGlob(p, c)));
}
export function evaluateForbiddenPaths(
  parent: readonly string[], child: readonly string[], path: string,
): OverlayDiagnostic | null {
  if (hasAll(child, parent)) return null;
  return diag("MM_OVERLAY_RELAXATION_FORBIDDEN", path, "keep every parent forbidden path");
}
export function evaluateAllowedDevScope(
  parent: readonly string[], child: readonly string[], path: string,
): OverlayDiagnostic | null {
  if (isNarrowingChild(parent, child)) return null;
  return diag("MM_OVERLAY_RELAXATION_FORBIDDEN", path, "narrow parent scope globs only");
}
export function evaluateVerificationCategories(
  parent: readonly string[], child: readonly string[], path: string,
): OverlayDiagnostic | null {
  if (hasAll(child, parent)) return null;
  const msg = "keep every parent verification category";
  return diag("MM_OVERLAY_RELAXATION_FORBIDDEN", path, msg);
}
const ceilingIndex = (v: string): number => (HARNESS_STAGE_CEILINGS as readonly string[]).indexOf(v);
export interface AutonomyCeiling {
  readonly minRank: number;
  readonly stageCeiling: string;
  readonly allowQuickTask: boolean;
}
export function evaluateAiAutonomyCeiling(
  parent: AutonomyCeiling, child: AutonomyCeiling, path: string,
): OverlayDiagnostic | null {
  if (parent.minRank !== 2 && parent.minRank !== 3) {
    return diag("MM_OVERLAY_RELAXATION_FORBIDDEN", `${path}.minRank`, "hold parent 2 or 3");
  }
  if (child.minRank !== 2 && child.minRank !== 3) {
    return diag("MM_OVERLAY_RELAXATION_FORBIDDEN", `${path}.minRank`, "be 2 or 3 (0 and 1 excluded)");
  }
  if (child.minRank < parent.minRank) {
    return diag("MM_OVERLAY_RELAXATION_FORBIDDEN", `${path}.minRank`, "never lower parent floor");
  }
  if (ceilingIndex(child.stageCeiling) < 0 || ceilingIndex(parent.stageCeiling) < 0) {
    return diag("MM_OVERLAY_RELAXATION_FORBIDDEN", `${path}.stageCeiling`, "name a known ceiling");
  }
  if (ceilingIndex(child.stageCeiling) > ceilingIndex(parent.stageCeiling)) {
    return diag("MM_OVERLAY_RELAXATION_FORBIDDEN", `${path}.stageCeiling`, "never widen parent ceiling");
  }
  if (child.allowQuickTask === true) {
    return diag("MM_OVERLAY_RELAXATION_FORBIDDEN", `${path}.allowQuickTask`, "never allow quickTask");
  }
  if (parent.allowQuickTask === true) {
    return diag("MM_OVERLAY_RELAXATION_FORBIDDEN", `${path}.allowQuickTask`, "hold parent w/o quickTask");
  }
  return null;
}
export function evaluateCommandWrappers(
  parent: readonly string[], child: readonly string[], path: string,
): OverlayDiagnostic | null {
  if (!hasAll(child, parent)) {
    return diag("MM_OVERLAY_RELAXATION_FORBIDDEN", path, "keep every parent wrapper");
  }
  const joint = [...parent, ...child];
  if (joint.includes(WRAP_A) && joint.includes(WRAP_B)) {
    return diag("H2A_OVERLAY_PRECEDENCE_CONFLICT_ESCALATED", path, "escalate incompatible wrappers");
  }
  return null;
}
export function evaluateD18Slices(
  parent: readonly string[], child: readonly string[], path: string,
): OverlayDiagnostic | null {
  if (child.includes("memory")) return diag("MM_OVERLAY_RELAXATION_FORBIDDEN", path, "never allow memory");
  if (parent.includes("memory")) {
    return diag("MM_OVERLAY_RELAXATION_FORBIDDEN", path, "hold parent without memory");
  }
  if (!child.every((s) => parent.includes(s))) {
    return diag("MM_OVERLAY_RELAXATION_FORBIDDEN", path, "stay within parent slices");
  }
  return null;
}
export function evaluateD10Policy(repoAllow: boolean, childAllow: boolean, path: string): OverlayDiagnostic | null {
  if (repoAllow === false && childAllow === true) {
    const msg = "never enable remote logs when repo forbids";
    return diag("MM_OVERLAY_RELAXATION_FORBIDDEN", path, msg);
  }
  return null;
}
const TRACK_LEAD = "[\\s\"'`(\\[{/,;=:!?-]";
const TRACK_TRAIL = "[\\s\"'`)\\]},;=:./!?-]";
const TRACK_RE = new RegExp(
  `(?:^|${TRACK_LEAD})\\.track(?:$|${TRACK_TRAIL})`
    + `|track\\.ontology\\.yaml`
    + `|lineage\\s*:\\s*['"]track['"]|lineage\\s*:\\s*track\\b`,
);
export function containsTrackReference(text: string): boolean {
  return TRACK_RE.test(text);
}
export function isPathEscape(candidate: string): boolean {
  if (candidate.includes("..")) return true;
  if (candidate.startsWith("/")) return true;
  if (candidate.includes("\\")) return true;
  if (candidate.includes("\0")) return true;
  return false;
}
