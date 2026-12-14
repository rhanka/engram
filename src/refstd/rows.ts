import { parse as parseCsv } from "csv-parse/sync";
import { sortDiagnostics, type EngramDiagnostic } from "../ontology-guardian/diagnostics.js";
import {
  CLOSED_TABLE_COLUMNS,
  REQUIRED_COLUMNS,
  type CustodyRow,
  type LayerRow,
  type Multiplicity,
  type NodeRow,
  type ParseRowsResult,
  type RefstdRowCode,
  type RegistryTableKind,
  type RelationRow,
  type StandardRow,
} from "./row-types.js";

export * from "./row-types.js";

const diag = (code: RefstdRowCode, path: string, subjectRef: string, message: string, nodeId?: string): EngramDiagnostic =>
  ({ origin: "engram", severity: "error", code, nativeCode: code, message, path, subjectRef, ...(nodeId !== undefined ? { nodeId } : {}) });

const fail = <T>(columns: readonly string[], diags: readonly EngramDiagnostic[]): ParseRowsResult<T> =>
  ({ ok: false, columns, rows: [], diagnostics: sortDiagnostics(diags) });

/** Parse relation end multiplicity (`0..1`, `1`, `0..*`, `1..*`, etc.); bare `*` is refused. */
export function parseMultiplicity(
  raw: unknown,
): { readonly ok: true; readonly multiplicity?: Multiplicity } | { readonly ok: false; readonly reason: string } {
  if (typeof raw !== "string") return { ok: false, reason: "Multiplicity must be a string." };
  const s = raw.trim();
  if (s === "") return { ok: true, multiplicity: undefined };
  if (s === "*") return { ok: false, reason: 'Bare "*" multiplicity is refused; use "0..*" or "1..*".' };
  if (/^[1-9]\d*$/.test(s)) {
    const n = Number(s);
    return Number.isSafeInteger(n) ? { ok: true, multiplicity: { raw: s, min: n, max: n } } : { ok: false, reason: "Multiplicity out of range." };
  }
  const m = /^(0|[1-9]\d*)\.\.(\*|0|[1-9]\d*)$/.exec(s);
  if (!m) return { ok: false, reason: `Invalid multiplicity "${s}".` };
  const min = Number(m[1]);
  if (!Number.isSafeInteger(min)) return { ok: false, reason: "Multiplicity lower bound out of range." };
  if (m[2] === "*") return { ok: true, multiplicity: { raw: s, min, max: null } };
  const max = Number(m[2]);
  return Number.isSafeInteger(max) && max >= 1 && min <= max
    ? { ok: true, multiplicity: { raw: s, min, max } }
    : { ok: false, reason: `Invalid multiplicity bounds "${s}".` };
}

/** Check uniqueness of non-empty `id` values across rows. */
export function checkUniqueIds(rows: readonly { readonly id: string }[], scope = "rows"): readonly EngramDiagnostic[] {
  const seen = new Set<string>();
  const diags: EngramDiagnostic[] = [];
  rows.forEach((row, idx) => {
    if (row.id === "") diags.push(diag("refstd-input-invalid", `/${scope}/${idx}/id`, `${scope}[${idx}]`, "Row id is required."));
    else if (seen.has(row.id)) diags.push(diag("refstd-input-invalid", `/${scope}/${idx}/id`, row.id, `Duplicate id "${row.id}".`, row.id));
    else seen.add(row.id);
  });
  return sortDiagnostics(diags);
}

type CellReader = (col: string) => string;

function parseHeader(kind: RegistryTableKind, header: readonly string[], diags: EngramDiagnostic[]): Map<string, number> | null {
  const allowed = new Set(CLOSED_TABLE_COLUMNS[kind]);
  const colIndex = new Map<string, number>();
  const seen = new Set<string>();
  header.forEach((col, idx) => {
    if (col === "") diags.push(diag("refstd-column-invalid", `/header/${idx}`, `col_${idx}`, "Blank CSV header column."));
    else if (seen.has(col)) diags.push(diag("refstd-input-invalid", `/header/${col}`, col, `Duplicate CSV column "${col}".`));
    else if (!allowed.has(col)) diags.push(diag("refstd-column-invalid", `/header/${col}`, col, `Foreign column "${col}" is not allowed.`));
    else colIndex.set(col, idx);
    seen.add(col);
  });
  for (const req of REQUIRED_COLUMNS[kind]) {
    if (!seen.has(req)) diags.push(diag("refstd-input-invalid", `/header/${req}`, req, `Missing required column "${req}".`));
  }
  return REQUIRED_COLUMNS[kind].every((req) => seen.has(req)) ? colIndex : null;
}

function parseTable<T extends { readonly id: string }>(
  kind: RegistryTableKind,
  csv: unknown,
  mapRow: (c: CellReader, rowNum: number, diags: EngramDiagnostic[]) => T,
): ParseRowsResult<T> {
  if (typeof csv !== "string") return fail([], [diag("refstd-input-invalid", "", kind, "CSV input must be a string.")]);
  let records: string[][];
  try {
    records = parseCsv(csv, { bom: true, skip_empty_lines: true, trim: true, relax_column_count: true }) as string[][];
  } catch (err) {
    return fail([], [diag("refstd-input-invalid", "", kind, err instanceof Error ? err.message : "Malformed CSV input.")]);
  }
  const header = records[0];
  if (!header) return fail([], [diag("refstd-input-invalid", "", kind, "CSV input has no header row.")]);
  const diags: EngramDiagnostic[] = [];
  const colIndex = parseHeader(kind, header, diags);
  if (!colIndex) return fail(header, diags);
  const rows: T[] = [];
  for (let i = 1; i < records.length; i++) {
    const cells = records[i]!;
    if (cells.length !== header.length) {
      diags.push(diag("refstd-input-invalid", `/rows/${i}`, `row_${i}`, `Row ${i} has ${cells.length} fields; expected ${header.length}.`));
      continue;
    }
    const c: CellReader = (col) => { const idx = colIndex.get(col); return idx === undefined ? "" : (cells[idx] ?? ""); };
    for (const req of REQUIRED_COLUMNS[kind]) {
      if (req !== "id" && c(req) === "") diags.push(diag("refstd-input-invalid", `/rows/${i}/${req}`, c("id") || `row_${i}`, `Missing "${req}" at row ${i}.`));
    }
    rows.push(mapRow(c, i, diags));
  }
  diags.push(...checkUniqueIds(rows, "rows"));
  return diags.length === 0 ? { ok: true, columns: header, rows, diagnostics: [] } : fail(header, diags);
}

const custody = (c: CellReader): CustodyRow => ({
  id: c("id"), label: c("label"), version: c("version"), source_access: c("source_access"),
  license_status: c("license_status"), evidence: c("evidence"), source_ref: c("source_ref"), definition: c("definition"),
});

export const parseNodeRows = (csv: unknown): ParseRowsResult<NodeRow> =>
  parseTable("node", csv, (c) => ({ ...custody(c), type: c("type"), layer: c("layer"), standard: c("standard") }));

export const parseStandardRows = (csv: unknown): ParseRowsResult<StandardRow> =>
  parseTable("standard", csv, (c) => ({ ...custody(c), kind: c("kind"), sector: c("sector") }));

export const parseLayerRows = (csv: unknown): ParseRowsResult<LayerRow> =>
  parseTable("layer", csv, (c) => ({ ...custody(c), standard: c("standard"), kind: c("kind"), license_ref: c("license_ref") }));

function readRelMult(c: CellReader, col: string, rowNum: number, diags: EngramDiagnostic[]): Multiplicity | undefined {
  const raw = c(col);
  if (raw === "") return undefined;
  const id = c("id");
  const type = c("type");
  if (type !== "associates") {
    diags.push(diag("refstd-column-invalid", `/rows/${rowNum}/${col}`, id || `row_${rowNum}`, `Multiplicity is only allowed on "associates", got "${type}".`, id || undefined));
    return undefined;
  }
  const res = parseMultiplicity(raw);
  if (res.ok) return res.multiplicity;
  diags.push(diag("refstd-column-invalid", `/rows/${rowNum}/${col}`, id || `row_${rowNum}`, res.reason, id || undefined));
  return undefined;
}

export const parseRelationRows = (csv: unknown): ParseRowsResult<RelationRow> =>
  parseTable("relation", csv, (c, i, diags) => {
    const source_multiplicity = readRelMult(c, "source_multiplicity", i, diags);
    const target_multiplicity = readRelMult(c, "target_multiplicity", i, diags);
    return {
      id: c("id"), type: c("type"), source: c("source"), target: c("target"),
      version: c("version"), evidence: c("evidence"), source_ref: c("source_ref"),
      ...(source_multiplicity ? { source_multiplicity } : {}),
      ...(target_multiplicity ? { target_multiplicity } : {}),
    };
  });
