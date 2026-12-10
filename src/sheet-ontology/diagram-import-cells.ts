// S7a §1.1/§1.4 host adapter: cell normalization, the §1.4 host-cell table, the whole-matrix read
// and the header helpers (`partIndex`, `coreHeader`, `extraColumns`). Split out of
// ./diagram-import-rows.js to hold the §1.4 ceilings under the per-file counted-LOC ceiling.
import type { SheetDiagnostic, SheetDiagnosticCode } from "./types.js";
import type { Mk, RawRow, StageResult } from "./diagram-import-rows.js";

const BASE = ["type", "key", "value", "part"], PART = /^[1-9][0-9]*$/;
/** §1.4: the frozen cell ceilings — `32_767` UTF-16 units and `253` LFs outside `sheets-only` mode. */
export const CELL_CHARS = { portable: 32_767, "sheets-only": 50_000 } as const, CELL_LFS = 253;
const ok = <T>(value: T): StageResult<T> => ({ ok: true, value });
/**
 * §1.1 stage 1 on one cell: every cell is a UTF-16 string with no lone surrogate and no C0 control
 * but `\n`/`\t`; `\r\n` and `\r` read `\n`; the §1.5 ceilings refuse `sheet-cell-limit-exceeded`.
 */
export function normalizeCell(raw: unknown, mode: "portable" | "sheets-only", mk: Mk, at: number): StageResult<string> {
  if (raw === null || raw === undefined) return ok("");
  if (typeof raw !== "string") return { ok: false, diagnostics: [mk("sheet-cell-type-invalid", "", `host cell of type ${raw instanceof Date ? "Date" : typeof raw} is refused (§1.4)`, "", at)] };
  const text = raw.replace(/\r\n?/g, "\n");
  if (/\p{Cs}/u.test(text) || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) return { ok: false, diagnostics: [mk("sheet-unicode-invalid", "", "cell holds a lone surrogate or a forbidden C0 control (§1.4)", "", at)] };
  if (text.length > CELL_CHARS[mode] || (mode === "portable" && (text.match(/\n/g)?.length ?? 0) > CELL_LFS)) {
    return { ok: false, diagnostics: [mk("sheet-cell-limit-exceeded", "", `cell exceeds the §1.5 ${mode} ceiling`, "", at)] };
  }
  return ok(text);
}
/**
 * §1.4 adapter table for one host cell. `null`/`undefined` read `""`; a `string` is verbatim on
 * `type | key | value` and on a declared column, trimmed and ranged only in `part`; a `number` is
 * accepted only in `part` (safe int >= 1) and in a declared column (finite, `-0` reads `"0"`); a
 * `boolean` renders `"true"`/`"false"` in a declared column and is refused on both other kinds; a
 * `Date`, a formula or an error object is refused everywhere.
 */
export function hostCell(v: unknown, kind: "part" | "core" | "extra", mk: Mk, at = 2): string {
  const bad = (code: SheetDiagnosticCode, message: string): string => { mk(code, "", message, "", at); return ""; };
  const refuse = (): string => bad("sheet-cell-type-invalid", `host cell of type ${v instanceof Date ? "Date" : typeof v} is refused on a ${kind} cell (§1.4)`);
  if (v === null || v === undefined) return "";
  if (typeof v === "string") {
    if (kind !== "part") return v;
    const t = v.trim();
    return t === "" || (PART.test(t) && Number.isSafeInteger(Number(t))) ? t : bad("sheet-part-sequence-invalid", `part ${JSON.stringify(v)} must match ^[1-9][0-9]*$ safe integer (§1.4)`);
  }
  if (typeof v === "boolean") return kind === "extra" ? String(v) : refuse();
  if (typeof v === "number") {
    if (kind === "part") return Number.isSafeInteger(v) && v >= 1 ? String(v) : bad("sheet-part-sequence-invalid", `part ${String(v)} must be a safe integer >= 1 (§1.4)`);
    if (kind === "extra") return Number.isFinite(v) ? (Object.is(v, -0) ? "0" : String(v)) : refuse();
  }
  return refuse();
}
/** §1.4 adapter: a whole host read into canonical cell strings, header row included. */
export function stringifyHostMatrix(rawRows: readonly (readonly unknown[])[], columns: readonly string[]): StageResult<string[][]> {
  const diagnostics: SheetDiagnostic[] = [];
  const kinds = columns.map((c) => (c === "part" ? "part" : BASE.includes(c) ? "core" : "extra") as "part" | "core" | "extra");
  const mk: Mk = (code, subjectRef, message, path = "", row = 2) => { const d: SheetDiagnostic = { origin: "engram", severity: "error", code, nativeCode: code, path, subjectRef, message, row, column: 1 }; diagnostics.push(d); return d; };
  const out = rawRows.map((r, i) => columns.map((_c, k) => hostCell(r[k], kinds[k]!, mk, i + 2)));
  return diagnostics.length > 0 ? { ok: false, diagnostics } : ok([[...columns], ...out]);
}
/** §1.4: the index of the `part` column, or `-1` when the tab carries none. */
export const partIndex = (head: readonly string[]): number => head.indexOf("part");
/** §1.1/§1.4 (M-7): the core columns are present by normalized header, wherever the host placed them. */
export const coreHeader = (head: readonly string[]): boolean => BASE.slice(0, 3).every((n) => head.includes(n));
/** §1.4: every header outside `type | key | value | part` is an extra column, by name. */
export const extraColumns = (head: readonly string[]): readonly string[] => head.filter((c) => c !== "" && !BASE.includes(c));
