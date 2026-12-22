import type {
  MetamodelDiagnosticCode,
  MetamodelDiagnosticSeverity,
} from "../../metamodel/diagnostics.js";
import type { AnyLineageId } from "./contracts.js";

/**
 * Closed, machine-stable diagnostic extension codes for third-party lineage
 * registration (§9). Disjoint from `METAMODEL_DIAGNOSTIC_CODES`.
 */
export const THIRD_PARTY_DIAGNOSTIC_CODES = Object.freeze([
  "MM_TP_LINEAGE_INVALID_SYNTAX",
  "MM_TP_LINEAGE_RESERVED_NAME",
  "MM_TP_LINEAGE_COLLISION_BUILTIN",
  "MM_TP_PUBLISHER_NOT_CHARTERED",
  "MM_TP_PUBLISHER_SUSPENDED",
  "MM_TP_PUBLISHER_REVOKED",
  "MM_TP_PUBLISHER_SCOPE_VIOLATION",
  "MM_TP_PROVENANCE_REPO_MISMATCH",
  "MM_TP_PROVENANCE_COMMIT_NOT_PINNED",
  "MM_TP_TAG_MISMATCH",
  "MM_TP_CROSS_EMISSION_FORBIDDEN",
  "MM_TP_PIN_TARGET_REVOKED",
  "MM_TP_PIN_TARGET_DEPRECATED",
  "MM_TP_CORE_DEPENDENCY_INVERSION",
  "MM_TP_IMPORT_ALIAS_SHADOW",
  "MM_TP_BRIDGE_REQUIRES_TWO_LINEAGES",
  "MM_TP_BRIDGE_DECLARES_NODE_TYPES",
  "MM_TP_BRIDGE_COREVIEW_MISSING",
  "MM_TP_LICENCE_NOT_ALLOWED",
  "MM_TP_COVERAGE_MISSING",
  "MM_TP_VERSION_RETIRED",
  "MM_TP_CATALOG_CURSOR_INVALID",
  "MM_TP_CATALOG_LIMIT_EXCEEDED",
] as const);

/** Stable third-party lineage diagnostic code identifier. */
export type ThirdPartyDiagnosticCode = (typeof THIRD_PARTY_DIAGNOSTIC_CODES)[number];

/** Severity level matching metamodel diagnostics (`"error"` or `"warning"`). */
export type ThirdPartyDiagnosticSeverity = MetamodelDiagnosticSeverity;

/** Default severity assigned to each `THIRD_PARTY_DIAGNOSTIC_CODES` entry (§9). */
export const THIRD_PARTY_DIAGNOSTIC_SEVERITY: Readonly<
  Record<ThirdPartyDiagnosticCode, ThirdPartyDiagnosticSeverity>
> = Object.freeze({
  MM_TP_LINEAGE_INVALID_SYNTAX: "error",
  MM_TP_LINEAGE_RESERVED_NAME: "error",
  MM_TP_LINEAGE_COLLISION_BUILTIN: "error",
  MM_TP_PUBLISHER_NOT_CHARTERED: "error",
  MM_TP_PUBLISHER_SUSPENDED: "error",
  MM_TP_PUBLISHER_REVOKED: "error",
  MM_TP_PUBLISHER_SCOPE_VIOLATION: "error",
  MM_TP_PROVENANCE_REPO_MISMATCH: "error",
  MM_TP_PROVENANCE_COMMIT_NOT_PINNED: "error",
  MM_TP_TAG_MISMATCH: "error",
  MM_TP_CROSS_EMISSION_FORBIDDEN: "error",
  MM_TP_PIN_TARGET_REVOKED: "error",
  MM_TP_PIN_TARGET_DEPRECATED: "warning",
  MM_TP_CORE_DEPENDENCY_INVERSION: "error",
  MM_TP_IMPORT_ALIAS_SHADOW: "error",
  MM_TP_BRIDGE_REQUIRES_TWO_LINEAGES: "error",
  MM_TP_BRIDGE_DECLARES_NODE_TYPES: "error",
  MM_TP_BRIDGE_COREVIEW_MISSING: "error",
  MM_TP_LICENCE_NOT_ALLOWED: "error",
  MM_TP_COVERAGE_MISSING: "error",
  MM_TP_VERSION_RETIRED: "error",
  MM_TP_CATALOG_CURSOR_INVALID: "error",
  MM_TP_CATALOG_LIMIT_EXCEEDED: "error",
});

/** Structured diagnostic carrying either a third-party or reused metamodel code. */
export interface ThirdPartyDiagnostic {
  readonly code: ThirdPartyDiagnosticCode | MetamodelDiagnosticCode;
  readonly severity: ThirdPartyDiagnosticSeverity;
  readonly path: string;
  readonly lineage: AnyLineageId | null;
  readonly subject: string;
  readonly message: string;
}

const THIRD_PARTY_CODE_SET: ReadonlySet<string> = new Set(THIRD_PARTY_DIAGNOSTIC_CODES);

/** Returns true when `value` is a recognized `ThirdPartyDiagnosticCode`. */
export function isThirdPartyDiagnosticCode(value: unknown): value is ThirdPartyDiagnosticCode {
  return typeof value === "string" && THIRD_PARTY_CODE_SET.has(value);
}

/** Creates an immutable `ThirdPartyDiagnostic` entry. */
export function createThirdPartyDiagnostic(input: ThirdPartyDiagnostic): ThirdPartyDiagnostic {
  return Object.freeze({
    code: input.code,
    severity: input.severity,
    path: input.path,
    lineage: input.lineage,
    subject: input.subject,
    message: input.message,
  });
}
