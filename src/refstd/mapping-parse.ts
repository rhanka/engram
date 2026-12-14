// Reference-standard@1 mapping CSV parser and row-shape validator (lot R5).
import { parse as parseCsv } from "csv-parse/sync";
import { sortDiagnostics, type EngramDiagnostic } from "../ontology-guardian/diagnostics.js";
import { makeRefstdDiagnostic, type RefstdDiagnosticCode } from "./codes.js";
import { checkUniqueIds, type ParseRowsResult } from "./rows.js";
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
const ALLOWED_SET: ReadonlySet<string> = new Set(MAPPING_COLUMNS);
export const MATCH_SET: ReadonlySet<string> = new Set(MAPPING_MATCH_VALUES);
export const BASIS_SET: ReadonlySet<string> = new Set(MAPPING_BASIS_VALUES);

export const mappingDiag = (
  code: RefstdDiagnosticCode,
  path: string,
  subjectRef: string,
  message: string,
  nodeId?: string,
): EngramDiagnostic => makeRefstdDiagnostic(code, subjectRef, message, { path, ...(nodeId ? { nodeId } : {}) });

function parseHeader(header: readonly string[], diags: EngramDiagnostic[]): Map<string, number> | null {
  const colIndex = new Map<string, number>();
  const seen = new Set<string>();
  header.forEach((col, idx) => {
    if (col === "") diags.push(mappingDiag("refstd-column-invalid", `/header/${idx}`, `col_${idx}`, "Blank CSV header column."));
    else if (seen.has(col)) diags.push(mappingDiag("refstd-input-invalid", `/header/${col}`, col, `Duplicate CSV column "${col}".`));
    else if (!ALLOWED_SET.has(col)) diags.push(mappingDiag("refstd-column-invalid", `/header/${col}`, col, `Foreign column "${col}" is not allowed.`));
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
  if (!MATCH_SET.has(row.match)) diags.push(mappingDiag("refstd-input-invalid", `/mappings/${idx}/match`, subj, `Invalid mapping match "${row.match}".`, nodeId));
  if (!BASIS_SET.has(row.basis)) diags.push(mappingDiag("refstd-input-invalid", `/mappings/${idx}/basis`, subj, `Invalid mapping basis "${row.basis}".`, nodeId));
  if (row.match === "no-counterpart" && row.reference_ref !== "") {
    diags.push(mappingDiag("refstd-input-invalid", `/mappings/${idx}/reference_ref`, subj, "no-counterpart mapping must leave reference_ref empty.", nodeId));
  } else if (row.match !== "no-counterpart" && MATCH_SET.has(row.match) && row.reference_ref === "") {
    diags.push(mappingDiag("refstd-input-invalid", `/mappings/${idx}/reference_ref`, subj, "Mapping reference_ref is required.", nodeId));
  }
  if (row.reference_standard === "") {
    diags.push(mappingDiag("refstd-mapping-version-unpinned", `/mappings/${idx}/reference_standard`, subj, "Mapping reference_standard is missing.", nodeId));
  }
  if (row.reference_version === "" || row.reference_version === "unknown") {
    diags.push(mappingDiag("refstd-mapping-version-unpinned", `/mappings/${idx}/reference_version`, subj, "Mapping reference_version is missing or unknown.", nodeId));
  }
}

export function parseMappingCsvRaw(csv: unknown): { columns: readonly string[]; rows: MappingRow[]; diags: EngramDiagnostic[] } {
  if (typeof csv !== "string") return { columns: [], rows: [], diags: [mappingDiag("refstd-input-invalid", "", "mappings", "CSV input must be a string.")] };
  let records: string[][];
  try {
    records = parseCsv(csv, { bom: true, skip_empty_lines: true, trim: true, relax_column_count: true }) as string[][];
  } catch (err) {
    return { columns: [], rows: [], diags: [mappingDiag("refstd-input-invalid", "", "mappings", err instanceof Error ? err.message : "Malformed CSV input.")] };
  }
  const header = records[0];
  if (!header) return { columns: [], rows: [], diags: [mappingDiag("refstd-input-invalid", "", "mappings", "CSV input has no header row.")] };
  const diags: EngramDiagnostic[] = [];
  const colIndex = parseHeader(header, diags);
  if (!colIndex) return { columns: header, rows: [], diags };
  const rows: MappingRow[] = [];
  for (let i = 1; i < records.length; i++) {
    const cells = records[i]!;
    if (cells.length !== header.length) {
      diags.push(mappingDiag("refstd-input-invalid", `/mappings/${i}`, `row_${i}`, `Row ${i} has ${cells.length} fields; expected ${header.length}.`));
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
    rows.push(row);
  }
  diags.push(...checkUniqueIds(rows, "mappings"));
  return { columns: header, rows, diags };
}

/** Parse and structurally validate a reference-standard@1 mapping CSV; never throws. */
export function parseMappingRows(csv: unknown): ParseRowsResult<MappingRow> {
  const { columns, rows, diags } = parseMappingCsvRaw(csv);
  return diags.length === 0
    ? { ok: true, columns, rows, diagnostics: [] }
    : { ok: false, columns, rows: [], diagnostics: sortDiagnostics(diags) };
}
