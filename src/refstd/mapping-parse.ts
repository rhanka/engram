// Reference-standard@1 mapping CSV parser and row-shape validator (lot R5).
import { parse as parseCsv } from "csv-parse/sync";
import { sortDiagnostics, type EngramDiagnostic } from "../ontology-guardian/diagnostics.js";
import { makeRefstdDiagnostic, type RefstdDiagnosticCode } from "./codes.js";
import type { ParseRowsResult } from "./rows.js";
import {
  MAPPING_BASIS_VALUES,
  MAPPING_COLUMNS,
  MAPPING_MATCH_VALUES,
  type MappingBasis,
  type MappingMatch,
  type MappingRow,
} from "./mapping-types.js";

const REQUIRED_BASE = ["id", "org_ref", "reference_ref", "match", "basis"] as const;
const REQUIRED_PIN = ["reference_standard", "reference_version"] as const;
const ALLOWED_COLUMNS: ReadonlySet<string> = new Set(MAPPING_COLUMNS);
const MATCH_VALUES: ReadonlySet<string> = new Set(MAPPING_MATCH_VALUES);
const BASIS_VALUES: ReadonlySet<string> = new Set(MAPPING_BASIS_VALUES);

/** Column membership; the backing set stays module-private so no caller can widen it. */
export const isMappingColumn = (col: string): boolean => ALLOWED_COLUMNS.has(col);
/** Match-value membership; the backing set stays module-private so no caller can widen it. */
export const isMappingMatch = (value: string): boolean => MATCH_VALUES.has(value);
/** Basis-value membership; the backing set stays module-private so no caller can widen it. */
export const isMappingBasis = (value: string): boolean => BASIS_VALUES.has(value);

export interface IndexedMappingRow {
  readonly row: MappingRow;
  readonly index: number;
}

export const mappingDiag = (
  code: RefstdDiagnosticCode,
  path: string,
  subjectRef: string,
  message: string,
  nodeId?: string,
): EngramDiagnostic => makeRefstdDiagnostic(code, subjectRef, message, { path, ...(nodeId ? { nodeId } : {}) });

export function checkIndexedUniqueIds(entries: readonly IndexedMappingRow[], diags: EngramDiagnostic[]): void {
  const seen = new Set<string>();
  for (const { row, index } of entries) {
    if (row.id === "") {
      diags.push(mappingDiag("refstd-input-invalid", `/mappings/${index}/id`, `mappings[${index}]`, "Row id is required."));
    } else if (seen.has(row.id)) {
      diags.push(mappingDiag("refstd-input-invalid", `/mappings/${index}/id`, row.id, `Duplicate id "${row.id}".`, row.id));
    } else {
      seen.add(row.id);
    }
  }
}

function parseHeader(header: readonly string[], diags: EngramDiagnostic[]): Map<string, number> | null {
  const colIndex = new Map<string, number>();
  const seen = new Set<string>();
  header.forEach((col, idx) => {
    if (col === "") diags.push(mappingDiag("refstd-column-invalid", `/header/${idx}`, `col_${idx}`, "Blank CSV header column."));
    else if (seen.has(col)) diags.push(mappingDiag("refstd-input-invalid", `/header/${col}`, col, `Duplicate CSV column "${col}".`));
    else if (!isMappingColumn(col)) diags.push(mappingDiag("refstd-column-invalid", `/header/${col}`, col, `Foreign column "${col}" is not allowed.`));
    else colIndex.set(col, idx);
    seen.add(col);
  });
  for (const req of REQUIRED_BASE) {
    if (!seen.has(req)) diags.push(mappingDiag("refstd-input-invalid", `/header/${req}`, req, `Missing required column "${req}".`));
  }
  for (const pin of REQUIRED_PIN) {
    if (!seen.has(pin)) diags.push(mappingDiag("refstd-mapping-version-unpinned", `/header/${pin}`, pin, `Missing required pinning column "${pin}".`));
  }
  return [...REQUIRED_BASE, ...REQUIRED_PIN].every((col) => seen.has(col)) ? colIndex : null;
}

export function validateMappingRowShape(row: MappingRow, idx: number, diags: EngramDiagnostic[]): void {
  const subj = row.id || `row_${idx}`;
  const nodeId = row.id || undefined;
  if (row.org_ref === "") diags.push(mappingDiag("refstd-input-invalid", `/mappings/${idx}/org_ref`, subj, "Mapping org_ref is required.", nodeId));
  if (!isMappingMatch(row.match)) diags.push(mappingDiag("refstd-input-invalid", `/mappings/${idx}/match`, subj, `Invalid mapping match "${row.match}".`, nodeId));
  if (!isMappingBasis(row.basis)) diags.push(mappingDiag("refstd-input-invalid", `/mappings/${idx}/basis`, subj, `Invalid mapping basis "${row.basis}".`, nodeId));
  if (row.match === "no-counterpart" && row.reference_ref !== "") {
    diags.push(mappingDiag("refstd-input-invalid", `/mappings/${idx}/reference_ref`, subj, "no-counterpart mapping must leave reference_ref empty.", nodeId));
  } else if (row.match !== "no-counterpart" && isMappingMatch(row.match) && row.reference_ref === "") {
    diags.push(mappingDiag("refstd-input-invalid", `/mappings/${idx}/reference_ref`, subj, "Mapping reference_ref is required.", nodeId));
  }
  if (row.reference_standard === "") {
    diags.push(mappingDiag("refstd-mapping-version-unpinned", `/mappings/${idx}/reference_standard`, subj, "Mapping reference_standard is missing.", nodeId));
  }
  if (row.reference_version === "" || row.reference_version === "unknown") {
    diags.push(mappingDiag("refstd-mapping-version-unpinned", `/mappings/${idx}/reference_version`, subj, "Mapping reference_version is missing or unknown.", nodeId));
  }
}

export function parseMappingCsvRaw(csv: unknown): { columns: readonly string[]; entries: IndexedMappingRow[]; diags: EngramDiagnostic[] } {
  if (typeof csv !== "string") return { columns: [], entries: [], diags: [mappingDiag("refstd-input-invalid", "", "mappings", "CSV input must be a string.")] };
  let records: string[][];
  try {
    records = parseCsv(csv, { bom: true, skip_empty_lines: true, trim: true, relax_column_count: true }) as string[][];
  } catch {
    return { columns: [], entries: [], diags: [mappingDiag("refstd-input-invalid", "", "mappings", "Malformed CSV input.")] };
  }
  const header = records[0];
  if (!header) return { columns: [], entries: [], diags: [mappingDiag("refstd-input-invalid", "", "mappings", "CSV input has no header row.")] };
  const columns = [...header];
  const diags: EngramDiagnostic[] = [];
  const colIndex = parseHeader(columns, diags);
  if (!colIndex) return { columns, entries: [], diags };
  const entries: IndexedMappingRow[] = [];
  for (let i = 1; i < records.length; i++) {
    const cells = records[i]!;
    if (cells.length !== columns.length) {
      diags.push(mappingDiag("refstd-input-invalid", `/mappings/${i}`, `row_${i}`, `Row ${i} has ${cells.length} fields; expected ${columns.length}.`));
      continue;
    }
    const get = (col: string): string => { const idx = colIndex.get(col); return idx === undefined ? "" : (cells[idx] ?? ""); };
    const row: MappingRow = {
      id: get("id"),
      org_ref: get("org_ref"),
      reference_ref: get("reference_ref"),
      reference_standard: get("reference_standard"),
      reference_version: get("reference_version"),
      match: get("match") as MappingMatch,
      basis: get("basis") as MappingBasis,
      note: get("note"),
    };
    validateMappingRowShape(row, i, diags);
    entries.push({ row, index: i });
  }
  checkIndexedUniqueIds(entries, diags);
  return { columns, entries, diags };
}

/** Parse and structurally validate a reference-standard@1 mapping CSV; never throws. */
export function parseMappingRows(csv: unknown): ParseRowsResult<MappingRow> {
  try {
    const { columns, entries, diags } = parseMappingCsvRaw(csv);
    return diags.length === 0
      ? { ok: true, columns: [...columns], rows: entries.map((e) => ({ ...e.row })), diagnostics: [] }
      : { ok: false, columns: [...columns], rows: [], diagnostics: sortDiagnostics(diags) };
  } catch {
    return { ok: false, columns: [], rows: [], diagnostics: [mappingDiag("refstd-input-invalid", "", "mappings", "Malformed CSV input.")] };
  }
}
