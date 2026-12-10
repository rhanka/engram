// S7c shared semantic tab (SPEC_EVOL r3.2.1 §1.7, D-17): resolve a linked
// `semanticSourceTab` view tab against workbook context (`options.tabs`) by merging
// the source semantic rows under the dependent marker/view/constraint rows and running
// S7a over the merge. Unknown/non-diagram/chained/mismatched links refuse
// `sheet-dangling-reference`; local semantic rows beside the link refuse
// `sheet-duplicate-key` (§1.2). S7a/S6/S7b reused unmodified. Zero `node:*`.
import { importSheetRowsToDiagram } from "./diagram-import.js";
import type { ImportDiagramOptions, ImportDiagramResult } from "./diagram-import.js";
import { exportDiagramToSheetRows } from "./diagram-export.js";
import type { ExportDiagramOptions, ExportDiagramResult } from "./diagram-export.js";
import { sortDiagnostics } from "./diagram-export-guards.js";
import { coreHeader, MARKER, normHeader, partIndex } from "./diagram-import-rows.js";
import { joinCellParts, parseYamlCell, splitCellParts } from "./yaml-cell.js";
import { stringifyYamlCell } from "./yaml-emit.js";
import type { MetamodelResolver, SheetDiagnostic, SheetDiagnosticCode, SheetTab } from "./types.js";
type Cells = readonly unknown[];
interface MarkerInfo {
  readonly row: number;
  readonly head: readonly string[];
  readonly value: Record<string, unknown>;
  readonly markerIndexes: ReadonlySet<number>;
}
const txt = (cell: unknown): string => (typeof cell === "string" ? cell : "");
const isBlankRow = (cells: Cells): boolean =>
  cells.every((c) => c === null || c === undefined || (typeof c === "string" && c.trim() === ""));
/** §1.7: the semantic rows a source tab owns — `meta` typedef/port/resource/extension, `entity`, `relation`. */
const isSemantic = (type: string, key: string): boolean =>
  type === "entity" || type === "relation" ||
  (type === "meta" && /^(typedef|port|resource|extension):/.test(key));
const typeKeyOf = (cells: Cells, head: readonly string[]): readonly [string, string] =>
  [txt(cells[head.indexOf("type")]).trim(), txt(cells[head.indexOf("key")]).trim()];
/** §1.2/§1.4: the marker of a diagram tab, read by normalized header and joined over its parts. */
function markerOf(tab: SheetTab): MarkerInfo | null {
  const rawHead = (tab.rows[0] ?? []).map((c) => (typeof c === "string" ? normHeader(c) : ""));
  const head = [...rawHead];
  while (head.length > 0 && head[head.length - 1] === "") head.pop();
  if (!coreHeader(head) || head.length !== new Set(head).size) return null;
  let first = -1;
  const markerIndexes = new Set<number>();
  tab.rows.forEach((cells, i) => {
    if (i === 0 || isBlankRow(cells)) return;
    if (first < 0) first = i;
    const [type, key] = typeKeyOf(cells, head);
    if (type === "meta" && key === MARKER) markerIndexes.add(i);
  });
  if (first < 0 || !markerIndexes.has(first)) return null;
  const vi = head.indexOf("value"), pi = partIndex(head);
  const markerRows = [...markerIndexes].map((i) => tab.rows[i]!);
  const parts = markerRows.map((c) => (pi < 0 ? "" : txt(c[pi]).trim()));
  const numbered = parts.filter((p) => p !== "");
  if (numbered.length > 0) {
    const valid = numbered.length === parts.length
      && numbered.map(Number).sort((a, b) => a - b).every((n, i) => Number.isSafeInteger(n) && n === i + 1);
    if (!valid) return null; // malformed parts stay S7a's refusal to make
  }
  const text = markerRows.length === 1 ? txt(markerRows[0]![vi])
    : joinCellParts([...markerRows].sort((a, b) => Number(txt(a[pi]).trim()) - Number(txt(b[pi]).trim()))
      .map((c) => txt(c[vi])));
  const parsed = parseYamlCell(text);
  return parsed.ok ? { row: first + 1, head, value: parsed.value, markerIndexes } : null;
}
function diag(tab: string, row: number, subjectRef: string, message: string,
  code: SheetDiagnosticCode = "sheet-dangling-reference", path = "/semanticSourceTab"): SheetDiagnostic {
  return { origin: "engram", severity: "error", code, nativeCode: code, path, subjectRef, message, tab, row, column: 2 };
}
type Refusal = { readonly ok: false; readonly bundle: null; readonly metamodelStatus: "native"; readonly diagnostics: readonly SheetDiagnostic[] };
const refuse = (diagnostics: readonly SheetDiagnostic[]): Refusal =>
  ({ ok: false, bundle: null, metamodelStatus: "native", diagnostics: sortDiagnostics(diagnostics) });
/** §1.7: remap one physical row onto the merged header by normalized column name. */
function remap(cells: Cells, from: readonly string[], head: readonly string[]): unknown[] {
  return head.map((name) => {
    const at = from.indexOf(name);
    return at < 0 ? "" : cells[at] ?? "";
  });
}
/** §1.7 import: a linked tab merges its source semantics under its own rows for S7a; no-link tabs delegate unchanged. */
export function importSharedSemanticTab(tab: SheetTab, tabs: readonly SheetTab[] | undefined,
  resolver: MetamodelResolver, options?: ImportDiagramOptions): ImportDiagramResult {
  const linked = markerOf(tab), link = linked?.value["semanticSourceTab"];
  if (linked === null || typeof link !== "string") {
    return importSheetRowsToDiagram(tab.rows, resolver, { ...options, tabName: tab.name, tabs });
  }
  const at = (message: string): Refusal => refuse([diag(tab.name, linked.row, link, message)]);
  const source = tabs?.find((candidate) => candidate.name === link);
  if (source === undefined) return at(`semanticSourceTab ${link} names no tab in the workbook context (§1.7)`);
  const srcMarker = markerOf(source);
  if (srcMarker === null) return at(`semanticSourceTab ${link} is not a diagram tab (§1.7)`);
  if (srcMarker.value["semanticSourceTab"] !== undefined) {
    return at(`semanticSourceTab ${link} is chained: its source tab carries its own link (§1.7)`);
  }
  const samePin = srcMarker.value["documentId"] === linked.value["documentId"]
    && srcMarker.value["metamodel"] === linked.value["metamodel"]
    && srcMarker.value["ref"] === linked.value["ref"];
  if (!samePin) return at(`semanticSourceTab ${link} does not share documentId and metamodel/ref with this tab (§1.7)`);
  const local = tab.rows.flatMap((cells, i) => {
    if (i === 0 || linked.markerIndexes.has(i)) return [];
    const [type, key] = typeKeyOf(cells, linked.head);
    return isSemantic(type, key)
      ? [diag(tab.name, i + 1, key, `local semantic row ${type} | ${key} beside a semanticSourceTab link (§1.2)`, "sheet-duplicate-key", "")]
      : [];
  });
  if (local.length > 0) return refuse(local);
  const head = [...linked.head, ...srcMarker.head.filter((h) => h !== "" && !linked.head.includes(h))];
  const markerValue = { ...linked.value };
  delete markerValue["semanticSourceTab"];
  const split = splitCellParts(stringifyYamlCell(markerValue));
  if (!split.ok) {
    return refuse([diag(tab.name, linked.row, String(markerValue["documentId"] ?? link),
      `the unlinked marker does not fit a cell: ${split.message}`, split.code, "")]);
  }
  const vi = head.indexOf("value"), pi = partIndex(head);
  const firstMarker = tab.rows[linked.markerIndexes.values().next().value as number]!;
  const markerRows = split.parts.map((part, i) => {
    const cells = remap(i === 0 ? firstMarker : [], linked.head, head);
    cells[head.indexOf("type")] = "meta";
    cells[head.indexOf("key")] = MARKER;
    cells[vi] = part;
    if (pi >= 0) cells[pi] = split.parts.length > 1 ? String(i + 1) : "";
    return cells;
  });
  const sourceRows = source.rows.slice(1)
    .filter((cells) => isSemantic(...typeKeyOf(cells, srcMarker.head)))
    .map((cells) => remap(cells, srcMarker.head, head));
  const ownRows = tab.rows.slice(1)
    .filter((cells, i) => !linked.markerIndexes.has(i + 1))
    .map((cells) => remap(cells, linked.head, head));
  const merged = [head, ...markerRows, ...sourceRows, ...ownRows] as unknown as readonly (readonly unknown[])[];
  const res = importSheetRowsToDiagram(merged, resolver, { ...options, tabName: tab.name, tabs });
  if (!res.ok) return res;
  const meta = { ...res.meta, semanticSourceTab: link };
  return { ...res, meta, bundle: { ...res.bundle, meta } };
}
export interface FlattenSharedOptions {
  readonly importOptions?: ImportDiagramOptions;
  readonly exportOptions?: ExportDiagramOptions;
}
/** §1.7 one-click self-contained export: resolve the linked tab, then export it flattened. */
export function flattenSharedSemanticTab(tab: SheetTab, tabs: readonly SheetTab[] | undefined,
  resolver: MetamodelResolver, options?: FlattenSharedOptions): ExportDiagramResult {
  const imported = importSharedSemanticTab(tab, tabs, resolver, options?.importOptions);
  if (!imported.ok) return { ok: false, diagnostics: imported.diagnostics };
  return exportDiagramToSheetRows(imported.bundle, resolver, { ...options?.exportOptions, selfContained: true });
}
