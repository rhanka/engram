// A1W (NOTE §6 row A1W, §2 H1): the ordinary export of an UNCHANGED `/1` tab is its own rows with ONE scalar
// moved — `format` to canonical `0.1.0` — nothing re-rendered: key order, quoting, extra cells, links and parts keep bytes; re-partitioned only at a cell limit.
import { parseDocument } from "yaml";
import { coreHeader, normHeader, partIndex } from "./diagram-import-rows.js";
import { admitSheetFormat, sheetFormatInfo, SHEET_FORMAT_BASELINE, SHEET_FORMAT_FAMILY } from "./sheet-format.js";
import { EXPORT_MAX_CELL_CHARS, EXPORT_MAX_CELL_LFS, joinCellParts, parseYamlCell, splitCellParts } from "./yaml-cell.js";
import { MAX_PARTS_PER_KEY, type SheetDiagnostic, type SheetDiagnosticCode } from "./types.js";
/** §4: the one baseline coordinate in its two spellings — the historical `/1` in, the canonical `0.1.0` out. */
export const BASELINE_CANONICAL_FORMAT = `${SHEET_FORMAT_FAMILY}/${SHEET_FORMAT_BASELINE}`;
export interface BaselineRewriteOptions { readonly tabName?: string }
export type BaselineRewriteResult = { readonly ok: true; readonly rows: string[][]; readonly diagnostics: readonly SheetDiagnostic[] } | { readonly ok: false; readonly diagnostics: readonly SheetDiagnostic[] };
const QUOTES = "\"'", cellAt = (row: readonly string[], index: number): string => (index < 0 ? "" : row[index] ?? ""), fits = (part: string): boolean => part.length <= EXPORT_MAX_CELL_CHARS && part.split("\n").length - 1 <= EXPORT_MAX_CELL_LFS;

/** §2 H1: rewrite only the `format` scalar of `meta | engram.diagram`, keeping every other byte. Closed or unknown
 * refuses `sheet-format-unsupported`, missing `sheet-marker-missing`, non-scalar `sheet-meta-field-invalid`; already `0.1.0` is a no-op. */
export function rewriteBaselineMarker(rows: readonly (readonly string[])[], options?: BaselineRewriteOptions): BaselineRewriteResult {
  const mk = (code: SheetDiagnosticCode, subjectRef: string, message: string, row: number, path = "/format"): SheetDiagnostic =>
    ({ origin: "engram", severity: "error", code, nativeCode: code, path, subjectRef, message, row, column: 2, ...(options?.tabName === undefined ? {} : { tab: options.tabName }) }); const stop = (diagnostic: SheetDiagnostic): BaselineRewriteResult => ({ ok: false, diagnostics: [diagnostic] });
  const head = (rows[0] ?? []).map((c) => normHeader(c ?? "")), named = head.filter((h) => h !== ""), vi = head.indexOf("value"), pi = partIndex(head);
  if (!coreHeader(head) || named.length !== new Set(named).size) return stop(mk("sheet-header-invalid", head.join(","), "row 1 must hold type, key, value [, part] once each (§1.1)", 1, ""));
  const out = rows.map((row) => [...row]), body = out.slice(1), ti = head.indexOf("type"), ki = head.indexOf("key");
  const first = body.findIndex((row) => row.some((c) => c.trim() !== "")), markerRow = Math.max(first, 0) + 2;
  const markers = body.flatMap((row, i) => (cellAt(row, ti).trim() === "meta" && cellAt(row, ki).trim() === "engram.diagram" ? [i] : []));
  if (first < 0 || markers[0] !== first) return stop(mk("sheet-marker-missing", markers.length === 0 ? "" : "engram.diagram", "the first non-blank data row must be meta | engram.diagram (#2)", markerRow, ""));
  // §1.1: parts are numbered `1..k` once each, joined in numeric order — never a mix of blank and numbered rows.
  const order = markers.map((i) => ({ i, raw: cellAt(body[i]!, pi).trim() }))
    .sort((a, b) => (a.raw === "" ? 0 : Number(a.raw)) - (b.raw === "" ? 0 : Number(b.raw))), numbered = order.filter((x) => x.raw !== "");
  if (numbered.length === 0 && order.length > 1) return stop(mk("sheet-marker-misplaced", "engram.diagram", "engram.diagram appears twice (§1.2)", markerRow, ""));
  if (numbered.length !== 0 && numbered.length !== order.length) return stop(mk("sheet-part-sequence-invalid", "engram.diagram", "the marker splits into a numbered part sequence, never a mix (#7)", markerRow, ""));
  if (numbered.length !== 0 && !numbered.every((x, k) => /^[1-9][0-9]*$/.test(x.raw) && Number(x.raw) === k + 1)) return stop(mk("sheet-part-sequence-invalid", "engram.diagram", "marker parts must be exactly 1..k, once each (#7)", markerRow, ""));
  const parts = order.map((x) => cellAt(body[x.i]!, vi)), text = joinCellParts(parts), parsed = parseYamlCell(text);
  if (!parsed.ok) return stop(mk(parsed.code, "engram.diagram", parsed.message, markerRow));
  const format = parsed.value["format"];
  if (typeof format !== "string") return stop(mk("sheet-meta-field-invalid", "engram.diagram", "the marker carries no scalar `format` (§1.2)", markerRow));
  if (format === BASELINE_CANONICAL_FORMAT) return { ok: true, rows: out, diagnostics: [] };
  const admission = admitSheetFormat(format);
  if (!admission.ok || admission.canonical !== SHEET_FORMAT_BASELINE) return stop(mk("sheet-format-unsupported", format, `only the open baseline spelling rewrites; ${format} is closed or unknown (#3)`, markerRow));
  // §1.2: the value seat is spliced in place (quotes kept), never re-emitted, so no other scalar can move.
  const node = parseDocument(text).get("format", true) as { readonly range?: readonly [number, number, number] } | undefined;
  if (node?.range === undefined) return stop(mk("sheet-meta-field-invalid", format, "the marker's `format` scalar has no source range (§1.2)", markerRow));
  const [from, to] = node.range, seat = text.slice(from, to), quote = seat.length > 1 && QUOTES.includes(seat[0]!) ? seat[0]! : "";
  const next = text.slice(0, from) + quote + BASELINE_CANONICAL_FORMAT + quote + text.slice(to);
  const starts = parts.map((_, k) => parts.slice(0, k).reduce((n, part) => n + part.length + 1, 0)), owner = parts.findIndex((part, k) => from >= starts[k]! && to <= starts[k]! + part.length);
  const spliced = parts.map((part, k) => (k === owner ? part.slice(0, from - starts[k]!) + quote + BASELINE_CANONICAL_FORMAT + quote + part.slice(to - starts[k]!) : part));
  const legacy = sheetFormatInfo(admission, options?.tabName, markerRow);
  if (owner >= 0 && spliced.every(fits)) {
    order.forEach((x, k) => { body[x.i]![vi] = spliced[k]!; });
    return { ok: true, rows: out, diagnostics: legacy };
  }
  // §2 H1: re-partition only when the new scalar leaves its cell; overflow lines spill forward, so existing boundaries and every populated row survive, and `part` appears after `value`.
  const split = splitCellParts(next); if (!split.ok) return stop(mk(split.code, "engram.diagram", split.message, markerRow));
  const spill = owner >= 0 ? spliced.map((p) => p.split("\n")) : null;
  if (spill !== null) for (let k = 0; k < spill.length; k++) while (!fits(spill[k]!.join("\n")) && spill[k]!.length > 1) { const line = spill[k]!.pop()!; if (k + 1 === spill.length) spill.push([]); spill[k + 1]!.unshift(line); }
  const newParts = spill !== null && spill.length <= MAX_PARTS_PER_KEY && spill.every((ls) => fits(ls.join("\n"))) ? spill.map((ls) => ls.join("\n")) : [...split.parts, ...Array.from({ length: Math.max(0, order.length - split.parts.length) }, () => "")];
  const wide = pi >= 0 ? out : out.map((row, i) => [...row.slice(0, vi + 1), i === 0 ? "part" : "", ...row.slice(vi + 1)]), pc = pi >= 0 ? pi : vi + 1, tj = pi < 0 && ti > vi ? ti + 1 : ti, kj = pi < 0 && ki > vi ? ki + 1 : ki;
  const byPart = order.map((x) => wide[x.i + 1]!), repl = newParts.map((part, k) => { const row = [...(byPart[k] ?? byPart[byPart.length - 1]!)]; row[vi] = part; row[pc] = newParts.length > 1 ? String(k + 1) : ""; if (k >= byPart.length) row.forEach((_, c) => { if (c !== tj && c !== kj && c !== vi && c !== pc) row[c] = ""; }); return row; });
  const slotOf = new Map(order.map((x, k) => [x.i, k])), lastSlot = Math.max(...markers), rowsOut: string[][] = [wide[0]!];
  wide.slice(1).forEach((row, i) => { const k = slotOf.get(i); if (k === undefined) rowsOut.push(row); else if (k < repl.length) rowsOut.push(repl[k]!); if (i === lastSlot) rowsOut.push(...repl.slice(byPart.length)); });
  return { ok: true, rows: rowsOut, diagnostics: legacy };
}
