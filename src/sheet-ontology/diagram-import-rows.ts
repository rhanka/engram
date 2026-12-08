// S7a stages 1–4 (SPEC_EVOL r3.2.1 §1.1–§1.5, §3.4 #1/#2/#4/#5/#6/#7/#8/#12): host-cell and
// header normalization, `part` grouping, marker extraction, strict YAML 1.2 Core parse, key
// identity and `(type, key)` uniqueness. Stage 5–7 checks live in ./diagram-import.js.
import { MAX_PARTS_PER_KEY, MAX_ROWS_PER_TAB } from "./types.js";
import type { SheetDiagnostic, SheetDiagnosticCode } from "./types.js";
import { joinCellParts, parseYamlCell } from "./yaml-cell.js";

export type Mk = (code: SheetDiagnosticCode, subjectRef: string, message: string, path?: string, row?: number) => SheetDiagnostic;
export interface RawRow { readonly cells: readonly string[]; readonly row: number }
export interface DecodedRow { readonly cells: readonly string[]; readonly row: number; readonly type: string; readonly key: string; readonly value: Record<string, unknown> }
export interface SheetGroup { readonly head: readonly string[]; readonly rows: readonly DecodedRow[]; readonly markerRow: number }
export type StageResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly diagnostics: readonly SheetDiagnostic[] };

const BASE = ["type", "key", "value", "part"], PART = /^[1-9][0-9]*$/, KEY = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/;
const TYPES = new Set(["meta", "entity", "relation", "constraint", "view"]), MARKER = "engram.diagram";
/** §1.3: bucket prefix -> the sheet `type` that carries it; a bare key is `meta`'s. */
const BUCKET_TYPE: Readonly<Record<string, string>> = { typedef: "meta", port: "meta", resource: "meta", extension: "meta", constraint: "constraint", occ: "view", pocc: "view", rocc: "view", group: "view", summary: "view", view: "view" };
/**
 * §1.3: the only `constraint | <key>` rows the contract declares. The merged export emits them bare
 * (`constraint | layout.hints`, never `constraint | layout:hints`), so a bare constraint key is the
 * type's own, and no other constraint key is in the grammar.
 */
const SECTIONS = new Set(["layout.hints", "layout.folds"]);

/** §1.4: the header names the `part` column (canonical `part` when the header omits it). */
/**
 * §1.4: the index of the `part` column, or `-1` when the tab carries none. The merged export emits it only
 * once a key splits, so a header naming declared columns without `part` keeps index 3 for the first column;
 * only the export's own wide shape (`type | key | value | part | …`) reads it there.
 */
export const partIndex = (head: readonly string[]): number => head.indexOf("part");
/** §1.1: the frozen core columns are the first three, in the order `type | key | value`. */
export const coreHeader = (head: readonly string[]): boolean => [0, 1, 2].every((k) => head[k] === BASE[k]);
/** §1.4: every declared column beyond `type | key | value | part` is an extra column. */
export const extraColumns = (head: readonly string[]): readonly string[] => head.slice(3).filter((c) => c !== "part");

/**
 * §1.4 adapter table for one host cell. `null`/`undefined` read `""`; a `string` is verbatim on
 * `type | key | value` and on a declared column, trimmed only in `part`; a `number` is accepted
 * only in `part` (safe int >= 1) and in a declared column (finite, `-0` reads `"0"`); a `boolean`
 * renders `"true"`/`"false"` in a declared column and is refused on both other kinds; a `Date`,
 * a formula or an error object is refused everywhere.
 */
export function hostCell(v: unknown, kind: "part" | "core" | "extra", mk: Mk, at = 2): string {
  const bad = (code: SheetDiagnosticCode, message: string): string => { mk(code, "", message, "", at); return ""; };
  const refuse = (): string => bad("sheet-cell-type-invalid", `host cell of type ${v instanceof Date ? "Date" : typeof v} is refused on a ${kind} cell (§1.4)`);
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return kind === "part" ? v.trim() : v;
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
  return diagnostics.length > 0 ? { ok: false, diagnostics } : { ok: true, value: [[...columns], ...out] };
}

/** §3.1 Stage 2: groups by `(type, key)` and joins `part`s in numeric order, adjacency-free. */
export function groupRows(data: readonly RawRow[], head: readonly string[], mk: Mk): StageResult<SheetGroup> {
  const pi = partIndex(head), groups = new Map<string, RawRow[]>(), diagnostics: SheetDiagnostic[] = [];
  let markerRow = 0;
  for (const d of data) {
    const cells = head.map((_, k) => d.cells[k] ?? "");
    if (cells.every((c) => c === "")) continue;
    if (markerRow === 0) markerRow = d.row;
    const id = `${cells[0]!.trim()}\u0000${cells[1]!.trim()}`, seen = groups.get(id);
    if (seen === undefined) groups.set(id, [d]); else seen.push(d);
  }
  const rows: DecodedRow[] = [];
  for (const group of groups.values()) {
    const cells = group.map((d) => head.map((_, k) => d.cells[k] ?? "")), type = cells[0]![0]!.trim(), key = cells[0]![1]!.trim(), at = group[0]!.row;
    const refuse = (code: SheetDiagnosticCode, message: string, subject = key): void => { diagnostics.push(mk(code, subject, message, "", at)); };
    // §1.1/§3.4 #7: at most one marker row, and only as the first non-blank data row.
    if (key === MARKER && (type !== "meta" || at !== markerRow)) { refuse("sheet-marker-misplaced", "engram.diagram appears twice or is not the first data row (§1.2)"); continue; }
    // §3.4 #4: the type is checked on the declared cell, so the refusal names the bad token.
    if (!TYPES.has(type)) { refuse("sheet-unknown-row-type", `type ${type} is outside meta | entity | relation | constraint | view (#4)`, type); continue; }
    // §1.3: a bare key belongs to `meta` (or to `constraint`, whose own sections are bare), and a
    // bucketed key belongs to the one type its prefix names.
    const cut = key.indexOf(":"), bucket = cut < 1 ? "" : key.slice(0, cut), bucketType = key === MARKER || bucket === "" ? "meta" : BUCKET_TYPE[bucket];
    const bareConstraint = bucket === "" && type === "constraint" && SECTIONS.has(key);
    if (bucketType !== undefined && bucketType !== type && !bareConstraint) { refuse("sheet-invalid-key", `the ${bucket === "" ? "bare" : `${bucket}:`} key belongs to type ${bucketType}, not ${type} (§1.3)`); continue; }
    // §1.3: a `constraint` row is one of the two declared layout sections, and nothing else.
    if (type === "constraint" && !SECTIONS.has(key)) { refuse("sheet-invalid-key", `${key} is not a declared constraint section (§1.3)`); continue; }
    // §1.3/§1.5: a split record numbers its parts `1..k`, contiguous and unique. The merged export adds the
    // `part` column as soon as ANY key splits, so rows that do not split still carry `part = ""` — even the
    // one numbered `"1"` beside it. A blank therefore only refuses when it sits beside a numbered row whose
    // own cell is empty, i.e. a `1..k` group that lost a part.
    const parts = pi < 0 ? cells.map(() => "") : cells.map((c) => c[pi] ?? ""), numbered = parts.filter((p) => p !== ""), unsplit = numbered.length === 0;
    if (numbered.length > MAX_PARTS_PER_KEY) { refuse("sheet-cell-limit-exceeded", "parts exceed MAX_PARTS_PER_KEY (#8)"); continue; }
    if (!unsplit && !(numbered.every((p) => PART.test(p)) && new Set(numbered).size === numbered.length && numbered.map(Number).every((n, i) => n === i + 1))) {
      refuse("sheet-part-sequence-invalid", `parts must be exactly 1..k, once each, at most ${MAX_PARTS_PER_KEY} (#7)`);
      continue;
    }
    const blankText = cells.some((c, i) => parts[i] === "" && (c[2] ?? "") !== "");
    if (!unsplit && blankText) { refuse("sheet-part-sequence-invalid", "mixed blank and numbered parts (#7)"); continue; }
    const pick = parts.map((p, i) => ({ p, text: cells[i]![2] ?? "" })).sort((a, b) => (Number(a.p) || 0) - (Number(b.p) || 0));
    const parsed = parseYamlCell(key === MARKER ? pick[0]!.text : joinCellParts(pick.map((x) => x.text)));
    if (!parsed.ok) { diagnostics.push(mk(parsed.code, key, parsed.message, "", at)); continue; }
    // §1.3: identity is `id := mapKey`; a *different* inner id refuses, a matching one is dropped.
    const id = parsed.value["id"];
    if (id !== undefined && id !== key) { refuse("sheet-invalid-key", "inner id differs from the map key (§1.3)", String(id)); continue; }
    rows.push({ cells: cells[0]!, row: at, type, key, value: parsed.value });
  }
  return diagnostics.length > 0 ? { ok: false, diagnostics } : { ok: true, value: { head, rows, markerRow } };
}

/** §4 Stage 1: the first non-blank data row is `meta | engram.diagram` carrying `format` (#2). */
export function checkMarker(raw: readonly RawRow[], markerRow: number, mk: Mk): readonly SheetDiagnostic[] {
  const first = raw.find((r) => r.row === markerRow);
  if (first === undefined) return [mk("sheet-marker-missing", "", "the tab holds no non-blank data row (#2)", "", Math.max(markerRow, 2))];
  const type = (first.cells[0] ?? "").trim(), key = (first.cells[1] ?? "").trim();
  return type === "meta" && key === MARKER ? [] : [mk("sheet-marker-missing", key, "the first non-blank data row must be meta | engram.diagram (#2)", "", markerRow)];
}

/** §1.1/§1.3: `(type, key)` uniqueness (`#6`) and the `type | key` grammar with its 200-char ceiling (`#5`). */
export function checkKeys(rows: readonly DecodedRow[], mk: Mk): readonly SheetDiagnostic[] {
  const diagnostics: SheetDiagnostic[] = [], keys = new Set<string>();
  let view: string | undefined;
  for (const row of rows) {
    const id = `${row.type}\u0000${row.key}`;
    if (keys.has(id)) { diagnostics.push(mk("sheet-duplicate-key", row.key.slice(row.key.indexOf(":") + 1), `duplicate ${row.type} | ${row.key} outside a part sequence (#6)`, "", row.row)); continue; }
    keys.add(id);
    // §1.3: strictly ONE `view:<viewId>` per diagram tab; a second one refuses naming its own viewId.
    if (row.type === "view" && row.key.startsWith("view:")) {
      if (view !== undefined) { diagnostics.push(mk("sheet-duplicate-key", row.key.slice(5), `a diagram tab holds at most one view row, not ${view} and ${row.key} (§1.3)`, "", row.row)); continue; }
      view = row.key;
    }
    if (!KEY.test(row.key)) diagnostics.push(mk("sheet-invalid-key", row.key, "key leaves the §1.1 grammar or exceeds 200 chars after its bucket prefix (#5)", "", row.row));
  }
  return diagnostics;
}

/** §3.4 #8: the frozen tab limit, refused before per-row work. */
export function checkLimits(count: number, options: { readonly maxRows?: number } | undefined, mk: Mk): readonly SheetDiagnostic[] {
  const max = Number.isFinite(options?.maxRows) ? Math.min(options!.maxRows!, MAX_ROWS_PER_TAB) : MAX_ROWS_PER_TAB;
  return count > max ? [mk("sheet-cell-limit-exceeded", "", `tab holds ${count} rows, max ${max}`, "", 1)] : [];
}
