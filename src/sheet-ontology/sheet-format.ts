// A1 (NOTE §6 row A1, §5): the Sheet `format` marker registry. The historical
// `engram.sheet-diagram/1` spelling is PERMANENTLY accepted and IS canonical `0.1.0`; the draft
// `/2` and the public `0.2.0` stay CLOSED until C4 opens import/validation/writer. The legacy
// envelope is one `info` event per tab (`nativeCode: "sheet-format-deprecated"`) carried inside the
// closed `sheet-meta-field-invalid` union member, so no diagnostic code is added.
import type { SheetDiagnostic } from "./types.js";

export const SHEET_FORMAT_FAMILY = "engram.sheet-diagram";
/** §1 restricted grammar coordinate the `/1` spelling has always meant. */
export const SHEET_FORMAT_BASELINE = "0.1.0";
export type SheetFormatRefusal = "unknown-marker" | "closed-format";
interface Spelling { readonly spelling: string; readonly canonical: string; readonly legacy: boolean; readonly open: boolean }
/** §6 A1: the whole registry is closed — a marker missing here is unknown, never inferred. `/1` is the only
 * open baseline spelling: the parser honours no public `0.1.0` spelling before C5, so none is claimed open. */
const SPELLINGS: readonly Spelling[] = Object.freeze([
  { spelling: `${SHEET_FORMAT_FAMILY}/1`, canonical: SHEET_FORMAT_BASELINE, legacy: true, open: true },
  { spelling: `${SHEET_FORMAT_FAMILY}/2`, canonical: "0.2.0", legacy: true, open: false },
  { spelling: `${SHEET_FORMAT_FAMILY}/0.2.0`, canonical: "0.2.0", legacy: false, open: false },
]);
export type SheetFormatAdmission =
  | { readonly ok: true; readonly canonical: string; readonly spelling: string; readonly legacy: boolean }
  | { readonly ok: false; readonly code: SheetFormatRefusal };
/** §6 A1: `unknown-marker` for a spelling outside the registry, `closed-format` for a registered spelling not open yet. */
export function admitSheetFormat(raw: unknown): SheetFormatAdmission {
  const entry = typeof raw === "string" ? SPELLINGS.find((candidate) => candidate.spelling === raw) : undefined;
  if (entry === undefined) return { ok: false, code: "unknown-marker" };
  return entry.open ? { ok: true, canonical: entry.canonical, spelling: entry.spelling, legacy: entry.legacy } : { ok: false, code: "closed-format" };
}

/** §5 legacy envelope: exactly one `info` event per accepted legacy `/1` tab, none for a canonical spelling. */
export function sheetFormatInfo(admission: SheetFormatAdmission, tab: string | undefined, row: number): readonly SheetDiagnostic[] {
  if (!admission.ok || !admission.legacy) return [];
  return [{ origin: "engram", severity: "info", code: "sheet-meta-field-invalid", nativeCode: "sheet-format-deprecated", path: "/format",
    subjectRef: admission.spelling, message: `the historical ${admission.spelling} Sheet marker is permanently accepted as ${SHEET_FORMAT_BASELINE} (§6 A1)`,
    ...(tab === undefined ? {} : { tab }), row, column: 2 }];
}
