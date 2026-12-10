// S7a §1.1/§1.4 declared extra columns (`reconcileColumns`, `mergePromoted`) and the
// `stringifyHostRows` host adapter: the §1.4 cell table, the `part` column bound and the
// header a host supplies. Stages 4 and 1 of the SPEC_EVOL r3.2.1 §3.1 pipeline.
import { isRecord } from "./metamodel-rows.js";
import { renderScalarCell } from "./diagram-export-rows.js";
import { hostCell, stringifyHostMatrix } from "./diagram-import-rows.js";
import type { DecodedRow, Mk } from "./diagram-import-rows.js";
import { escSeg } from "./diagram-import-values.js";
import type { SheetColumn, SheetDiagnostic } from "./types.js";

const UNESCAPE = (t: string): string => t.replace(/~1/g, "/").replace(/~0/g, "~");
const CORE = new Set(["type", "key", "value", "part"]), CORE_KIND = new Set(["type", "key", "value"]);
/** §1.4 (M-7): a declared column is read by its normalized header wherever it sits; core headers never read as claims. */
const kv = (row: DecodedRow, head: readonly string[], header: string): string => (CORE.has(header) ? "" : (row.cells[head.indexOf(header)] ?? ""));
const kvCells = (cells: readonly string[], head: readonly string[], header: string): string => (CORE.has(header) ? "" : (cells[head.indexOf(header)] ?? ""));

/** §3.3.2: a row is eligible only when its own record type declares that scalar attribute. */
export type Eligible = (row: DecodedRow, column: SheetColumn) => boolean;
/** M-6: RFC 6901 syntax — `~` only as `~0`/`~1`; an invalid pointer resolves to nothing, never a coerced key. */
function parsePointer(pointer: string): readonly string[] | null {
  if (!pointer.startsWith("/")) return null;
  const segs = pointer.split("/").slice(1);
  return segs.some((s) => /~(?![01])/.test(s)) ? null : segs.map(UNESCAPE);
}
const validPointer = (pointer: string): boolean => parsePointer(pointer) !== null;
const CANON_INDEX = /^(?:0|[1-9][0-9]*)$/;
function scalarAt(value: unknown, pointer: string): unknown {
  const segs = parsePointer(pointer);
  if (segs === null) return undefined;
  let cur: unknown = value;
  for (const seg of segs) {
    if (isRecord(cur)) cur = cur[seg];
    else if (Array.isArray(cur) && CANON_INDEX.test(seg) && Number(seg) < cur.length) cur = cur[Number(seg)];
    else return undefined;
    if (cur === undefined || cur === null) return undefined;
  }
  return cur;
}
/**
 * B-16: pointer presence distinct from absence — a present non-scalar (or a scalar blocking the
 * descent) reports `present` with an unrenderable value, so stage 4 refuses instead of overwriting.
 */
function pointerState(value: unknown, pointer: string): { readonly present: boolean; readonly value: unknown } {
  const segs = parsePointer(pointer);
  if (segs === null) return { present: false, value: undefined };
  let cur: unknown = value;
  for (const seg of segs) {
    if (isRecord(cur)) { if (!Object.hasOwn(cur, seg)) return { present: false, value: undefined }; cur = cur[seg]; }
    else if (Array.isArray(cur) && CANON_INDEX.test(seg) && Number(seg) < cur.length) cur = cur[Number(seg)];
    else return cur === undefined ? { present: false, value: undefined } : { present: true, value: undefined };
  }
  return { present: true, value: cur };
}
/**
 * §1.1: the canonical scalar rendering a cell must agree with — strings raw, finite numbers via
 * `Object.is(n, -0) ? "0" : String(n)`, booleans `"true"`/`"false"`; a missing or non-scalar value
 * renders `null`, which never matches a non-blank cell.
 */
const renderAt = (value: unknown): string | null => (value === undefined || Array.isArray(value) || isRecord(value) ? null : renderScalarCell(value));

/** §3.3.1: the pointer names `/type` or one declared scalar attribute of an applying row type. */
export function validColumns(columns: readonly SheetColumn[], declared: (c: SheetColumn) => boolean, mk: Mk): readonly SheetDiagnostic[] {
  const reserved = new Set(["type", "key", "value", "part"]);
  return columns.filter((c) => reserved.has(c.header) || !validPointer(c.yamlPath) || (c.mode === "promoted" && !declared(c)))
    .map((c) => mk("sheet-meta-field-invalid", c.header, `promoted column ${c.header} must target an eligible scalar kind (§1.1)`, c.yamlPath, 2));
}

/**
 * §1.1 stage 4: every header column is declared, and every non-empty cell agrees with its row
 * (`#17`). The caller runs it in two passes (B-11): `promoted` against the `/type`-materialized
 * rows, then `derived` against the reconstructed post-promotion rows, so a derived claim whose
 * source a promoted column removed still compares against the rebuilt mapping.
 */
export function reconcileColumns(rows: readonly DecodedRow[], built: readonly DecodedRow[], columns: readonly SheetColumn[], head: readonly string[], eligible: Eligible, mk: Mk, only?: "promoted" | "derived"): readonly SheetDiagnostic[] {
  const declared = new Set(columns.map((c) => c.header)), diagnostics: SheetDiagnostic[] = [], source = new Map(built.map((r) => [`${r.type}\u0000${r.key}`, r.value]));
  const conflict = (subjectRef: string, message: string, path: string, row: number): void => { diagnostics.push(mk("sheet-column-value-conflict", subjectRef, message, path, row)); };
  if (only !== "derived") for (const h of head) if (h !== "" && !CORE.has(h) && !declared.has(h)) conflict(h, `undeclared-column: ${h} is not a declared sheetColumns header (§1.1)`, `/columns/${escSeg(h)}`, 2);
  for (const row of rows) {
    // B-15: continuation rows (`part >= "2"`) carry blank extra columns on canonical export
    // (DESIGN-NOTE-s6-export §3.3.3) and the contract defines no reconciliation for claims on them,
    // so a non-empty continuation claim refuses here instead of being silently discarded (cf. SPEC §2.2).
    for (const cont of row.continuations ?? []) for (const c of columns) {
      if (only !== undefined && c.mode !== only) continue;
      const cell = kvCells(cont.cells, head, c.header);
      if (cell !== "") conflict(row.key, `continuation-claim: ${c.header} (${c.mode}) reads ${JSON.stringify(cell)} on a continuation row; extra columns are blank beyond part 1 (§1.1, B-15)`, c.yamlPath, cont.row);
    }
    for (const c of columns) {
      if (only !== undefined && c.mode !== only) continue;
      const at = kv(row, head, c.header);
      if (at === "") continue;
      // §1.1: a cell on a row type the column does not apply to is a claim nothing can verify.
      if (!(c.appliesTo as readonly string[]).includes(row.type)) { conflict(c.header, `undeclared-column: ${c.header} does not apply to ${row.type} (§1.1)`, `/columns/${escSeg(c.header)}`, row.row); continue; }
      if (c.mode === "promoted" && !eligible(row, c)) { conflict(c.header, `undeclared-column: ${c.header} does not apply to ${row.type} (§1.1)`, `/columns/${escSeg(c.header)}`, row.row); continue; }
      const sourceValue = source.get(`${row.type}\u0000${row.key}`) ?? row.value;
      if (c.mode === "promoted") {
        // §1.1/B-16: present-but-non-scalar inline claims refuse (never overwritten); scalar duplicates that disagree refuse too.
        const st = pointerState(sourceValue, c.yamlPath), inline = st.present ? renderAt(st.value) : null;
        if (st.present && inline === null) conflict(row.key, `promoted-duplicate: ${c.yamlPath} already reads a non-scalar value in the row value but the column reads ${JSON.stringify(at)} (§1.1)`, c.yamlPath, row.row);
        else if (inline !== null && inline !== at) conflict(row.key, `promoted-duplicate: ${c.yamlPath} already reads ${JSON.stringify(inline)} in the row value but the column reads ${JSON.stringify(at)} (§1.1)`, c.yamlPath, row.row);
        // B-19: every accepted claim materializes into the reconstruction, so a later column claiming another value
        // for the same pointer compares against it and refuses, instead of silently overwriting it at merge time.
        else { const segs = parsePointer(c.yamlPath); if (segs !== null && segs.length > 0) source.set(`${row.type}\u0000${row.key}`, writeAt(sourceValue, segs, at)); }
        continue;
      }
      const inline = renderAt(scalarAt(sourceValue, c.yamlPath));
      if (inline === null || inline !== at) conflict(row.key, `derived-mismatch: ${c.yamlPath} renders ${JSON.stringify(inline)} but the column reads ${JSON.stringify(at)} (§1.1)`, c.yamlPath, row.row);
    }
  }
  return diagnostics;
}

/** §1.1: one accepted promoted claim written at its pointer on a fresh clone of the row value (B-19). */
function writeAt(value: Record<string, unknown>, segs: readonly string[], cell: unknown): Record<string, unknown> {
  const clone = JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
  let cur: Record<string, unknown> = clone;
  for (const seg of segs.slice(0, -1)) { if (!isRecord(cur[seg])) cur[seg] = {}; cur = cur[seg] as Record<string, unknown>; }
  cur[segs[segs.length - 1]!] = cell;
  return clone;
}

/** §1.1 stage 4: a `promoted` cell merged back at its RFC 6901 pointer, the check above having agreed. */
export function mergePromoted(row: DecodedRow, columns: readonly SheetColumn[], head: readonly string[], eligible: Eligible, booleanAttr: (row: DecodedRow, c: SheetColumn) => boolean = () => false): DecodedRow {
  let value = row.value;
  for (const c of columns) {
    const at = kv(row, head, c.header);
    // B-11: eligibility and the boolean decision read the progressively reconstructed mapping.
    const current: DecodedRow = { ...row, value };
    if (c.mode !== "promoted" || at === "" || !(c.appliesTo as readonly string[]).includes(row.type) || !eligible(current, c)) continue;
    // §1.1: typed strictly against the target schema `kind`; only `boolean` needs materializing here,
    // every other kind reaches the codec as the raw cell and is refused there at its attribute path.
    const cell: unknown = booleanAttr(current, c) && (at === "true" || at === "false") ? at === "true" : at;
    const segs = parsePointer(c.yamlPath);
    if (segs === null || segs.length === 0) continue;
    value = writeAt(value, segs, cell);
  }
  return { ...row, value };
}

export interface HostHeaderSpec { readonly columns: readonly string[]; readonly partColumn?: string; readonly extraColumns?: readonly string[] }
export type StringifyHostResult =
  | { readonly ok: true; readonly rows: string[][]; readonly diagnostics: readonly SheetDiagnostic[] }
  | { readonly ok: false; readonly diagnostics: readonly SheetDiagnostic[] };

/** §3.1 `stringifyHostRows`: the §1.4 adapter over any adopter-owned header specification. */
export function stringifyHostRows(rawRows: readonly (readonly unknown[])[], spec: HostHeaderSpec): StringifyHostResult {
  const diagnostics: SheetDiagnostic[] = [], part = spec.partColumn?.trim() || "part";
  // §1.4: canonical order is `type | key | value`, then the `part` column the host declared, then every
  // declared extra column. A host that names its 4th column `name` declares an EXTRA column, not `part`.
  const hasPart = spec.partColumn !== undefined || spec.columns[3]?.trim().toLowerCase() === part.toLowerCase();
  const core = spec.columns.slice(0, 3).map((c) => c.trim().toLowerCase());
  const declared = spec.extraColumns ?? spec.columns.slice(hasPart ? 4 : 3);
  const full = [...core, ...(hasPart ? [part] : []), ...declared];
  // B-17: a host cell's kind comes from its normalized header, not from its index (`part` may sit last).
  const kinds = full.map((h) => (CORE_KIND.has(h.trim().toLowerCase()) ? "core" : h.trim().toLowerCase() === part.toLowerCase() ? "part" : "extra") as "core" | "part" | "extra");
  const mk: Mk = (code, subjectRef, message, path = "", row = 2): SheetDiagnostic => { const d: SheetDiagnostic = { origin: "engram", severity: "error", code, nativeCode: code, path, subjectRef, message, row, column: 1 }; diagnostics.push(d); return d; };
  // B-18: a nonempty host cell beyond the declared header width refuses instead of disappearing.
  rawRows.forEach((r, i) => r.slice(full.length).forEach((v, k) => { if (v !== null && v !== undefined && v !== "") mk("sheet-column-value-conflict", "", `host cell ${full.length + k + 1} reads ${JSON.stringify(v)} beyond the ${full.length}-column header (§1.4, B-18)`, `/columns/${full.length + k}`, i + 2); }));
  const cells = rawRows.map((r, i) => kinds.map((kind, k) => hostCell(r[k], kind, mk, i + 2)));
  return diagnostics.length > 0 ? { ok: false, diagnostics } : { ok: true, rows: [full, ...cells], diagnostics };
}

export { stringifyHostMatrix };
