// engram.codec-port/0.1 — the closed results the gate reads from a codec (P8).
// A codec is foreign code, so every result it returns is validated field by
// field against the port contract before the gate consumes or publishes it
// (REVIEW-P8-r2 B1, M1; REVIEW-P8-r3 B1, M1, detached MAJOR): each record and
// array is read once, through its own-property descriptors, into a fresh
// snapshot — a symbol key, a hidden (non-enumerable) key, an extra key or an
// accessor descriptor closes the result, and no array method of the codec's
// array is ever called. The gate consumes and publishes only the snapshot
// copies, and exported bytes are copied here, inside the guarded boundary,
// so a detached buffer closes the export instead of throwing in the gate.
// An exception stays distinct from a returned status, because only a genuine
// `unverified` read is tamper detection.
import type { Change, ChangeList, ImportStatus, Placement } from "./port-change.js"; import type { BaselineBytes, CodecDiagnostic, Diags } from "./port.js";
import { APPROXIMATION_KINDS, FIT_CLASSES, PIVOT_CLASSES } from "./port.js";
import { CHANGE_LIST_FORMAT, CODEC_DIAGNOSTICS } from "./codes.js";
import { invalid, missing } from "./check-internal.js";

/** A value the gate may consume, or the closed diagnostics that forbid it. */
export type Checked<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly diagnostics: Diags };
/** What the gate needs from an export: the bytes of the file it wrote. */
export type ExportCheck = { readonly ok: true; readonly bytes: Uint8Array } | { readonly ok: false; readonly diagnostics: Diags };
/** A read's closed status, with a list and baselines only when it verified. */
export interface ReadFacts { readonly status: ImportStatus; readonly changes: readonly Change[] | null;
  readonly baselines: readonly BaselineBytes[] | null; readonly diagnostics: Diags; }
/** A read attempt: its result, a malformed result, or an exception. */
export type Attempt = { readonly kind: "status"; readonly facts: ReadFacts } | { readonly kind: "malformed"; readonly diagnostics: Diags } | { readonly kind: "threw" };

const { getOwnPropertyDescriptor: descOf, getOwnPropertyNames: ownNames, getOwnPropertySymbols: ownSymbols } = Object;
const isArray = Array.isArray; const hasOwn = Object.hasOwn; const objectKeys = Object.keys; const finite = Number.isFinite;
const oneOf = (allowed: readonly string[], value: unknown): boolean => { for (let i = 0; i < allowed.length; i += 1) if (allowed[i] === value) return true; return false; };
const all = (values: readonly unknown[], ok: (value: unknown) => boolean): boolean => { for (let i = 0; i < values.length; i += 1) if (!ok(values[i])) return false; return true; };
const copies = <T>(items: readonly unknown[], copy: (item: unknown) => T | null): T[] | null => { const out: T[] = []; for (let i = 0; i < items.length; i += 1) { const one = copy(items[i]); if (one === null) return null; out.push(one); } return out; };

/** Every own key a plain data property, read once; symbols, hidden keys and accessors close it. */
export function snapshotObject(value: unknown): Record<string, unknown> | null { if (typeof value !== "object" || value === null || isArray(value) || ownSymbols(value).length > 0) return null; const names = ownNames(value); const out: Record<string, unknown> = {};
  for (let i = 0; i < names.length; i += 1) { const name = names[i]!; const descriptor = descOf(value, name); if (descriptor === undefined || !("value" in descriptor) || !descriptor.enumerable) return null; out[name] = descriptor.value; }
  return out; }

/** A snapshot whose keys are exactly `fields` plus any of `optional`, each read once. */
export function snapshotRecord(value: unknown, fields: readonly string[], optional: readonly string[] = []): Record<string, unknown> | null { const out = snapshotObject(value); if (out === null) return null; const names = objectKeys(out); if (names.length < fields.length || names.length > fields.length + optional.length) return null;
  for (let i = 0; i < names.length; i += 1) if (!oneOf(fields, names[i]!) && !oneOf(optional, names[i]!)) return null;
  for (let i = 0; i < fields.length; i += 1) if (!hasOwn(out, fields[i]!)) return null; return out; }

/** A dense snapshot array: indices `0` to `length - 1` only, each a data property read once. */
export function snapshotArray(value: unknown): unknown[] | null { if (!isArray(value) || ownSymbols(value).length > 0) return null; const lengthDesc = descOf(value, "length"); if (lengthDesc === undefined || !("value" in lengthDesc) || typeof lengthDesc.value !== "number") return null;
  const length = lengthDesc.value; if (ownNames(value).length !== length + 1) return null; const out: unknown[] = []; for (let i = 0; i < length; i += 1) { const descriptor = descOf(value, String(i)); if (descriptor === undefined || !("value" in descriptor) || !descriptor.enumerable) return null; out.push(descriptor.value); }
  return out; }

const EXPORT_STATUSES = new Set(["ok", "refused"]); const IMPORT_STATUSES = new Set(["clean", "changed", "unverified", "refused"]);
const unclosed = (path: string, message: string): Diags => [invalid(path, message)]; const str = (v: unknown): v is string => typeof v === "string";
const strOrNull = (v: unknown): boolean => v === null || str(v); const numOk = (v: unknown): v is number => typeof v === "number" && finite(v);
const DIAG_KIND = new Map<string, string>(CODEC_DIAGNOSTICS.map((entry) => [entry.code, entry.kind]));

/** One diagnostic as a fresh copy, its kind and code a closed pair (B1). */
function diagCopy(value: unknown): CodecDiagnostic | null { const record = snapshotRecord(value, ["kind", "code", "message"], ["path", "key"]); if (record === null) return null;
  const { kind, code, message, path, key } = record; if (!str(kind) || !str(code) || !str(message) || DIAG_KIND.get(code) !== kind) return null; if ((path !== undefined && !str(path)) || (key !== undefined && !str(key))) return null;
  return { kind, code, message, ...(str(path) ? { path } : {}), ...(str(key) ? { key } : {}) } as unknown as CodecDiagnostic; }

const diagsCopy = (value: unknown): Diags | null => { const items = snapshotArray(value); return items === null ? null : copies(items, diagCopy); }; const BASELINE_FIELDS = ["sectionId", "viewId", "documentDigest", "projectionDigest", "semanticDigest", "viewDigest", "semantic", "view"] as const;
/** One baseline as a fresh copy: exactly the eight closed string fields. */
const baselineCopy = (value: unknown): BaselineBytes | null => { const record = snapshotRecord(value, BASELINE_FIELDS); return record !== null && all(BASELINE_FIELDS, (one) => str(record[one as string])) ? (record as unknown as BaselineBytes) : null; };

/** One placement as a fresh copy: a box of four finite numbers, or waypoints of pairs. */
function placementCopy(value: unknown): Placement | null { const record = snapshotRecord(value, [], ["box", "waypoints"]); if (record === null || hasOwn(record, "box") === hasOwn(record, "waypoints")) return null;
  if (hasOwn(record, "box")) { const box = snapshotArray(record.box); return box !== null && box.length === 4 && all(box, numOk) ? { box: box as unknown as readonly [number, number, number, number] } : null; }
  const points = snapshotArray(record.waypoints); if (points === null) return null; const waypoints: (readonly [number, number])[] = [];
  for (let i = 0; i < points.length; i += 1) { const point = snapshotArray(points[i]); if (point === null || point.length !== 2 || !all(point, numOk)) return null; waypoints.push(point as unknown as readonly [number, number]); }
  return { waypoints }; }

const CHANGE_FIELDS = ["sectionId", "key", "kind"] as const; const CHANGE_OPTIONAL = ["ref", "field", "before", "after", "role", "of", "foreignId", "text", "parent", "reason"] as const;
/** One change record as a fresh copy, closed by its kind: exactly that kind's fields, typed. */
function changeCopy(value: unknown): Change | null { const record = snapshotRecord(value, CHANGE_FIELDS, CHANGE_OPTIONAL); if (record === null) return null;
  const { kind, sectionId, key } = record; if (!str(kind) || !str(sectionId) || !str(key)) return null; const exact = (fields: readonly string[]): boolean => objectKeys(record).length === fields.length && all(fields, (one) => hasOwn(record, one as string));
  switch (kind) {
    case "renamed": return exact([...CHANGE_FIELDS, "ref", "field", "before", "after"]) && str(record.ref) && (record.field === "name" || record.field === "label") && str(record.before) && str(record.after) ? (record as unknown as Change) : null;
    case "moved": { const before = placementCopy(record.before); const after = placementCopy(record.after); return exact([...CHANGE_FIELDS, "ref", "before", "after"]) && str(record.ref) && before !== null && after !== null ? { sectionId, key, kind, ref: record.ref as string, before, after } : null; }
    case "reparented": return exact([...CHANGE_FIELDS, "ref", "before", "after"]) && str(record.ref) && strOrNull(record.before) && strOrNull(record.after) ? (record as unknown as Change) : null;
    case "reconnected": return exact([...CHANGE_FIELDS, "ref", "role", "before", "after"]) && str(record.ref) && str(record.role) && strOrNull(record.before) && str(record.after) ? (record as unknown as Change) : null;
    case "detached": return exact([...CHANGE_FIELDS, "ref", "role", "before"]) && str(record.ref) && str(record.role) && str(record.before) ? (record as unknown as Change) : null;
    case "restyled": case "deleted": return exact([...CHANGE_FIELDS, "ref"]) && str(record.ref) ? (record as unknown as Change) : null;
    case "duplicate": return exact([...CHANGE_FIELDS, "ref", "of", "foreignId"]) && str(record.ref) && str(record.of) && str(record.foreignId) ? (record as unknown as Change) : null;
    case "added": return exact([...CHANGE_FIELDS, "text", "parent"]) && str(record.text) && strOrNull(record.parent) ? (record as unknown as Change) : null;
    case "unsupported": return exact([...CHANGE_FIELDS, "reason"]) && str(record.reason) ? (record as unknown as Change) : null;
    default: return null; } }

/** The change list as a fresh copy: a closed format, baselines and changes copied. */
function changeListCopy(value: unknown): ChangeList | null { const record = snapshotRecord(value, ["format", "codec", "baselines", "changes"]); if (record === null || record.format !== CHANGE_LIST_FORMAT || !str(record.codec)) return null;
  const rawBaselines = snapshotArray(record.baselines); const rawChanges = snapshotArray(record.changes);
  const baselines = rawBaselines === null ? null : copies(rawBaselines, baselineCopy); const changes = rawChanges === null ? null : copies(rawChanges, changeCopy);
  return baselines === null || changes === null ? null : { format: CHANGE_LIST_FORMAT, codec: record.codec as string, baselines, changes }; }

/** One file's bytes, copied inside the guarded boundary: a detached buffer throws here. */
function fileBytesCopy(value: unknown): Uint8Array | null { const record = snapshotRecord(value, ["name", "mediaType", "bytes"]); if (record === null || !str(record.name) || !str(record.mediaType) || !(record.bytes instanceof Uint8Array)) return null;
  return Uint8Array.from(record.bytes as Uint8Array); }

const stateOk = (value: unknown): boolean => { const record = snapshotRecord(value, ["codec", "version", "payload", "digest"]); return record !== null && str(record.codec) && str(record.version) && str(record.payload) && str(record.digest); };

function dispositionOk(value: unknown): boolean { const record = snapshotRecord(value, ["sectionId", "key", "approximations", "state"]); if (record === null || !str(record.sectionId) || !str(record.key)) return false;
  const approximations = snapshotArray(record.approximations); if (approximations === null || !all(approximations, (one) => oneOf(APPROXIMATION_KINDS, one))) return false;
  return record.state === "planned" || record.state === "verified" || record.state === "missing"; }

function reportOk(value: unknown): boolean { const record = snapshotRecord(value, ["formalPivot", "fit", "dispositions"]); if (record === null || !oneOf(PIVOT_CLASSES, record.formalPivot) || !oneOf(FIT_CLASSES, record.fit)) return false;
  const dispositions = snapshotArray(record.dispositions); return dispositions !== null && all(dispositions, dispositionOk); }

/** `exportFiles`: a closed status, closed diagnostics when refused, one file's copied bytes. */
export function checkedExport(value: unknown): ExportCheck { try { const record = snapshotRecord(value, ["status"], ["files", "state", "report", "diagnostics"]); if (record === null) return { ok: false, diagnostics: unclosed("", "the export returned no closed result") };
  const status = record.status; if (!str(status) || !EXPORT_STATUSES.has(status)) return { ok: false, diagnostics: unclosed("", "the export returned an unknown status") };
  if (status === "refused") { const diagnostics = diagsCopy(record.diagnostics); return objectKeys(record).length === 2 && diagnostics !== null && diagnostics.length > 0 ? { ok: false, diagnostics } : { ok: false, diagnostics: unclosed("diagnostics", "the export returned no closed diagnostics") }; }
  if (objectKeys(record).length !== 4 || !stateOk(record.state) || !reportOk(record.report)) return { ok: false, diagnostics: unclosed("", "the export returned no closed result") };
  const files = snapshotArray(record.files); if (files === null) return { ok: false, diagnostics: unclosed("files", "the export wrote no closed file") }; if (files.length === 0) return { ok: false, diagnostics: [missing("files", "the export wrote no file")] };
  const copiesBytes = copies(files, fileBytesCopy); if (copiesBytes === null) return { ok: false, diagnostics: unclosed("files", "the export wrote no closed file") };
  return { ok: true, bytes: copiesBytes[0]! }; } catch { return { ok: false, diagnostics: unclosed("", "the export returned no closed result") }; } }

/** `importFile`: a closed status, closed diagnostics, and a copied list when verified. */
export function checkedRead(value: unknown): Checked<ReadFacts> { try { const record = snapshotRecord(value, ["status", "changeList", "diagnostics"]); if (record === null) return { ok: false, diagnostics: unclosed("", "the import returned no closed result") };
  const status = record.status; if (!str(status) || !IMPORT_STATUSES.has(status)) return { ok: false, diagnostics: unclosed("", "the import returned an unknown status") };
  const diagnostics = diagsCopy(record.diagnostics); if (diagnostics === null) return { ok: false, diagnostics: unclosed("diagnostics", "the import returned no closed diagnostics") };
  if (status === "unverified" || status === "refused") return record.changeList === null ? { ok: true, value: { status: status as ImportStatus, changes: null, baselines: null, diagnostics } } : { ok: false, diagnostics: unclosed("changeList", "an unverified or refused read carries no change list") };
  const list = changeListCopy(record.changeList); if (list === null) return { ok: false, diagnostics: unclosed("changeList", "a verified read returned no closed change list") };
  return { ok: true, value: { status: status as ImportStatus, changes: list.changes, baselines: list.baselines, diagnostics } }; } catch { return { ok: false, diagnostics: unclosed("", "the import returned no closed result") }; } }

/** Runs a codec's read, keeping an exception distinct from a returned status. */
export function attempt(call: () => unknown): Attempt { try { const checked = checkedRead(call()); return checked.ok ? { kind: "status", facts: checked.value } : { kind: "malformed", diagnostics: checked.diagnostics }; } catch { return { kind: "threw" }; } }

/** Runs a codec's write the same way: a throw is a closed failure naming it. */
export function exported(call: () => unknown): ExportCheck { try { return checkedExport(call()); } catch { return { ok: false, diagnostics: unclosed("", "the export threw") }; } }

export const mismatch = (path: string, message: string): CodecDiagnostic => ({ kind: "unverified", code: "codec-carrier-mismatch", path, message }); const forbidden = (path: string, message: string): CodecDiagnostic => ({ kind: "refused", code: "codec-read-forbidden", path, message });

/** What a failed read brings: an exception is named an exception (M1). */
export function failure(outcome: Attempt): Diags { if (outcome.kind === "status") return outcome.facts.diagnostics.length > 0 ? outcome.facts.diagnostics : [mismatch("", "the read did not verify")];
  return outcome.kind === "malformed" ? outcome.diagnostics : [invalid("", "the import threw")]; }

/** A tampered copy: null only when the read genuinely reported it `unverified`. */
export function detection(path: string, outcome: Attempt): CodecDiagnostic | null { if (outcome.kind === "threw") return invalid(path, "the import threw on a tampered copy, which is not detection");
  if (outcome.kind === "malformed") return invalid(path, "the import returned no closed result on a tampered copy");
  if (outcome.facts.status === "unverified") return null;
  return outcome.facts.status === "refused" ? forbidden(path, "the import refused a tampered copy instead of reporting it unverified") : mismatch(path, "a tampered file matched silently"); }
