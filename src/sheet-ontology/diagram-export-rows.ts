// S6 view/presentation half: declared columns, the §5#5 D-11 hook closure and the
// §1.5 row assembly. Ordering, marker and key identity stay in `diagram-export.ts`;
// one comparator only — (bucketRank, key, part), no `level` tier.
import { attributeSchemasOf } from "./value-codec.js";
import { splitCellParts } from "./yaml-cell.js";
import { stringifyYamlCell } from "./yaml-emit.js";
import type { ExportStats, ResolvedMetamodel, SheetColumn, SheetDiagnostic, SheetDiagnosticCode, ValuePolicyHook } from "./types.js";

/** §1.3 rows in bucket order; `sheetKey` already carries its single §1.1 bucket prefix. */
export interface SeqRow { readonly type: string; readonly key: string; readonly rank: number; readonly value: Record<string, unknown>; readonly seq: number }
export interface RowsInput {
  readonly rows: readonly SeqRow[]; readonly columns: readonly SheetColumn[]; readonly projection: ResolvedMetamodel["projection"];
  readonly valueOf: (row: SeqRow) => unknown; readonly hook?: ValuePolicyHook; readonly tab?: string;
  readonly err: (code: SheetDiagnosticCode, subjectRef: string, message: string, path?: string, row?: number) => SheetDiagnostic;
  readonly sort: (ds: readonly SheetDiagnostic[]) => SheetDiagnostic[];
}
export type RowsOutcome =
  | { readonly ok: true; readonly rows: string[][]; readonly stats: ExportStats; readonly diagnostics: readonly SheetDiagnostic[] }
  | { readonly ok: false; readonly diagnostics: readonly SheetDiagnostic[] };
const SCALAR = new Set(["text", "enum", "reference", "date", "boolean"]), TYPED = new Set(["entity", "relation", "port", "meta"]);
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const has = (v: object, k: string): boolean => Object.prototype.hasOwnProperty.call(v, k);
/** §3.3 number exactness at emit: `-0` renders as `0` in every cell value, not only in a quantity map (fx-06). */
function exact(v: unknown): unknown {
  if (typeof v === "number") return Object.is(v, -0) ? 0 : v;
  if (Array.isArray(v)) return v.map(exact);
  return isRecord(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, exact(x)])) : v;
}
function lookup(v: unknown, pointer: string): unknown {
  let cur: unknown = v;
  for (const s of pointer.split("/").slice(1)) {
    if (s === "") continue;
    const next = isRecord(cur) ? cur[s.replace(/~1/g, "/").replace(/~0/g, "~")] : Array.isArray(cur) ? cur[Number(s)] : undefined;
    if (next == null) return null;
    cur = next;
  }
  return cur;
}
/** §1.1 derived/promoted cell rendering: declared cells only read §3.2 concise YAML values. */
function render(v: unknown): string {
  if (typeof v === "string") return v;
  if (typeof v === "boolean") return v ? "true" : "false";
  return typeof v === "number" && Number.isFinite(v) ? (Object.is(v, -0) ? "0" : String(v)) : "";
}
function prune(v: Record<string, unknown>, path: string): void {
  const segs = path.split("/").filter((s) => s !== "");
  let cur: unknown = v;
  for (const s of segs.slice(0, -1)) cur = isRecord(cur) ? cur[s] : undefined;
  if (isRecord(cur) && segs.length > 0) delete cur[segs[segs.length - 1]!];
}
/** §1.1 promoted eligibility: `/type` for typed rows, else `/attributes/<attr>` must carry a scalar kind. */
function eligible(row: SeqRow, col: SheetColumn, projection: ResolvedMetamodel["projection"]): boolean {
  if (col.yamlPath === "/type") return TYPED.has(row.type);
  const attr = /^\/attributes\/([^/]+)$/.exec(col.yamlPath)?.[1];
  if (attr === undefined || !TYPED.has(row.type)) return false;
  const list = row.type === "entity" ? projection?.entityTypes : row.type === "relation" ? projection?.relationTypes : projection?.portTypes;
  const item = (list ?? []).find((x) => isRecord(x) && x["id"] === row.value["type"]);
  return item === undefined || attributeSchemasOf(item).some((s) => s.name === attr && SCALAR.has(s.kind));
}
const applies = (c: SheetColumn, row: SeqRow): boolean => (c.appliesTo as readonly string[]).includes(row.type);

export function assembleSheetRows(input: RowsInput): RowsOutcome {
  const { rows, columns, projection, valueOf, hook, tab, err, sort } = input;
  const bases = new Map<SeqRow, unknown>(), cells = new Map<SeqRow, string[]>(), diagnostics: SheetDiagnostic[] = [];
  // §1.1: cell rendering reads the complete mapping; promoted paths leave `value` only on serialization (§5#5 D-11).
  for (const row of rows) {
    const base = valueOf(row);
    bases.set(row, base);
    cells.set(row, columns.map((c) => {
      if (!applies(c, row)) return "";
      if (c.mode === "promoted" && !eligible(row, c, projection)) diagnostics.push(err("sheet-meta-field-invalid", `${row.type}|${row.key}`, `promoted column ${c.header} must target an eligible scalar kind (§1.1)`, c.yamlPath, row.seq));
      return render(lookup(base, c.yamlPath));
    }));
  }
  if (diagnostics.length > 0) return { ok: false, diagnostics: sort(diagnostics) };
  // §5#5 D-11: one whole-record call on the complete pre-extraction mapping, then one per non-empty cell.
  const hookDiags: SheetDiagnostic[] = [], emitted: { row: SeqRow; parts: string[] }[] = [];
  for (const [i, row] of rows.entries()) {
    const full = exact(bases.get(row)) as Record<string, never>, key = row.key;
    const claims = [{ path: "", value: full }, ...columns.map((c, k) => ({ path: `/columns/${c.header}`, value: cells.get(row)?.[k] ?? "" })).filter((x) => x.value !== "")];
    if (hook !== undefined) for (const claim of claims) {
      const type = full["type"];
      let seen: readonly SheetDiagnostic[];
      try { seen = hook({ direction: "export", ...(tab === undefined ? {} : { tabName: tab }), row: i + 2, rowType: row.type as never, key, ...(full["profile"] === undefined ? {} : { profile: String(full["profile"]) }), ...(typeof type === "string" ? { recordType: type } : {}), path: claim.path, value: claim.value }); }
      catch (e) { return { ok: false, diagnostics: sort([...hookDiags, err("sheet-policy-hook-error", key, (e as Error).message, claim.path, i + 2)]) }; }
      hookDiags.push(...seen);
      if (seen.some((d) => d.severity === "error")) return { ok: false, diagnostics: sort(hookDiags) };
    }
    const held = { ...full };
    for (const c of columns) if (c.mode === "promoted" && applies(c, row)) prune(held, c.yamlPath);
    const split = splitCellParts(stringifyYamlCell(exact(held)));
    if (!split.ok) { diagnostics.push(err(split.code, `${row.type}|${key}`, split.message, "", row.seq)); return { ok: false, diagnostics: sort(diagnostics) }; }
    emitted.push({ row, parts: split.parts });
  }
  // §1.5: the `part` column appears for every row as soon as one key splits; m-2 counts every emitted cell.
  const wide = emitted.some((e) => e.parts.length > 1), out: string[][] = [["type", "key", "value", ...(wide ? ["part"] : []), ...columns.map((c) => c.header)]];
  let maxChars = 0, maxLfs = 0, splitKeyCount = 0;
  for (const { row, parts } of emitted) {
    if (parts.length > 1) splitKeyCount += 1;
    for (const [i, part] of parts.entries()) {
      const cells_ = (cells.get(row) ?? columns.map(() => "")).map((cell, k) => (i === 0 || columns[k]!.mode === "derived" ? cell : ""));
      const line = [row.type, row.key, part, ...(wide ? [String(i + 1)] : []), ...cells_];
      for (const cell of line) { maxChars = Math.max(maxChars, cell.length); maxLfs = Math.max(maxLfs, cell.split("\n").length - 1); }
      out.push(line);
    }
  }
  return { ok: true, rows: out, stats: { rowCount: out.length - 1, splitKeyCount, maxCellChars: maxChars, maxCellLineFeeds: maxLfs, partColumnEmitted: wide }, diagnostics: sort(hookDiags) };
}
