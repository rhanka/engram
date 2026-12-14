// Reference-standard@1 closed diagnostic codes and profile YAML loader (lot R2).
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { normalizeOntologyProfile, parseOntologyProfile, validateOntologyProfile } from "../ontology-profile.js";
import type { EngramDiagnostic } from "../ontology-guardian/diagnostics.js";
import type { NormalizedOntologyProfile } from "../types.js";
import { REFSTD_RULES_DESCRIPTOR } from "./rules.js";

/** Closed eight-code diagnostic inventory for reference-standard@1. */
export const REFSTD_DIAGNOSTIC_CODES = Object.freeze([
  "refstd-column-invalid",
  "refstd-custody-violation",
  "refstd-source-ref-missing",
  "refstd-relation-layer-disallowed",
  "refstd-layer-membership",
  "refstd-mapping-version-unpinned",
  "refstd-input-invalid",
  "refstd-gap-reference-unchecked",
] as const);

export type RefstdDiagnosticCode = (typeof REFSTD_DIAGNOSTIC_CODES)[number];

/** Mapping from C1-C6 checks to their closed refstd diagnostic codes. */
export const REFSTD_CHECK_CODES = Object.freeze({
  C1: "refstd-column-invalid",
  C2: "refstd-custody-violation",
  C3: "refstd-source-ref-missing",
  C4: "refstd-relation-layer-disallowed",
  C5: "refstd-layer-membership",
  C6: "refstd-mapping-version-unpinned",
} as const satisfies Record<string, RefstdDiagnosticCode>);

export const REFSTD_PROFILE_ID = "reference-standard" as const;
export const REFSTD_PROFILE_VERSION = "1" as const;
export const REFSTD_PROFILE_YAML_PATH = "profiles/reference-standard/v1/profile.yaml" as const;

const CODE_SET: ReadonlySet<string> = new Set(REFSTD_DIAGNOSTIC_CODES);

export type RefstdMatchResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly code: "refstd-input-invalid"; readonly reason: string };

export type RefstdProfileLoadResult =
  | { readonly ok: true; readonly profile: NormalizedOntologyProfile }
  | { readonly ok: false; readonly code: "refstd-input-invalid"; readonly reason: string };

/** Closed check whether a value is one of the eight reference-standard@1 codes; never throws. */
export function isRefstdDiagnosticCode(code: unknown): code is RefstdDiagnosticCode {
  return typeof code === "string" && CODE_SET.has(code);
}

/** Construct a closed EngramDiagnostic for a refstd code; never throws. */
export function makeRefstdDiagnostic(
  code: RefstdDiagnosticCode,
  subjectRef: string,
  message: string,
  opts?: { readonly path?: string; readonly nodeId?: string; readonly edgeIndex?: number },
): EngramDiagnostic {
  const safeCode: RefstdDiagnosticCode = isRefstdDiagnosticCode(code) ? code : "refstd-input-invalid";
  const safeSubject = typeof subjectRef === "string" && subjectRef.length > 0 ? subjectRef : REFSTD_PROFILE_ID;
  const safeMessage = typeof message === "string" && message.length > 0 ? message : safeCode;
  return {
    origin: "engram",
    severity: "error",
    code: safeCode,
    nativeCode: safeCode,
    subjectRef: safeSubject,
    message: safeMessage,
    ...(typeof opts?.path === "string" ? { path: opts.path } : {}),
    ...(typeof opts?.nodeId === "string" ? { nodeId: opts.nodeId } : {}),
    ...(typeof opts?.edgeIndex === "number" ? { edgeIndex: opts.edgeIndex } : {}),
  };
}

/** Resolve the shipped reference-standard@1 profile YAML path; never throws. */
export function resolveRefstdProfilePath(repoRoot?: string): string {
  if (typeof repoRoot === "string" && repoRoot.length > 0) {
    return join(resolve(repoRoot), REFSTD_PROFILE_YAML_PATH);
  }
  try {
    const here = dirname(fileURLToPath(import.meta.url));
    const candidates = [
      resolve(here, "../../", REFSTD_PROFILE_YAML_PATH),
      resolve(here, "../", REFSTD_PROFILE_YAML_PATH),
      join(process.cwd(), REFSTD_PROFILE_YAML_PATH),
    ];
    return candidates.find((p) => existsSync(p)) ?? candidates[0]!;
  } catch {
    return REFSTD_PROFILE_YAML_PATH;
  }
}

const sameSet = (actual: readonly string[] | undefined, expected: readonly string[]): boolean => {
  if (!Array.isArray(actual)) return false;
  const a = new Set(actual);
  const e = new Set(expected);
  return a.size === e.size && [...e].every((item) => a.has(item));
};

const failInput = (reason: string): { readonly ok: false; readonly code: "refstd-input-invalid"; readonly reason: string } => ({
  ok: false,
  code: "refstd-input-invalid",
  reason,
});

/** Verify a normalized profile matches R1's REFSTD_RULES_DESCRIPTOR; never throws. */
export function verifyRefstdProfileMatchesRules(profile: NormalizedOntologyProfile): RefstdMatchResult {
  try {
    if (profile === null || typeof profile !== "object") return failInput("Profile must be an object.");
    if (typeof profile.id !== "string" || typeof profile.version !== "string") {
      return failInput("Profile id and version must be strings.");
    }
    const profileRef = `${profile.id}@${profile.version}`;
    if (profileRef !== REFSTD_RULES_DESCRIPTOR.profile) {
      return failInput(`Expected profile "${REFSTD_RULES_DESCRIPTOR.profile}", got "${profileRef}".`);
    }
    if (profile.node_types === null || typeof profile.node_types !== "object" ||
        profile.relation_types === null || typeof profile.relation_types !== "object") {
      return failInput("Profile node_types and relation_types must be objects.");
    }
    const expectedNodes = Object.values(REFSTD_RULES_DESCRIPTOR.layerKinds).flat();
    if (!sameSet(Object.keys(profile.node_types), expectedNodes)) {
      return failInput("Profile node_types do not match R1 layerKinds.");
    }
    const matrix = REFSTD_RULES_DESCRIPTOR.relationMatrix as Record<string, readonly (readonly [string, string])[]>;
    if (!sameSet(Object.keys(profile.relation_types), Object.keys(matrix))) {
      return failInput("Profile relation_types do not match R1 relationMatrix.");
    }
    for (const [rel, pairs] of Object.entries(matrix)) {
      const spec = Object.hasOwn(profile.relation_types, rel) ? profile.relation_types[rel] : undefined;
      if (!spec || !sameSet(spec.source_types, pairs.map((p) => p[0])) || !sameSet(spec.target_types, pairs.map((p) => p[1]))) {
        return failInput(`Relation "${rel}" endpoints do not match R1 relationMatrix.`);
      }
    }
    return { ok: true };
  } catch (err) {
    return failInput(err instanceof Error ? err.message : "Profile verification failed.");
  }
}

/** Load, validate, normalize, and rule-match the reference-standard@1 profile YAML; never throws. */
export function loadRefstdProfile(profilePath?: string): RefstdProfileLoadResult {
  try {
    if (profilePath !== undefined && typeof profilePath !== "string") {
      return failInput("Profile path must be a string.");
    }
    const targetPath = profilePath === undefined ? resolveRefstdProfilePath() : resolve(profilePath);
    if (!existsSync(targetPath)) return failInput(`Profile YAML not found at "${targetPath}".`);
    const raw = readFileSync(targetPath, "utf8");
    const parsed = parseOntologyProfile(raw, targetPath);
    const errors = validateOntologyProfile(parsed);
    if (errors.length > 0) return failInput(`Profile validation failed: ${errors.join("; ")}`);
    const profile = normalizeOntologyProfile(parsed, targetPath);
    const matched = verifyRefstdProfileMatchesRules(profile);
    return matched.ok ? { ok: true, profile } : matched;
  } catch (err) {
    return failInput(err instanceof Error ? err.message : "Failed to load profile YAML.");
  }
}
