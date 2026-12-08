// S6 row half (note §3.3, §4 Stages 4–6, §5.1/§5.2, §6.2): RFC 6901 projection and
// pruning, `promoted`/`derived` extra columns, Stage 4 upfront column check,
// 1-based post-split numbering, the `part` column and the §5#5 D-11 hook closure.
import { attributeSchemasOf } from "./value-codec.js";
import { splitCellParts } from "./yaml-cell.js";
import { stringifyYamlCell } from "./yaml-emit.js";
import { isRecord } from "./metamodel-rows.js";
import { cmp } from "./diagram-export-guards.js";
import type { DiagramProfileProjection } from "../ontology-guardian/digests.js";
import type { ExportStats, ResolvedMetamodel, SheetColumn, SheetDiagnostic, SheetDiagnosticCode, SheetRowType, ValuePolicyHook } from "./types.js";

export type RowBucket = "marker" | "typedef" | "port" | "resource" | "extension" | "entity" | "relation" | "constraint" | "view" | "group" | "occ" | "pocc" | "rocc" | "summary";
export interface PreparedRow {
  readonly type: SheetRowType; readonly bucket: RowBucket; readonly rank: number; readonly mapKey: string; readonly key: string;
  readonly effectiveProfile?: string; readonly recordType?: string; readonly raw: Record<string, unknown>;
}
export type EncodedRowOutcome =
  | { readonly ok: true; readonly value: Record<string, unknown> }
  | { readonly ok: false; readonly code: SheetDiagnosticCode; readonly path: string; readonly message: string };
export type Mk = (code: SheetDiagnosticCode, subjectRef: string, message: string, path?: string, row?: number) => SheetDiagnostic;
export interface AssembleRowsInput {
  readonly rows: readonly PreparedRow[]; readonly columns: readonly SheetColumn[]; readonly profilesById: ReadonlyMap<string, ResolvedMetamodel>;
  readonly typeDefinitions: Readonly<Record<string, unknown>>; readonly primaryId: string; readonly encodeRow: (row: PreparedRow) => EncodedRowOutcome;
  readonly hook?: ValuePolicyHook; readonly tabName?: string; readonly mkErr: Mk; readonly sortDiagnostics: (ds: readonly SheetDiagnostic[]) => SheetDiagnostic[];
}
export type AssembleRowsResult =
  | { readonly ok: true; readonly rows: string[][]; readonly stats: ExportStats; readonly diagnostics: readonly SheetDiagnostic[] }
  | { readonly ok: false; readonly diagnostics: readonly SheetDiagnostic[] };

const SCALAR = new Set(["text", "enum", "reference", "date", "boolean"]), TYPED = new Set<RowBucket>(["entity", "relation", "port"]);
const ATTR = /^\/attributes\/([^/]+)$/, BASE = ["type", "key", "value"];

/** §3.3: RFC 6901 token unescaping (`~1` -> `/`, then `~0` -> `~`). */
const unescape = (token: string): string => token.replace(/~1/g, "/").replace(/~0/g, "~");
/** §3.3: normalizes every `-0` to `0` while deep-cloning arrays and records. */
export function exactClone(value: unknown): unknown {
  if (typeof value === "number") return Object.is(value, -0) ? 0 : value;
  if (Array.isArray(value)) return value.map(exactClone);
  return isRecord(value) ? Object.fromEntries(Object.entries(value).map(([k, x]) => [k, exactClone(x)])) : value;
}
/** §3.3: lookup inside a mapping; absent/null reads `null`. */
export function lookupPointer(value: unknown, pointer: string): unknown {
  let cur: unknown = value;
  for (const raw of pointer.split("/").slice(1)) {
    const next = isRecord(cur) ? cur[unescape(raw)] : Array.isArray(cur) ? cur[Number(raw)] : undefined;
    if (next === undefined || next === null) return null;
    cur = next;
  }
  return cur;
}
/** §3.3: canonical scalar cell (`""` for missing/null/complex, `-0` reads `0`). */
export function renderScalarCell(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "boolean") return value ? "true" : "false";
  return typeof value === "number" && Number.isFinite(value) ? String(Object.is(value, -0) ? 0 : value) : "";
}
/** §3.3: deletes the terminal key of a deep clone, keeping a now-empty `attributes: {}`. */
export function prunePointer(target: Record<string, unknown>, pointer: string): void {
  const segs = pointer.split("/").slice(1).map(unescape), last = segs[segs.length - 1];
  let cur: unknown = target;
  for (const seg of segs.slice(0, -1)) cur = isRecord(cur) ? cur[seg] : undefined;
  if (isRecord(cur) && last !== undefined) delete cur[last];
}

/** §3.3.1 Stage 4: every promoted column targets `/type` or one declared scalar attribute, even with 0 matching rows. */
export function validateSheetColumns(columns: readonly SheetColumn[], profiles: ReadonlyMap<string, ResolvedMetamodel>, defs: Readonly<Record<string, unknown>>, mkErr: Mk): SheetDiagnostic[] {
  const pool = (buckets: readonly string[]): readonly unknown[] => [...profiles.values()].flatMap((p) => [
    ...(buckets.includes("entity") ? [...(p.projection?.entityTypes ?? []), ...Object.values(defs)] : []),
    ...(buckets.includes("relation") ? p.projection?.relationTypes ?? [] : []), ...(buckets.includes("meta") ? p.projection?.portTypes ?? [] : [])]);
  const schemas = (lists: readonly unknown[], name: string): readonly { kind: string }[] => lists.flatMap((i) => (isRecord(i) ? attributeSchemasOf(i) : [])).filter((s) => s.name === name);
  const refused = columns.filter((c) => {
    if (!c.yamlPath.startsWith("/")) return true;
    if (c.mode !== "promoted") return false;
    if (c.appliesTo.length === 0 || !c.appliesTo.every((t) => t === "entity" || t === "relation" || t === "meta")) return true;
    const attr = ATTR.exec(c.yamlPath)?.[1];
    if (c.yamlPath === "/type") return false;
    if (attr === undefined) return true;
    const hits = schemas(pool(c.appliesTo), unescape(attr));
    return hits.length === 0 || hits.some((s) => !SCALAR.has(s.kind));
  });
  return refused.map((c) => mkErr("sheet-meta-field-invalid", c.header, `promoted column ${c.header} must target /type or one scalar /attributes/<attr> of entity|relation|meta (§1.1)`, c.yamlPath, 2));
}

/** §3.1: resolved profiles may be handed out as references, so cos `.projection` too. */
function projectionOf(value: unknown): DiagramProfileProjection | null {
  const own = value as { readonly projection?: DiagramProfileProjection | null; readonly load?: () => unknown }, lazy = typeof own?.load === "function" ? (own.load() as { readonly projection?: DiagramProfileProjection | null } | null) : null;
  return own?.projection ?? lazy?.projection ?? null;
}

/** §3.3.2 Stage 5: typed runtime records only, and an unknown type is never eligible (no `$kind` loss on import). */
function isPromotedEligible(row: PreparedRow, c: SheetColumn, profiles: ReadonlyMap<string, ResolvedMetamodel>, defs: Readonly<Record<string, unknown>>): boolean {
  if (!TYPED.has(row.bucket)) return false;
  if (c.yamlPath === "/type") return true;
  const attr = ATTR.exec(c.yamlPath)?.[1];
  if (attr === undefined) return false;
  const proj = projectionOf(profiles.get(row.effectiveProfile ?? ""));
  const lists = row.bucket === "entity" ? [...(proj?.entityTypes ?? []), ...Object.values(defs)]
    : row.bucket === "relation" ? proj?.relationTypes ?? [] : proj?.portTypes ?? [];
  const item = lists.find((x) => isRecord(x) && x["id"] === row.raw["type"]);
  return isRecord(item) && attributeSchemasOf(item).some((s) => s.name === unescape(attr) && SCALAR.has(s.kind));
}

export function assembleSheetRows(input: AssembleRowsInput): AssembleRowsResult {
  const { columns, profilesById, typeDefinitions, encodeRow, hook, tabName } = input, { mkErr, sortDiagnostics: sort } = input;
  // §2.4: one total comparator; §4 Stage 4 then runs before the Stage 5 codec pass and aborts alone.
  const rows = [...input.rows].sort((a, b) => a.rank - b.rank || cmp(a.key, b.key));
  const badCols = validateSheetColumns(columns, profilesById, typeDefinitions, mkErr);
  if (badCols.length > 0) return { ok: false, diagnostics: sort(badCols) };
  const staged: { row: PreparedRow; value: unknown; cells: readonly string[]; rowNo: number; parts: readonly string[] }[] = [], diagnostics: SheetDiagnostic[] = [];
  // §3.3.3: renders each declared extra column, recording an ineligible `promoted` target at its row.
  const rendered = (row: PreparedRow, full: Record<string, unknown>, rowNo: number): readonly string[] => columns.map((c) => {
    if (!(c.appliesTo as readonly string[]).includes(row.type)) return "";
    if (c.mode === "promoted" && !isPromotedEligible(row, c, profilesById, typeDefinitions)) diagnostics.push(mkErr("sheet-meta-field-invalid", `${row.type}|${row.key}`, `promoted column ${c.header} must target an eligible scalar kind (§1.1)`, c.yamlPath, rowNo));
    return renderScalarCell(lookupPointer(full, c.yamlPath));
  });
  let rowNo = 2;
  // §4 Stage 5: codec, per-row eligibility and split over every sorted row, before any hook claim.
  for (const row of rows) {
    const outcome = encodeRow(row);
    if (!outcome.ok) { diagnostics.push(mkErr(outcome.code, `${row.type}|${row.key}`, outcome.message, outcome.path, rowNo)); rowNo += 1; continue; }
    const full = exactClone(outcome.value) as Record<string, unknown>, pruned = exactClone(full) as Record<string, unknown>;
    const cells = rendered(row, full, rowNo);
    for (const c of columns) if (c.mode === "promoted" && (c.appliesTo as readonly string[]).includes(row.type)) prunePointer(pruned, c.yamlPath);
    const split = splitCellParts(stringifyYamlCell(pruned));
    if (!split.ok) { diagnostics.push(mkErr(split.code, `${row.type}|${row.key}`, split.message, "", rowNo)); rowNo += 1; continue; }
    staged.push({ row, value: full, cells, rowNo, parts: split.parts });
    rowNo += split.parts.length;
  }
  if (diagnostics.length > 0) return { ok: false, diagnostics: sort(diagnostics) };
  // §4 Stage 6 / §5.2: one whole-record claim, then each non-blank extra cell, in canonical order.
  const hookDiags: SheetDiagnostic[] = [];
  for (const { row, value, cells, rowNo: at, parts } of staged) {
    if (hook === undefined) break;
    void parts;
    const profile = row.bucket === "typedef" ? row.effectiveProfile : TYPED.has(row.bucket) ? (typeof row.raw["profile"] === "string" ? (row.raw["profile"] as string) : input.primaryId) : undefined;
    const claims = [{ path: "", value }, ...columns.map((c, k) => ({ path: `/columns/${c.header}`, value: cells[k] ?? "" })).filter((x) => x.value !== "")];
    for (const claim of claims) {
      let out: readonly SheetDiagnostic[];
      try {
        out = hook({ direction: "export", ...(tabName === undefined ? {} : { tabName }), row: at, rowType: row.type, key: row.key,
          ...(profile === undefined ? {} : { profile }), ...(row.bucket === "typedef" || !TYPED.has(row.bucket) ? {} : { recordType: row.recordType }), path: claim.path, value: claim.value });
      } catch (e) {
        return { ok: false, diagnostics: sort([...hookDiags, mkErr("sheet-policy-hook-error", row.key, e instanceof Error ? e.message : String(e), claim.path, at)]) };
      }
      hookDiags.push(...out);
      if (out.some((d) => d.severity === "error")) return { ok: false, diagnostics: sort(hookDiags) };
    }
  }
  // §3.3.3/§1.5: `part` exists once one key splits; unsplit rows read `""`, continuation rows blank every extra column.
  const wide = staged.some((s) => s.parts.length > 1), out: string[][] = [[...BASE, ...(wide ? ["part"] : []), ...columns.map((c) => c.header)]];
  let maxChars = Math.max(...out[0]!.map((c) => c.length)), maxLfs = 0, splitKeyCount = 0;
  for (const { row, cells, parts } of staged) {
    if (parts.length > 1) splitKeyCount += 1;
    parts.forEach((part, i) => {
      const line = [row.type, row.key, part, ...(wide ? [parts.length > 1 ? String(i + 1) : ""] : []), ...(i === 0 ? cells : columns.map(() => ""))];
      for (const cell of line) { maxChars = Math.max(maxChars, cell.length); maxLfs = Math.max(maxLfs, cell.split("\n").length - 1); }
      out.push(line);
    });
  }
  return { ok: true, rows: out, stats: { rowCount: out.length - 1, splitKeyCount, maxCellChars: maxChars, maxCellLineFeeds: maxLfs, partColumnEmitted: wide }, diagnostics: sort(hookDiags) };
}
