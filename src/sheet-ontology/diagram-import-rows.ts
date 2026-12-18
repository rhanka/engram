// S7a stages 1–4 (SPEC_EVOL r3.2.1 §1.1–§1.5, §3.4 #1/#2/#4/#5/#6/#7/#8/#12): header normalization,
// `part` grouping, marker extraction, strict YAML 1.2 Core parse, key identity and `(type, key)`
// uniqueness. The §1.4 host-cell adapter lives in ./diagram-import-cells.js and is re-exported
// here so every consumer keeps one import site; stages 5–7 live in ./diagram-import.js.
import { MAX_PARTS_PER_KEY, MAX_ROWS_PER_TAB } from "./types.js";
import type { SheetDiagnostic, SheetDiagnosticCode } from "./types.js";
import { joinCellParts, parseYamlCell } from "./yaml-cell.js";
import { forbiddenNumericSpelling } from "./value-codec.js";
import { partIndex } from "./diagram-import-cells.js";

export { CELL_CHARS, CELL_LFS, coreHeader, extraColumns, hostCell, normalizeCell, partIndex, stringifyHostMatrix } from "./diagram-import-cells.js";

export type Mk = (code: SheetDiagnosticCode, subjectRef: string, message: string, path?: string, row?: number) => SheetDiagnostic;
export interface RawRow { readonly cells: readonly string[]; readonly row: number }
/** MINOR (round 3): `row` is the physical row supplying `part` 1, or the sole row of an unsplit record. */
export interface DecodedRow { readonly cells: readonly string[]; readonly row: number; readonly type: string; readonly key: string; readonly value: Record<string, unknown>; readonly continuations?: readonly { readonly row: number; readonly cells: readonly string[] }[] }
export interface SheetGroup { readonly head: readonly string[]; readonly rows: readonly DecodedRow[]; readonly markerRow: number }
export type StageResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly diagnostics: readonly SheetDiagnostic[] };

const KEY = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/, PART = /^[1-9][0-9]*$/;
const TYPES = new Set(["meta", "entity", "relation", "constraint", "view"]), MARKER = "engram.diagram";
/** §1.3: `meta:*` buckets; a bare `entity`/`relation`/`constraint` key is the row type's own (B-4). */
export const META_BUCKETS = new Set(["typedef", "port", "resource", "extension"]), VIEW_BUCKETS = new Set(["view", "occ", "pocc", "rocc", "group", "summary"]);
/** §1.1: header normalization — trim, lowercase, NFD diacritic strip, `[\s-]+` -> `_`. */
const normHeader = (s: string): string => s.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[\s-]+/g, "_");
const ok = <T>(value: T): StageResult<T> => ({ ok: true, value });
/** §1.1/§1.4: the `(type, key)` text of one row, trimmed, located by normalized header — never by fixed position (M-7). */
const keyOf = (cells: readonly string[], head: readonly string[]): [string, string] => [(cells[head.indexOf("type")] ?? "").trim(), (cells[head.indexOf("key")] ?? "").trim()];


/**
 * §1.3: the bucket a `(type, key)` row belongs to, and the map key `id := mapKey` it restores.
 * `entity`/`relation`/`constraint` carry their whole key; `meta`/`view` strip one bucket tag.
 */
export function bucketOfRow(type: string, key: string): { readonly bucket: string; readonly mapKey: string } | null {
  if (type === "entity" || type === "relation") return { bucket: type, mapKey: key };
  if (type === "constraint") return { bucket: "constraint", mapKey: key };
  const cut = key.indexOf(":"), prefix = cut < 1 ? "" : key.slice(0, cut), rest = cut < 1 ? "" : key.slice(cut + 1);
  if (type === "meta" && key === MARKER) return { bucket: "marker", mapKey: key };
  if (prefix === "" || rest === "") return null;
  if (type === "meta" && META_BUCKETS.has(prefix)) return { bucket: prefix, mapKey: rest };
  if (type === "view" && VIEW_BUCKETS.has(prefix)) return { bucket: prefix, mapKey: rest };
  return null;
}
/** §1.3: the only `constraint | <key>` rows the contract declares, and the only `meta` id restatement. */
const SECTIONS = new Set(["layout.hints", "layout.folds"]);
const carriesId = (bucket: string): boolean => !["marker", "extension", "constraint", "view"].includes(bucket);

/**
 * §3.1 Stage 2: groups by `(type, key)` and joins `part`s in numeric order. Adjacency is never
 * required, so a user sort that puts `part = 2` above `part = 1` still joins in numeric order;
 * duplicate unsplit rows refuse `sheet-duplicate-key`, a duplicate marker `sheet-marker-misplaced`.
 */
export function groupRows(data: readonly RawRow[], head: readonly string[], mk: Mk, maxPartsCap?: number, multi = false): StageResult<SheetGroup> {
  const pi = partIndex(head), vi = head.indexOf("value"), groups = new Map<string, RawRow[]>(), diagnostics: SheetDiagnostic[] = [], maxParts = Number.isFinite(maxPartsCap) ? Math.min(maxPartsCap!, MAX_PARTS_PER_KEY) : MAX_PARTS_PER_KEY;
  let markerRow = 0;
  for (const d of data) {
    // B-18: a nonempty cell under a missing or blank trailing header refuses before the row is truncated to `head`.
    const over = d.cells.slice(head.length).map((c, k) => ({ c, at: head.length + k })).filter((x) => x.c !== "");
    if (over.length > 0) { diagnostics.push(...over.map((x) => mk("sheet-column-value-conflict", x.c, `data cell ${x.at + 1} reads ${JSON.stringify(x.c)} beyond the ${head.length}-column header (§1.1, B-18)`, `/columns/${x.at}`, d.row))); continue; }
    const cells = head.map((_, k) => d.cells[k] ?? "");
    if (cells.every((c) => c === "")) continue;
    if (markerRow === 0) markerRow = d.row;
    // B-17: the grouping identifier is `(type, key)` located by normalized header, never the first two positions.
    const id = keyOf(cells, head).join("\u0000"), seen = groups.get(id);
    if (seen === undefined) groups.set(id, [d]); else seen.push(d);
  }
  const rows: DecodedRow[] = [];
  for (const group of groups.values()) {
    const cells = group.map((d) => head.map((_, k) => d.cells[k] ?? "")), [type, key] = keyOf(cells[0]!, head), at = group[0]!.row;
    // §1.1: a second row for the same `(type, key)` is a duplicate, whatever width the host supplied.
    const duplicated = group.length > 1;
    const refuse = (code: SheetDiagnosticCode, message: string, subject = key): void => { diagnostics.push(mk(code, subject, message, "", at)); };
    // §1.1/§3.4 #7: exactly one marker row, and only as the first non-blank data row.
    if (key === MARKER) {
      if (type !== "meta" || at !== markerRow) { refuse("sheet-marker-misplaced", "engram.diagram is not meta on the first data row (§1.2)"); continue; }
      if (duplicated && (pi < 0 || cells.every((row) => (row[pi] ?? "").trim() === ""))) { diagnostics.push(mk("sheet-marker-misplaced", key, "engram.diagram appears twice (§1.2)", "", group[1]!.row)); continue; }
    }
    // §3.4 #4: the type is checked on the declared cell, so the refusal names the bad token.
    if (!TYPES.has(type)) { refuse("sheet-unknown-row-type", `type ${type} is outside meta | entity | relation | constraint | view (#4)`, type); continue; }
    // §1.3: the key's bucket must belong to its row type, and a `constraint` row names a declared section.
    const target = bucketOfRow(type, key);
    if (target === null) { refuse("sheet-invalid-key", `key ${key} leaves the §1.3 ${type} buckets`); continue; }
    if (type === "constraint" && !SECTIONS.has(key) && !(multi && /^layout\.(hints|folds):.+$/.test(key))) { refuse("sheet-invalid-key", `${key} is not a declared constraint section (§1.3)`); continue; }
    // §1.1: a split record numbers its parts `1..k`, once each; the merged export adds the `part`
    // column as soon as ANY key splits, so an unsplit row carries a blank part everywhere.
    const parts = cells.map((row) => (pi < 0 ? "" : (row[pi] ?? "").trim())), numbered = parts.filter((p) => p !== ""), unsplit = numbered.length === 0;
    if (unsplit && duplicated) { diagnostics.push(target.bucket === "extension" ? mk("sheet-invalid-key", "extension", "duplicate extension index refuses sheet-invalid-key (§1.3, M-11)", "", group[1]!.row) : mk("sheet-duplicate-key", target.mapKey, `duplicate ${type} | ${key} outside a part sequence (#6)`, "", group[1]!.row)); continue; }
    if (!unsplit && numbered.length !== parts.length) { refuse("sheet-part-sequence-invalid", "mixed blank and numbered parts (#7)"); continue; }
    if (numbered.length > maxParts) { refuse("sheet-cell-limit-exceeded", `parts exceed maxParts ${maxParts} (#8)`); continue; }
    const sortedNums = numbered.every((p) => PART.test(p)) ? numbered.map(Number).sort((a, b) => a - b) : [];
    if (!unsplit && (sortedNums.length !== numbered.length || !sortedNums.every((n, i) => Number.isSafeInteger(n) && n === i + 1))) {
      refuse("sheet-part-sequence-invalid", `parts must be exactly 1..k, once each, at most ${maxParts} (#7)`);
      continue;
    }
    const ordered = cells.map((row, i) => ({ n: Number(parts[i]) || 0, c: row, r: group[i]!.row })).sort((a, b) => a.n - b.n);
    const text = ordered.length === 1 ? (ordered[0]!.c[vi] ?? "") : joinCellParts(ordered.map((x) => x.c[vi] ?? ""));
    const parsed = parseYamlCell(text);
    if (!parsed.ok) { diagnostics.push(mk(parsed.code, key, parsed.message, "", at)); continue; }
    // B-7: prohibited numeric spellings (`0x..`/`0o..`/`.inf`/`.nan`) lose their bytes in the JS number, so refuse them here (#22).
    const spelling = forbiddenNumericSpelling(text);
    if (spelling !== null) { diagnostics.push(mk("sheet-attribute-codec-error", key, `forbidden numeric spelling ${spelling} in ${type} | ${key} (§3.2, B-7)`, "", at)); continue; }
    // §1.3: identity is `id := mapKey`; a *different* inner id refuses, a matching one is dropped.
    const id = parsed.value["id"];
    if (id !== undefined && !(multi && type === "view") && carriesId(target.bucket) && id !== target.mapKey) { refuse("sheet-invalid-key", "inner id differs from the map key (§1.3)", String(id)); continue; }
    // B-15: continuation rows keep their cells so stage 4 can refuse (never silently discard) non-empty claims on them.
    // MINOR (round 3): `ordered` is part order, so `row` is the physical row supplying part 1 and column diagnostics
    // and hook contexts report that row, not whichever part the sheet happened to list first.
    rows.push({ cells: ordered[0]!.c, row: ordered[0]!.r, type, key, value: parsed.value, ...(ordered.length > 1 ? { continuations: ordered.slice(1).map((o) => ({ row: o.r, cells: o.c })) } : {}) });
  }
  return diagnostics.length > 0 ? { ok: false, diagnostics } : ok({ head, rows, markerRow });
}

/** §4 Stage 1: the first non-blank data row is `meta | engram.diagram` carrying `format` (#2). */
export function checkMarker(raw: readonly RawRow[], markerRow: number, mk: Mk, head: readonly string[]): readonly SheetDiagnostic[] {
  const first = raw.find((r) => r.row === markerRow);
  if (first === undefined) return [mk("sheet-marker-missing", "", "the tab holds no non-blank data row (#2)", "", Math.max(markerRow, 2))];
  const [type, key] = keyOf(first.cells, head);
  return type === "meta" && key === MARKER ? [] : [mk("sheet-marker-missing", key, "the first non-blank data row must be meta | engram.diagram (#2)", "", markerRow)];
}

/** §1.1/§1.3: `(type, key)` uniqueness (`#6`) and the `type | key` grammar with its 200-char ceiling (`#5`). */
export function checkKeys(rows: readonly DecodedRow[], mk: Mk, multi = false): readonly SheetDiagnostic[] {
  const diagnostics: SheetDiagnostic[] = [], keys = new Set<string>();
  let view: string | undefined;
  for (const row of rows) {
    const id = `${row.type}\u0000${row.key}`;
    if (keys.has(id)) { diagnostics.push(mk("sheet-duplicate-key", String(bucketOfRow(row.type, row.key)?.mapKey), `duplicate ${row.type} | ${row.key} outside a part sequence (#6)`, "", row.row)); continue; }
    keys.add(id);
    // §1.3: strictly ONE `view:<viewId>` per diagram tab; a second one refuses naming its own viewId.
    if (row.type === "view" && row.key.startsWith("view:")) {
      if (!multi && view !== undefined) { diagnostics.push(mk("sheet-duplicate-key", row.key.slice(5), `a diagram tab holds at most one view row, not ${view} and ${row.key} (§1.3)`, "", row.row)); continue; }
      view = row.key;
    }
    if (!KEY.test(row.key)) diagnostics.push(mk("sheet-invalid-key", row.key, "key leaves the §1.1 grammar or exceeds 200 chars after its bucket prefix (#5)", "", row.row));
  }
  return diagnostics;
}

/** §3.4 #8: the frozen tab limit, refused before per-row work. */
export function checkLimits(count: number, options: { readonly maxRows?: number } | undefined, mk: Mk): readonly SheetDiagnostic[] {
  const { maxRows = MAX_ROWS_PER_TAB } = options ?? {};
  if (!Number.isInteger(maxRows) || maxRows < 0) {
    return [mk("sheet-cell-limit-exceeded", "", "maxRows must be a non-negative integer", "", 1)];
  }
  const max = Math.min(maxRows, MAX_ROWS_PER_TAB);
  return count > max ? [mk("sheet-cell-limit-exceeded", "", `tab holds ${count} rows, max ${max}`, "", 1)] : [];
}

export { normHeader, MARKER };
