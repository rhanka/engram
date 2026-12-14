// engram.codec-port/0.1 — the closed results the gate reads from a codec (P8).
// A codec is foreign code, so every structure and status discriminant it returns
// is checked here before the gate consumes it: an export that answers `null`,
// `undefined`, an unknown status, a refusal with no diagnostics or no file of
// bytes, and an import that answers a status outside the closed four, no closed
// diagnostics, or a list that is not a list of changes and baselines, are closed
// failures, never a thrown exception (REVIEW-P8-fixr1 B1). An exception is kept
// distinct from a returned status here, because only a genuine `unverified` read
// is tamper detection (M1).
import type { Change, ImportStatus } from "./port-change.js";
import type { BaselineBytes, CodecDiagnostic, Diags } from "./port.js";
import { isRecord, invalid, missing } from "./check-internal.js";

/** A value the gate may consume, or the closed diagnostics that forbid it. */
export type Checked<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly diagnostics: Diags };

/** What the gate needs from an export: the bytes of the file it wrote. */
export type ExportCheck = { readonly ok: true; readonly bytes: Uint8Array } | { readonly ok: false; readonly diagnostics: Diags };

/** A read's closed status, with a list and baselines only when it verified. */
export interface ReadFacts {
  readonly status: ImportStatus;
  readonly changes: readonly Change[] | null;
  readonly baselines: readonly BaselineBytes[] | null;
  readonly diagnostics: Diags;
}

/** A read attempt: its result, a malformed result, or an exception. */
export type Attempt =
  | { readonly kind: "status"; readonly facts: ReadFacts }
  | { readonly kind: "malformed"; readonly diagnostics: Diags }
  | { readonly kind: "threw" };

const EXPORT_STATUSES: readonly string[] = ["ok", "refused"];
const IMPORT_STATUSES: readonly string[] = ["clean", "changed", "unverified", "refused"];

const unclosed = (path: string, message: string): Diags => [invalid(path, message)];

/** The codec's own diagnostics, or null when the value is not a diagnostic list. */
function diagnosticsOf(value: unknown): Diags | null {
  const closed = (entry: unknown): entry is CodecDiagnostic =>
    isRecord(entry) && typeof entry.kind === "string" && typeof entry.code === "string" && typeof entry.message === "string";
  return Array.isArray(value) && value.every(closed) ? value : null;
}

/** `exportFiles`: a closed status, closed diagnostics when refused, one file. */
export function checkedExport(value: unknown): ExportCheck {
  if (!isRecord(value)) return { ok: false, diagnostics: unclosed("", "the export returned no closed result") };
  if (typeof value.status !== "string" || !EXPORT_STATUSES.includes(value.status)) {
    return { ok: false, diagnostics: unclosed("", "the export returned an unknown status") };
  }
  if (value.status === "refused") {
    const own = diagnosticsOf(value.diagnostics);
    return { ok: false, diagnostics: own ?? unclosed("diagnostics", "the export returned no closed diagnostics") };
  }
  if (!Array.isArray(value.files) || value.files.length === 0) return { ok: false, diagnostics: [missing("files", "the export wrote no file")] };
  const first: unknown = value.files[0];
  const bytes = isRecord(first) ? first.bytes : undefined;
  return bytes instanceof Uint8Array ? { ok: true, bytes } : { ok: false, diagnostics: unclosed("files", "the export wrote no closed file") };
}

/** `importFile`: a closed status, closed diagnostics, and a list when verified. */
export function checkedRead(value: unknown): Checked<ReadFacts> {
  if (!isRecord(value)) return { ok: false, diagnostics: unclosed("", "the import returned no closed result") };
  const status: unknown = value.status;
  if (typeof status !== "string" || !IMPORT_STATUSES.includes(status)) {
    return { ok: false, diagnostics: unclosed("", "the import returned an unknown status") };
  }
  const own = diagnosticsOf(value.diagnostics);
  if (own === null) return { ok: false, diagnostics: unclosed("diagnostics", "the import returned no closed diagnostics") };
  if (status === "unverified" || status === "refused") return { ok: true, value: { status, changes: null, baselines: null, diagnostics: own } };
  const list: unknown = value.changeList;
  if (!isRecord(list) || !Array.isArray(list.changes) || !Array.isArray(list.baselines)) {
    return { ok: false, diagnostics: [...own, invalid("changeList", "a verified read returned no closed change list")] };
  }
  const facts: ReadFacts = { status: status as ImportStatus, changes: list.changes as readonly Change[], baselines: list.baselines as readonly BaselineBytes[], diagnostics: own };
  return { ok: true, value: facts };
}

/** Runs a codec's read, keeping an exception distinct from a returned status. */
export function attempt(call: () => unknown): Attempt {
  let checked: Checked<ReadFacts>;
  try { checked = checkedRead(call()); } catch { return { kind: "threw" }; }
  return checked.ok ? { kind: "status", facts: checked.value } : { kind: "malformed", diagnostics: checked.diagnostics };
}

/** Runs a codec's write the same way: a throw is a closed failure naming it. */
export function exported(call: () => unknown): ExportCheck {
  try { return checkedExport(call()); } catch { return { ok: false, diagnostics: unclosed("", "the export threw") }; }
}

export const mismatch = (path: string, message: string): CodecDiagnostic => ({ kind: "unverified", code: "codec-carrier-mismatch", path, message });
const forbidden = (path: string, message: string): CodecDiagnostic => ({ kind: "refused", code: "codec-read-forbidden", path, message });

/** What a failed read brings: an exception is named an exception (M1). */
export function failure(outcome: Attempt): Diags {
  if (outcome.kind === "status") return outcome.facts.diagnostics.length > 0 ? outcome.facts.diagnostics : [mismatch("", "the read did not verify")];
  return outcome.kind === "malformed" ? outcome.diagnostics : [invalid("", "the import threw")];
}

/** A tampered copy: null only when the read genuinely reported it `unverified`. */
export function detection(path: string, outcome: Attempt): CodecDiagnostic | null {
  if (outcome.kind === "threw") return invalid(path, "the import threw on a tampered copy, which is not detection");
  if (outcome.kind === "malformed") return invalid(path, "the import returned no closed result on a tampered copy");
  if (outcome.facts.status === "unverified") return null;
  return outcome.facts.status === "refused"
    ? forbidden(path, "the import refused a tampered copy instead of reporting it unverified")
    : mismatch(path, "a tampered file matched silently");
}
