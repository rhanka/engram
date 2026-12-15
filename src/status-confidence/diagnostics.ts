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
  | "SC_ANN_MALFORMED";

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
