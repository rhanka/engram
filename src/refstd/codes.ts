// Reference-standard@1 closed diagnostic codes and profile YAML loader (lot R2).
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { normalizeOntologyProfile, parseOntologyProfile, validateOntologyProfile } from "../ontology-profile.js";
import type { EngramDiagnostic } from "../ontology-guardian/diagnostics.js";
import type { NormalizedOntologyProfile } from "../types.js";
import { REFSTD_RULES_DESCRIPTOR, checkRelationAllowed, type RelationAdmission } from "./rules.js";

/** Closed eight-code diagnostic inventory for reference-standard@1. */
export const REFSTD_DIAGNOSTIC_CODES = Object.freeze([
  "refstd-column-invalid", "refstd-custody-violation", "refstd-source-ref-missing", "refstd-relation-layer-disallowed",
  "refstd-layer-membership", "refstd-mapping-version-unpinned", "refstd-input-invalid", "refstd-gap-reference-unchecked",
] as const);

export type RefstdDiagnosticCode = (typeof REFSTD_DIAGNOSTIC_CODES)[number];

/** Mapping from C1-C6 checks to their closed refstd diagnostic codes. */
export const REFSTD_CHECK_CODES = Object.freeze({
  C1: "refstd-column-invalid", C2: "refstd-custody-violation", C3: "refstd-source-ref-missing",
  C4: "refstd-relation-layer-disallowed", C5: "refstd-layer-membership", C6: "refstd-mapping-version-unpinned",
} as const satisfies Record<string, RefstdDiagnosticCode>);

export const REFSTD_PROFILE_ID = "reference-standard" as const; export const REFSTD_PROFILE_VERSION = "1" as const;
export const REFSTD_PROFILE_YAML_PATH = "profiles/reference-standard/v1/profile.yaml" as const;

const CODE_SET: ReadonlySet<string> = new Set(REFSTD_DIAGNOSTIC_CODES);

export type RefstdMatchResult = { readonly ok: true } | { readonly ok: false; readonly code: "refstd-input-invalid"; readonly reason: string };
export type RefstdProfileLoadResult = { readonly ok: true; readonly profile: NormalizedOntologyProfile } | { readonly ok: false; readonly code: "refstd-input-invalid"; readonly reason: string };

/** Closed check whether a value is one of the eight reference-standard@1 codes; never throws. */
export function isRefstdDiagnosticCode(code: unknown): code is RefstdDiagnosticCode {
  return typeof code === "string" && CODE_SET.has(code);
}

/** Construct a closed EngramDiagnostic for a refstd code; never throws. */
export function makeRefstdDiagnostic(code: RefstdDiagnosticCode, subjectRef: string, message: string, opts?: { readonly path?: string; readonly nodeId?: string; readonly edgeIndex?: number }): EngramDiagnostic {
  const safeCode: RefstdDiagnosticCode = isRefstdDiagnosticCode(code) ? code : "refstd-input-invalid";
  const safeSubject = typeof subjectRef === "string" && subjectRef.length > 0 ? subjectRef : REFSTD_PROFILE_ID;
  const safeMessage = typeof message === "string" && message.length > 0 ? message : safeCode;
  let options: Record<string, unknown> | undefined;
  try { if (isVisibleRecord(opts)) options = opts; } catch { /* Ignore unreadable options. */ }
  const opt = (key: "path" | "nodeId" | "edgeIndex"): unknown => { try { return options?.[key]; } catch { return undefined; } };
  const path = opt("path"), nodeId = opt("nodeId"), edgeIndex = opt("edgeIndex");
  return {
    origin: "engram",
    severity: "error",
    code: safeCode,
    nativeCode: safeCode,
    subjectRef: safeSubject,
    message: safeMessage,
    ...(typeof path === "string" ? { path } : {}),
    ...(typeof nodeId === "string" ? { nodeId } : {}),
    ...(typeof edgeIndex === "number" ? { edgeIndex } : {}),
  };
}

/** Resolve the shipped reference-standard@1 profile YAML path; never throws. */
export function resolveRefstdProfilePath(repoRoot?: string): string {
  try {
    if (typeof repoRoot === "string" && repoRoot.length > 0) return join(resolve(repoRoot), REFSTD_PROFILE_YAML_PATH);
    const here = dirname(fileURLToPath(import.meta.url));
    const candidates = [resolve(here, "../../", REFSTD_PROFILE_YAML_PATH), resolve(here, "../", REFSTD_PROFILE_YAML_PATH), join(process.cwd(), REFSTD_PROFILE_YAML_PATH)];
    return candidates.find((p) => existsSync(p)) ?? candidates[0]!;
  } catch {
    return REFSTD_PROFILE_YAML_PATH;
  }
}

const sameSet = (actual: ReadonlySet<string>, expected: readonly string[]): boolean =>
  actual.size === new Set(expected).size && expected.every((item) => actual.has(item));

function isVisibleRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) &&
    Reflect.ownKeys(value).every((key) => typeof key === "string" && Object.prototype.propertyIsEnumerable.call(value, key));
}

/** Snapshot dense, own string entries without calling array methods supplied by the profile. */
function readProjection(value: unknown): Set<string> | undefined {
  if (!Array.isArray(value)) return undefined;
  const length: unknown = value.length;
  const keys = Reflect.ownKeys(value);
  if (typeof length !== "number" || !Number.isInteger(length) || length < 0 || length >= keys.length) return undefined;
  const endpoints = new Set<string>();
  let count = 0;
  for (const key of keys) {
    if (key === "length") continue;
    if (typeof key !== "string" || !Object.prototype.propertyIsEnumerable.call(value, key)) return undefined;
    const index = Number(key);
    if (!Number.isInteger(index) || index < 0 || index >= length || String(index) !== key) continue;
    const endpoint: unknown = value[index];
    if (typeof endpoint !== "string") return undefined;
    endpoints.add(endpoint);
    count++;
  }
  return count === length ? endpoints : undefined;
}

const failInput = (reason: string): { readonly ok: false; readonly code: "refstd-input-invalid"; readonly reason: string } => ({ ok: false, code: "refstd-input-invalid", reason });
const failPair = (reason: string): RelationAdmission => ({ allowed: false, code: "refstd-input-invalid", reason });

/** Verify a normalized profile matches R1's REFSTD_RULES_DESCRIPTOR; never throws. Profiles encode endpoint projections only, so exact pairs are enforced through R1 below. */
export function verifyRefstdProfileMatchesRules(profile: NormalizedOntologyProfile): RefstdMatchResult {
  try {
    if (!isVisibleRecord(profile)) return failInput("Profile must be an object without hidden extras.");
    const id = profile.id; const version = profile.version;
    if (typeof id !== "string" || typeof version !== "string") return failInput("Profile id and version must be strings.");
    const profileRef = `${id}@${version}`;
    if (profileRef !== REFSTD_RULES_DESCRIPTOR.profile) return failInput(`Expected profile "${REFSTD_RULES_DESCRIPTOR.profile}", got "${profileRef}".`);
    const nodeTypes = profile.node_types; const relationTypes = profile.relation_types;
    if (!isVisibleRecord(nodeTypes) || !isVisibleRecord(relationTypes)) return failInput("Profile inventories must be objects without hidden extras.");
    const expectedNodes = Object.values(REFSTD_RULES_DESCRIPTOR.layerKinds).flat();
    if (!sameSet(new Set(Object.keys(nodeTypes)), expectedNodes)) return failInput("Profile node_types do not match R1 layerKinds.");
    const matrix = REFSTD_RULES_DESCRIPTOR.relationMatrix as Record<string, readonly (readonly [string, string])[]>;
    if (!sameSet(new Set(Object.keys(relationTypes)), Object.keys(matrix))) return failInput("Profile relation_types do not match R1 relationMatrix.");
    for (const [rel, pairs] of Object.entries(matrix)) {
      const mismatch = `Relation "${rel}" endpoints do not match R1 relationMatrix.`;
      const spec = Object.hasOwn(relationTypes, rel) ? relationTypes[rel] : undefined;
      if (!isVisibleRecord(spec)) return failInput(mismatch);
      const sources = readProjection(spec.source_types);
      const targets = readProjection(spec.target_types);
      if (!sources || !targets || !sameSet(sources, pairs.map(([source]) => source)) ||
        !sameSet(targets, pairs.map(([, target]) => target))) return failInput(mismatch);
    }
    return { ok: true };
  } catch {
    return failInput("Profile verification failed.");
  }
}

/** Check one (relation, source, target) triple against a profile's projections and R1's exact pairs; never throws. */
export function checkRefstdProfilePair(profile: NormalizedOntologyProfile, relationType: string, sourceType: string, targetType: string): RelationAdmission {
  try {
    if (typeof relationType !== "string" || typeof sourceType !== "string" || typeof targetType !== "string") return failPair("Relation type and endpoints must be strings.");
    if (!isVisibleRecord(profile)) return failPair("Profile must be an object without hidden extras.");
    const relationTypes = profile.relation_types;
    if (!isVisibleRecord(relationTypes)) return failPair("Profile relation_types must be an object without hidden extras.");
    if (!Object.hasOwn(relationTypes, relationType)) return failPair(`Unknown relation type "${relationType}" in profile.`);
    const spec = relationTypes[relationType];
    if (!isVisibleRecord(spec)) return failPair(`Relation "${relationType}" spec must be an object without hidden extras.`);
    const verdict = checkRelationAllowed(relationType, sourceType, targetType);
    if (!verdict.allowed) return { ...verdict };
    const sources = readProjection(spec.source_types);
    const targets = readProjection(spec.target_types);
    if (!sources || !targets) return failPair(`Relation "${relationType}" endpoint projections must be dense string arrays without hidden extras.`);
    if (!sources.has(sourceType) || !targets.has(targetType)) return { allowed: false, code: "refstd-relation-layer-disallowed", reason: `Profile relation "${relationType}" does not permit "${sourceType}" -> "${targetType}".` };
    return { allowed: true };
  } catch {
    return failPair("Profile pair check failed.");
  }
}

/** Load, validate, normalize, and rule-match the reference-standard@1 profile YAML; never throws. */
export function loadRefstdProfile(profilePath?: string): RefstdProfileLoadResult {
  try {
    if (profilePath !== undefined && typeof profilePath !== "string") return failInput("Profile path must be a string.");
    const targetPath = profilePath === undefined ? resolveRefstdProfilePath() : resolve(profilePath);
    if (!existsSync(targetPath)) return failInput(`Profile YAML not found at "${targetPath}".`);
    const parsed = parseOntologyProfile(readFileSync(targetPath, "utf8"), targetPath);
    const errors = validateOntologyProfile(parsed);
    if (errors.length > 0) return failInput(`Profile validation failed: ${errors.join("; ")}`);
    const profile = normalizeOntologyProfile(parsed, targetPath);
    const matched = verifyRefstdProfileMatchesRules(profile);
    return matched.ok ? { ok: true, profile } : matched;
  } catch (err) {
    try {
      const message: unknown = err instanceof Error ? err.message : undefined;
      if (typeof message === "string") return failInput(message);
    } catch {
      // A thrown value can itself have throwing accessors.
    }
    return failInput("Failed to load profile YAML.");
  }
}
