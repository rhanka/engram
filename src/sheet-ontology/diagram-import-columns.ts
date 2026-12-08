// S7a §1.1/§1.4 declared extra columns (`reconcileColumns`, `mergePromoted`) and the
// `stringifyHostRows` host adapter: the §1.4 cell table, the `part` column bound and the
// header a host supplies. Stages 4 and 1 of the SPEC_EVOL r3.2.1 §3.1 pipeline.
import { isRecord } from "./metamodel-rows.js";
import { renderScalarCell } from "./diagram-export-rows.js";
import { stringifyYamlCell } from "./yaml-emit.js";
import { hostCell, stringifyHostMatrix } from "./diagram-import-rows.js";
import type { DecodedRow, Mk } from "./diagram-import-rows.js";
import type { SheetColumn, SheetDiagnostic } from "./types.js";

const UNESCAPE = (t: string): string => t.replace(/~1/g, "/").replace(/~0/g, "~");
/** §1.4: a cell past the third header column never writes into `type | key | value`. */
const kv = (row: DecodedRow, head: readonly string[], header: string): string => (head.indexOf(header) < 3 ? "" : (row.cells[head.indexOf(header)] ?? ""));

/** §3.3.2: a row is eligible only when its own record type declares that scalar attribute. */
export type Eligible = (row: DecodedRow, column: SheetColumn) => boolean;
function scalarAt(value: unknown, pointer: string): unknown {
  let cur: unknown = value;
  for (const seg of pointer.split("/").slice(1).map(UNESCAPE)) {
    cur = isRecord(cur) ? cur[seg] : Array.isArray(cur) ? cur[Number(seg)] : null;
    if (cur === undefined || cur === null) return undefined;
  }
  return cur;
}
/** §1.1: a host writes a scalar as YAML text, so the inline claim is the cell's own rendering. */
const renderAt = (value: unknown): string | null => (value === undefined ? null : typeof value === "string" ? value : stringifyYamlCell(value));

/** §3.3.1: the pointer names `/type` or one declared scalar attribute of an applying row type. */
export function validColumns(columns: readonly SheetColumn[], declared: (c: SheetColumn) => boolean, mk: Mk): readonly SheetDiagnostic[] {
  return columns.filter((c) => !c.yamlPath.startsWith("/") || (c.mode === "promoted" && !declared(c)))
    .map((c) => mk("sheet-meta-field-invalid", c.header, `promoted column ${c.header} must target an eligible scalar kind (§1.1)`, c.yamlPath, 2));
}

/**
 * §1.1 stage 4: every header column is declared, and every non-empty cell agrees with its row
 * (`#17`). A `derived` cell is checked against the pre-pruning reading of the *same build*, so the
 * padded quantity spelling the merged export emits scores as agreement (RULING-s6-r3 §1).
 */
export function reconcileColumns(rows: readonly DecodedRow[], built: readonly DecodedRow[], columns: readonly SheetColumn[], head: readonly string[], eligible: Eligible, mk: Mk): readonly SheetDiagnostic[] {
  const declared = new Set(columns.map((c) => c.header)), diagnostics: SheetDiagnostic[] = [], source = new Map(built.map((r) => [r.key, r.value]));
  const conflict = (subjectRef: string, message: string, path: string, row: number): void => { diagnostics.push(mk("sheet-column-value-conflict", subjectRef, message, path, row)); };
  for (const [k, h] of head.entries()) if (k > 2 && h !== "part" && !declared.has(h)) conflict(h, `undeclared-column: ${h} is not a declared sheetColumns header (§1.1)`, `/columns/${h}`, 2);
  for (const row of rows) for (const c of columns) {
    const at = kv(row, head, c.header);
    if (at === "" || !(c.appliesTo as readonly string[]).includes(row.type)) continue;
    if (!eligible(row, c)) { conflict(c.header, `undeclared-column: ${c.header} does not apply to ${row.type} (§1.1)`, `/columns/${c.header}`, row.row); continue; }
    const inline = renderAt(scalarAt(source.get(row.key) ?? row.value, c.yamlPath));
    if (inline !== null && inline !== at) conflict(row.key, `${c.mode === "derived" ? "derived-mismatch" : "promoted-duplicate"}: ${c.yamlPath} renders ${JSON.stringify(inline)} but the column reads ${JSON.stringify(at)} (§1.1)`, c.yamlPath, row.row);
  }
  return diagnostics;
}

/** §1.1 stage 4: a `promoted` cell merged back at its RFC 6901 pointer, the check above having agreed. */
export function mergePromoted(row: DecodedRow, columns: readonly SheetColumn[], head: readonly string[], eligible: Eligible): DecodedRow {
  let value = row.value;
  for (const c of columns) {
    const at = kv(row, head, c.header);
    if (c.mode !== "promoted" || at === "" || !(c.appliesTo as readonly string[]).includes(row.type) || !eligible(row, c)) continue;
    const segs = c.yamlPath.split("/").slice(1).map(UNESCAPE), clone = JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
    let cur: Record<string, unknown> = clone;
    for (const seg of segs.slice(0, -1)) { if (!isRecord(cur[seg])) cur[seg] = {}; cur = cur[seg] as Record<string, unknown>; }
    cur[segs[segs.length - 1]!] = at;
    value = clone;
  }
  return { ...row, value };
}

export interface HostHeaderSpec { readonly columns: readonly string[]; readonly partColumn?: string; readonly extraColumns?: readonly string[] }
export type StringifyHostResult =
  | { readonly ok: true; readonly rows: string[][]; readonly diagnostics: readonly SheetDiagnostic[] }
  | { readonly ok: false; readonly diagnostics: readonly SheetDiagnostic[] };

/** §3.1 `stringifyHostRows`: the §1.4 adapter over any adopter-owned header specification. */
export function stringifyHostRows(rawRows: readonly (readonly unknown[])[], spec: HostHeaderSpec): StringifyHostResult {
  const diagnostics: SheetDiagnostic[] = [], part = spec.partColumn?.trim() ?? "part";
  // §1.4: canonical order is `type | key | value`, then the `part` column the host declared, then every
  // declared extra column. A 3-column host keeps the 3-column envelope; a wider host always carries the
  // `part` column, so its unsplit row reads a blank part rather than shifting.
  const wide = spec.columns.length > 3, core = ["type", "key", "value"];
  const declared = spec.extraColumns ?? (wide ? spec.columns.slice(4) : spec.columns.slice(3));
  const full = [...core, ...(wide ? [part] : []), ...declared];
  const kinds = full.map((c, k) => (k < 3 ? "core" : wide && k === 3 ? "part" : "extra") as "core" | "part" | "extra");
  const mk: Mk = (code, subjectRef, message, path = "", row = 2): SheetDiagnostic => { const d: SheetDiagnostic = { origin: "engram", severity: "error", code, nativeCode: code, path, subjectRef, message, row, column: 1 }; diagnostics.push(d); return d; };
  const cells = rawRows.map((r, i) => kinds.map((kind, k) => hostCell(r[k], kind, mk, i + 2)));
  return diagnostics.length > 0 ? { ok: false, diagnostics } : { ok: true, rows: [full, ...cells], diagnostics };
}

export { stringifyHostMatrix, renderScalarCell };
