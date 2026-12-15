// Lot SC1: the closed diagnostic vocabulary of the status/confidence plan and its §0 `Result` union.

/** Every code the status/confidence lots may emit. Each lot adds its own codes to this closed union. */
export type ScDiagCode =
  | "SC_VOCAB_FORMAT"
  | "SC_VOCAB_UNKNOWN_AXIS"
  | "SC_VOCAB_UNKNOWN_CODE"
  | "SC_VOCAB_BASIS_MISMATCH"
  | "SC_VOCAB_DUPLICATE_KEY"
  | "SC_VOCAB_MALFORMED"
  | "SC_ANN_FORMAT"
  | "SC_ANN_UNKNOWN_CODE"
  | "SC_ANN_DUPLICATE_AXIS"
  | "SC_ANN_DUPLICATE_RECORD"
  | "SC_ANN_DUPLICATE_KEY"
  | "SC_ANN_NON_JCS_CONTEXT"
  | "SC_ANN_BAD_REVISION"
  | "SC_ANN_BAD_SUBJECT_KEY"
  | "SC_ANN_MALFORMED"
  | "SC_LINK_REL_UNKNOWN"
  | "SC_LINK_SCHEME"
  | "SC_LINK_HOST"
  | "SC_LINK_USERINFO"
  | "SC_LINK_TOKEN_QUERY"
  | "SC_LINK_SOURCE_MISSING"
  | "SC_LINK_SOURCE_ID_REQUIRED"
  | "SC_LINK_CITATION_ID_FORBIDDEN"
  | "SC_LINK_ID_MISMATCH"
  | "SC_LINK_MALFORMED"
  | "SC_LINK_DUPLICATE_KEY"
  | "SC_RES_DUPLICATE_EDGE"
  | "SC_RES_MULTI_PARENT"
  | "SC_RES_CYCLE"
  | "SC_RES_DUPLICATE_RECORD"
  | "SC_RES_COVERAGE_MISMATCH"
  | "SC_RES_MALFORMED"
  | "SC_LEGACY_UNMAPPED"
  | "SC_LEGACY_DUPLICATE_KEY"
  | "SC_LEGACY_MALFORMED"
  | "SC_REALITY_INSUFFICIENT_ONLY"
  | "SC_REALITY_CONFLICT"
  | "SC_REALITY_CONTRARY"
  | "SC_REALITY_INCOMPATIBLE"
  | "SC_REALITY_MALFORMED"
  | "SC_FORMULA_UNPINNED"
  | "SC_FORMULA_PIN_MISMATCH"
  | "SC_FORMULA_COMPONENT_MISMATCH"
  | "SC_FORMULA_WEIGHT_MISSING"
  | "SC_FORMULA_UNKNOWN_CODE"
  | "SC_FORMULA_NUMERIC_DOMAIN"
  | "SC_FORMULA_INVALID_RESULT"
  | "SC_FORMULA_DUPLICATE_KEY"
  | "SC_FORMULA_MALFORMED"
  | "SC_CSV_HEADER"
  | "SC_CSV_DUPLICATE_KEY"
  | "SC_CSV_ROW"
  | "SC_CSV_CTX_MISMATCH"
  | "SC_CSV_ID_MISMATCH"
  | "SC_CSV_MALFORMED";

/** One refusal: a closed code, the path it was found at, and a generic detail (never tenant data). */
export interface ScDiagnostic {
  readonly code: ScDiagCode;
  readonly path: string;
  readonly detail: string;
}

/** §0: every boundary returns this union; a refusal carries its diagnostics, a success its value. */
export type Result<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly diagnostics: readonly ScDiagnostic[] };

function diagnostic(code: ScDiagCode, path: string, detail: string): ScDiagnostic {
  return Object.freeze({ code, path, detail });
}

export function ok<T>(value: T): Result<T> {
  return Object.freeze({ ok: true, value });
}

export function refuse<T>(...diagnostics: readonly ScDiagnostic[]): Result<T> {
  return Object.freeze({ ok: false, diagnostics: Object.freeze([...diagnostics]) });
}

export function refusal<T>(code: ScDiagCode, path: string, detail: string): Result<T> {
  return refuse<T>(diagnostic(code, path, detail));
}
