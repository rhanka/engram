// engram.codec-port/0.1 — the closed results the gate reads from a codec (P8).
// A codec is foreign code, so every result it returns is validated field by
// field against the port contract before the gate consumes or publishes it
// (REVIEW-P8-r2 B1, M1): a discriminated union is closed by its status, a
// change list and its changes are dense arrays of fully validated records,
// diagnostics are dense records whose kind and code are a closed pair from
// the `codes.ts` inventory, and no record carries a key its shape does not
// name. Anything else is a closed malformed verdict, never a thrown
// exception. An exception stays distinct from a returned status, because
// only a genuine `unverified` read is tamper detection.
import type { Change, ChangeList, ImportStatus } from "./port-change.js";
import type { BaselineBytes, CodecDiagnostic, Diags, HostFile } from "./port.js";
import { APPROXIMATION_KINDS, FIT_CLASSES, PIVOT_CLASSES } from "./port.js";
import { CHANGE_LIST_FORMAT, CODEC_DIAGNOSTICS } from "./codes.js";
import { isRecord, invalid, missing } from "./check-internal.js";

/** A value the gate may consume, or the closed diagnostics that forbid it. */
export type Checked<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly diagnostics: Diags };

/** What the gate needs from an export: the bytes of the file it wrote. */
export type ExportCheck = { readonly ok: true; readonly bytes: Uint8Array } | { readonly ok: false; readonly diagnostics: Diags };

/** A read's closed status, with a list and baselines only when it verified. */
export interface ReadFacts {
  readonly status: ImportStatus; readonly changes: readonly Change[] | null;
  readonly baselines: readonly BaselineBytes[] | null; readonly diagnostics: Diags;
}

/** A read attempt: its result, a malformed result, or an exception. */
export type Attempt =
  { readonly kind: "status"; readonly facts: ReadFacts } | { readonly kind: "malformed"; readonly diagnostics: Diags } | { readonly kind: "threw" };

const EXPORT_STATUSES: readonly string[] = ["ok", "refused"]; const IMPORT_STATUSES: readonly string[] = ["clean", "changed", "unverified", "refused"];
const unclosed = (path: string, message: string): Diags => [invalid(path, message)]; const str = (v: unknown): v is string => typeof v === "string";
const strOrNull = (v: unknown): boolean => v === null || str(v); const numOk = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const keysExact = (v: Record<string, unknown>, fields: readonly string[]): boolean => Object.keys(v).length === fields.length && fields.every((one) => Object.hasOwn(v, one));
const keysWithin = (v: Record<string, unknown>, fields: readonly string[]): boolean => Object.keys(v).every((one) => fields.includes(one));
/** Dense: every index present (`every` alone skips holes) and no extra key. */
const dense = (v: unknown): v is readonly unknown[] =>
  Array.isArray(v) && Object.keys(v).length === v.length && [...v.keys()].every((index) => Object.hasOwn(v, String(index)));

const DIAG_FIELDS = ["kind", "code", "message", "path", "key"] as const; const DIAG_KIND = new Map<string, string>(CODEC_DIAGNOSTICS.map((entry) => [entry.code, entry.kind]));
const diagOk = (v: unknown): v is CodecDiagnostic => isRecord(v) && keysWithin(v, DIAG_FIELDS) && str(v.kind) && str(v.code) && str(v.message)
  && DIAG_KIND.get(v.code) === v.kind && (v.path === undefined || str(v.path)) && (v.key === undefined || str(v.key));
const diagsOk = (v: unknown): v is Diags => dense(v) && v.every(diagOk);
const placementOk = (v: unknown): boolean => isRecord(v) && (keysExact(v, ["box"]) ? dense(v.box) && v.box.length === 4 && v.box.every(numOk)
  : keysExact(v, ["waypoints"]) && dense(v.waypoints) && v.waypoints.every((one) => dense(one) && one.length === 2 && one.every(numOk)));
const BASELINE_FIELDS = ["sectionId", "viewId", "documentDigest", "projectionDigest", "semanticDigest", "viewDigest", "semantic", "view"] as const;
const baselineOk = (v: unknown): v is BaselineBytes => isRecord(v) && keysExact(v, BASELINE_FIELDS) && BASELINE_FIELDS.every((one) => str(v[one]));

/** One change record, closed by its kind: exactly that kind's fields, typed. */
function changeOk(v: unknown): v is Change {
  if (!isRecord(v) || !str(v.kind) || !str(v.sectionId) || !str(v.key)) return false;
  const at = ["sectionId", "key", "kind"] as const;
  switch (v.kind) {
    case "renamed": return keysExact(v, [...at, "ref", "field", "before", "after"]) && str(v.ref) && (v.field === "name" || v.field === "label") && str(v.before) && str(v.after);
    case "moved": return keysExact(v, [...at, "ref", "before", "after"]) && str(v.ref) && placementOk(v.before) && placementOk(v.after);
    case "reparented": return keysExact(v, [...at, "ref", "before", "after"]) && str(v.ref) && strOrNull(v.before) && strOrNull(v.after);
    case "reconnected": return keysExact(v, [...at, "ref", "role", "before", "after"]) && str(v.ref) && str(v.role) && strOrNull(v.before) && str(v.after);
    case "detached": return keysExact(v, [...at, "ref", "role", "before"]) && str(v.ref) && str(v.role) && str(v.before);
    case "restyled": case "deleted": return keysExact(v, [...at, "ref"]) && str(v.ref);
    case "duplicate": return keysExact(v, [...at, "ref", "of", "foreignId"]) && str(v.ref) && str(v.of) && str(v.foreignId);
    case "added": return keysExact(v, [...at, "text", "parent"]) && str(v.text) && strOrNull(v.parent);
    case "unsupported": return keysExact(v, [...at, "reason"]) && str(v.reason);
    default: return false;
  }
}

const changeListOk = (v: unknown): v is ChangeList => isRecord(v) && keysExact(v, ["format", "codec", "baselines", "changes"]) && v.format === CHANGE_LIST_FORMAT && str(v.codec)
  && dense(v.baselines) && v.baselines.every(baselineOk) && dense(v.changes) && v.changes.every(changeOk);
const fileOk = (v: unknown): v is HostFile => isRecord(v) && keysExact(v, ["name", "mediaType", "bytes"]) && str(v.name) && str(v.mediaType) && v.bytes instanceof Uint8Array;
const stateOk = (v: unknown): boolean => isRecord(v) && keysExact(v, ["codec", "version", "payload", "digest"])
  && str(v.codec) && str(v.version) && str(v.payload) && str(v.digest);
const dispositionOk = (v: unknown): boolean => isRecord(v) && keysExact(v, ["sectionId", "key", "approximations", "state"]) && str(v.sectionId) && str(v.key)
  && dense(v.approximations) && v.approximations.every((one) => (APPROXIMATION_KINDS as readonly unknown[]).includes(one)) && (v.state === "planned" || v.state === "verified" || v.state === "missing");
const reportOk = (v: unknown): boolean => isRecord(v) && keysExact(v, ["formalPivot", "fit", "dispositions"]) && (PIVOT_CLASSES as readonly unknown[]).includes(v.formalPivot)
  && (FIT_CLASSES as readonly unknown[]).includes(v.fit) && dense(v.dispositions) && v.dispositions.every(dispositionOk);

/** `exportFiles`: a closed status, closed diagnostics when refused, one file. */
export function checkedExport(value: unknown): ExportCheck {
  if (!isRecord(value)) return { ok: false, diagnostics: unclosed("", "the export returned no closed result") };
  if (typeof value.status !== "string" || !EXPORT_STATUSES.includes(value.status)) return { ok: false, diagnostics: unclosed("", "the export returned an unknown status") };
  if (value.status === "refused") return keysExact(value, ["status", "diagnostics"]) && diagsOk(value.diagnostics) && value.diagnostics.length > 0
    ? { ok: false, diagnostics: value.diagnostics } : { ok: false, diagnostics: unclosed("diagnostics", "the export returned no closed diagnostics") };
  if (!keysExact(value, ["status", "files", "state", "report"]) || !stateOk(value.state) || !reportOk(value.report)) return { ok: false, diagnostics: unclosed("", "the export returned no closed result") };
  if (!dense(value.files) || !value.files.every(fileOk)) return { ok: false, diagnostics: unclosed("files", "the export wrote no closed file") };
  if (value.files.length === 0) return { ok: false, diagnostics: [missing("files", "the export wrote no file")] };
  return { ok: true, bytes: value.files[0]!.bytes };
}

/** `importFile`: a closed status, closed diagnostics, and a list when verified. */
export function checkedRead(value: unknown): Checked<ReadFacts> {
  if (!isRecord(value)) return { ok: false, diagnostics: unclosed("", "the import returned no closed result") };
  if (typeof value.status !== "string" || !IMPORT_STATUSES.includes(value.status)) return { ok: false, diagnostics: unclosed("", "the import returned an unknown status") };
  if (!diagsOk(value.diagnostics)) return { ok: false, diagnostics: unclosed("diagnostics", "the import returned no closed diagnostics") };
  if (!keysExact(value, ["status", "changeList", "diagnostics"])) return { ok: false, diagnostics: unclosed("", "the import returned no closed result") };
  if (value.status === "unverified" || value.status === "refused") return value.changeList === null
    ? { ok: true, value: { status: value.status as ImportStatus, changes: null, baselines: null, diagnostics: value.diagnostics } }
    : { ok: false, diagnostics: unclosed("changeList", "an unverified or refused read carries no change list") };
  if (!changeListOk(value.changeList)) return { ok: false, diagnostics: unclosed("changeList", "a verified read returned no closed change list") };
  return { ok: true, value: { status: value.status as ImportStatus, changes: value.changeList.changes, baselines: value.changeList.baselines, diagnostics: value.diagnostics } };
}

/** Runs a codec's read, keeping an exception distinct from a returned status. */
export function attempt(call: () => unknown): Attempt {
  try { const checked = checkedRead(call()); return checked.ok ? { kind: "status", facts: checked.value } : { kind: "malformed", diagnostics: checked.diagnostics }; } catch { return { kind: "threw" }; }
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
